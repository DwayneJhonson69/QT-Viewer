# Twixie

Twixie is a browser-based Unity AssetBundle inspector, previewer, and exporter. It parses `.unity3d`, `.bundle`, and `.assets` files locally in your browser. Files are not uploaded.

Twixie does not execute Unity game code, C# scripts, or Unity shaders. The repository currently contains a Unity AssetBundle tool, not a Spline scene viewer.

## Features 

- Inspect UnityFS, UnityWeb, and UnityRaw bundles, with clear errors for unsupported formats.
- Parse SerializedFiles, object tables, TypeTrees, and references.
- Extract and preview supported textures, sprites, meshes, materials, audio, text, and metadata.
- Play Spine binary skeletons for runtime versions 3.8.x, 4.0.x, 4.1.x, and 4.2.x when their atlas and texture pages are present in the bundle (Pro feature: requires sign-in and `$4.99` one-time access via Ko-fi, unlocked via Clerk `publicMetadata: { paid: true }`).
- Use the Spine player controls for play/pause, timeline scrubbing, playback speed, animation and skin selection, debug rendering, and fullscreen.
- Orbit, zoom, and pan 3D previews; toggle wireframe, grid, and axes.
- Search and filter assets, inspect dependencies, and select assets for export.
- Export single assets or ZIP archives with an optional extraction report.
- Run CPU-intensive parsing in a Web Worker with progress and cancellation support.
- Use Clerk sign-in and account controls when a publishable key is configured. Standard bundle inspection, previews, and exports remain public; only the Spine animation viewer requires signing in with Pro access.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for parsing boundaries, preview lifecycle, and security details.

## Requirements

- Node.js 20.19+ or 22.12+.
- npm.
- A modern browser with ES modules and WebGL support for 3D previews.

## Local development

```bash
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open the Vite URL printed in the terminal. The Clerk key is optional for local use. Without one, the app remains usable and shows where to configure authentication.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | No | Public Clerk publishable key (`pk_test_...` locally, `pk_live_...` on Vercel). |
| `VITE_KOFI_URL` | No | Optional Ko-fi URL override (defaults to `https://ko-fi.com/twixies`). |
| `VITE_BASE_PATH` | No | Vite asset base path. Defaults to `/`; set to the project path for GitHub project Pages. |

Add your local Clerk publishable key to `.env.local`:

```env
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_local_publishable_key
```

Never put `CLERK_SECRET_KEY` or other private credentials in `VITE_` or `NEXT_PUBLIC_` variables, as Vite exposes them to the browser.

## Clerk setup

1. Create or select a Clerk application in the Clerk Dashboard.
2. Copy your local publishable key (`pk_test_...`) into `.env.local` as `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`.
3. Restart the Vite development server.
4. Configure allowed origins and sign-in methods in the Clerk Dashboard.
5. To unlock the Pro Spine animation viewer for a user after payment, set `{"paid": true}` in that user's Clerk `publicMetadata`.

Clerk integration is client-side. `ClerkProvider` is mounted only when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is present and valid. Signed-out users see sign-in and sign-up buttons; signed-in users see the account menu, a **Pro** badge when `publicMetadata.paid === true`, and an explicit sign-out button. These controls are loaded on demand. A missing key does not block standard bundle inspection or exports, though signing in is required to pay for or play Spine animations.

For production on Vercel (`https://twixies.vercel.app`), set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (`pk_live_...`) in Vercel's **Project Settings > Environment Variables** and add `https://twixies.vercel.app` to your Clerk Dashboard allowed origins. The publishable key is public; do not add a Clerk secret key to `VITE_` or `NEXT_PUBLIC_` variables or GitHub Actions.

## UI components and styling

The interface uses React, TypeScript, Tailwind CSS v4, and locally owned shadcn/ui components. Components are in `src/components/ui`; shared colors, radii, and layout styles are in `src/index.css`. Geist is bundled locally through `@fontsource-variable/geist`. Lucide React supplies the icon set.

## Commands

```bash
npm run dev        # Start Vite for local development
npm run typecheck  # Type-check the React and TypeScript application
npm test           # Run parser, extraction, export, and loader tests
npm run build      # Type-check and create the static dist/ output
npm run preview    # Preview the production build locally
```

For an offline static preview after building, `python server.py` serves `dist/` at `http://localhost:8080`.

The binary parsing and extraction modules remain JavaScript ES modules. The React application and app state are TypeScript; this keeps the tested parser implementation intact while adding a typed UI layer.

## Vercel & GitHub Pages deployment

Twixie is configured for **Vercel** (`https://twixies.vercel.app`) with a **GitHub Pages** migration notice (`.github/workflows/deploy.yml`).

### Vercel (`twixies.vercel.app`)

The repository includes `vercel.json`, which runs `npm run build` (`tsc --noEmit && vite build`), outputs `dist/`, and serves from `/`.

1. Import the repository in Vercel (Framework Preset: **Vite**).
2. In Vercel **Project Settings > Environment Variables**, set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (`pk_live_...`) and `CLERK_SECRET_KEY` (`sk_live_...`, used server-side only by `api/clerk-proxy.ts` to proxy `/__clerk/*` requests to Clerk's Frontend API).
3. In your production Clerk Dashboard, set the app-origin proxy URL to `https://twixies.vercel.app/__clerk` and add `https://twixies.vercel.app` to allowed origins / domains.

### GitHub Pages (redirect page only)

The repository includes `.github/workflows/deploy.yml`, which deploys only the static redirect page (`.github/pages/index.html`) to GitHub Pages on pushes to `main` without running a Node/Vite build. Visitors arriving on `dwaynejhonson69.github.io/twixie` see a notice dialog stating that the app is now at `https://twixies.vercel.app/` (and that accounts and Pro access work as they are) with a **Go there** button.

The build is static and needs no server-side runtime.

## Supported formats and limitations

- Bundle containers: UnityFS, UnityWeb, and UnityRaw. UnityArchive is detected but not unpacked.
- Compression: none, LZMA, LZ4, and LZ4HC. LZHAM is unsupported.
- Textures: common uncompressed, DXT, and ETC formats. ASTC, BC6H, BC7, PVRTC, and crunched formats are metadata-only.
- Mesh, Sprite, and Material extraction requires embedded TypeTree metadata.
- Browser audio playback depends on the extracted codec. Unsupported FMOD codecs can still be downloaded when the source bytes are available.
- Spine playback requires a matching `.skel`, `.atlas`, and every texture page referenced by that atlas. Binary skeletons are preserved byte-for-byte when previewed or exported. Other Spine runtime versions are not supported.

The official Spine Runtimes have a separate license from Twixie. Each product user must have a Spine Editor license unless the developer meets the applicable Spine Editor License Agreement terms. Runtime license notices are included under `public/licenses/spine/` in the deployed output; review the terms before redistributing this application.

## Sponsor & Funding

Support Twixie or unlock the Pro Spine animation viewer (one-time `$4.99` payment) on Ko-fi:

- **Ko-fi**: https://ko-fi.com/twixies

You must be signed in before paying or playing animations, access may take some time to activate, and the service is provided as-is without any guarantee or liability to keep it running indefinitely.

## License

Twixie is provided under the MIT License. See [LICENSE](LICENSE) and [vendor/LICENSES.md](vendor/LICENSES.md). Users are responsible for ensuring they have the rights to inspect any files they load.
