/**
 * Unity Material (ClassID 21) parser.
 */

export function parseMaterial(objEntry, serializedFile, textureLookup, objectNameLookup) {
  const rawObj = serializedFile.deserializeObject(objEntry);
  if (!rawObj) {
    return {
      name: `Material_${objEntry.pathId}`,
      extracted: false,
      reason: "Material parsing requires TypeTree metadata (not present in this SerializedFile).",
      previewData: { kind: "metadata" },
      metadata: {}
    };
  }

  const name = rawObj.m_Name || `Material_${objEntry.pathId}`;
  const shaderPPtr = rawObj.m_Shader || null;
  const keywords = Array.isArray(rawObj.m_ValidKeywords)
    ? rawObj.m_ValidKeywords
    : (typeof rawObj.m_ShaderKeywords === "string" ? rawObj.m_ShaderKeywords.split(/\s+/).filter(Boolean) : []);
  const renderQueue = Number(rawObj.m_CustomRenderQueue ?? -1);
  const props = rawObj.m_SavedProperties || {};

  const dependencies = [];
  let shaderName = null;
  if (shaderPPtr && shaderPPtr.m_PathID && String(shaderPPtr.m_PathID) !== "0") {
    const sKey = `${Number(shaderPPtr.m_FileID || 0)}:${String(shaderPPtr.m_PathID)}`;
    shaderName = objectNameLookup.get(sKey) || null;
    dependencies.push({
      slot: "Shader",
      fileId: Number(shaderPPtr.m_FileID || 0),
      pathId: String(shaderPPtr.m_PathID),
      resolvedName: shaderName
    });
  }

  const textures = [];
  const resolvedTextures = {};
  for (const entry of props.m_TexEnvs || []) {
    const slot = entry.first;
    const val = entry.second || {};
    const texPPtr = val.m_Texture || null;
    const texKey = texPPtr && String(texPPtr.m_PathID) !== "0"
      ? `${Number(texPPtr.m_FileID || 0)}:${String(texPPtr.m_PathID)}`
      : null;
    const texAsset = texKey ? textureLookup.get(texKey) : null;
    if (texPPtr && String(texPPtr.m_PathID) !== "0") {
      dependencies.push({
        slot,
        fileId: Number(texPPtr.m_FileID || 0),
        pathId: String(texPPtr.m_PathID),
        resolvedName: texAsset?.name || objectNameLookup.get(texKey) || null
      });
    }
    if (texAsset?.previewData?.rgba) {
      resolvedTextures[slot] = {
        width: texAsset.previewData.width,
        height: texAsset.previewData.height,
        rgba: texAsset.previewData.rgba
      };
    }
    textures.push({
      slot,
      pathId: texPPtr ? String(texPPtr.m_PathID) : "0",
      fileId: texPPtr ? Number(texPPtr.m_FileID || 0) : 0,
      scale: val.m_Scale || { x: 1, y: 1 },
      offset: val.m_Offset || { x: 0, y: 0 },
      resolvedTextureName: texAsset?.name || null
    });
  }

  const colors = (props.m_Colors || []).map((c) => ({
    name: c.first,
    value: c.second || { r: 1, g: 1, b: 1, a: 1 }
  }));

  const floats = (props.m_Floats || []).map((f) => ({
    name: f.first,
    value: Number(f.second ?? 0)
  }));

  const ints = (props.m_Ints || []).map((n) => ({
    name: n.first,
    value: Number(n.second ?? 0)
  }));

  const summary = {
    name,
    shader: shaderName || (shaderPPtr ? `PathID ${shaderPPtr.m_PathID}` : "None"),
    renderQueue,
    keywords,
    textures,
    colors,
    floats,
    ints
  };

  return {
    name,
    extracted: true,
    extension: "mat.json",
    mimeType: "application/json; charset=utf-8",
    exportBytes: new TextEncoder().encode(JSON.stringify(summary, null, 2)),
    dependencies,
    previewData: {
      kind: "material",
      shaderName: summary.shader,
      resolvedTextures,
      textures,
      colors,
      floats,
      keywords
    },
    metadata: {
      shader: summary.shader,
      renderQueue,
      textureSlots: textures.length,
      colorProperties: colors.length,
      floatProperties: floats.length,
      keywordsCount: keywords.length
    }
  };
}
