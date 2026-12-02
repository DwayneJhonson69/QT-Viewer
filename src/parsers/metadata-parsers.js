/**
 * Metadata and reference parsers for AnimationClip, GameObject, Transform, Shader,
 * MonoBehaviour, and general TypeTree-backed Unity objects.
 */

import { BinaryReader } from "../core/binary-reader.js";

export function parseMetadataAsset(objEntry, serializedFile) {
  const rawObj = serializedFile.deserializeObject(objEntry);
  const className = objEntry.className;
  const fallbackName = `${className}_${objEntry.pathId}`;

  if (!rawObj) {
    // Try reading m_Name for NamedObject subclasses when TypeTree is absent
    let guessedName = fallbackName;
    if (objEntry.classId !== 1 && objEntry.classId !== 4 && objEntry.classId !== 224) {
      try {
        const reader = new BinaryReader(serializedFile.getObjectBytes(objEntry), serializedFile.endian);
        const maybeName = reader.readAlignedString(256);
        if (maybeName && /^[\x20-\x7E]+$/.test(maybeName)) {
          guessedName = maybeName;
        }
      } catch (_) {}
    }

    return {
      name: guessedName,
      category: className,
      extracted: false,
      reason: `Metadata-only: TypeTree is not embedded for ${className} in this SerializedFile.`,
      metadata: {
        classId: objEntry.classId,
        byteSize: objEntry.byteSize
      }
    };
  }

  const name = rawObj.m_Name || fallbackName;
  const dependencies = collectPPtrs(rawObj);
  const summary = buildClassSummary(objEntry.classId, rawObj);

  return {
    name,
    category: className,
    extracted: false, // Metadata-only; clearly distinguished from binary/visual extracted assets
    reason: `${className} properties and references inspected as metadata (no standalone media extraction).`,
    dependencies,
    previewData: {
      kind: "metadata",
      className,
      summary,
      properties: sanitizeForJson(rawObj, 0)
    },
    metadata: {
      ...summary,
      referenceCount: dependencies.length
    }
  };
}

function buildClassSummary(classId, obj) {
  switch (classId) {
    case 1: // GameObject
      return {
        layer: obj.m_Layer ?? 0,
        tag: obj.m_Tag ?? 0,
        isActive: Boolean(obj.m_IsActive),
        componentCount: Array.isArray(obj.m_Component) ? obj.m_Component.length : 0
      };
    case 4: // Transform
    case 224: // RectTransform
      return {
        localPosition: obj.m_LocalPosition || null,
        localRotation: obj.m_LocalRotation || null,
        localScale: obj.m_LocalScale || null,
        childCount: Array.isArray(obj.m_Children) ? obj.m_Children.length : 0
      };
    case 74: { // AnimationClip
      const muscleClip = obj.m_MuscleClip || {};
      return {
        legacy: Boolean(obj.m_Legacy),
        sampleRate: obj.m_SampleRate ?? null,
        wrapMode: obj.m_WrapMode ?? null,
        stopTime: muscleClip.m_StopTime ?? null,
        floatCurves: Array.isArray(obj.m_FloatCurves) ? obj.m_FloatCurves.length : 0,
        pPtrCurves: Array.isArray(obj.m_PPtrCurves) ? obj.m_PPtrCurves.length : 0,
        events: Array.isArray(obj.m_Events) ? obj.m_Events.length : 0
      };
    }
    case 48: { // Shader
      const pf = obj.m_ParsedForm || {};
      return {
        shaderName: pf.m_Name || obj.m_Name || "Unknown",
        subShaderCount: Array.isArray(pf.m_SubShaders) ? pf.m_SubShaders.length : 0,
        platformCount: Array.isArray(obj.platforms) ? obj.platforms.length : 0
      };
    }
    case 142: // AssetBundle
      return {
        assetBundleName: obj.m_AssetBundleName || obj.m_Name || "",
        containerEntries: Array.isArray(obj.m_Container) ? obj.m_Container.length : 0,
        preloadCount: Array.isArray(obj.m_PreloadTable) ? obj.m_PreloadTable.length : 0
      };
    default:
      return {
        fieldCount: Object.keys(obj).length
      };
  }
}

function collectPPtrs(value, slot = "", acc = [], depth = 0) {
  if (!value || depth > 5 || acc.length > 256) return acc;
  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, 64); i++) {
      collectPPtrs(value[i], `${slot}[${i}]`, acc, depth + 1);
    }
    return acc;
  }
  if (typeof value === "object" && !(value instanceof Uint8Array)) {
    if ("m_FileID" in value && "m_PathID" in value) {
      const pid = String(value.m_PathID);
      if (pid !== "0") {
        acc.push({ slot: slot || "ref", fileID: Number(value.m_FileID), pathID: pid });
      }
      return acc;
    }
    for (const [k, v] of Object.entries(value)) {
      collectPPtrs(v, slot ? `${slot}.${k}` : k, acc, depth + 1);
    }
  }
  return acc;
}

function sanitizeForJson(val, depth) {
  if (val === null || val === undefined) return val;
  if (typeof val === "bigint") return val.toString();
  if (val instanceof Uint8Array || val instanceof Int8Array) {
    return `<Binary ${val.byteLength} bytes>`;
  }
  if (typeof val !== "object") return val;
  if (depth >= 4) return "<Nested Object>";
  if (Array.isArray(val)) {
    const limit = Math.min(val.length, 32);
    const out = [];
    for (let i = 0; i < limit; i++) out.push(sanitizeForJson(val[i], depth + 1));
    if (val.length > limit) out.push(`... (${val.length - limit} more items)`);
    return out;
  }
  const out = {};
  const entries = Object.entries(val);
  for (let i = 0; i < Math.min(entries.length, 48); i++) {
    out[entries[i][0]] = sanitizeForJson(entries[i][1], depth + 1);
  }
  if (entries.length > 48) {
    out._truncated = `${entries.length - 48} additional fields omitted`;
  }
  return out;
}
