import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "../vendor/fflate.js";

import { parseAssetBundle } from "../src/core/bundle-parser.js";
import { looksLikeSerializedFile, parseSerializedFile } from "../src/core/serialized-file-parser.js";
import { extractBundleAssets } from "../src/core/asset-extractor.js";
import { decodeTextureToRgba } from "../src/parsers/texture-decoders.js";
import {
  buildExportZipBytes,
  getAssetExportFilename,
  sanitizeFilename
} from "../src/export/export-manager.js";
import { parseTextAsset } from "../src/parsers/text-parser.js";
import {
  detectSpineVersion,
  findSpineCompanions,
  recomputeScaledAtlasMeshes,
  rescaleAtlasTextForTextures
} from "../src/parsers/spine-utils.js";
import {
  BinaryWriter,
  buildSerializedFileFixture,
  buildUnityFSBundle
} from "./fixtures/unity-fixture-builder.js";

function makeTypeNodes(fields) {
  return [{ level: 0, type: "Base", name: "Base", metaFlag: 0 }, ...fields];
}

function buildTextAssetBytes(name, payloadBytes) {
  const w = new BinaryWriter("little");
  w.writeAlignedString(name);
  w.writeInt32(payloadBytes.length);
  w.writeBytes(payloadBytes);
  w.align(4);
  return w.toUint8Array();
}

function buildTexture2DBytes({ name, width, height, format, imageBytes, streamPath = "", streamOffset = 0, streamSize = 0 }) {
  const w = new BinaryWriter("little");
  w.writeAlignedString(name);
  w.writeInt32(width);
  w.writeInt32(height);
  w.writeInt32(imageBytes.length || streamSize);
  w.writeInt32(format);
  w.writeInt32(1); // m_MipCount
  w.writeInt32(imageBytes.length);
  w.writeBytes(imageBytes);
  w.align(4);
  w.writeUint64(streamOffset);
  w.writeUint32(streamSize);
  w.writeAlignedString(streamPath);
  return w.toUint8Array();
}

function buildSpriteBytes({ name, rect, texPathId }) {
  const w = new BinaryWriter("little");
  w.writeAlignedString(name);
  w.writeFloat32(rect.x);
  w.writeFloat32(rect.y);
  w.writeFloat32(rect.width);
  w.writeFloat32(rect.height);
  w.writeFloat32(100); // m_PixelsToUnits
  w.writeFloat32(0.5); // m_Pivot.x
  w.writeFloat32(0.5); // m_Pivot.y
  // m_RD
  w.writeInt32(0); // texture.m_FileID
  w.writeInt64(BigInt(texPathId)); // texture.m_PathID
  w.writeFloat32(rect.x);
  w.writeFloat32(rect.y);
  w.writeFloat32(rect.width);
  w.writeFloat32(rect.height);
  return w.toUint8Array();
}

function buildMeshBytes(name) {
  // Simple triangle in Unity LH coords: (0,0,0), (1,0,0), (0,1,0)
  const w = new BinaryWriter("little");
  w.writeAlignedString(name);
  // m_SubMeshes (1 entry)
  w.writeInt32(1);
  w.writeUint32(0); // firstByte
  w.writeUint32(3); // indexCount
  w.writeInt32(0);  // topology (Triangles)
  w.writeUint32(3); // vertexCount
  // m_IndexFormat = 0 (UInt16)
  w.writeInt32(0);
  // m_IndexBuffer (3 * uint16 = 6 bytes)
  w.writeInt32(6);
  w.writeUint16(0); w.writeUint16(1); w.writeUint16(2);
  w.align(4);
  // m_VertexData: vertexCount=3, channels=[pos(stream 0, off 0, fmt 0, dim 3)]
  w.writeUint32(3);
  w.writeInt32(1); // channel count
  w.writeUint8(0); w.writeUint8(0); w.writeUint8(0); w.writeUint8(3);
  const verts = new BinaryWriter("little");
  verts.writeFloat32(0); verts.writeFloat32(0); verts.writeFloat32(0);
  verts.writeFloat32(1); verts.writeFloat32(0); verts.writeFloat32(0);
  verts.writeFloat32(0); verts.writeFloat32(1); verts.writeFloat32(0);
  const vBytes = verts.toUint8Array();
  w.writeInt32(vBytes.length);
  w.writeBytes(vBytes);
  w.align(4);
  return w.toUint8Array();
}

function buildWavBytes(sampleRate = 8000, samples = 100) {
  const buf = new Uint8Array(44 + samples * 2);
  const v = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  v.setUint32(4, 36 + samples * 2, true);
  buf.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  buf.set([0x64, 0x61, 0x74, 0x61], 36);
  v.setUint32(40, samples * 2, true);
  return buf;
}

test("TextAsset extraction preserves Spine binary bytes and extensions", () => {
  const spineBytes = new Uint8Array([
    7, 0x34, 0x2e, 0x31, 0x2e, 0x31, 0x39, 0,
    0xff, 0x81, 0x00, 0x7f
  ]);
  const serializedFile = {
    endian: "little",
    getObjectBytes: () => buildTextAssetBytes("skeleton", spineBytes),
    deserializeObject: () => {
      throw new Error("Binary-safe extraction should read the original object bytes.");
    }
  };
  const skeleton = parseTextAsset({ pathId: "7" }, serializedFile);

  assert.equal(skeleton.extension, "skel");
  assert.equal(skeleton.previewData.kind, "spine-skeleton");
  assert.deepEqual(skeleton.exportBytes, spineBytes);
  assert.equal(getAssetExportFilename({ name: "skeleton", extension: skeleton.extension }), "skeleton.skel");

  const atlasBytes = new TextEncoder().encode("skeleton.png\nsize: 128, 128\nformat: RGBA8888\n");
  const atlas = parseTextAsset(
    { pathId: "8" },
    { ...serializedFile, getObjectBytes: () => buildTextAssetBytes("skeleton.atlas", atlasBytes) }
  );
  assert.equal(atlas.extension, "atlas");
  assert.deepEqual(atlas.exportBytes, atlasBytes);
  assert.equal(getAssetExportFilename({ name: atlas.name, extension: atlas.extension }), "skeleton.atlas");

  const plainTextBytes = new TextEncoder().encode("Release 1.0.0\nNothing binary here.");
  const plainText = parseTextAsset(
    { pathId: "9" },
    { ...serializedFile, getObjectBytes: () => buildTextAssetBytes("readme", plainTextBytes) }
  );
  assert.equal(plainText.extension, "txt");
  assert.equal(plainText.previewData.kind, "text");
});

test("detectSpineVersion and findSpineCompanions handle 3.8, 4.x, multi-page, and missing assets", () => {
  // Spine 4.1 binary header: 8-byte hash + varint(7) + "4.1.19" + printable byte 'A' (0x41)
  const v41 = new Uint8Array([
    0xce, 0x88, 0xa1, 0x50, 0xe9, 0x0d, 0x14, 0xcc,
    7, 0x34, 0x2e, 0x31, 0x2e, 0x31, 0x39, 0x41
  ]);
  assert.equal(detectSpineVersion(v41), "4.1");

  // Spine 3.8 binary header: varint(5) + "hash" + varint(7) + "3.8.99"
  const v38 = new Uint8Array([
    5, 0x68, 0x61, 0x73, 0x68,
    7, 0x33, 0x2e, 0x38, 0x2e, 0x39, 0x39, 0x00
  ]);
  assert.equal(detectSpineVersion(v38), "3.8");

  const skeleton = {
    id: "sf#1",
    name: "hero.skel",
    serializedFile: "CAB-1",
    extracted: true,
    extension: "skel",
    exportBytes: v41
  };
  const atlas = {
    id: "sf#2",
    name: "hero.atlas",
    serializedFile: "CAB-1",
    extracted: true,
    extension: "atlas",
    exportBytes: new TextEncoder().encode("hero.png\nsize: 64,64\n\nhero_2.png\nsize: 32,32\n")
  };
  const tex1 = {
    id: "sf#3",
    name: "hero",
    className: "Texture2D",
    serializedFile: "CAB-1",
    extracted: true,
    exportBytes: new Uint8Array([1])
  };
  const tex2 = {
    id: "sf#4",
    name: "hero_2",
    className: "Texture2D",
    serializedFile: "CAB-1",
    extracted: true,
    exportBytes: new Uint8Array([2])
  };

  const companions = findSpineCompanions(skeleton, [skeleton, atlas, tex1, tex2]);
  assert.equal(companions.atlas, atlas);
  assert.equal(companions.textures.get("hero.png"), tex1);
  assert.equal(companions.textures.get("hero_2.png"), tex2);

  assert.throws(
    () => findSpineCompanions(skeleton, [skeleton, atlas, tex1]),
    /missing the texture page: hero_2\.png/i
  );
  assert.throws(
    () => findSpineCompanions(skeleton, [skeleton, tex1, tex2]),
    /No matching \.atlas/i
  );
});

test("recomputeScaledAtlasMeshes and rescaleAtlasTextForTextures fix downscaled Texture2D atlases", () => {
  const page = {
    width: 4096,
    height: 4096,
    texture: {
      getImage: () => ({ width: 1024, height: 1024 })
    }
  };
  let updatedWith = null;
  const attachment = {
    region: { page },
    updateRegion() {
      updatedWith = page.texture.getImage();
    }
  };

  recomputeScaledAtlasMeshes({
    skins: [{ attachments: [{ Chair_Lv1: attachment }] }]
  });
  assert.deepEqual(updatedWith, { width: 4096, height: 4096 });

  const scaled = rescaleAtlasTextForTextures(
    "hero_2.png\nsize: 4096, 4096\nfilter: Linear,Linear\nprop/Chair\n  bounds: 1112, 808, 2012, 912\n  offsets: 168, 0, 2180, 1640\n",
    new Map([["hero_2.png", { previewData: { width: 1024, height: 1024 } }]])
  );
  assert.match(scaled, /^size: 1024, 1024$/m);
  assert.match(scaled, /^\s+bounds: 278, 202, 503, 228$/m);
  assert.match(scaled, /^\s+offsets: 42, 0, 545, 410$/m);
});

function buildAudioClipBytes(name, wavBytes) {
  const w = new BinaryWriter("little");
  w.writeAlignedString(name);
  w.writeInt32(0); // m_LoadType
  w.writeInt32(1); // m_Channels
  w.writeInt32(8000); // m_Frequency
  w.writeInt32(16); // m_BitsPerSample
  w.writeFloat32(0.0125); // m_Length
  w.writeInt32(0); // m_CompressionFormat (PCM)
  w.writeInt32(wavBytes.length);
  w.writeBytes(wavBytes);
  w.align(4);
  return w.toUint8Array();
}

function buildMaterialBytes(name, texPathId) {
  const w = new BinaryWriter("little");
  w.writeAlignedString(name);
  // m_Shader PPtr
  w.writeInt32(0); w.writeInt64(0n);
  // m_CustomRenderQueue
  w.writeInt32(2000);
  // m_SavedProperties: m_TexEnvs, m_Floats, m_Colors
  w.writeInt32(1); // 1 texEnv
  w.writeAlignedString("_MainTex");
  w.writeInt32(0); w.writeInt64(BigInt(texPathId));
  w.writeFloat32(1); w.writeFloat32(1); // scale
  w.writeFloat32(0); w.writeFloat32(0); // offset
  w.writeInt32(1); // 1 float
  w.writeAlignedString("_Metallic");
  w.writeFloat32(0.5);
  w.writeInt32(1); // 1 color
  w.writeAlignedString("_Color");
  w.writeFloat32(1); w.writeFloat32(0.5); w.writeFloat32(0.25); w.writeFloat32(1);
  return w.toUint8Array();
}

test("detects Unity 2022 SerializedFiles using the extended version-22 header", () => {
  const serializedFile = buildSerializedFileFixture({ version: 22 });
  new DataView(serializedFile.buffer).setUint32(0, 0, false);

  assert.equal(new DataView(serializedFile.buffer).getUint32(0, false), 0);
  assert.equal(looksLikeSerializedFile(serializedFile, true), true);
  assert.equal(parseSerializedFile(serializedFile).version, 22);
});

test("End-to-end SerializedFile + Texture2D + Sprite + Mesh + Material + AudioClip + TextAsset + ZIP export", () => {
  // 4x2 RGBA32 texture: top-half red (stored bottom-up in Unity -> rows 0..0 blue, rows 1..1 red)
  const rgbaBottomUp = new Uint8Array(4 * 2 * 4);
  for (let x = 0; x < 4; x++) {
    // Unity row 0 (bottom -> becomes row 1 in upright PNG) = Blue
    rgbaBottomUp.set([0, 0, 255, 255], x * 4);
    // Unity row 1 (top -> becomes row 0 in upright PNG) = Red
    rgbaBottomUp.set([255, 0, 0, 255], (4 + x) * 4);
  }

  // Streamed .resS texture (2x2 RGB24 green)
  const resSBytes = new Uint8Array(2 * 2 * 3);
  for (let i = 0; i < 4; i++) resSBytes.set([0, 200, 0], i * 3);

  const types = [
    {
      classId: 49, // TextAsset
      nodes: makeTypeNodes([
        { level: 1, type: "string", name: "m_Name", metaFlag: 0 },
        { level: 1, type: "TypelessData", name: "m_Script", metaFlag: 0x4000 }
      ])
    },
    {
      classId: 28, // Texture2D
      nodes: makeTypeNodes([
        { level: 1, type: "string", name: "m_Name", metaFlag: 0 },
        { level: 1, type: "int", name: "m_Width", metaFlag: 0 },
        { level: 1, type: "int", name: "m_Height", metaFlag: 0 },
        { level: 1, type: "int", name: "m_CompleteImageSize", metaFlag: 0 },
        { level: 1, type: "int", name: "m_TextureFormat", metaFlag: 0 },
        { level: 1, type: "int", name: "m_MipCount", metaFlag: 0 },
        { level: 1, type: "TypelessData", name: "image data", metaFlag: 0x4000 },
        { level: 1, type: "StreamingInfo", name: "m_StreamData", metaFlag: 0 },
        { level: 2, type: "UInt64", name: "offset", metaFlag: 0 },
        { level: 2, type: "UInt32", name: "size", metaFlag: 0 },
        { level: 2, type: "string", name: "path", metaFlag: 0 }
      ])
    },
    {
      classId: 213, // Sprite
      nodes: makeTypeNodes([
        { level: 1, type: "string", name: "m_Name", metaFlag: 0 },
        { level: 1, type: "Rectf", name: "m_Rect", metaFlag: 0 },
        { level: 2, type: "float", name: "x", metaFlag: 0 },
        { level: 2, type: "float", name: "y", metaFlag: 0 },
        { level: 2, type: "float", name: "width", metaFlag: 0 },
        { level: 2, type: "float", name: "height", metaFlag: 0 },
        { level: 1, type: "float", name: "m_PixelsToUnits", metaFlag: 0 },
        { level: 1, type: "Vector2f", name: "m_Pivot", metaFlag: 0 },
        { level: 2, type: "float", name: "x", metaFlag: 0 },
        { level: 2, type: "float", name: "y", metaFlag: 0 },
        { level: 1, type: "SpriteRenderData", name: "m_RD", metaFlag: 0 },
        { level: 2, type: "PPtr<Texture2D>", name: "texture", metaFlag: 0 },
        { level: 3, type: "int", name: "m_FileID", metaFlag: 0 },
        { level: 3, type: "SInt64", name: "m_PathID", metaFlag: 0 },
        { level: 2, type: "Rectf", name: "textureRect", metaFlag: 0 },
        { level: 3, type: "float", name: "x", metaFlag: 0 },
        { level: 3, type: "float", name: "y", metaFlag: 0 },
        { level: 3, type: "float", name: "width", metaFlag: 0 },
        { level: 3, type: "float", name: "height", metaFlag: 0 }
      ])
    },
    {
      classId: 43, // Mesh
      nodes: makeTypeNodes([
        { level: 1, type: "string", name: "m_Name", metaFlag: 0 },
        { level: 1, type: "vector", name: "m_SubMeshes", metaFlag: 0 },
        { level: 2, type: "Array", name: "Array", metaFlag: 0 },
        { level: 3, type: "int", name: "size", metaFlag: 0 },
        { level: 3, type: "SubMesh", name: "data", metaFlag: 0 },
        { level: 4, type: "UInt32", name: "firstByte", metaFlag: 0 },
        { level: 4, type: "UInt32", name: "indexCount", metaFlag: 0 },
        { level: 4, type: "int", name: "topology", metaFlag: 0 },
        { level: 4, type: "UInt32", name: "vertexCount", metaFlag: 0 },
        { level: 1, type: "int", name: "m_IndexFormat", metaFlag: 0 },
        { level: 1, type: "TypelessData", name: "m_IndexBuffer", metaFlag: 0x4000 },
        { level: 1, type: "VertexData", name: "m_VertexData", metaFlag: 0 },
        { level: 2, type: "UInt32", name: "m_VertexCount", metaFlag: 0 },
        { level: 2, type: "vector", name: "m_Channels", metaFlag: 0 },
        { level: 3, type: "Array", name: "Array", metaFlag: 0 },
        { level: 4, type: "int", name: "size", metaFlag: 0 },
        { level: 4, type: "ChannelInfo", name: "data", metaFlag: 0 },
        { level: 5, type: "UInt8", name: "stream", metaFlag: 0 },
        { level: 5, type: "UInt8", name: "offset", metaFlag: 0 },
        { level: 5, type: "UInt8", name: "format", metaFlag: 0 },
        { level: 5, type: "UInt8", name: "dimension", metaFlag: 0 },
        { level: 2, type: "TypelessData", name: "m_DataSize", metaFlag: 0x4000 }
      ])
    },
    {
      classId: 83, // AudioClip
      nodes: makeTypeNodes([
        { level: 1, type: "string", name: "m_Name", metaFlag: 0 },
        { level: 1, type: "int", name: "m_LoadType", metaFlag: 0 },
        { level: 1, type: "int", name: "m_Channels", metaFlag: 0 },
        { level: 1, type: "int", name: "m_Frequency", metaFlag: 0 },
        { level: 1, type: "int", name: "m_BitsPerSample", metaFlag: 0 },
        { level: 1, type: "float", name: "m_Length", metaFlag: 0 },
        { level: 1, type: "int", name: "m_CompressionFormat", metaFlag: 0 },
        { level: 1, type: "TypelessData", name: "m_AudioData", metaFlag: 0x4000 }
      ])
    },
    {
      classId: 21, // Material
      nodes: makeTypeNodes([
        { level: 1, type: "string", name: "m_Name", metaFlag: 0 },
        { level: 1, type: "PPtr<Shader>", name: "m_Shader", metaFlag: 0 },
        { level: 2, type: "int", name: "m_FileID", metaFlag: 0 },
        { level: 2, type: "SInt64", name: "m_PathID", metaFlag: 0 },
        { level: 1, type: "int", name: "m_CustomRenderQueue", metaFlag: 0 },
        { level: 1, type: "UnityPropertySheet", name: "m_SavedProperties", metaFlag: 0 },
        { level: 2, type: "map", name: "m_TexEnvs", metaFlag: 0 },
        { level: 3, type: "Array", name: "Array", metaFlag: 0 },
        { level: 4, type: "int", name: "size", metaFlag: 0 },
        { level: 4, type: "pair", name: "data", metaFlag: 0 },
        { level: 5, type: "string", name: "first", metaFlag: 0 },
        { level: 5, type: "UnityTexEnv", name: "second", metaFlag: 0 },
        { level: 6, type: "PPtr<Texture>", name: "m_Texture", metaFlag: 0 },
        { level: 7, type: "int", name: "m_FileID", metaFlag: 0 },
        { level: 7, type: "SInt64", name: "m_PathID", metaFlag: 0 },
        { level: 6, type: "Vector2f", name: "m_Scale", metaFlag: 0 },
        { level: 7, type: "float", name: "x", metaFlag: 0 },
        { level: 7, type: "float", name: "y", metaFlag: 0 },
        { level: 6, type: "Vector2f", name: "m_Offset", metaFlag: 0 },
        { level: 7, type: "float", name: "x", metaFlag: 0 },
        { level: 7, type: "float", name: "y", metaFlag: 0 },
        { level: 2, type: "map", name: "m_Floats", metaFlag: 0 },
        { level: 3, type: "Array", name: "Array", metaFlag: 0 },
        { level: 4, type: "int", name: "size", metaFlag: 0 },
        { level: 4, type: "pair", name: "data", metaFlag: 0 },
        { level: 5, type: "string", name: "first", metaFlag: 0 },
        { level: 5, type: "float", name: "second", metaFlag: 0 },
        { level: 2, type: "map", name: "m_Colors", metaFlag: 0 },
        { level: 3, type: "Array", name: "Array", metaFlag: 0 },
        { level: 4, type: "int", name: "size", metaFlag: 0 },
        { level: 4, type: "pair", name: "data", metaFlag: 0 },
        { level: 5, type: "string", name: "first", metaFlag: 0 },
        { level: 5, type: "ColorRGBA", name: "second", metaFlag: 0 },
        { level: 6, type: "float", name: "r", metaFlag: 0 },
        { level: 6, type: "float", name: "g", metaFlag: 0 },
        { level: 6, type: "float", name: "b", metaFlag: 0 },
        { level: 6, type: "float", name: "a", metaFlag: 0 }
      ])
    }
  ];

  const sfBytes = buildSerializedFileFixture({
    version: 22,
    types,
    objects: [
      {
        pathId: "10",
        typeIndex: 0,
        data: buildTextAssetBytes("config.json", new TextEncoder().encode('{"ok":true}'))
      },
      {
        pathId: "20",
        typeIndex: 1,
        data: buildTexture2DBytes({ name: "inline_tex", width: 4, height: 2, format: 4, imageBytes: rgbaBottomUp })
      },
      {
        pathId: "21",
        typeIndex: 1,
        data: buildTexture2DBytes({
          name: "streamed_tex",
          width: 2,
          height: 2,
          format: 3,
          imageBytes: new Uint8Array(0),
          streamPath: "archive:/CAB-test/CAB-test.resS",
          streamOffset: 0,
          streamSize: resSBytes.length
        })
      },
      {
        pathId: "22",
        typeIndex: 1,
        data: buildTexture2DBytes({
          name: "unsupported_astc",
          width: 4,
          height: 4,
          format: 48, // ASTC_4x4
          imageBytes: new Uint8Array(16)
        })
      },
      {
        pathId: "30",
        typeIndex: 2,
        data: buildSpriteBytes({ name: "top_red_sprite", rect: { x: 0, y: 1, width: 2, height: 1 }, texPathId: "20" })
      },
      {
        pathId: "40",
        typeIndex: 3,
        data: buildMeshBytes("TriangleMesh")
      },
      {
        pathId: "50",
        typeIndex: 4,
        data: buildAudioClipBytes("BeepWav", buildWavBytes())
      },
      {
        pathId: "60",
        typeIndex: 5,
        data: buildMaterialBytes("TestMat", "20")
      }
    ]
  });

  const bundleBytes = buildUnityFSBundle({
    compressionType: 2,
    entries: [
      { path: "CAB-test", data: sfBytes, isSerializedFile: true },
      { path: "CAB-test.resS", data: resSBytes, isSerializedFile: false }
    ]
  });

  const parsedBundle = parseAssetBundle(bundleBytes, { fileName: "../../evil_bundle.unity3d" });
  const result = extractBundleAssets(parsedBundle);

  assert.equal(result.serializedFiles.length, 1);
  assert.equal(result.assets.length, 8);

  const byName = new Map(result.assets.map((a) => [a.name, a]));

  // TextAsset
  const txt = byName.get("config.json");
  assert.equal(txt.extracted, true);
  assert.equal(txt.previewData.text, '{"ok":true}');

  // Texture2D inline (PNG magic verified)
  const tex = byName.get("inline_tex");
  assert.equal(tex.extracted, true);
  assert.deepEqual(Array.from(tex.exportBytes.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  // Top row should be red (flipped from Unity bottom-up!)
  assert.deepEqual(Array.from(tex.previewData.rgba.subarray(0, 4)), [255, 0, 0, 255]);

  // Texture2D streamed from .resS
  const streamed = byName.get("streamed_tex");
  assert.equal(streamed.extracted, true);
  assert.deepEqual(Array.from(streamed.previewData.rgba.subarray(0, 4)), [0, 200, 0, 255]);

  // Unsupported ASTC_4x4 must be metadata_only with honest reason
  const astc = byName.get("unsupported_astc");
  assert.equal(astc.extracted, false);
  assert.match(astc.reason, /ASTC_RGB_4x4|ASTC_4x4/);

  // Sprite cropped from top row (red)
  const sprite = byName.get("top_red_sprite");
  assert.equal(sprite.extracted, true);
  assert.equal(sprite.previewData.width, 2);
  assert.equal(sprite.previewData.height, 1);
  assert.deepEqual(Array.from(sprite.previewData.rgba.subarray(0, 4)), [255, 0, 0, 255]);

  // Mesh & OBJ export
  const mesh = byName.get("TriangleMesh");
  assert.equal(mesh.extracted, true);
  assert.equal(mesh.previewData.vertexCount, 3);
  assert.equal(mesh.previewData.triangleCount, 1);
  const objText = new TextDecoder().decode(mesh.exportBytes);
  assert.match(objText, /v -1\.000000 0\.000000 0\.000000/);

  // AudioClip
  const audio = byName.get("BeepWav");
  assert.equal(audio.extracted, true);
  assert.equal(audio.previewData.playable, true);

  // Material
  const mat = byName.get("TestMat");
  assert.equal(mat.extracted, true);
  assert.equal(mat.previewData.resolvedTextures._MainTex.width, 4);
  assert.equal(mat.dependencies[0].pathId, "20");

  // ZIP export integrity + sanitization
  assert.equal(sanitizeFilename("../../etc/passwd"), "etc_passwd");
  const zipBytes = buildExportZipBytes(result.assets, { bundles: [result.bundle], assets: result.assets }, true);

  const unzipped = unzipSync(zipBytes);
  assert.ok(unzipped["twixie-extraction-report.json"]);
  const report = JSON.parse(new TextDecoder().decode(unzipped["twixie-extraction-report.json"]));
  assert.equal(report.tool, "Twixie");
  assert.equal(report.summary.extractedFilesExported, 7);
  assert.equal(report.summary.metadataOnlyObjects, 1);
  assert.ok(unzipped["Textures/inline_tex.png"]);
  assert.ok(unzipped["Meshes/TriangleMesh.obj"]);
});

test("Block-compressed texture decoders: DXT1, DXT5, ETC1, ETC2_RGBA8", () => {
  // DXT1 solid color block: c0=0xF800 (red), c1=0xF800, indices=0 -> all pixels red
  const dxt1 = new Uint8Array([0x00, 0xf8, 0x00, 0xf8, 0, 0, 0, 0]);
  const res1 = decodeTextureToRgba(dxt1, 4, 4, 10, { flipY: false });
  assert.ok(res1);
  assert.deepEqual(Array.from(res1.rgba.subarray(0, 4)), [255, 0, 0, 255]);

  // DXT5 block with alpha=128 (a0=128, a1=128, indices=0) and solid green color (0x07E0)
  const dxt5 = new Uint8Array([128, 128, 0, 0, 0, 0, 0, 0, 0xe0, 0x07, 0xe0, 0x07, 0, 0, 0, 0]);
  const res5 = decodeTextureToRgba(dxt5, 4, 4, 12, { flipY: false });
  assert.ok(res5);
  assert.equal(res5.hasAlpha, true);
  assert.deepEqual(Array.from(res5.rgba.subarray(0, 4)), [0, 255, 0, 128]);

  // ETC1 block (zeros: base 0,0,0, diff=0, table0=[2,8,-2,-8], idx=0 -> +2)
  const etc1 = new Uint8Array(8);
  const resEtc1 = decodeTextureToRgba(etc1, 4, 4, 34, { flipY: false });
  assert.ok(resEtc1);
  assert.deepEqual(Array.from(resEtc1.rgba.subarray(0, 4)), [2, 2, 2, 255]);

  // ETC2_RGBA8 block (EAC alpha base=200, mul=0, table0 -> 200 + (-3*1) = 197)
  const etc2 = new Uint8Array(16);
  etc2[0] = 200;
  const resEtc2 = decodeTextureToRgba(etc2, 4, 4, 47, { flipY: false });
  assert.ok(resEtc2);
  assert.equal(resEtc2.rgba[3], 197);
});
