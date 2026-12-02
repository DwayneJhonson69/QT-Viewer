/**
 * Pure-JS Unity Texture2D pixel format decoders.
 * Supported:
 * - Uncompressed: Alpha8, R8, R16, RG16, RGB565, ARGB4444, RGBA4444, RGB24, RGBA32, ARGB32, BGRA32,
 *   RHalf, RGHalf, RGBAHalf, RFloat, RGFloat, RGBAFloat
 * - Block-compressed: DXT1 (BC1), DXT5 (BC3), BC4, BC5, ETC_RGB4 (ETC1), ETC2_RGB, ETC2_RGBA1, ETC2_RGBA8
 */

export const SUPPORTED_TEXTURE_FORMATS = new Set([
  1, 2, 3, 4, 5, 7, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 26, 27, 34, 45, 46, 47, 62, 63
]);

/**
 * Decodes Unity Texture2D mip 0 image bytes into upright RGBA8888 (Uint8ClampedArray).
 * @param {Uint8Array} data
 * @param {number} width
 * @param {number} height
 * @param {number} format
 * @param {{ flipY?: boolean }} options
 * @returns {{ rgba: Uint8ClampedArray, hasAlpha: boolean } | null}
 */
export function decodeTextureToRgba(data, width, height, format, options = {}) {
  const { flipY = true } = options;
  if (!SUPPORTED_TEXTURE_FORMATS.has(format)) return null;
  if (width <= 0 || height <= 0 || !(data instanceof Uint8Array)) return null;

  const pixelCount = width * height;
  const rgba = new Uint8ClampedArray(pixelCount * 4);
  let hasAlpha = false;

  switch (format) {
    case 1: { // Alpha8
      if (data.length < pixelCount) return null;
      hasAlpha = true;
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        rgba[o] = 255;
        rgba[o + 1] = 255;
        rgba[o + 2] = 255;
        rgba[o + 3] = data[i];
      }
      break;
    }
    case 63: { // R8
      if (data.length < pixelCount) return null;
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        const v = data[i];
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
      break;
    }
    case 9: { // R16
      if (data.length < pixelCount * 2) return null;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        const v = view.getUint16(i * 2, true) >> 8;
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
      break;
    }
    case 62: { // RG16
      if (data.length < pixelCount * 2) return null;
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        rgba[o] = data[i * 2];
        rgba[o + 1] = data[i * 2 + 1];
        rgba[o + 2] = 0;
        rgba[o + 3] = 255;
      }
      break;
    }
    case 7: { // RGB565
      if (data.length < pixelCount * 2) return null;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < pixelCount; i++) {
        const c = view.getUint16(i * 2, true);
        const o = i * 4;
        const r = (c >> 11) & 0x1f;
        const g = (c >> 5) & 0x3f;
        const b = c & 0x1f;
        rgba[o] = (r << 3) | (r >> 2);
        rgba[o + 1] = (g << 2) | (g >> 4);
        rgba[o + 2] = (b << 3) | (b >> 2);
        rgba[o + 3] = 255;
      }
      break;
    }
    case 2: { // ARGB4444
      if (data.length < pixelCount * 2) return null;
      hasAlpha = true;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < pixelCount; i++) {
        const c = view.getUint16(i * 2, true);
        const o = i * 4;
        const a = (c >> 12) & 0xf;
        const r = (c >> 8) & 0xf;
        const g = (c >> 4) & 0xf;
        const b = c & 0xf;
        rgba[o] = (r << 4) | r;
        rgba[o + 1] = (g << 4) | g;
        rgba[o + 2] = (b << 4) | b;
        rgba[o + 3] = (a << 4) | a;
      }
      break;
    }
    case 13: { // RGBA4444
      if (data.length < pixelCount * 2) return null;
      hasAlpha = true;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < pixelCount; i++) {
        const c = view.getUint16(i * 2, true);
        const o = i * 4;
        const r = (c >> 12) & 0xf;
        const g = (c >> 8) & 0xf;
        const b = (c >> 4) & 0xf;
        const a = c & 0xf;
        rgba[o] = (r << 4) | r;
        rgba[o + 1] = (g << 4) | g;
        rgba[o + 2] = (b << 4) | b;
        rgba[o + 3] = (a << 4) | a;
      }
      break;
    }
    case 3: { // RGB24
      if (data.length < pixelCount * 3) return null;
      for (let i = 0; i < pixelCount; i++) {
        const s = i * 3;
        const o = i * 4;
        rgba[o] = data[s];
        rgba[o + 1] = data[s + 1];
        rgba[o + 2] = data[s + 2];
        rgba[o + 3] = 255;
      }
      break;
    }
    case 4: { // RGBA32
      if (data.length < pixelCount * 4) return null;
      rgba.set(data.subarray(0, pixelCount * 4));
      hasAlpha = checkHasAlpha(rgba);
      break;
    }
    case 5: { // ARGB32
      if (data.length < pixelCount * 4) return null;
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        rgba[o] = data[o + 1];
        rgba[o + 1] = data[o + 2];
        rgba[o + 2] = data[o + 3];
        rgba[o + 3] = data[o];
      }
      hasAlpha = checkHasAlpha(rgba);
      break;
    }
    case 14: { // BGRA32
      if (data.length < pixelCount * 4) return null;
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        rgba[o] = data[o + 2];
        rgba[o + 1] = data[o + 1];
        rgba[o + 2] = data[o];
        rgba[o + 3] = data[o + 3];
      }
      hasAlpha = checkHasAlpha(rgba);
      break;
    }
    case 15: // RHalf
    case 16: // RGHalf
    case 17: { // RGBAHalf
      const ch = format === 15 ? 1 : format === 16 ? 2 : 4;
      if (data.length < pixelCount * ch * 2) return null;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        const base = i * ch * 2;
        const r = clamp255(float16ToFloat32(view.getUint16(base, true)) * 255);
        const g = ch >= 2 ? clamp255(float16ToFloat32(view.getUint16(base + 2, true)) * 255) : r;
        const b = ch >= 4 ? clamp255(float16ToFloat32(view.getUint16(base + 4, true)) * 255) : (ch === 1 ? r : 0);
        const a = ch >= 4 ? clamp255(float16ToFloat32(view.getUint16(base + 6, true)) * 255) : 255;
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
      }
      hasAlpha = ch === 4 && checkHasAlpha(rgba);
      break;
    }
    case 18: // RFloat
    case 19: // RGFloat
    case 20: { // RGBAFloat
      const ch = format === 18 ? 1 : format === 19 ? 2 : 4;
      if (data.length < pixelCount * ch * 4) return null;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < pixelCount; i++) {
        const o = i * 4;
        const base = i * ch * 4;
        const r = clamp255(view.getFloat32(base, true) * 255);
        const g = ch >= 2 ? clamp255(view.getFloat32(base + 4, true) * 255) : r;
        const b = ch >= 4 ? clamp255(view.getFloat32(base + 8, true) * 255) : (ch === 1 ? r : 0);
        const a = ch >= 4 ? clamp255(view.getFloat32(base + 12, true) * 255) : 255;
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
      }
      hasAlpha = ch === 4 && checkHasAlpha(rgba);
      break;
    }
    case 10: // DXT1
      if (!decodeDxt1(data, width, height, rgba)) return null;
      hasAlpha = checkHasAlpha(rgba);
      break;
    case 12: // DXT5
      if (!decodeDxt5(data, width, height, rgba)) return null;
      hasAlpha = checkHasAlpha(rgba);
      break;
    case 26: // BC4
      if (!decodeBc4(data, width, height, rgba)) return null;
      break;
    case 27: // BC5
      if (!decodeBc5(data, width, height, rgba)) return null;
      break;
    case 34: // ETC_RGB4
      if (!decodeEtc1(data, width, height, rgba)) return null;
      break;
    case 45: // ETC2_RGB
      if (!decodeEtc2(data, width, height, rgba, "rgb")) return null;
      break;
    case 46: // ETC2_RGBA1
      if (!decodeEtc2(data, width, height, rgba, "rgba1")) return null;
      hasAlpha = checkHasAlpha(rgba);
      break;
    case 47: // ETC2_RGBA8
      if (!decodeEtc2(data, width, height, rgba, "rgba8")) return null;
      hasAlpha = checkHasAlpha(rgba);
      break;
    default:
      return null;
  }

  if (flipY && height > 1) {
    flipRgbaVertical(rgba, width, height);
  }

  return { rgba, hasAlpha };
}

function flipRgbaVertical(rgba, width, height) {
  const rowBytes = width * 4;
  const temp = new Uint8ClampedArray(rowBytes);
  const half = height >> 1;
  for (let y = 0; y < half; y++) {
    const topStart = y * rowBytes;
    const botStart = (height - 1 - y) * rowBytes;
    temp.set(rgba.subarray(topStart, topStart + rowBytes));
    rgba.copyWithin(topStart, botStart, botStart + rowBytes);
    rgba.set(temp, botStart);
  }
}

function checkHasAlpha(rgba) {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return true;
  }
  return false;
}

function clamp255(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

export function float16ToFloat32(h) {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) {
    return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  }
  if (e === 31) {
    return f ? NaN : (s ? -Infinity : Infinity);
  }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

function rgb565ToRgb8(c) {
  const r = (c >> 11) & 0x1f;
  const g = (c >> 5) & 0x3f;
  const b = c & 0x1f;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

function decodeDxtColorBlock(data, offset, allowPunchthroughAlpha) {
  const c0 = data[offset] | (data[offset + 1] << 8);
  const c1 = data[offset + 2] | (data[offset + 3] << 8);
  const [r0, g0, b0] = rgb565ToRgb8(c0);
  const [r1, g1, b1] = rgb565ToRgb8(c1);

  const palette = [
    [r0, g0, b0, 255],
    [r1, g1, b1, 255],
    [0, 0, 0, 255],
    [0, 0, 0, 255]
  ];

  if (!allowPunchthroughAlpha || c0 > c1) {
    palette[2] = [((2 * r0 + r1) / 3) | 0, ((2 * g0 + g1) / 3) | 0, ((2 * b0 + b1) / 3) | 0, 255];
    palette[3] = [((r0 + 2 * r1) / 3) | 0, ((g0 + 2 * g1) / 3) | 0, ((b0 + 2 * b1) / 3) | 0, 255];
  } else {
    palette[2] = [(r0 + r1) >> 1, (g0 + g1) >> 1, (b0 + b1) >> 1, 255];
    palette[3] = [0, 0, 0, 0];
  }
  return palette;
}

function decodeDxt1(data, width, height, rgba) {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * 8) return false;

  let ptr = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const palette = decodeDxtColorBlock(data, ptr, true);
      const indices = data[ptr + 4] | (data[ptr + 5] << 8) | (data[ptr + 6] << 16) | (data[ptr + 7] << 24);
      ptr += 8;

      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const idx = (indices >>> ((py * 4 + px) * 2)) & 0x3;
          const o = (y * width + x) * 4;
          const c = palette[idx];
          rgba[o] = c[0];
          rgba[o + 1] = c[1];
          rgba[o + 2] = c[2];
          rgba[o + 3] = c[3];
        }
      }
    }
  }
  return true;
}

function decodeBcAlphaBlock(data, offset, out16) {
  const a0 = data[offset];
  const a1 = data[offset + 1];
  const table = [a0, a1, 0, 0, 0, 0, 0, 0];
  if (a0 > a1) {
    for (let i = 1; i <= 6; i++) {
      table[i + 1] = Math.round(((7 - i) * a0 + i * a1) / 7);
    }
  } else {
    for (let i = 1; i <= 4; i++) {
      table[i + 1] = Math.round(((5 - i) * a0 + i * a1) / 5);
    }
    table[6] = 0;
    table[7] = 255;
  }

  let bits = 0n;
  for (let i = 0; i < 6; i++) {
    bits |= BigInt(data[offset + 2 + i]) << BigInt(i * 8);
  }
  for (let i = 0; i < 16; i++) {
    out16[i] = table[Number((bits >> BigInt(i * 3)) & 0x7n)];
  }
}

function decodeDxt5(data, width, height, rgba) {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * 16) return false;

  const alpha16 = new Uint8Array(16);
  let ptr = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      decodeBcAlphaBlock(data, ptr, alpha16);
      const palette = decodeDxtColorBlock(data, ptr + 8, false);
      const indices = data[ptr + 12] | (data[ptr + 13] << 8) | (data[ptr + 14] << 16) | (data[ptr + 15] << 24);
      ptr += 16;

      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const pIdx = py * 4 + px;
          const idx = (indices >>> (pIdx * 2)) & 0x3;
          const o = (y * width + x) * 4;
          const c = palette[idx];
          rgba[o] = c[0];
          rgba[o + 1] = c[1];
          rgba[o + 2] = c[2];
          rgba[o + 3] = alpha16[pIdx];
        }
      }
    }
  }
  return true;
}

function decodeBc4(data, width, height, rgba) {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * 8) return false;

  const red16 = new Uint8Array(16);
  let ptr = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      decodeBcAlphaBlock(data, ptr, red16);
      ptr += 8;
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const v = red16[py * 4 + px];
          const o = (y * width + x) * 4;
          rgba[o] = v;
          rgba[o + 1] = v;
          rgba[o + 2] = v;
          rgba[o + 3] = 255;
        }
      }
    }
  }
  return true;
}

function decodeBc5(data, width, height, rgba) {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * 16) return false;

  const r16 = new Uint8Array(16);
  const g16 = new Uint8Array(16);
  let ptr = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      decodeBcAlphaBlock(data, ptr, r16);
      decodeBcAlphaBlock(data, ptr + 8, g16);
      ptr += 16;
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const i = py * 4 + px;
          const o = (y * width + x) * 4;
          rgba[o] = r16[i];
          rgba[o + 1] = g16[i];
          rgba[o + 2] = 0;
          rgba[o + 3] = 255;
        }
      }
    }
  }
  return true;
}

// --- ETC1 / ETC2 Decoders ---
const ETC1_MODIFIER_TABLE = [
  [2, 8, -2, -8],
  [5, 17, -5, -17],
  [9, 29, -9, -29],
  [13, 42, -13, -42],
  [18, 60, -18, -60],
  [24, 80, -24, -80],
  [33, 106, -33, -106],
  [47, 183, -47, -183]
];

const ETC2_DISTANCE_TABLE = [3, 6, 11, 16, 23, 32, 41, 64];

function clampByte(n) {
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function extend4to8(v) {
  return (v << 4) | v;
}

function extend5to8(v) {
  return (v << 3) | (v >> 2);
}

function extend6to8(v) {
  return (v << 2) | (v >> 4);
}

function extend7to8(v) {
  return (v << 1) | (v >> 6);
}

function signExtend3(v) {
  return (v & 4) ? v - 8 : v;
}

function decodeEtc1Block(data, offset, outBlockRgba, punchthrough = false) {
  const hi = (data[offset] << 24) | (data[offset + 1] << 16) | (data[offset + 2] << 8) | data[offset + 3];
  const lo = (data[offset + 4] << 24) | (data[offset + 5] << 16) | (data[offset + 6] << 8) | data[offset + 7];

  const diffBit = (hi >>> 1) & 1;
  const flipBit = hi & 1;
  const table0 = ETC1_MODIFIER_TABLE[(hi >>> 5) & 7];
  const table1 = ETC1_MODIFIER_TABLE[(hi >>> 2) & 7];

  let r0, g0, b0, r1, g1, b1;
  if (diffBit) {
    const rBase = (hi >>> 27) & 0x1f;
    const gBase = (hi >>> 19) & 0x1f;
    const bBase = (hi >>> 11) & 0x1f;
    const dr = signExtend3((hi >>> 24) & 7);
    const dg = signExtend3((hi >>> 16) & 7);
    const db = signExtend3((hi >>> 8) & 7);
    r0 = extend5to8(rBase);
    g0 = extend5to8(gBase);
    b0 = extend5to8(bBase);
    r1 = extend5to8((rBase + dr) & 0x1f);
    g1 = extend5to8((gBase + dg) & 0x1f);
    b1 = extend5to8((bBase + db) & 0x1f);
  } else {
    r0 = extend4to8((hi >>> 28) & 0xf);
    r1 = extend4to8((hi >>> 24) & 0xf);
    g0 = extend4to8((hi >>> 20) & 0xf);
    g1 = extend4to8((hi >>> 16) & 0xf);
    b0 = extend4to8((hi >>> 12) & 0xf);
    b1 = extend4to8((hi >>> 8) & 0xf);
  }

  for (let px = 0; px < 4; px++) {
    for (let py = 0; py < 4; py++) {
      const bitIdx = px * 4 + py;
      const lsb = (lo >>> bitIdx) & 1;
      const msb = (lo >>> (bitIdx + 16)) & 1;
      const modIdx = (msb << 1) | lsb;
      const sub = flipBit ? (py >= 2 ? 1 : 0) : (px >= 2 ? 1 : 0);
      const mod = sub === 0 ? table0[modIdx] : table1[modIdx];
      const br = sub === 0 ? r0 : r1;
      const bg = sub === 0 ? g0 : g1;
      const bb = sub === 0 ? b0 : b1;
      const o = (py * 4 + px) * 4;

      if (punchthrough && !diffBit && modIdx === 2) {
        outBlockRgba[o] = 0;
        outBlockRgba[o + 1] = 0;
        outBlockRgba[o + 2] = 0;
        outBlockRgba[o + 3] = 0;
      } else {
        const m = (punchthrough && !diffBit && modIdx === 3) ? table0[3] : mod;
        outBlockRgba[o] = clampByte(br + m);
        outBlockRgba[o + 1] = clampByte(bg + m);
        outBlockRgba[o + 2] = clampByte(bb + m);
        outBlockRgba[o + 3] = 255;
      }
    }
  }
}

function decodeEtc2ColorBlock(data, offset, outBlockRgba, punchthrough = false) {
  const hi = (data[offset] << 24) | (data[offset + 1] << 16) | (data[offset + 2] << 8) | data[offset + 3];
  const lo = (data[offset + 4] << 24) | (data[offset + 5] << 16) | (data[offset + 6] << 8) | data[offset + 7];
  const diffBit = (hi >>> 1) & 1;

  if (!diffBit && !punchthrough) {
    decodeEtc1Block(data, offset, outBlockRgba, false);
    return;
  }

  const rBase = (hi >>> 27) & 0x1f;
  const gBase = (hi >>> 19) & 0x1f;
  const bBase = (hi >>> 11) & 0x1f;
  const dr = signExtend3((hi >>> 24) & 7);
  const dg = signExtend3((hi >>> 16) & 7);
  const db = signExtend3((hi >>> 8) & 7);

  const rSum = rBase + dr;
  const gSum = gBase + dg;
  const bSum = bBase + db;

  if (rSum < 0 || rSum > 31) {
    // T mode
    const r1 = (((hi >>> 27) & 3) << 2) | ((hi >>> 24) & 3);
    const g1 = (hi >>> 20) & 0xf;
    const b1 = (hi >>> 16) & 0xf;
    const r2 = (hi >>> 12) & 0xf;
    const g2 = (hi >>> 8) & 0xf;
    const b2 = (hi >>> 4) & 0xf;
    const dist = ETC2_DISTANCE_TABLE[(((hi >>> 2) & 3) << 1) | (hi & 1)];
    const c0 = [extend4to8(r1), extend4to8(g1), extend4to8(b1)];
    const c2 = [extend4to8(r2), extend4to8(g2), extend4to8(b2)];
    const paint = [
      [c0[0], c0[1], c0[2], 255],
      [clampByte(c2[0] + dist), clampByte(c2[1] + dist), clampByte(c2[2] + dist), 255],
      [c2[0], c2[1], c2[2], 255],
      [clampByte(c2[0] - dist), clampByte(c2[1] - dist), clampByte(c2[2] - dist), 255]
    ];
    if (punchthrough) paint[2][3] = 0;

    for (let px = 0; px < 4; px++) {
      for (let py = 0; py < 4; py++) {
        const bitIdx = px * 4 + py;
        const idx = (((lo >>> (bitIdx + 16)) & 1) << 1) | ((lo >>> bitIdx) & 1);
        const o = (py * 4 + px) * 4;
        outBlockRgba[o] = paint[idx][0];
        outBlockRgba[o + 1] = paint[idx][1];
        outBlockRgba[o + 2] = paint[idx][2];
        outBlockRgba[o + 3] = paint[idx][3];
      }
    }
    return;
  }

  if (gSum < 0 || gSum > 31) {
    // H mode
    const r1 = (hi >>> 27) & 0xf;
    const g1 = (((hi >>> 24) & 7) << 1) | ((hi >>> 20) & 1);
    const b1 = (((hi >>> 19) & 1) << 3) | ((hi >>> 15) & 7);
    const r2 = (hi >>> 11) & 0xf;
    const g2 = (hi >>> 7) & 0xf;
    const b2 = (hi >>> 3) & 0xf;
    const c0 = [extend4to8(r1), extend4to8(g1), extend4to8(b1)];
    const c1 = [extend4to8(r2), extend4to8(g2), extend4to8(b2)];
    const v0 = (c0[0] << 16) | (c0[1] << 8) | c0[2];
    const v1 = (c1[0] << 16) | (c1[1] << 8) | c1[2];
    const dist = ETC2_DISTANCE_TABLE[((hi & 4) | ((hi & 1) << 1) | (v0 >= v1 ? 1 : 0))];
    const paint = [
      [clampByte(c0[0] + dist), clampByte(c0[1] + dist), clampByte(c0[2] + dist), 255],
      [clampByte(c0[0] - dist), clampByte(c0[1] - dist), clampByte(c0[2] - dist), 255],
      [clampByte(c1[0] + dist), clampByte(c1[1] + dist), clampByte(c1[2] + dist), 255],
      [clampByte(c1[0] - dist), clampByte(c1[1] - dist), clampByte(c1[2] - dist), 255]
    ];
    if (punchthrough) paint[2][3] = 0;

    for (let px = 0; px < 4; px++) {
      for (let py = 0; py < 4; py++) {
        const bitIdx = px * 4 + py;
        const idx = (((lo >>> (bitIdx + 16)) & 1) << 1) | ((lo >>> bitIdx) & 1);
        const o = (py * 4 + px) * 4;
        outBlockRgba[o] = paint[idx][0];
        outBlockRgba[o + 1] = paint[idx][1];
        outBlockRgba[o + 2] = paint[idx][2];
        outBlockRgba[o + 3] = paint[idx][3];
      }
    }
    return;
  }

  if (bSum < 0 || bSum > 31) {
    // Planar mode
    const ro = extend6to8((hi >>> 25) & 0x3f);
    const go = extend7to8((((hi >>> 24) & 1) << 6) | ((hi >>> 17) & 0x3f));
    const bo = extend6to8((((hi >>> 16) & 1) << 5) | (((hi >>> 11) & 3) << 3) | ((hi >>> 7) & 7));
    const rh = extend6to8((((hi >>> 2) & 0x1f) << 1) | (hi & 1));
    const gh = extend7to8((lo >>> 25) & 0x7f);
    const bh = extend6to8((lo >>> 19) & 0x3f);
    const rv = extend6to8((lo >>> 13) & 0x3f);
    const gv = extend7to8((lo >>> 6) & 0x7f);
    const bv = extend6to8(lo & 0x3f);

    for (let py = 0; py < 4; py++) {
      for (let px = 0; px < 4; px++) {
        const o = (py * 4 + px) * 4;
        outBlockRgba[o] = clampByte((px * (rh - ro) + py * (rv - ro) + 4 * ro + 2) >> 2);
        outBlockRgba[o + 1] = clampByte((px * (gh - go) + py * (gv - go) + 4 * go + 2) >> 2);
        outBlockRgba[o + 2] = clampByte((px * (bh - bo) + py * (bv - bo) + 4 * bo + 2) >> 2);
        outBlockRgba[o + 3] = 255;
      }
    }
    return;
  }

  decodeEtc1Block(data, offset, outBlockRgba, punchthrough);
}

const EAC_MODIFIER_TABLE = [
  [-3, -6, -9, -15, 2, 5, 8, 14],
  [-3, -7, -10, -13, 2, 6, 9, 12],
  [-2, -5, -8, -13, 1, 4, 7, 12],
  [-2, -4, -6, -13, 1, 3, 5, 12],
  [-3, -6, -8, -12, 2, 5, 7, 11],
  [-3, -7, -9, -11, 2, 6, 8, 10],
  [-4, -7, -8, -11, 3, 6, 7, 10],
  [-3, -5, -8, -11, 2, 4, 7, 10],
  [-2, -6, -8, -10, 1, 5, 7, 9],
  [-2, -5, -8, -10, 1, 4, 7, 9],
  [-2, -4, -8, -10, 1, 3, 7, 9],
  [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9],
  [-1, -2, -3, -10, 0, 1, 2, 9],
  [-4, -6, -8, -9, 3, 5, 7, 8],
  [-3, -5, -7, -9, 2, 4, 6, 8]
];

function decodeEacAlphaBlock(data, offset, out16) {
  const base = data[offset];
  const mul = data[offset + 1] >> 4;
  const table = EAC_MODIFIER_TABLE[data[offset + 1] & 0xf];

  let bits = 0n;
  for (let i = 0; i < 6; i++) {
    bits = (bits << 8n) | BigInt(data[offset + 2 + i]);
  }

  for (let px = 0; px < 4; px++) {
    for (let py = 0; py < 4; py++) {
      const bitPos = 45 - (px * 4 + py) * 3;
      const idx = Number((bits >> BigInt(bitPos)) & 0x7n);
      const val = base + table[idx] * (mul === 0 ? 1 : mul);
      out16[py * 4 + px] = clampByte(val);
    }
  }
}

function decodeEtc1(data, width, height, rgba) {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  if (data.length < bw * bh * 8) return false;
  const block = new Uint8Array(64);
  let ptr = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      decodeEtc1Block(data, ptr, block, false);
      ptr += 8;
      blit4x4Block(block, null, bx, by, width, height, rgba);
    }
  }
  return true;
}

function decodeEtc2(data, width, height, rgba, mode) {
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  const blockBytes = mode === "rgba8" ? 16 : 8;
  if (data.length < bw * bh * blockBytes) return false;

  const block = new Uint8Array(64);
  const alpha16 = mode === "rgba8" ? new Uint8Array(16) : null;
  let ptr = 0;

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      if (mode === "rgba8") {
        decodeEacAlphaBlock(data, ptr, alpha16);
        decodeEtc2ColorBlock(data, ptr + 8, block, false);
      } else {
        decodeEtc2ColorBlock(data, ptr, block, mode === "rgba1");
      }
      ptr += blockBytes;
      blit4x4Block(block, alpha16, bx, by, width, height, rgba);
    }
  }
  return true;
}

function blit4x4Block(blockRgba, alpha16, bx, by, width, height, dstRgba) {
  for (let py = 0; py < 4; py++) {
    const y = by * 4 + py;
    if (y >= height) continue;
    for (let px = 0; px < 4; px++) {
      const x = bx * 4 + px;
      if (x >= width) continue;
      const si = py * 4 + px;
      const s = si * 4;
      const o = (y * width + x) * 4;
      dstRgba[o] = blockRgba[s];
      dstRgba[o + 1] = blockRgba[s + 1];
      dstRgba[o + 2] = blockRgba[s + 2];
      dstRgba[o + 3] = alpha16 ? alpha16[si] : blockRgba[s + 3];
    }
  }
}
