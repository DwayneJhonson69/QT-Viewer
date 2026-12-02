<p align="center">
  <img src="assets/logo.png" alt="QT-Viewer Logo" width="128">
</p>

# QT-Viewer

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a-Coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/qtviewer)

**QT-Viewer** is a standalone, browser-based **Unity AssetBundle** (`.unity3d`, `.bundle`) parser, inspector, previewer, and exporter. It runs 100% locally in the browser using Web Workers and WebGL—no desktop installation or file upload is required.

> **Scope note:** QT-Viewer is a static asset inspection and extraction tool. It does not execute Unity game code, C# scripts, or Unity shaders.

---

## Features

- **In-Browser Bundle Parsing (`UnityFS`, `UnityWeb`, `UnityRaw`)**:
  - Stage-by-stage bundle identification (signature, format version, Unity player/engine version, flags, block table, directory entries).
  - Decompression of **None (uncompressed)**, **LZMA**, **LZ4**, and **LZ4HC** bundle blocks, with explicit compatibility errors for unsupported containers such as `UnityArchive` or `LZHAM`.
  - Off-thread parsing in a module Web Worker (`src/workers/parser-worker.js`) with progress reporting and cancellation support.
- **SerializedFile & TypeTree Inspection**:
  - Parses Unity `SerializedFile` headers (versions `9`–`22+`), target platform metadata, TypeTrees (including Unity CommonStrings), object tables, and external references.
  - Resolves external `.resS` / `.resource` streaming payloads stored inside the bundle.
- **Asset Extraction & Live Browser Previews**:
  - **Texture2D & Sprite**: Decodes supported uncompressed formats (`Alpha8`, `R8`, `R16`, `RG16`, `RGB565`, `ARGB4444`, `RGBA4444`, `RGB24`, `RGBA32`, `ARGB32`, `BGRA32`, Half/Float formats) and block-compressed formats (**DXT1**, **DXT5**, **BC4**, **BC5**, **ETC_RGB4 / ETC1**, **ETC2_RGB**, **ETC2_RGBA1**, **ETC2_RGBA8**) into upright PNGs with 2D zoom, pan, and transparency checkerboard preview.
  - **Mesh**: Parses vertex channels and index buffers into Three.js `BufferGeometry` with an interactive WebGL 3D viewport (orbit, zoom, pan, wireframe, grid, axes) and Wavefront `.obj` export.
  - **Material**: Inspects shader references, texture slots, colors, floats, and keywords, with an approximated Three.js PBR sphere preview.
  - **AudioClip**: Extracts browser-playable `.wav`, `.ogg`, and `.mp3` payloads as well as PCM-encoded FMOD `FSB5` banks (wrapped as `.wav`), and reports metadata honestly for non-browser-playable FMOD codecs (such as `FSB5 Vorbis` or `FADPCM`).
  - **TextAsset**: Safely previews UTF-8 text and binary `.bytes` hex dumps without executing content, and exports raw files.
  - **Metadata-Only Objects**: Inspects `GameObject`, `Transform`, `AnimationClip`, `Shader`, `MonoBehaviour`, and unsupported formats via TypeTree property trees and dependency links.
- **ZIP & Single-Asset Export**:
  - Export individual assets or batch-export selected/all extracted assets as a `.zip` archive with an optional `qt-viewer-extraction-report.json` manifest distinguishing extracted files from metadata-only objects.

---

## Supported Formats & Limitations

| Area | Supported | Not Supported / Limitations |
| --- | --- | --- |
| **Bundle Containers** | `UnityFS` (v6–v8+), `UnityRaw` (v1–v3), `UnityWeb` (v1–v3) | `UnityArchive` (detected and reported) |
| **Compression** | None, `LZMA`, `LZ4`, `LZ4HC` | `LZHAM` |
| **SerializedFile** | Versions `9`–`22+` (with or without TypeTree for `Texture2D` / `AudioClip` / `TextAsset`) | `Mesh`, `Sprite`, and `Material` extraction requires embedded TypeTree metadata |
| **Texture2D Decoding** | Uncompressed RGBA/RGB/Alpha/Half/Float, `DXT1`, `DXT5`, `BC4`, `BC5`, `ETC1`, `ETC2` | `ASTC`, `BC6H`, `BC7`, `PVRTC`, and Crunched formats are shown as metadata-only |
| **AudioClip** | `WAV`, `Ogg`, `MP3`, `FSB5` PCM8/16/24/32/Float | `FSB5` Vorbis / FADPCM / XMA cannot be played natively by browser `<audio>` (raw `.fsb` can be downloaded) |

---

## Usage

### Option 1: Static / GitHub Pages
1. Open the hosted GitHub Pages site (or serve the repository root over any static HTTP server).
2. Drag and drop one or more `.unity3d` / `.bundle` files onto the window, or click **Open Bundle**.
3. Browse extracted and metadata-only assets in the **Asset Browser**, inspect properties in the **Object Inspector**, and export individual files or ZIP archives.

### Option 2: Run Locally
```bash
git clone https://github.com/DwayneJhonson69/QT-Viewer.git
cd QT-Viewer
python server.py
```
Then open `http://localhost:8080` in a modern browser (Chromium, Firefox, Edge, or Safari with ES Modules, Import Maps, and WebGL enabled).

### GitHub Pages Deployment
QT-Viewer requires **no build step**:
1. Push the repository to GitHub.
2. In repository **Settings → Pages**, set **Source** to **Deploy from a branch**, select `main` and `/ (root)`.
3. Keep `.nojekyll` at the repository root so static ES modules and `vendor/` assets are served directly.

---

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module boundaries, security limits, and third-party dependency licenses (`vendor/LICENSES.md`).

```text
QT-Viewer/
├── index.html                    # Main application shell + importmap
├── styles/app.css                # Dark developer-tool UI styles
├── server.py                     # Local static development server
├── assets/                       # Neutral QT-Viewer icon assets
├── vendor/                       # Vendored MIT ESM runtime libs (three, fflate, lzma-decoder)
├── src/
│   ├── app/                      # UI controller, state store, worker loader
│   ├── core/                     # BinaryReader, decompressor, bundle/serialized parsers, extractor
│   ├── parsers/                  # Texture2D, Sprite, Mesh, Material, AudioClip, TextAsset, metadata
│   ├── previewers/               # 2D texture canvas, Three.js 3D viewport, audio, text, metadata
│   ├── export/                   # Filename sanitization, ZIP packager, extraction report
│   ├── workers/                  # Web Worker entry point
│   └── utils/                    # Custom error types, limits, Unity ClassIDs, PNG encoder
├── tests/                        # Node test suite + synthetic binary fixture builder
└── docs/ARCHITECTURE.md          # Technical architecture & security model
```

---

## Development & Testing

Automated tests run with Node.js (v20+ / v24+ tested) using the built-in test runner:

```bash
npm install
npm test
```

The test suite (`tests/bundle-parser.test.js` and `tests/extraction-and-export.test.js`) constructs synthetic `UnityFS` (None, LZ4, LZMA), `UnityRaw`, `UnityWeb`, `SerializedFile`, `TypeTree`, `Texture2D`, `Sprite`, `Mesh`, `Material`, `AudioClip`, `TextAsset`, malformed/truncated input, and ZIP export fixtures without relying on proprietary game files.

---

## Troubleshooting

- **Module Worker blocked on `file://` URLs**: Always open QT-Viewer over HTTP (`python server.py` or GitHub Pages). If Web Workers are unavailable, `BundleLoader` automatically falls back to main-thread parsing.
- **Mesh / Material / Sprite shows "Metadata Only"**: Many production Unity builds strip TypeTrees from AssetBundles (`enableTypeTree = false`). Without a TypeTree, QT-Viewer cannot reliably decode arbitrary serialized layouts for those types and transparently falls back to metadata inspection.
- **Texture shows "Metadata Only"**: Check the Inspector reason—formats such as `ASTC`, `BC7`, or `Crunched` are not decoded in the current pure-JS decoder.

---

## Support the Project

QT-Viewer is free and open-source. Voluntary contributions help support ongoing compatibility improvements, format decoders, and maintenance:

☕ **[Buy Me a Coffee](https://buymeacoffee.com/qtviewer)**

---

## License

MIT License — see [LICENSE](LICENSE) and [vendor/LICENSES.md](vendor/LICENSES.md).

**Disclaimer:** QT-Viewer is an independent open-source inspection tool and is not affiliated with or endorsed by Unity Technologies. Users are responsible for ensuring they have the rights to inspect any files they load locally.
