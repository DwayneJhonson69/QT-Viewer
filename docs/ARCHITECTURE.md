# Twixie architecture

Twixie is a static React application around the existing browser-side Unity AssetBundle parser. The UI is built with React and TypeScript; the validated binary parsing, extraction, and preview modules remain ES modules written in JavaScript.

## Application structure

- `index.html` is the Vite entry document.
- `src/main.tsx` mounts the React application and loads the Clerk provider only when a valid publishable key is configured.
- `src/App.tsx` coordinates workspace state, file loading, global drag and drop, progress, selection, filters, and exports.
- `src/components/AssetBrowser.tsx` renders bundle details, search, filters, categories, and the asset list.
- `src/components/AssetPreview.tsx` selects and mounts a previewer. Mesh, material, and Spine preview code is loaded only when selected.
- `src/components/ObjectInspector.tsx` presents metadata, object fields, and in-bundle dependency navigation.
- `src/components/ui/` contains the shadcn/ui components used by the interface. `src/index.css` defines design tokens and styles shared by the UI and existing imperative previewers.

## Parsing and extraction pipeline

1. `src/app/bundle-loader.js` creates a module Web Worker and transfers the selected browser file.
2. `src/workers/parser-worker.js` reads the file and invokes `extractBundleAssets`.
3. `src/core/bundle-parser.js` identifies and decompresses UnityFS, UnityWeb, and UnityRaw containers.
4. `src/core/serialized-file-parser.js` and `src/core/typetree-reader.js` parse serialized objects and references.
5. `src/core/asset-extractor.js` dispatches supported objects to `src/parsers/`.
6. `src/previewers/` renders texture, mesh, material, audio, text, metadata, or Spine previews. Three.js and the version-matched Spine player runtime are loaded only when that preview is selected.
7. `src/export/export-manager.js` sanitizes asset names and builds individual downloads or ZIP exports with an optional report.

The loader supports progress reporting, cancellation, and a main-thread fallback when a Worker cannot be initialized. The React preview host calls the previewer's cleanup function when its asset changes or the component unmounts.

Spine TextAssets are read directly from their SerializedFile object bytes so binary `.skel` data is never decoded and re-encoded as UTF-8. The player pairs the skeleton with an atlas and the image pages named by that atlas from the same bundle; versioned official runtimes are selected for Spine 3.8, 4.0, 4.1, and 4.2.

## Authentication and configuration

`src/lib/config.ts` reads `VITE_CLERK_PUBLISHABLE_KEY` (and optional `VITE_KOFI_URL`), and reports missing or malformed public configuration without preventing access to standard inspection and exports. `src/components/ClerkApplication.tsx` wraps the application in `ClerkProvider` with the Clerk shadcn theme and passes `user.publicMetadata.paid === true` into `App`. Sign-in, sign-up, and `UserButton` controls live in `ClerkAuthButtons.tsx` and load on demand.

Only Clerk publishable keys belong in `VITE_` variables. Secret keys must never be exposed to the browser. Standard bundle parsing, non-Spine previews, and raw exports remain public; the interactive Spine animation viewer (`SpineProGate.tsx`) requires signing in and having `publicMetadata.paid === true`.

## Security and reliability

- Bundle files are untrusted binary input. Bounds checks and allocation ceilings are enforced in the parser and decompressor layers.
- CPU-intensive parsing runs in a Worker and checks cancellation between parsing steps.
- Extracted text and metadata are inserted as text content, not executable markup.
- Unity scripts and shaders are never evaluated, and external object references are not fetched from the network.
- Export filenames are sanitized before downloads and ZIP paths are created.
- Bundle data stays in the browser. The application does not upload files.
- Worker requests, DOM event listeners, object URLs, and WebGL resources must be cleaned up on cancellation or unmount.

## Build and hosting

Vite produces a static `dist/` directory. The app is configured for root-path static hosting (Vercel / Netlify via `netlify.toml`, serving from `/`) and GitHub Pages (`.github/workflows/deploy.yml`). `VITE_BASE_PATH` defaults to `/`; project Pages builds use `/<repository-name>/`, while Vercel, Netlify, and custom-domain builds use `/`. Visitors arriving on `dwaynejhonson69.github.io` are shown a migration dialog with a **Go there** link to `https://twixies.vercel.app/`. The deployed app has no server-side runtime requirement.
