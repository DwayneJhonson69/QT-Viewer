/**
 * Unity AssetBundle decompression helpers:
 * - None (0)
 * - LZMA (1) - both UnityFS block stream (5-byte props + raw stream) and standard 13-byte header
 * - LZ4 (2) and LZ4HC (3) - raw LZ4 block decompression
 */

import { decompressLzmaBytes } from "../../vendor/lzma-decoder.js";
import { BoundsExceededError, DecompressionError, UnsupportedFormatError, PARSER_LIMITS } from "../utils/errors.js";

export const COMPRESSION_TYPES = {
  0: "None",
  1: "LZMA",
  2: "LZ4",
  3: "LZ4HC",
  4: "LZHAM"
};

export function getCompressionName(typeId) {
  return COMPRESSION_TYPES[typeId] || `Unknown (${typeId})`;
}

/**
 * Decompresses a raw LZ4 / LZ4HC block with strict bounds checking.
 * @param {Uint8Array} src
 * @param {number} uncompressedSize
 * @returns {Uint8Array}
 */
export function decompressLz4Block(src, uncompressedSize) {
  if (!(src instanceof Uint8Array)) {
    throw new DecompressionError("LZ4 input must be a Uint8Array.");
  }
  if (!Number.isSafeInteger(uncompressedSize) || uncompressedSize < 0) {
    throw new BoundsExceededError(`Invalid LZ4 uncompressed size: ${uncompressedSize}.`);
  }
  if (uncompressedSize > PARSER_LIMITS.MAX_BLOCK_DECOMPRESSED_BYTES) {
    throw new BoundsExceededError(`LZ4 block uncompressed size ${uncompressedSize} exceeds limit.`);
  }
  if (uncompressedSize === 0) {
    return new Uint8Array(0);
  }

  const dst = new Uint8Array(uncompressedSize);
  let sIdx = 0;
  let dIdx = 0;
  const sLen = src.length;

  while (sIdx < sLen) {
    const token = src[sIdx++];

    // Literal length
    let literalLength = token >>> 4;
    if (literalLength === 15) {
      let lenByte;
      do {
        if (sIdx >= sLen) {
          throw new DecompressionError("Truncated LZ4 literal length.");
        }
        lenByte = src[sIdx++];
        literalLength += lenByte;
      } while (lenByte === 255);
    }

    if (sIdx + literalLength > sLen) {
      throw new DecompressionError("LZ4 literal length exceeds compressed input bounds.");
    }
    if (dIdx + literalLength > uncompressedSize) {
      throw new DecompressionError("LZ4 literal length exceeds expected uncompressed size.");
    }

    dst.set(src.subarray(sIdx, sIdx + literalLength), dIdx);
    sIdx += literalLength;
    dIdx += literalLength;

    // Last sequence has no match offset/length
    if (sIdx >= sLen) {
      break;
    }

    if (sIdx + 2 > sLen) {
      throw new DecompressionError("Truncated LZ4 match offset.");
    }
    const offset = src[sIdx] | (src[sIdx + 1] << 8);
    sIdx += 2;

    if (offset === 0 || offset > dIdx) {
      throw new DecompressionError(`Invalid LZ4 match offset ${offset} at output position ${dIdx}.`);
    }

    let matchLength = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      let lenByte;
      do {
        if (sIdx >= sLen) {
          throw new DecompressionError("Truncated LZ4 match length.");
        }
        lenByte = src[sIdx++];
        matchLength += lenByte;
      } while (lenByte === 255);
    }

    if (dIdx + matchLength > uncompressedSize) {
      throw new DecompressionError("LZ4 match length exceeds expected uncompressed size.");
    }

    // Copy match byte-by-byte when overlapping (RLE), or copyWithin when non-overlapping
    let matchPos = dIdx - offset;
    if (offset >= matchLength) {
      dst.copyWithin(dIdx, matchPos, matchPos + matchLength);
      dIdx += matchLength;
    } else {
      for (let i = 0; i < matchLength; i++) {
        dst[dIdx++] = dst[matchPos++];
      }
    }
  }

  if (dIdx !== uncompressedSize) {
    throw new DecompressionError(
      `LZ4 decompressed size mismatch: expected ${uncompressedSize} bytes, got ${dIdx}.`
    );
  }

  return dst;
}

/**
 * Decompresses a UnityFS LZMA block.
 * UnityFS LZMA blocks start with 5-byte LZMA properties followed immediately by compressed stream,
 * omitting the 8-byte uncompressed size present in standard .lzma headers.
 * @param {Uint8Array} src
 * @param {number} uncompressedSize
 * @returns {Uint8Array}
 */
export function decompressUnityFsLzmaBlock(src, uncompressedSize) {
  if (!(src instanceof Uint8Array) || src.length < 6) {
    throw new DecompressionError("Invalid UnityFS LZMA block: payload too short.");
  }
  if (!Number.isSafeInteger(uncompressedSize) || uncompressedSize < 0) {
    throw new BoundsExceededError(`Invalid LZMA uncompressed size: ${uncompressedSize}.`);
  }
  if (uncompressedSize > PARSER_LIMITS.MAX_BLOCK_DECOMPRESSED_BYTES) {
    throw new BoundsExceededError(`LZMA block uncompressed size ${uncompressedSize} exceeds limit.`);
  }

  const streamWithHeader = new Uint8Array(src.length + 8);
  streamWithHeader.set(src.subarray(0, 5), 0);
  const view = new DataView(streamWithHeader.buffer);
  view.setBigUint64(5, BigInt(uncompressedSize), true);
  streamWithHeader.set(src.subarray(5), 13);

  let out;
  try {
    out = decompressLzmaBytes(streamWithHeader);
  } catch (err) {
    throw new DecompressionError(`LZMA decompression failed: ${err.message || err}`);
  }

  if (out.length !== uncompressedSize) {
    throw new DecompressionError(
      `LZMA decompressed size mismatch: expected ${uncompressedSize} bytes, got ${out.length}.`
    );
  }
  return out;
}

/**
 * Decompresses a standard .lzma stream (5-byte props + 8-byte LE size + compressed payload),
 * used by legacy UnityWeb bundles.
 * @param {Uint8Array} src
 * @returns {Uint8Array}
 */
export function decompressStandardLzma(src) {
  if (!(src instanceof Uint8Array) || src.length < 14) {
    throw new DecompressionError("Invalid LZMA stream: header truncated.");
  }
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const declaredSize = view.getBigInt64(5, true);
  if (declaredSize > BigInt(PARSER_LIMITS.MAX_TOTAL_DECOMPRESSED_BYTES)) {
    throw new BoundsExceededError(`LZMA declared size ${declaredSize} exceeds safety limit.`);
  }
  try {
    return decompressLzmaBytes(src);
  } catch (err) {
    throw new DecompressionError(`Standard LZMA decompression failed: ${err.message || err}`);
  }
}

/**
 * Dispatches decompression for a UnityFS block or blocks-info buffer.
 * @param {Uint8Array} src
 * @param {number} uncompressedSize
 * @param {number} compressionType
 * @returns {Uint8Array}
 */
export function decompressBlock(src, uncompressedSize, compressionType) {
  switch (compressionType) {
    case 0: // None
      if (src.length !== uncompressedSize) {
        throw new DecompressionError(
          `Uncompressed block size mismatch: expected ${uncompressedSize} bytes, got ${src.length}.`
        );
      }
      return src;
    case 1: // LZMA
      return decompressUnityFsLzmaBlock(src, uncompressedSize);
    case 2: // LZ4
    case 3: // LZ4HC
      return decompressLz4Block(src, uncompressedSize);
    case 4:
      throw new UnsupportedFormatError("LZHAM compression (type 4) is not supported.");
    default:
      throw new UnsupportedFormatError(`Unsupported compression type: ${compressionType}.`);
  }
}
