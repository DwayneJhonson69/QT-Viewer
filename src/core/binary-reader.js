/**
 * Bounds-checked binary reader for Unity AssetBundles and SerializedFiles.
 */

import { BoundsExceededError, PARSER_LIMITS } from "../utils/errors.js";

const textDecoderUtf8 = new TextDecoder("utf-8", { fatal: false });
const textDecoderAscii = new TextDecoder("ascii", { fatal: false });

export class BinaryReader {
  /**
   * @param {Uint8Array|ArrayBuffer} source
   * @param {"big"|"little"} endian
   */
  constructor(source, endian = "big") {
    if (source instanceof ArrayBuffer) {
      this.bytes = new Uint8Array(source);
    } else if (source instanceof Uint8Array) {
      this.bytes = source;
    } else {
      throw new TypeError("BinaryReader requires an ArrayBuffer or Uint8Array.");
    }
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    this.length = this.bytes.byteLength;
    this.offset = 0;
    this.endian = endian;
  }

  get littleEndian() {
    return this.endian === "little";
  }

  get remaining() {
    return this.length - this.offset;
  }

  tell() {
    return this.offset;
  }

  seek(pos) {
    if (!Number.isSafeInteger(pos) || pos < 0 || pos > this.length) {
      throw new BoundsExceededError(`Seek offset ${pos} out of bounds [0, ${this.length}].`);
    }
    this.offset = pos;
  }

  skip(count) {
    this._ensure(count, "skip");
    this.offset += count;
  }

  align(alignment = 4) {
    const mod = this.offset % alignment;
    if (mod !== 0) {
      const pad = alignment - mod;
      this._ensure(pad, `align(${alignment})`);
      this.offset += pad;
    }
  }

  _ensure(byteCount, op = "read") {
    if (!Number.isFinite(byteCount) || byteCount < 0) {
      throw new BoundsExceededError(`Invalid ${op} length: ${byteCount}.`);
    }
    if (this.offset + byteCount > this.length) {
      throw new BoundsExceededError(
        `Unexpected EOF during ${op} at offset ${this.offset}: requested ${byteCount} bytes, ${this.remaining} remaining.`
      );
    }
  }

  readUint8() {
    this._ensure(1, "uint8");
    const v = this.bytes[this.offset];
    this.offset += 1;
    return v;
  }

  readInt8() {
    this._ensure(1, "int8");
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readBool() {
    return this.readUint8() !== 0;
  }

  readUint16() {
    this._ensure(2, "uint16");
    const v = this.view.getUint16(this.offset, this.littleEndian);
    this.offset += 2;
    return v;
  }

  readInt16() {
    this._ensure(2, "int16");
    const v = this.view.getInt16(this.offset, this.littleEndian);
    this.offset += 2;
    return v;
  }

  readUint32() {
    this._ensure(4, "uint32");
    const v = this.view.getUint32(this.offset, this.littleEndian);
    this.offset += 4;
    return v;
  }

  readInt32() {
    this._ensure(4, "int32");
    const v = this.view.getInt32(this.offset, this.littleEndian);
    this.offset += 4;
    return v;
  }

  readUint64() {
    this._ensure(8, "uint64");
    const v = this.view.getBigUint64(this.offset, this.littleEndian);
    this.offset += 8;
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) {
      return v;
    }
    return Number(v);
  }

  readInt64() {
    this._ensure(8, "int64");
    const v = this.view.getBigInt64(this.offset, this.littleEndian);
    this.offset += 8;
    if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) {
      return v;
    }
    return Number(v);
  }

  readInt64String() {
    this._ensure(8, "int64");
    const v = this.view.getBigInt64(this.offset, this.littleEndian);
    this.offset += 8;
    return v.toString();
  }

  readFloat32() {
    this._ensure(4, "float32");
    const v = this.view.getFloat32(this.offset, this.littleEndian);
    this.offset += 4;
    return v;
  }

  readFloat64() {
    this._ensure(8, "float64");
    const v = this.view.getFloat64(this.offset, this.littleEndian);
    this.offset += 8;
    return v;
  }

  readBytes(length, copy = false) {
    if (length > PARSER_LIMITS.MAX_TOTAL_DECOMPRESSED_BYTES) {
      throw new BoundsExceededError(`Requested slice of ${length} bytes exceeds safety limit.`);
    }
    this._ensure(length, "bytes");
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return copy ? slice.slice() : slice;
  }

  readCString(maxLen = 4096, encoding = "utf8") {
    const start = this.offset;
    let end = start;
    const limit = Math.min(this.length, start + maxLen);
    while (end < limit && this.bytes[end] !== 0) {
      end++;
    }
    if (end >= this.length && this.bytes[this.length - 1] !== 0 && end - start < maxLen) {
      throw new BoundsExceededError(`Unterminated CString starting at offset ${start}.`);
    }
    if (end - start >= maxLen && this.bytes[end] !== 0) {
      throw new BoundsExceededError(`CString exceeded max length ${maxLen} at offset ${start}.`);
    }
    const slice = this.bytes.subarray(start, end);
    this.offset = end + 1;
    return encoding === "ascii" ? textDecoderAscii.decode(slice) : textDecoderUtf8.decode(slice);
  }

  readAlignedString(maxLen = PARSER_LIMITS.MAX_STRING_BYTES) {
    const len = this.readInt32();
    if (len < 0 || len > maxLen) {
      throw new BoundsExceededError(`Invalid aligned string length ${len} at offset ${this.offset - 4}.`);
    }
    const raw = this.readBytes(len);
    this.align(4);
    return textDecoderUtf8.decode(raw);
  }

  subReader(offset, length, endian = this.endian) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > this.length) {
      throw new BoundsExceededError(`SubReader range [${offset}, ${offset + length}] out of bounds [0, ${this.length}].`);
    }
    return new BinaryReader(this.bytes.subarray(offset, offset + length), endian);
  }
}
