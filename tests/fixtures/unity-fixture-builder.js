/**
 * Synthetic Unity AssetBundle & SerializedFile builder for automated testing.
 * Generates real binary UnityFS (None / LZ4 / LZMA), UnityRaw, UnityWeb,
 * SerializedFile, TypeTree, Texture2D, Sprite, Mesh, Material, AudioClip,
 * TextAsset, and GameObject payloads without any proprietary game files.
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const lzmaLib = require("lzma");

export class BinaryWriter {
  constructor(endian = "big") {
    this.endian = endian;
    this.buf = new Uint8Array(4096);
    this.view = new DataView(this.buf.buffer);
    this.offset = 0;
  }

  get littleEndian() {
    return this.endian === "little";
  }

  _grow(extra) {
    if (this.offset + extra <= this.buf.length) return;
    let newLen = this.buf.length * 2;
    while (newLen < this.offset + extra) newLen *= 2;
    const next = new Uint8Array(newLen);
    next.set(this.buf.subarray(0, this.offset));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  writeUint8(v) { this._grow(1); this.buf[this.offset++] = v & 0xff; }
  writeBool(v) { this.writeUint8(v ? 1 : 0); }
  writeUint16(v) { this._grow(2); this.view.setUint16(this.offset, v, this.littleEndian); this.offset += 2; }
  writeInt16(v) { this._grow(2); this.view.setInt16(this.offset, v, this.littleEndian); this.offset += 2; }
  writeUint32(v) { this._grow(4); this.view.setUint32(this.offset, v >>> 0, this.littleEndian); this.offset += 4; }
  writeInt32(v) { this._grow(4); this.view.setInt32(this.offset, v | 0, this.littleEndian); this.offset += 4; }
  writeUint64(v) { this._grow(8); this.view.setBigUint64(this.offset, BigInt(v), this.littleEndian); this.offset += 8; }
  writeInt64(v) { this._grow(8); this.view.setBigInt64(this.offset, BigInt(v), this.littleEndian); this.offset += 8; }
  writeFloat32(v) { this._grow(4); this.view.setFloat32(this.offset, v, this.littleEndian); this.offset += 4; }

  writeBytes(bytes) {
    this._grow(bytes.length);
    this.buf.set(bytes, this.offset);
    this.offset += bytes.length;
  }

  writeCString(str) {
    const enc = new TextEncoder().encode(str);
    this.writeBytes(enc);
    this.writeUint8(0);
  }

  writeAlignedString(str) {
    const enc = new TextEncoder().encode(str);
    this.writeInt32(enc.length);
    this.writeBytes(enc);
    this.align(4);
  }

  align(n = 4) {
    const mod = this.offset % n;
    if (mod !== 0) {
      const pad = n - mod;
      this._grow(pad);
      for (let i = 0; i < pad; i++) this.buf[this.offset++] = 0;
    }
  }

  toUint8Array() {
    return this.buf.slice(0, this.offset);
  }
}

/**
 * Valid raw LZ4 block encoder for test fixture generation.
 */
export function compressLz4BlockRaw(src) {
  const out = [];
  let i = 0;
  let anchor = 0;

  const emitSequence = (litStart, litLen, matchOffset, matchLen) => {
    const tokenLit = Math.min(15, litLen);
    const mlCode = matchLen > 0 ? Math.min(15, matchLen - 4) : 0;
    out.push((tokenLit << 4) | mlCode);
    if (tokenLit === 15) {
      let rem = litLen - 15;
      while (rem >= 255) { out.push(255); rem -= 255; }
      out.push(rem);
    }
    for (let k = litStart; k < litStart + litLen; k++) out.push(src[k]);
    if (matchLen > 0) {
      out.push(matchOffset & 0xff, (matchOffset >>> 8) & 0xff);
      if (mlCode === 15) {
        let rem = matchLen - 4 - 15;
        while (rem >= 255) { out.push(255); rem -= 255; }
        out.push(rem);
      }
    }
  };

  while (i < src.length) {
    let matchOffset = 0;
    let matchLen = 0;
    if (i >= 16 && i + 12 <= src.length) {
      for (let dist = 1; dist <= Math.min(i, 64); dist++) {
        let len = 0;
        while (i + len < src.length - 5 && len < 64 && src[i + len] === src[i - dist + len]) {
          len++;
        }
        if (len >= 5) {
          matchOffset = dist;
          matchLen = len;
          break;
        }
      }
    }

    if (matchLen >= 5) {
      emitSequence(anchor, i - anchor, matchOffset, matchLen);
      i += matchLen;
      anchor = i;
    } else {
      i++;
    }
  }

  emitSequence(anchor, src.length - anchor, 0, 0);
  return new Uint8Array(out);
}

/**
 * Compresses bytes using standard LZMA1 (13-byte header) or UnityFS block format (5-byte props + stream).
 */
export function compressLzma(src, unityFsRaw = true) {
  const signed = lzmaLib.compress(src, 1);
  const full = new Uint8Array(signed.length);
  for (let i = 0; i < signed.length; i++) full[i] = signed[i] & 0xff;
  if (!unityFsRaw) return full;
  // Strip 8-byte uncompressed size (bytes 5..12) for UnityFS block format
  const stripped = new Uint8Array(full.length - 8);
  stripped.set(full.subarray(0, 5), 0);
  stripped.set(full.subarray(13), 5);
  return stripped;
}

export function buildUnityFSBundle({
  formatVersion = 7,
  unityVersion = "5.x.x",
  engineVersion = "2022.3.15f1",
  compressionType = 0, // 0=None, 1=LZMA, 2=LZ4, 3=LZ4HC
  blocksInfoAtEnd = true,
  entries = [], // [{ path, data, isSerializedFile }]
  chunkSize = 128 * 1024
}) {
  // Concatenate entry data
  let totalUncompressed = 0;
  const dirNodes = [];
  for (const e of entries) {
    dirNodes.push({
      path: e.path,
      offset: totalUncompressed,
      size: e.data.length,
      flags: e.isSerializedFile ? 4 : 0
    });
    totalUncompressed += e.data.length;
  }

  const stream = new Uint8Array(totalUncompressed);
  let pos = 0;
  for (const e of entries) {
    stream.set(e.data, pos);
    pos += e.data.length;
  }

  // Split into blocks and compress
  const blocks = [];
  const compressedChunks = [];
  if (totalUncompressed === 0) {
    blocks.push({ uncompressedSize: 0, compressedSize: 0, flags: 0 });
    compressedChunks.push(new Uint8Array(0));
  } else {
    for (let off = 0; off < totalUncompressed; off += chunkSize) {
      const slice = stream.subarray(off, Math.min(totalUncompressed, off + chunkSize));
      let comp;
      if (compressionType === 0) comp = slice;
      else if (compressionType === 1) comp = compressLzma(slice, true);
      else if (compressionType === 2 || compressionType === 3) comp = compressLz4BlockRaw(slice);
      else throw new Error(`Unsupported test compressionType ${compressionType}`);

      blocks.push({
        uncompressedSize: slice.length,
        compressedSize: comp.length,
        flags: compressionType & 0x3f
      });
      compressedChunks.push(comp);
    }
  }

  // Serialize blocksInfo
  const infoWriter = new BinaryWriter("big");
  infoWriter.writeBytes(new Uint8Array(16)); // hash
  infoWriter.writeInt32(blocks.length);
  for (const b of blocks) {
    infoWriter.writeUint32(b.uncompressedSize);
    infoWriter.writeUint32(b.compressedSize);
    infoWriter.writeUint16(b.flags);
  }
  infoWriter.writeInt32(dirNodes.length);
  for (const d of dirNodes) {
    infoWriter.writeInt64(d.offset);
    infoWriter.writeInt64(d.size);
    infoWriter.writeUint32(d.flags);
    infoWriter.writeCString(d.path);
  }
  const blocksInfoRaw = infoWriter.toUint8Array();
  const blocksInfoComp = compressionType === 0
    ? blocksInfoRaw
    : compressionType === 1
      ? compressLzma(blocksInfoRaw, true)
      : compressLz4BlockRaw(blocksInfoRaw);

  // Build header
  const w = new BinaryWriter("big");
  w.writeCString("UnityFS");
  w.writeUint32(formatVersion);
  w.writeCString(unityVersion);
  w.writeCString(engineVersion);

  const sizeFieldPos = w.offset;
  w.writeInt64(0); // placeholder
  w.writeUint32(blocksInfoComp.length);
  w.writeUint32(blocksInfoRaw.length);
  const flags = (compressionType & 0x3f) | 0x40 | (blocksInfoAtEnd ? 0x80 : 0);
  w.writeUint32(flags);
  if (formatVersion >= 7) w.align(16);

  if (blocksInfoAtEnd) {
    for (const c of compressedChunks) w.writeBytes(c);
    w.writeBytes(blocksInfoComp);
  } else {
    w.writeBytes(blocksInfoComp);
    for (const c of compressedChunks) w.writeBytes(c);
  }

  const finalBytes = w.toUint8Array();
  const view = new DataView(finalBytes.buffer);
  view.setBigInt64(sizeFieldPos, BigInt(finalBytes.length), false);
  return finalBytes;
}

export function buildLegacyBundle({
  signature = "UnityWeb", // or "UnityRaw"
  formatVersion = 3,
  unityVersion = "3.x.x",
  engineVersion = "4.7.2f1",
  entries = []
}) {
  // Directory header inside stream
  const dirProbe = new BinaryWriter("big");
  dirProbe.writeInt32(entries.length);
  for (const e of entries) {
    dirProbe.writeCString(e.path);
    dirProbe.writeUint32(0);
    dirProbe.writeUint32(e.data.length);
  }
  const dirHeaderSize = dirProbe.offset;

  const streamW = new BinaryWriter("big");
  streamW.writeInt32(entries.length);
  let dataCursor = dirHeaderSize;
  for (const e of entries) {
    streamW.writeCString(e.path);
    streamW.writeUint32(dataCursor);
    streamW.writeUint32(e.data.length);
    dataCursor += e.data.length;
  }
  for (const e of entries) streamW.writeBytes(e.data);
  const rawStream = streamW.toUint8Array();

  const payload = signature === "UnityWeb" ? compressLzma(rawStream, false) : rawStream;

  const w = new BinaryWriter("big");
  w.writeCString(signature);
  w.writeUint32(formatVersion);
  w.writeCString(unityVersion);
  w.writeCString(engineVersion);
  const minBytesPos = w.offset; w.writeUint32(0);
  const headerSizePos = w.offset; w.writeUint32(0);
  w.writeUint32(1); // numberOfLevelsToDownload
  w.writeUint32(1); // levelCount
  w.writeUint32(payload.length);
  w.writeUint32(rawStream.length);
  if (formatVersion >= 2) w.writeUint32(0); // completeFileSize placeholder
  if (formatVersion >= 3) w.writeUint32(dirHeaderSize);
  const headerSize = w.offset;
  w.writeBytes(payload);

  const out = w.toUint8Array();
  const v = new DataView(out.buffer);
  v.setUint32(minBytesPos, out.length, false);
  v.setUint32(headerSizePos, headerSize, false);
  if (formatVersion >= 2) v.setUint32(headerSizePos + 4 + 8 + 8, out.length, false);
  return out;
}

/**
 * Helper to create TypeTree node tables for SerializedFile fixtures.
 */
export function buildSerializedFileFixture({
  version = 20,
  unityVersion = "2022.3.15f1",
  targetPlatform = 19,
  enableTypeTree = true,
  types = [],   // [{ classId, nodes: [{ level, type, name, metaFlag }] }]
  objects = []  // [{ pathId, typeIndex, data: Uint8Array }]
}) {
  const metaW = new BinaryWriter("little");
  metaW.writeCString(unityVersion);
  metaW.writeInt32(targetPlatform);
  if (version >= 13) metaW.writeBool(enableTypeTree);

  metaW.writeInt32(types.length);
  for (const t of types) {
    metaW.writeInt32(t.classId);
    if (version >= 16) metaW.writeBool(false);
    if (version >= 17) metaW.writeInt16(-1);
    if (version >= 13) {
      if (t.classId === 114) metaW.writeBytes(new Uint8Array(16));
      metaW.writeBytes(new Uint8Array(16));
    }
    if (enableTypeTree) {
      const strW = new BinaryWriter("little");
      const strOffsets = new Map();
      const intern = (s) => {
        if (strOffsets.has(s)) return strOffsets.get(s);
        const off = strW.offset;
        strW.writeCString(s);
        strOffsets.set(s, off);
        return off;
      };
      const nodeSpecs = t.nodes.map((n) => ({
        level: n.level ?? 0,
        typeOff: intern(n.type),
        nameOff: intern(n.name),
        metaFlag: n.metaFlag ?? 0
      }));
      const strBuf = strW.toUint8Array();
      metaW.writeInt32(nodeSpecs.length);
      metaW.writeInt32(strBuf.length);
      for (let i = 0; i < nodeSpecs.length; i++) {
        const ns = nodeSpecs[i];
        metaW.writeUint16(1);
        metaW.writeUint8(ns.level);
        metaW.writeUint8(0);
        metaW.writeUint32(ns.typeOff);
        metaW.writeUint32(ns.nameOff);
        metaW.writeInt32(-1);
        metaW.writeInt32(i);
        metaW.writeInt32(ns.metaFlag);
        if (version >= 19) metaW.writeUint64(0n);
      }
      metaW.writeBytes(strBuf);
      if (version >= 21) metaW.writeInt32(0); // typeDependencies
    }
  }

  metaW.writeInt32(objects.length);
  let dataCursor = 0;
  const objSlices = [];
  for (const o of objects) {
    metaW.align(4);
    metaW.writeInt64(BigInt(o.pathId));
    if (version >= 22) metaW.writeInt64(dataCursor);
    else metaW.writeUint32(dataCursor);
    metaW.writeUint32(o.data.length);
    metaW.writeInt32(o.typeIndex);
    objSlices.push(o.data);
    dataCursor += o.data.length;
  }

  metaW.writeInt32(0); // scriptTypes
  metaW.writeInt32(0); // externals
  if (version >= 20) metaW.writeInt32(0); // refTypes

  const metaBytes = metaW.toUint8Array();
  const headerSize = version >= 22 ? 48 : 20;
  const dataOffset = Math.ceil((headerSize + metaBytes.length) / 16) * 16;
  const totalFileSize = dataOffset + dataCursor;

  const hdr = new BinaryWriter("big");
  hdr.writeUint32(metaBytes.length);
  hdr.writeUint32(totalFileSize);
  hdr.writeUint32(version);
  hdr.writeUint32(dataOffset);
  hdr.writeUint8(0); // little-endian
  hdr.writeBytes(new Uint8Array(3));
  if (version >= 22) {
    hdr.writeUint32(metaBytes.length);
    hdr.writeInt64(totalFileSize);
    hdr.writeInt64(dataOffset);
    hdr.writeInt64(0);
  }
  hdr.writeBytes(metaBytes);
  while (hdr.offset < dataOffset) hdr.writeUint8(0);
  for (const s of objSlices) hdr.writeBytes(s);
  return hdr.toUint8Array();
}
