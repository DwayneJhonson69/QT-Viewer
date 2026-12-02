import test from "node:test";
import assert from "node:assert/strict";

import { inspectBundleHeader, parseAssetBundle } from "../src/core/bundle-parser.js";
import { decompressLz4Block } from "../src/core/decompressor.js";
import {
  BoundsExceededError,
  BundleParseError,
  CancelledError,
  DecompressionError,
  UnsupportedFormatError
} from "../src/utils/errors.js";
import {
  BinaryWriter,
  buildLegacyBundle,
  buildUnityFSBundle
} from "./fixtures/unity-fixture-builder.js";

test("Stage 1: identifies UnityFS, UnityWeb, UnityRaw, UnityArchive headers", () => {
  const payload = new TextEncoder().encode("hello unity");
  const fs = buildUnityFSBundle({
    engineVersion: "2022.3.15f1",
    compressionType: 0,
    entries: [{ path: "CAB-test", data: payload, isSerializedFile: false }]
  });
  const hdr = inspectBundleHeader(fs, "sample.unity3d");
  assert.equal(hdr.signature, "UnityFS");
  assert.equal(hdr.formatVersion, 7);
  assert.equal(hdr.engineVersion, "2022.3.15f1");
  assert.equal(hdr.fileSize, fs.length);
});

test("Rejects invalid signature and truncated files with explicit errors", () => {
  assert.throws(
    () => parseAssetBundle(new TextEncoder().encode("NOT_A_UNITY_BUNDLE_1234567890")),
    BundleParseError
  );
  assert.throws(
    () => parseAssetBundle(new Uint8Array([0x55, 0x6e, 0x69])),
    BundleParseError
  );
});

test("Rejects UnityArchive as UnsupportedFormatError", () => {
  const w = new BinaryWriter("big");
  w.writeCString("UnityArchive");
  w.writeUint32(6);
  w.writeCString("5.x.x");
  w.writeCString("2021.3.0f1");
  w.writeBytes(new Uint8Array(16));
  assert.throws(() => parseAssetBundle(w.toUint8Array()), UnsupportedFormatError);
});

test("Parses uncompressed UnityFS v6 (blocksInfo at start) and v7 (blocksInfo at end)", () => {
  const dataA = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const dataB = new Uint8Array([9, 10, 11, 12]);

  for (const [ver, atEnd] of [[6, false], [7, true]]) {
    const bundleBytes = buildUnityFSBundle({
      formatVersion: ver,
      compressionType: 0,
      blocksInfoAtEnd: atEnd,
      entries: [
        { path: "fileA.bin", data: dataA, isSerializedFile: false },
        { path: "fileB.bin", data: dataB, isSerializedFile: false }
      ]
    });
    const parsed = parseAssetBundle(bundleBytes, { fileName: `v${ver}.unity3d` });
    assert.equal(parsed.headerCompression, "None");
    assert.equal(parsed.files.length, 2);
    assert.deepEqual(parsed.files[0].data, dataA);
    assert.deepEqual(parsed.files[1].data, dataB);
  }
});

test("Parses LZ4-compressed UnityFS bundle", () => {
  const sample = new TextEncoder().encode("UnityFS LZ4 test payload! ".repeat(20));
  const bundleBytes = buildUnityFSBundle({
    compressionType: 2,
    blocksInfoAtEnd: true,
    entries: [{ path: "data.txt", data: sample, isSerializedFile: false }]
  });
  const parsed = parseAssetBundle(bundleBytes);
  assert.deepEqual(parsed.blockCompressions, ["LZ4"]);
  assert.deepEqual(parsed.files[0].data, sample);
});

test("Parses LZMA-compressed UnityFS bundle", () => {
  const sample = new TextEncoder().encode("UnityFS LZMA test payload! ".repeat(25));
  const bundleBytes = buildUnityFSBundle({
    compressionType: 1,
    blocksInfoAtEnd: true,
    entries: [{ path: "lzma.txt", data: sample, isSerializedFile: false }]
  });
  const parsed = parseAssetBundle(bundleBytes);
  assert.deepEqual(parsed.blockCompressions, ["LZMA"]);
  assert.deepEqual(parsed.files[0].data, sample);
});

test("Parses legacy UnityRaw and UnityWeb (LZMA) bundles", () => {
  const payload = new TextEncoder().encode("Legacy bundle entry bytes!".repeat(10));
  for (const sig of ["UnityRaw", "UnityWeb"]) {
    const bytes = buildLegacyBundle({
      signature: sig,
      entries: [{ path: "legacy.txt", data: payload }]
    });
    const parsed = parseAssetBundle(bytes, { fileName: `${sig}.unity3d` });
    assert.equal(parsed.signature, sig);
    assert.equal(parsed.files.length, 1);
    assert.deepEqual(parsed.files[0].data, payload);
  }
});

test("Handles large multi-block LZ4 bundle cleanly", () => {
  const large = new Uint8Array(600 * 1024);
  for (let i = 0; i < large.length; i++) large[i] = (i * 13) & 0xff;
  const bundleBytes = buildUnityFSBundle({
    compressionType: 2,
    chunkSize: 64 * 1024,
    entries: [{ path: "large.bin", data: large, isSerializedFile: false }]
  });
  const parsed = parseAssetBundle(bundleBytes);
  assert.ok(parsed.blockCount >= 9);
  assert.deepEqual(parsed.files[0].data, large);
});

test("Protects against malformed block counts, out-of-bounds directory offsets, and corrupt LZ4", () => {
  // Corrupt LZ4 match offset = 0
  assert.throws(() => decompressLz4Block(new Uint8Array([0x10, 0x41, 0x00, 0x00]), 10), DecompressionError);

  // Truncated UnityFS bundle
  const valid = buildUnityFSBundle({
    compressionType: 0,
    entries: [{ path: "x", data: new Uint8Array(64), isSerializedFile: false }]
  });
  const truncated = valid.subarray(0, valid.length - 10);
  assert.throws(() => parseAssetBundle(truncated), BundleParseError);

  // Malformed huge uncompressedBlocksInfoSize
  const tampered = valid.slice();
  const sigEnd = 8 + 4 + 6 + 12; // UnityFS\0 + ver(4) + 5.x.x\0 + 2022.3.15f1\0
  const view = new DataView(tampered.buffer);
  // Overwrite uncompressedBlocksInfoSize at sigEnd + 8 + 4 with 0x7fffffff
  view.setUint32(sigEnd + 12, 0x7fffffff, false);
  assert.throws(() => parseAssetBundle(tampered), BoundsExceededError);
});

test("Supports cooperative cancellation via AbortSignal", () => {
  const controller = new AbortController();
  controller.abort();
  const valid = buildUnityFSBundle({
    compressionType: 0,
    entries: [{ path: "x", data: new Uint8Array(16), isSerializedFile: false }]
  });
  assert.throws(() => parseAssetBundle(valid, { signal: controller.signal }), CancelledError);
});
