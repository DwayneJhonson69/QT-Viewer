import spine38CssUrl from "../../vendor/spine/3.8/spine-player.css?url";
import spine38RuntimeUrl from "../../vendor/spine/3.8/spine-player.js?url";
import {
  detectSpineVersion,
  findSpineCompanions,
  recomputeScaledAtlasMeshes,
  rescaleAtlasTextForTextures,
} from "../parsers/spine-utils.js";
import type { AssetRecord } from "../types";

export { detectSpineVersion, findSpineCompanions };

type SpineRuntimeVersion = "3.8" | "4.0" | "4.1" | "4.2";

interface SpinePlayerInstance {
  dispose?: () => void;
  stopRendering?: () => void;
  sceneRenderer?: { dispose?: () => void } | null;
  assetManager?: { dispose?: () => void } | null;
  skeleton?: { data?: unknown } | null;
}

interface SpinePlayerConfig {
  skelUrl?: string;
  binaryUrl?: string;
  atlasUrl: string;
  rawDataURIs: Record<string, string>;
  showControls: boolean;
  premultipliedAlpha: boolean;
  alpha: boolean;
  backgroundColor: string;
  preserveDrawingBuffer: boolean;
  success?: (player: unknown) => void;
  error?: (player: unknown, message: string) => void;
}

interface SpinePlayerConstructor {
  new (parent: HTMLElement, config: SpinePlayerConfig): SpinePlayerInstance;
}

interface Spine38Namespace {
  SpinePlayer?: SpinePlayerConstructor;
}

declare global {
  interface Window {
    spine?: Spine38Namespace;
  }
}

let spine38RuntimePromise: Promise<SpinePlayerConstructor> | null = null;

export async function mountSpinePreview(
  host: HTMLElement,
  skeleton: AssetRecord,
  assets: AssetRecord[],
  signal: AbortSignal,
): Promise<() => void> {
  const bytes = skeleton.exportBytes;
  if (!bytes) throw new Error("This Spine skeleton has no binary data to play.");

  const version = detectSpineVersion(bytes);
  if (!isSpineRuntimeVersion(version)) {
    throw new Error(
      `Spine data version ${version ?? "unknown"} is not supported. Supported versions are 3.8.x, 4.0.x, 4.1.x, and 4.2.x.`,
    );
  }

  const { atlas, textures } = findSpineCompanions(skeleton, assets);
  const atlasBytes = atlas.exportBytes;
  if (!atlasBytes) throw new Error("The Spine atlas has no extractable text data.");

  await ensureSpineStyles(version);
  const Player = await loadPlayer(version);
  if (signal.aborted) return () => {};

  const playerHost = document.createElement("div");
  playerHost.className = "spine-player-host";
  const errorMessage = document.createElement("p");
  errorMessage.className = "spine-preview-error";
  errorMessage.setAttribute("role", "alert");
  const objectUrls: string[] = [];
  let player: SpinePlayerInstance | null = null;
  let disposed = false;

  const createObjectUrl = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    objectUrls.push(url);
    return url;
  };
  const showError = (message: string) => {
    if (disposed || signal.aborted) return;
    errorMessage.textContent = `Unable to play Spine animation: ${message}`;
    if (!errorMessage.isConnected) host.appendChild(errorMessage);
  };

  const rawAtlasText = new TextDecoder("utf-8").decode(atlasBytes);
  const atlasText = version === "3.8"
    ? rescaleAtlasTextForTextures(rawAtlasText, textures)
    : rawAtlasText;
  const effectiveAtlasBytes = version === "3.8"
    ? new TextEncoder().encode(atlasText)
    : atlasBytes;

  const skeletonUrl = createObjectUrl(new Blob([toArrayBufferView(bytes)], { type: "application/octet-stream" }));
  const atlasUrl = createObjectUrl(new Blob([toArrayBufferView(effectiveAtlasBytes)], { type: "text/plain" }));
  // AssetManager resolves atlas page names relative to atlasUrl's directory (the blob origin prefix).
  const slashIndex = atlasUrl.lastIndexOf("/");
  const atlasDir = slashIndex >= 0 ? atlasUrl.slice(0, slashIndex + 1) : "";
  const rawDataURIs: Record<string, string> = {};
  for (const [pageName, texture] of textures) {
    if (!texture.exportBytes) continue;
    const textureUrl = createObjectUrl(
      new Blob([toArrayBufferView(texture.exportBytes)], { type: texture.mimeType || "image/png" }),
    );
    rawDataURIs[pageName] = textureUrl;
    if (atlasDir) rawDataURIs[`${atlasDir}${pageName}`] = textureUrl;
  }

  playerHost.style.width = "100%";
  playerHost.style.height = "100%";
  host.replaceChildren(playerHost);

  try {
    const config: SpinePlayerConfig = {
      ...(version === "3.8" ? { skelUrl: skeletonUrl } : { binaryUrl: skeletonUrl }),
      atlasUrl,
      rawDataURIs,
      showControls: true,
      premultipliedAlpha: /(?:^|\n)\s*pma:\s*true\b/i.test(atlasText),
      alpha: true,
      backgroundColor: "#15151c",
      preserveDrawingBuffer: false,
      success: (instance: unknown) => {
        if (disposed || signal.aborted) return;
        if (hasSkeletonData(instance)) {
          recomputeScaledAtlasMeshes(instance.skeleton.data);
        }
      },
      error: (_instance: unknown, message: string) => showError(message),
    };
    player = new Player(playerHost, config);
  } catch (error) {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    throw error;
  }

  return () => {
    disposed = true;
    const canvas = playerHost.querySelector("canvas");
    player?.stopRendering?.();
    if (player?.dispose) {
      player.dispose();
    } else if (player) {
      player.sceneRenderer?.dispose?.();
      player.assetManager?.dispose?.();
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    player = null;
    for (const url of objectUrls) URL.revokeObjectURL(url);
    playerHost.replaceChildren();
    errorMessage.remove();
  };
}

function hasSkeletonData(value: unknown): value is { skeleton: { data: unknown } } {
  if (typeof value !== "object" || value === null || !("skeleton" in value)) return false;
  const { skeleton } = value;
  return typeof skeleton === "object" && skeleton !== null && "data" in skeleton && skeleton.data !== undefined;
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

function isSpineRuntimeVersion(version: string | null): version is SpineRuntimeVersion {
  return version === "3.8" || version === "4.0" || version === "4.1" || version === "4.2";
}

async function ensureSpineStyles(version: SpineRuntimeVersion): Promise<void> {
  const cssUrl = version === "3.8"
    ? spine38CssUrl
    : version === "4.0"
      ? (await import("@esotericsoftware/spine-player-4.0/dist/spine-player.css?url")).default
      : version === "4.1"
        ? (await import("@esotericsoftware/spine-player-4.1/dist/spine-player.css?url")).default
        : (await import("@esotericsoftware/spine-player-4.2/dist/spine-player.css?url")).default;

  const activeId = `spine-player-style-${version.replace(".", "-")}`;
  for (const existing of document.querySelectorAll<HTMLLinkElement>("link[data-spine-player-style]")) {
    existing.disabled = existing.id !== activeId;
  }

  const existingLink = document.getElementById(activeId) as HTMLLinkElement | null;
  if (existingLink) {
    existingLink.disabled = false;
    return;
  }

  await new Promise<void>((resolve) => {
    const link = document.createElement("link");
    link.id = activeId;
    link.rel = "stylesheet";
    link.href = cssUrl;
    link.dataset.spinePlayerStyle = version;
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });
}

async function loadPlayer(version: SpineRuntimeVersion): Promise<SpinePlayerConstructor> {
  if (version === "3.8") {
    if (!spine38RuntimePromise) {
      spine38RuntimePromise = new Promise<SpinePlayerConstructor>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = spine38RuntimeUrl;
        script.async = true;
        script.onload = () => {
          const Player = window.spine?.SpinePlayer;
          if (Player) resolve(Player);
          else reject(new Error("The Spine 3.8 runtime did not expose its player."));
        };
        script.onerror = () => reject(new Error("The official Spine 3.8 runtime could not be loaded."));
        document.head.appendChild(script);
      }).catch((error: unknown) => {
        spine38RuntimePromise = null;
        throw error;
      });
    }
    return spine38RuntimePromise;
  }

  if (version === "4.0") {
    return (await import("@esotericsoftware/spine-player-4.0")).SpinePlayer;
  }
  if (version === "4.1") {
    return (await import("@esotericsoftware/spine-player-4.1")).SpinePlayer;
  }
  return (await import("@esotericsoftware/spine-player-4.2")).SpinePlayer;
}
