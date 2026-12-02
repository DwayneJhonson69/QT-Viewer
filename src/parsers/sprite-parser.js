/**
 * Unity Sprite (ClassID 213) parser and cropped PNG extractor.
 */

import { encodeRgbaToPng } from "../utils/png-encoder.js";

export function parseSprite(objEntry, serializedFile, textureLookup) {
  const rawObj = serializedFile.deserializeObject(objEntry);
  if (!rawObj) {
    return {
      name: `Sprite_${objEntry.pathId}`,
      extracted: false,
      reason: "Sprite parsing requires TypeTree metadata (not present in this SerializedFile).",
      previewData: { kind: "metadata" },
      metadata: {}
    };
  }

  const name = rawObj.m_Name || `Sprite_${objEntry.pathId}`;
  const rect = rawObj.m_Rect || { x: 0, y: 0, width: 0, height: 0 };
  const texPPtr = rawObj.m_RD?.texture || rawObj.m_RD?.m_Texture || null;
  const texRect = rawObj.m_RD?.textureRect || rect;
  const pixelsToUnits = Number(rawObj.m_PixelsToUnits || 100);
  const pivot = rawObj.m_Pivot || { x: 0.5, y: 0.5 };

  const dependencies = [];
  if (texPPtr && texPPtr.m_PathID && String(texPPtr.m_PathID) !== "0") {
    dependencies.push({
      slot: "Texture2D",
      fileId: Number(texPPtr.m_FileID || 0),
      pathId: String(texPPtr.m_PathID)
    });
  }

  const metadata = {
    rect: {
      x: Math.round(rect.x || 0),
      y: Math.round(rect.y || 0),
      width: Math.round(rect.width || 0),
      height: Math.round(rect.height || 0)
    },
    textureRect: {
      x: Math.round(texRect.x || 0),
      y: Math.round(texRect.y || 0),
      width: Math.round(texRect.width || 0),
      height: Math.round(texRect.height || 0)
    },
    pixelsToUnits,
    pivot
  };

  const texKey = texPPtr ? `${Number(texPPtr.m_FileID || 0)}:${String(texPPtr.m_PathID)}` : null;
  const texAsset = texKey ? textureLookup.get(texKey) : null;

  if (texAsset?.previewData?.rgba && metadata.textureRect.width > 0 && metadata.textureRect.height > 0) {
    const srcW = texAsset.previewData.width;
    const srcH = texAsset.previewData.height;
    const cropW = Math.min(metadata.textureRect.width, srcW);
    const cropH = Math.min(metadata.textureRect.height, srcH);
    const cropX = Math.max(0, Math.min(srcW - cropW, metadata.textureRect.x));
    const cropTopY = Math.max(0, Math.min(srcH - cropH, srcH - metadata.textureRect.y - cropH));

    const cropped = new Uint8ClampedArray(cropW * cropH * 4);
    for (let row = 0; row < cropH; row++) {
      const srcOff = ((cropTopY + row) * srcW + cropX) * 4;
      const dstOff = row * cropW * 4;
      cropped.set(texAsset.previewData.rgba.subarray(srcOff, srcOff + cropW * 4), dstOff);
    }

    const pngBytes = encodeRgbaToPng(cropped, cropW, cropH);
    return {
      name,
      extracted: true,
      extension: "png",
      mimeType: "image/png",
      exportBytes: pngBytes,
      dependencies,
      previewData: {
        kind: "texture",
        width: cropW,
        height: cropH,
        formatName: `Sprite (${texAsset.previewData.formatName})`,
        mipCount: 1,
        hasAlpha: true,
        rgba: cropped,
        pngBytes
      },
      metadata: { ...metadata, sourceTexture: texAsset.name }
    };
  }

  return {
    name,
    extracted: false,
    reason: texAsset
      ? "Parent Texture2D could not be decoded for sprite cropping."
      : "Parent Texture2D reference is external or unavailable.",
    dependencies,
    previewData: { kind: "metadata" },
    metadata
  };
}
