# QT-Viewer Architecture

## Overview

QT-Viewer separates binary parsing, asset decoding, UI state, preview rendering, and archive export into independent ES modules with no runtime build step.

## Parsing Pipeline

1. **Stage 1 — File Identification (`src/core/bundle-parser.js`)**
   - `identifyBundle` / `inspectBundleHeader` validates the null-terminated bundle signature (`UnityFS`, `UnityWeb`, `UnityRaw`, `UnityArchive`), format version, Unity player version, and engine version.
2. **Stage 2 — Decompression (`src/core/decompressor.js`)**
   - `decompressBlock` dispatches `None (0)`, `LZMA (1)` (prepends the 8-byte LE uncompressed size expected by `vendor/lzma-decoder.js` onto UnityFS's 5-byte property prefix), and `LZ4 / LZ4HC (2 / 3)` (bounds-checked raw LZ4 block decoder).
   - `decompressStandardLzma` handles legacy `UnityWeb` streams with 13-byte `.lzma` headers.
3. **Stage 3 — Bundle Directory Extraction (`src/core/bundle-parser.js`)**
   - Parses UnityFS block tables (`uncompressedSize`, `compressedSize`, `flags`) and directory entries (`offset`, `size`, `flags`, `path`), honoring UnityFS v7+ 16-byte alignment and `kBlockInfoNeedPaddingAtStart` (`0x200`).
4. **Stage 4 — SerializedFile Parsing (`src/core/serialized-file-parser.js` & `src/core/typetree-reader.js`)**
   - Parses SerializedFile headers (v9–v22+), endianness, Unity version, target platform, type registry, TypeTree node tables (resolving both local string buffers and Unity's `0x80000000` CommonString table), object table (`pathId`, `byteOffset`, `byteSize`, `typeId`/`classId`), script types, and external references.
5. **Stage 5 — Asset Extraction (`src/core/asset-extractor.js` & `src/parsers/*`)**
   - Indexes `.resS` / `.resource` entries for external streaming payloads.
   - Extracts `Texture2D` first so dependent `Sprite` and `Material` records can crop or bind decoded textures.
   - Converts `Texture2D` and `Sprite` payloads to upright RGBA8888 and PNG (`src/utils/png-encoder.js`).
   - Converts `Mesh` vertex/index streams to Three.js right-handed coordinates and Wavefront `.obj`.
   - Inspects `AudioClip` containers (`WAV`, `Ogg`, `MP3`, and `FSB5`).
   - Safely extracts `TextAsset` bytes and UTF-8 text, and records metadata/PPtr dependencies for non-extractable types.

## Security & Reliability Model

All user-supplied binary files are treated as untrusted input:

- **Bounds & Allocation Limits (`src/utils/errors.js`, `src/core/binary-reader.js`)**: Every read, seek, slice, block count, directory count, object count, TypeTree node count, and decompression output size is checked against explicit ceilings (`PARSER_LIMITS`).
- **Off-Thread Execution & Cancellation (`src/workers/parser-worker.js`, `src/app/bundle-loader.js`)**: Parsing runs in a module Web Worker and checks an `AbortSignal` between blocks and objects.
- **Safe Rendering (`src/previewers/text-preview.js`, `src/previewers/metadata-preview.js`)**: Extracted text and metadata are inserted via `.textContent`—never evaluated or injected as raw HTML/JS.
- **No Code Execution / No Auto-Network**: Unity `MonoBehaviour` / `MonoScript` / `Shader` assets are never executed, and external asset references are never fetched over the network.
- **Path Sanitization (`src/export/export-manager.js`)**: `sanitizeFilename` strips directory traversal (`..`) and illegal filesystem characters before building downloads or ZIP archives.
