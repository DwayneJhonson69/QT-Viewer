/**
 * Unity Texture2D (ClassID 28) parser and PNG extractor.
 */

import { BinaryReader } from "../core/binary-reader.js";
import { encodeRgbaToPng } from "../utils/png-encoder.js";
import { getTextureFormatName } from "../utils/unity-classes.js";
import { decodeTextureToRgba, SUPPORTED_TEXTURE_FORMATS } from "./texture-decoders.js";

/**
 * Resolves external `.resS` / `.resource` stream slices inside a parsed bundle.
 */
export function resolveStreamingData(streamData, resourceMap) {
  if (!streamData || !resourceMap) return null;
  const rawPath = streamData.path || streamData.m_Source || "";
  const size = Number(streamData.size ?? streamData.m_Size ?? 0);
  const offset = Number(streamData.offset ?? streamData.m_Offset ?? 0);
  if (!rawPath || size <= 0) return null;

  const baseName = rawPath.split(/[\\/]/).pop().toLowerCase();
  const resBytes = resourceMap.get(rawPath.toLowerCase()) || resourceMap.get(baseName);
  if (!resBytes || offset < 0 || offset + size > resBytes.byteLength) {
    return null;
  }
  return resBytes.subarray(offset, offset + size);
}

export function parseTexture2D(objEntry, serializedFile, resourceMap) {
  let rawObj = serializedFile.deserializeObject(objEntry);
  if (!rawObj) {
    rawObj = parseTexture2DBinaryFallback(serializedFile.getObjectBytes(objEntry), serializedFile.endian, serializedFile.unityVersion);
  }

  if (!rawObj) {
    return {
      name: `Texture2D_${objEntry.pathId}`,
      category: "Texture2D",
      extracted: false,
      reason: "Unable to parse Texture2D structure (TypeTree unavailable for this Unity version).",
      metadata: {}
    };
  }

  const name = rawObj.m_Name || `Texture2D_${objEntry.pathId}`;
  const width = Number(rawObj.m_Width || 0);
  const height = Number(rawObj.m_Height || 0);
  const formatId = Number(rawObj.m_TextureFormat || 0);
  const formatName = getTextureFormatName(formatId);
  const mipCount = Number(rawObj.m_MipCount || 1);
  const completeImageSize = Number(rawObj.m_CompleteImageSize || 0);

  let imageData = rawObj["image data"];
  if (!(imageData instanceof Uint8Array) || imageData.length === 0) {
    imageData = resolveStreamingData(rawObj.m_StreamData, resourceMap);
  }

  const metadata = {
    width,
    height,
    textureFormatId: formatId,
    textureFormat: formatName,
    mipCount,
    completeImageSize,
    streamPath: rawObj.m_StreamData?.path || null
  };

  if (!(imageData instanceof Uint8Array) || imageData.length === 0) {
    return {
      name,
      category: "Texture2D",
      extracted: false,
      reason: metadata.streamPath
        ? `External texture stream "${metadata.streamPath}" was not found in the loaded bundle.`
        : "Texture2D contains no inline or streamed pixel data.",
      metadata
    };
  }

  if (!SUPPORTED_TEXTURE_FORMATS.has(formatId)) {
    return {
      name,
      category: "Texture2D",
      extracted: false,
      reason: `Texture format ${formatName} (ID ${formatId}) decoding is not supported in browser. Metadata is preserved.`,
      metadata
    };
  }

  const decoded = decodeTextureToRgba(imageData, width, height, formatId, { flipY: true });
  if (!decoded) {
    return {
      name,
      category: "Texture2D",
      extracted: false,
      reason: `Failed to decode ${formatName} (${width}x${height}) from ${imageData.length} bytes.`,
      metadata
    };
  }

  const pngBytes = encodeRgbaToPng(decoded.rgba, width, height);
  metadata.hasAlpha = decoded.hasAlpha;

  return {
    name,
    category: "Texture2D",
    extracted: true,
    extension: "png",
    mimeType: "image/png",
    exportBytes: pngBytes,
    previewData: {
      kind: "texture",
      width,
      height,
      formatName,
      mipCount,
      hasAlpha: decoded.hasAlpha,
      rgba: decoded.rgba,
      pngBytes
    },
    metadata
  };
}

function parseTexture2DBinaryFallback(bytes, endian, unityVersion) {
  try {
    const reader = new BinaryReader(bytes, endian);
    const m_Name = reader.readAlignedString();
    const major = parseInt((unityVersion || "").split(".")[0], 10) || 2020;

    if (major >= 2017) {
      reader.readInt32(); // m_ForcedFallbackFormat
      reader.readBool();  // m_DownscaleFallback
      if (major >= 2020) reader.readBool(); // m_IsAlphaChannelOptional
      reader.align(4);
    }

    const m_Width = reader.readInt32();
    const m_Height = reader.readInt32();
    const m_CompleteImageSize = reader.readInt32();
    if (major >= 2020) reader.readInt32(); // m_MipsStripped
    const m_TextureFormat = reader.readInt32();
    const m_MipCount = reader.readInt32();
    reader.readBool(); // m_IsReadable
    if (major >= 2020) reader.readBool(); // m_IsPreProcessed
    if (major >= 2019) reader.readBool(); // m_IgnoreMasterTextureLimit / m_StreamingMipmaps
    reader.align(4);
    if (major >= 2018) {
      reader.readInt32(); // m_StreamingMipmapsPriority
      reader.readInt32(); // m_ImageCount
      reader.readInt32(); // m_TextureDimension
    } else {
      reader.readInt32();
      reader.readInt32();
    }

    // GLTextureSettings (m_FilterMode, m_Aniso, m_MipBias, m_WrapU, m_WrapV, m_WrapW)
    reader.skip(major >= 2017 ? 24 : 16);
    reader.readInt32(); // m_LightmapFormat
    reader.readInt32(); // m_ColorSpace
    if (major >= 2020) {
      const platformBlobLen = reader.readInt32();
      if (platformBlobLen > 0 && platformBlobLen <= reader.remaining) {
        reader.skip(platformBlobLen);
        reader.align(4);
      }
    }

    const dataLen = reader.readInt32();
    let imageData = new Uint8Array(0);
    if (dataLen > 0 && dataLen <= reader.remaining) {
      imageData = reader.readBytes(dataLen, true);
      reader.align(4);
    }

    let m_StreamData = null;
    if (reader.remaining >= 12) {
      const offset = major >= 2020 ? reader.readUint64() : reader.readUint32();
      const size = reader.readUint32();
      const path = reader.remaining >= 4 ? reader.readAlignedString() : "";
      m_StreamData = { offset, size, path };
    }

    return {
      m_Name,
      m_Width,
      m_Height,
      m_CompleteImageSize,
      m_TextureFormat,
      m_MipCount,
      "image data": imageData,
      m_StreamData
    };
  } catch (_) {
    return null;
  }
}
