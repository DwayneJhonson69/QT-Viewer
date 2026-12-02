/**
 * Unity AssetBundle parser (Stage 1: Identification, Stage 2: Decompression, Stage 3: Structure).
 * Supports UnityFS (format versions 6, 7, 8), UnityRaw, and UnityWeb (format versions 1-3).
 * Explicitly detects UnityArchive and reports an accurate compatibility message.
 */

import { BinaryReader } from "./binary-reader.js";
import { decompressBlock, decompressStandardLzma, getCompressionName } from "./decompressor.js";
import {
  assertNotCancelled,
  BoundsExceededError,
  BundleParseError,
  PARSER_LIMITS,
  UnsupportedFormatError
} from "../utils/errors.js";

const VALID_SIGNATURES = new Set(["UnityFS", "UnityWeb", "UnityRaw", "UnityArchive"]);

const FLAG_COMPRESSION_MASK = 0x3f;
const FLAG_BLOCKS_AND_DIRECTORY_COMBINED = 0x40;
const FLAG_BLOCKS_INFO_AT_THE_END = 0x80;
const FLAG_BLOCK_INFO_NEED_PADDING_AT_START = 0x200;

const NODE_FLAG_SERIALIZED_FILE = 0x04;

/**
 * Stage 1: Quickly identifies a Unity AssetBundle header from raw bytes.
 * @param {Uint8Array|ArrayBuffer} input
 */
export function identifyBundle(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) {
    throw new BundleParseError("File is too small to be a valid Unity AssetBundle.");
  }

  const reader = new BinaryReader(bytes, "big");
  let signature;
  try {
    signature = reader.readCString(32, "ascii");
  } catch {
    throw new BundleParseError("File header is missing a valid null-terminated Unity bundle signature.");
  }

  if (!VALID_SIGNATURES.has(signature)) {
    throw new BundleParseError(
      `Invalid bundle signature "${signature || "<binary>"}". Expected UnityFS, UnityWeb, UnityRaw, or UnityArchive.`
    );
  }

  const formatVersion = reader.readUint32();
  const unityVersion = reader.readCString(64, "utf8");
  const engineVersion = reader.readCString(64, "utf8");

  return {
    signature,
    formatVersion,
    unityVersion: unityVersion || "Unknown",
    engineVersion: engineVersion || "Unknown",
    headerEndOffset: reader.tell(),
    totalFileSize: bytes.length,
    fileSize: bytes.length
  };
}

export function inspectBundleHeader(input, fileName = "bundle.unity3d") {
  return { fileName, ...identifyBundle(input) };
}

/**
 * Parses a complete Unity AssetBundle from a Uint8Array or ArrayBuffer.
 * @param {Uint8Array|ArrayBuffer} input
 * @param {{ fileName?: string, signal?: AbortSignal, onProgress?: (stage: string, fraction: number, detail?: string) => void }} options
 */
export function parseAssetBundle(input, options = {}) {
  const { fileName = "bundle.unity3d", signal = null, onProgress = null } = options;
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  if (!(bytes instanceof Uint8Array)) {
    throw new BundleParseError("parseAssetBundle expects an ArrayBuffer or Uint8Array.");
  }
  if (bytes.length > PARSER_LIMITS.MAX_FILE_BYTES) {
    throw new BoundsExceededError(
      `Bundle size (${bytes.length} bytes) exceeds maximum supported limit (${PARSER_LIMITS.MAX_FILE_BYTES} bytes).`
    );
  }

  assertNotCancelled(signal);
  onProgress?.("identifying", 5, `Identified ${fileName}`);

  const header = identifyBundle(bytes);

  if (header.signature === "UnityArchive") {
    throw new UnsupportedFormatError(
      "UnityArchive format detected. UnityArchive container unpacking is not currently supported in QT-Viewer.",
      { header }
    );
  }

  if (header.signature === "UnityFS") {
    return parseUnityFS(bytes, header, { fileName, signal, onProgress });
  }

  if (header.signature === "UnityRaw" || header.signature === "UnityWeb") {
    return parseLegacyUnityBundle(bytes, header, { fileName, signal, onProgress });
  }

  throw new UnsupportedFormatError(`Unsupported bundle signature: ${header.signature}`);
}

function parseUnityFS(bytes, header, { fileName, signal, onProgress }) {
  const reader = new BinaryReader(bytes, "big");
  reader.seek(header.headerEndOffset);

  const declaredSize = reader.readInt64();
  const compressedBlocksInfoSize = reader.readUint32();
  const uncompressedBlocksInfoSize = reader.readUint32();
  const flags = reader.readUint32();

  if (typeof declaredSize === "bigint" || declaredSize < 0) {
    throw new BoundsExceededError(`Invalid UnityFS bundle size: ${declaredSize}.`);
  }
  if (declaredSize > bytes.length) {
    throw new BundleParseError(
      `Truncated UnityFS bundle: header declares ${declaredSize} bytes, but file only has ${bytes.length} bytes.`
    );
  }
  if (compressedBlocksInfoSize > bytes.length || uncompressedBlocksInfoSize > PARSER_LIMITS.MAX_BLOCK_DECOMPRESSED_BYTES) {
    throw new BoundsExceededError(
      `Invalid blocks-info sizes (compressed=${compressedBlocksInfoSize}, uncompressed=${uncompressedBlocksInfoSize}).`
    );
  }

  if (header.formatVersion >= 7) {
    reader.align(16);
  }

  const compressionType = flags & FLAG_COMPRESSION_MASK;
  const blocksInfoAtEnd = (flags & FLAG_BLOCKS_INFO_AT_THE_END) !== 0;
  const combinedFlag = (flags & FLAG_BLOCKS_AND_DIRECTORY_COMBINED) !== 0;
  const needPaddingAtStart = (flags & FLAG_BLOCK_INFO_NEED_PADDING_AT_START) !== 0;

  let blocksInfoCompressed;
  let dataStartOffset;

  if (blocksInfoAtEnd) {
    dataStartOffset = reader.tell();
    const infoOffset = declaredSize - compressedBlocksInfoSize;
    if (infoOffset < dataStartOffset || infoOffset + compressedBlocksInfoSize > bytes.length) {
      throw new BoundsExceededError(
        `Blocks-info end offset (${infoOffset}) conflicts with header end (${dataStartOffset}) or file bounds.`
      );
    }
    blocksInfoCompressed = bytes.subarray(infoOffset, infoOffset + compressedBlocksInfoSize);
  } else {
    if (!combinedFlag) {
      // Modern UnityFS still stores directory+blocks info together even when bit 0x40 is 0 on some versions;
      // compressedBlocksInfoSize is authoritative.
    }
    blocksInfoCompressed = reader.readBytes(compressedBlocksInfoSize);
    dataStartOffset = reader.tell();
  }

  if (needPaddingAtStart) {
    const rem = dataStartOffset % 16;
    if (rem !== 0) {
      dataStartOffset += 16 - rem;
    }
  }

  assertNotCancelled(signal);
  onProgress?.("decompressing", 15, `Blocks info (${getCompressionName(compressionType)})`);

  const blocksInfoBytes = decompressBlock(blocksInfoCompressed, uncompressedBlocksInfoSize, compressionType);
  const infoReader = new BinaryReader(blocksInfoBytes, "big");

  const uncompressedDataHash = infoReader.readBytes(16, true);
  const blocksCount = infoReader.readInt32();
  if (blocksCount < 0 || blocksCount > PARSER_LIMITS.MAX_BLOCKS) {
    throw new BoundsExceededError(`Invalid UnityFS block count: ${blocksCount}.`);
  }

  const blocks = [];
  let totalUncompressedSize = 0;
  let totalCompressedSize = 0;

  for (let i = 0; i < blocksCount; i++) {
    const uncompressedSize = infoReader.readUint32();
    const compressedSize = infoReader.readUint32();
    const blockFlags = infoReader.readUint16();
    const blockCompression = blockFlags & FLAG_COMPRESSION_MASK;

    totalUncompressedSize += uncompressedSize;
    totalCompressedSize += compressedSize;
    if (totalUncompressedSize > PARSER_LIMITS.MAX_TOTAL_DECOMPRESSED_BYTES) {
      throw new BoundsExceededError(
        `Total decompressed bundle size (${totalUncompressedSize} bytes) exceeds limit (${PARSER_LIMITS.MAX_TOTAL_DECOMPRESSED_BYTES} bytes).`
      );
    }

    blocks.push({
      index: i,
      uncompressedSize,
      compressedSize,
      flags: blockFlags,
      compressionType: blockCompression,
      compressionName: getCompressionName(blockCompression),
      isStreaming: (blockFlags & 0x40) !== 0
    });
  }

  const directoryCount = infoReader.readInt32();
  if (directoryCount < 0 || directoryCount > PARSER_LIMITS.MAX_DIRECTORY_NODES) {
    throw new BoundsExceededError(`Invalid directory entry count: ${directoryCount}.`);
  }

  const directory = [];
  for (let i = 0; i < directoryCount; i++) {
    const offset = infoReader.readInt64();
    const size = infoReader.readInt64();
    const nodeFlags = infoReader.readUint32();
    const path = infoReader.readCString(1024, "utf8");

    if (typeof offset === "bigint" || typeof size === "bigint" || offset < 0 || size < 0) {
      throw new BoundsExceededError(`Invalid directory node bounds for "${path}": offset=${offset}, size=${size}.`);
    }
    if (offset + size > totalUncompressedSize) {
      throw new BoundsExceededError(
        `Directory entry "${path}" range [${offset}, ${offset + size}] exceeds decompressed stream (${totalUncompressedSize}).`
      );
    }

    directory.push({
      path,
      offset,
      size,
      flags: nodeFlags,
      isSerializedFile: (nodeFlags & NODE_FLAG_SERIALIZED_FILE) !== 0
    });
  }

  // Validate compressed block boundaries against file payload
  let cursor = dataStartOffset;
  for (const block of blocks) {
    if (cursor + block.compressedSize > bytes.length) {
      throw new BundleParseError(
        `Block ${block.index} compressed range [${cursor}, ${cursor + block.compressedSize}] exceeds file length (${bytes.length}).`
      );
    }
    block.fileOffset = cursor;
    cursor += block.compressedSize;
  }

  // Decompress data blocks into contiguous buffer
  const assembled = new Uint8Array(totalUncompressedSize);
  let writeCursor = 0;
  for (let i = 0; i < blocks.length; i++) {
    assertNotCancelled(signal);
    const block = blocks[i];
    const compressedSlice = bytes.subarray(block.fileOffset, block.fileOffset + block.compressedSize);
    const decompressed = decompressBlock(compressedSlice, block.uncompressedSize, block.compressionType);
    assembled.set(decompressed, writeCursor);
    writeCursor += block.uncompressedSize;

    if (blocks.length > 0 && (i % 4 === 0 || i === blocks.length - 1)) {
      const pct = Math.round(15 + 40 * ((i + 1) / blocks.length));
      onProgress?.("decompressing", pct, `Block ${i + 1} / ${blocks.length} (${block.compressionName})`);
    }
  }

  const files = directory.map((entry) => ({
    ...entry,
    data: assembled.subarray(entry.offset, entry.offset + entry.size)
  }));

  const uniqueCompressions = [...new Set([
    getCompressionName(compressionType),
    ...blocks.map((b) => b.compressionName)
  ])];

  const blockCompressions = [...new Set(blocks.map((b) => b.compressionName))];

  return {
    fileName,
    signature: header.signature,
    formatVersion: header.formatVersion,
    unityVersion: header.unityVersion,
    engineVersion: header.engineVersion,
    fileSize: bytes.length,
    declaredSize,
    flags,
    headerCompression: getCompressionName(compressionType),
    blockCompressions,
    compressionSummary: uniqueCompressions.join(", "),
    uncompressedDataHash: toHex(uncompressedDataHash),
    totalCompressedSize,
    totalUncompressedSize,
    blockCount: blocks.length,
    blocks,
    files
  };
}

function parseLegacyUnityBundle(bytes, header, { fileName, signal, onProgress }) {
  const reader = new BinaryReader(bytes, "big");
  reader.seek(header.headerEndOffset);

  const minimumStreamedBytes = reader.readUint32();
  const headerSize = reader.readUint32();
  const numberOfLevelsToDownloadBeforeStreaming = reader.readUint32();
  const levelCount = reader.readInt32();

  if (levelCount < 0 || levelCount > 1024) {
    throw new BoundsExceededError(`Invalid legacy bundle levelCount: ${levelCount}.`);
  }

  const levels = [];
  for (let i = 0; i < levelCount; i++) {
    levels.push({
      compressedSize: reader.readUint32(),
      uncompressedSize: reader.readUint32()
    });
  }

  let completeFileSize = bytes.length;
  if (header.formatVersion >= 2) {
    completeFileSize = reader.readUint32();
  }
  if (header.formatVersion >= 3) {
    reader.readUint32(); // fileInfoHeaderSize
  }
  if (headerSize > bytes.length || headerSize < reader.tell()) {
    throw new BoundsExceededError(`Invalid legacy bundle headerSize: ${headerSize}.`);
  }

  reader.seek(headerSize);
  const payload = bytes.subarray(headerSize, Math.min(bytes.length, completeFileSize || bytes.length));

  assertNotCancelled(signal);
  let unpacked;
  if (header.signature === "UnityWeb") {
    onProgress?.("decompressing", 25, "UnityWeb LZMA stream");
    unpacked = decompressStandardLzma(payload);
  } else {
    onProgress?.("decompressing", 25, "UnityRaw stream");
    unpacked = payload;
  }

  const dirReader = new BinaryReader(unpacked, "big");
  const fileCount = dirReader.readInt32();
  if (fileCount < 0 || fileCount > PARSER_LIMITS.MAX_DIRECTORY_NODES) {
    throw new BoundsExceededError(`Invalid legacy directory fileCount: ${fileCount}.`);
  }

  const files = [];
  for (let i = 0; i < fileCount; i++) {
    const path = dirReader.readCString(1024, "utf8");
    const offset = dirReader.readUint32();
    const size = dirReader.readUint32();
    if (offset + size > unpacked.length) {
      throw new BoundsExceededError(`Legacy bundle entry "${path}" [${offset}, ${offset + size}] exceeds stream size.`);
    }
    files.push({
      path,
      offset,
      size,
      flags: 0,
      isSerializedFile: looksLikeSerializedFile(unpacked.subarray(offset, offset + size)),
      data: unpacked.subarray(offset, offset + size)
    });
  }

  return {
    fileName,
    signature: header.signature,
    formatVersion: header.formatVersion,
    unityVersion: header.unityVersion,
    engineVersion: header.engineVersion,
    fileSize: bytes.length,
    declaredSize: completeFileSize,
    flags: 0,
    headerCompression: header.signature === "UnityWeb" ? "LZMA" : "None",
    blockCompressions: [header.signature === "UnityWeb" ? "LZMA" : "None"],
    compressionSummary: header.signature === "UnityWeb" ? "LZMA" : "None",
    uncompressedDataHash: null,
    totalCompressedSize: payload.length,
    totalUncompressedSize: unpacked.length,
    blockCount: levels.length,
    blocks: levels.map((lvl, idx) => ({
      index: idx,
      compressedSize: lvl.compressedSize,
      uncompressedSize: lvl.uncompressedSize,
      compressionType: header.signature === "UnityWeb" ? 1 : 0,
      compressionName: header.signature === "UnityWeb" ? "LZMA" : "None"
    })),
    files
  };
}

export function looksLikeSerializedFile(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const metadataSize = view.getUint32(0, false);
  const fileSize = view.getUint32(4, false);
  const version = view.getUint32(8, false);
  const dataOffset = view.getUint32(12, false);
  if (version < 9 || version > 40) return false;
  if (version >= 22) {
    return bytes.length >= 48 && metadataSize > 0 && metadataSize < bytes.length;
  }
  return metadataSize > 0 && metadataSize < fileSize && fileSize <= bytes.length && dataOffset <= fileSize;
}

function toHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}
