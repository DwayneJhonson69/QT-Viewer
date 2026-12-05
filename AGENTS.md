# Twixie project instructions

## Project overview

- Name: Twixie.
- Purpose: inspect, preview, and export Unity AssetBundle contents locally in the browser.
- Stack: React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, Lucide React, Clerk, and the existing JavaScript parsing modules.
- Hosting: static Vite build on GitHub Pages using GitHub Actions. No backend is required.
- Scope: this repository is a Unity AssetBundle inspector. Do not assume it contains a Spline scene viewer or add one without a separate request.

## Architecture

- `src/main.tsx` mounts the app. A valid Clerk publishable key enables the lazy-loaded Clerk provider; otherwise the viewer runs without authentication.
- `src/App.tsx` owns workspace state, file loading, drag and drop, selection, filtering, and export actions.
- `src/components/AssetBrowser.tsx`, `AssetPreview.tsx`, `ObjectInspector.tsx`, and `layout/AppHeader.tsx` separate the primary UI surfaces.
- `src/components/ui/` contains locally owned shadcn/ui components. Tailwind tokens and legacy previewer styles live in `src/index.css`.
- `src/app/bundle-loader.js` dispatches parsing to `src/workers/parser-worker.js` and falls back to the main thread if worker initialization fails.
- `src/core/`, `src/parsers/`, `src/previewers/`, and `src/export/` are the established JavaScript parsing, decoding, preview, and export layers. Keep binary parsing separate from React rendering.
- Imperative previewers mount into the React-owned preview host and must be disposed when the selected asset changes or the host unmounts.
- `src/lib/config.ts` validates public client configuration. Only `VITE_` values may be read by browser code; never expose or commit secret keys.
- Vite builds static output to `dist/`. `VITE_BASE_PATH` defaults to `/`; GitHub project Pages uses `/<repository-name>/`, and custom domains use `/`.

## Development guidelines

- Keep TypeScript strict for new React code. Use explicit interfaces for UI boundaries and avoid unnecessary casts.
- Preserve existing bundle formats, parser limits, extraction behavior, export behavior, and error messages unless a requested change requires otherwise.
- Treat bundle contents as untrusted. Never execute extracted scripts or inject bundle strings as raw HTML.
- Surface loading, parse, preview, and export failures in the UI. Do not silently hide errors.
- Keep Worker, event listener, animation-frame, object-URL, and WebGL cleanup paired with initialization.
- Use stable React state updates and derive filtered data during render. Avoid module-level mutable UI state.
- Keep source modules and component names descriptive. Use PascalCase for React components and camelCase for functions and variables.
- Add focused tests for new behavior. Run `npm test`, `npm run typecheck`, and `npm run build` for application changes.

## UI guidelines

- Dark theme is the default and is implemented through CSS variables and Tailwind semantic tokens.
- Use shadcn/ui for standard interactive controls and customize them to match Twixie's neutral dark surfaces and restrained purple accent.
- Use Tailwind utilities for component layout and the shared CSS file for workspace geometry and imperative previewer classes.
- Keep contrast, visible keyboard focus, accessible labels, responsive layouts, and reduced-motion behavior.
- Do not add a second component library without a clear need.
- Keep large bundle contents scrollable within their panels. Preserve a usable mobile route to browsing, previewing, and inspecting.

## Commands

- Install dependencies: `npm ci`
- Start development: `npm run dev`
- Type-check: `npm run typecheck`
- Test parsing and export: `npm test`
- Build production files: `npm run build`
- Preview the build: `npm run preview`
- Deploy: GitHub Actions deploys the `dist/` directory after a push to `main` once Pages is configured. Do not push or deploy without user permission.

## Important rules

- Preserve existing functionality and inspect the current implementation before changing parser behavior.
- Standard asset inspection, non-Spine previews, and raw exports must remain public; Clerk sign-in plus `publicMetadata.paid === true` gates only the Spine animation viewer.
- Never add Clerk secret keys to source code, `VITE_` variables, or committed files.
- Keep GitHub Pages and Netlify compatibility. Use `/` for Netlify/custom domains and `/<repository-name>/` for project Pages.
- Update this file when the architecture or development conventions materially change.
