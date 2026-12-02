/**
 * Coordinates Bundle parsing, SerializedFile parsing, and Asset extraction.
 */

import { parseAssetBundle } from "./bundle-parser.js";
import { looksLikeSerializedFile, parseSerializedFile } from "./serialized-file-parser.js";
import { parseTexture2D } from "../parsers/texture-parser.js";
import { parseSprite } from "../parsers/sprite-parser.js";
import { parseMesh } from "../parsers/mesh-parser.js";
import { parseMaterial } from "../parsers/material-parser.js";
import { parseAudioClip } from "../parsers/audio-parser.js";
import { parseTextAsset } from "../parsers/text-parser.js";
import { parseMetadataAsset } from "../parsers/metadata-parsers.js";
import { assertNotCancelled } from "../utils/errors.js";

const CATEGORY_MAP = {
  Texture2D: "Textures",
  Sprite: "Sprites",
  Mesh: "Meshes",
  Material: "Materials",
  AudioClip: "Audio",
  TextAsset: "Text",
  AnimationClip: "Animations",
  Shader: "Shaders",
  GameObject: "Scene / Hierarchy",
  Transform: "Scene / Hierarchy",
  RectTransform: "Scene / Hierarchy",
  MonoBehaviour: "Scripts / Data",
  MonoScript: "Scripts / Data",
  AssetBundle: "Bundle Metadata"
};

export function getAssetCategory(className) {
  return CATEGORY_MAP[className] || "Other";
}

/**
 * Full end-to-end entry point: takes raw AssetBundle bytes (ArrayBuffer or Uint8Array),
 * identifies/decompresses the bundle, parses SerializedFiles, and extracts all assets.
 */
export function extractBundleAssets(source, options = {}) {
  const { fileName = "bundle.unity3d", signal = null, onProgress = () => {} } = options;
  assertNotCancelled(signal);

  const bundleResult = (source instanceof ArrayBuffer || source instanceof Uint8Array)
    ? parseAssetBundle(source, { fileName, signal, onProgress })
    : source;

  return extractFromParsedBundle(bundleResult, { signal, onProgress });
}

export function extractFromParsedBundle(bundleResult, options = {}) {
  const { signal = null, onProgress = () => {} } = options;
  assertNotCancelled(signal);

  // Build resource map (.resS, .resource, etc.) for external streaming payloads
  const resourceMap = new Map();
  for (const entry of bundleResult.files) {
    const lower = entry.path.toLowerCase();
    const base = entry.path.split(/[\\/]/).pop().toLowerCase();
    resourceMap.set(lower, entry.data);
    resourceMap.set(base, entry.data);
  }

  onProgress("parsing_serialized", 60, "Parsing serialized files...");
  const serializedFiles = [];
  const parseErrors = [];

  for (const entry of bundleResult.files) {
    assertNotCancelled(signal);
    if (looksLikeSerializedFile(entry.data, entry.isSerializedFile)) {
      try {
        const sf = parseSerializedFile(entry.data, { name: entry.path, signal });
        serializedFiles.push(sf);
      } catch (err) {
        if (err.code === "CANCELLED") throw err;
        parseErrors.push({ file: entry.path, message: err.message, code: err.code });
      }
    }
  }

  onProgress("extracting", 75, `Extracting assets from ${serializedFiles.length} serialized file(s)...`);

  const assets = [];
  let assetSeq = 0;

  for (let sfIdx = 0; sfIdx < serializedFiles.length; sfIdx++) {
    const sf = serializedFiles[sfIdx];
    const textureLookup = new Map(); // "0:<pathId>" -> asset
    const objectNameLookup = new Map(); // "0:<pathId>" -> name

    // First pass: decode Texture2D so Sprite and Material can reference decoded pixels
    const nonTextureObjects = [];
    for (const obj of sf.objects) {
      assertNotCancelled(signal);
      if (obj.classId === 28) { // Texture2D
        const parsed = parseTexture2D(obj, sf, resourceMap);
        const asset = buildAssetRecord(++assetSeq, sf, obj, parsed);
        assets.push(asset);
        textureLookup.set(`0:${obj.pathId}`, asset);
        objectNameLookup.set(`0:${obj.pathId}`, asset.name);
      } else {
        nonTextureObjects.push(obj);
      }
    }

    // Second pass: extract remaining assets
    for (const obj of nonTextureObjects) {
      assertNotCancelled(signal);
      let parsed;
      switch (obj.classId) {
        case 213: // Sprite
          parsed = parseSprite(obj, sf, textureLookup);
          break;
        case 43: // Mesh
          parsed = parseMesh(obj, sf, resourceMap);
          break;
        case 21: // Material
          parsed = parseMaterial(obj, sf, textureLookup, objectNameLookup);
          break;
        case 83: // AudioClip
          parsed = parseAudioClip(obj, sf, resourceMap);
          break;
        case 49: // TextAsset
          parsed = parseTextAsset(obj, sf);
          break;
        default:
          parsed = parseMetadataAsset(obj, sf, objectNameLookup);
          break;
      }
      const asset = buildAssetRecord(++assetSeq, sf, obj, parsed);
      assets.push(asset);
      objectNameLookup.set(`0:${obj.pathId}`, asset.name);
    }
  }

  onProgress("ready", 100, `Ready (${assets.length} objects in ${serializedFiles.length} serialized file(s)).`);

  return {
    bundle: {
      fileName: bundleResult.fileName,
      fileSize: bundleResult.fileSize,
      signature: bundleResult.signature,
      formatVersion: bundleResult.formatVersion,
      unityVersion: bundleResult.unityVersion,
      engineVersion: bundleResult.engineVersion,
      headerCompression: bundleResult.headerCompression,
      blockCompressions: bundleResult.blockCompressions,
      blockCount: bundleResult.blockCount,
      blocks: bundleResult.blocks,
      totalUncompressedSize: bundleResult.totalUncompressedSize,
      serializedFileCount: serializedFiles.length,
      directoryFiles: bundleResult.files.map((f) => ({
        path: f.path,
        size: f.size,
        offset: f.offset,
        isSerializedFile: f.isSerializedFile
      }))
    },
    serializedFiles: serializedFiles.map((sf) => ({
      name: sf.name,
      version: sf.version,
      unityVersion: sf.unityVersion,
      targetPlatformName: sf.targetPlatformName,
      endian: sf.endian,
      enableTypeTree: sf.enableTypeTree,
      objectCount: sf.objects.length,
      externals: sf.externals
    })),
    parseErrors,
    assets
  };
}

function buildAssetRecord(seq, sf, obj, parsed) {
  const name = parsed.name || `${obj.className}_${obj.pathId}`;
  return {
    id: `${sf.name}#${obj.pathId}#${seq}`,
    name,
    classId: obj.classId,
    className: obj.className,
    category: getAssetCategory(obj.className),
    pathId: obj.pathId,
    serializedFile: sf.name,
    byteOffset: obj.byteOffset,
    byteSize: obj.byteSize,
    extracted: Boolean(parsed.extracted),
    extension: parsed.extension || null,
    mimeType: parsed.mimeType || null,
    exportBytes: parsed.exportBytes || null,
    reason: parsed.reason || null,
    dependencies: parsed.dependencies || [],
    previewData: parsed.previewData || { kind: "metadata" },
    metadata: parsed.metadata || {}
  };
}
