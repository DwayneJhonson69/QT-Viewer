import { useEffect, useRef, useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { SpineProGate } from "@/components/SpineProGate";
import { mountAudioPreview } from "../previewers/audio-preview.js";
import { mountMetadataPreview } from "../previewers/metadata-preview.js";
import { mountTextPreview } from "../previewers/text-preview.js";
import { mountTexturePreview } from "../previewers/texture-preview.js";
import type { AssetRecord, AuthState } from "@/types";

interface AssetPreviewProps {
  asset: AssetRecord;
  bundleAssets: AssetRecord[];
  auth: AuthState;
  authError: string | null;
  onOpenTerms: () => void;
}

export function AssetPreview({
  asset,
  bundleAssets,
  auth,
  authError,
  onOpenTerms,
}: AssetPreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const disposeRef = useRef<(() => void) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isSpineSkeleton = asset.extracted && asset.previewData.kind === "spine-skeleton";
  const spineUnlocked = auth.isLoaded && auth.isSignedIn && auth.isPaid;
  const blockedBySpineGate = isSpineSkeleton && !spineUnlocked;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    if (blockedBySpineGate) {
      disposeRef.current?.();
      disposeRef.current = null;
      host.replaceChildren();
      setLoading(false);
      setError(null);
      return;
    }

    let active = true;
    const abortController = new AbortController();
    setLoading(true);
    setError(null);
    host.replaceChildren();

    const mount = async () => {
      try {
        const kind = asset.previewData.kind;
        let dispose: () => void;

        if (asset.extracted && kind === "texture") {
          dispose = mountTexturePreview(host, asset);
        } else if (asset.extracted && kind === "mesh") {
          const previewer = await import("../previewers/mesh-preview.js");
          if (!active) return;
          dispose = previewer.mountMeshPreview(host, asset);
        } else if (asset.extracted && kind === "material") {
          const previewer = await import("../previewers/mesh-preview.js");
          if (!active) return;
          dispose = previewer.mountMaterialPreview(host, asset);
        } else if (asset.extracted && kind === "audio") {
          dispose = mountAudioPreview(host, asset);
        } else if (asset.extracted && kind === "spine-skeleton") {
          const previewer = await import("../previewers/spine-preview");
          if (!active) return;
          dispose = await previewer.mountSpinePreview(host, asset, bundleAssets, abortController.signal);
        } else if (asset.extracted && kind === "text") {
          dispose = mountTextPreview(host, asset);
        } else {
          dispose = mountMetadataPreview(host, asset);
        }

        if (!active) {
          dispose();
          return;
        }
        disposeRef.current = dispose;
        setLoading(false);
      } catch (previewError) {
        if (!active) return;
        setError(previewError instanceof Error ? previewError.message : String(previewError));
        setLoading(false);
      }
    };

    void mount();

    return () => {
      active = false;
      abortController.abort();
      disposeRef.current?.();
      disposeRef.current = null;
      host.replaceChildren();
    };
  }, [asset, bundleAssets, blockedBySpineGate]);

  if (blockedBySpineGate) {
    return (
      <div className="asset-preview-shell">
        <SpineProGate
          assetName={asset.name}
          auth={auth}
          authError={authError}
          onOpenTerms={onOpenTerms}
        />
        <div className="preview-mount sr-only" ref={hostRef} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="asset-preview-shell">
      {loading && (
        <div className="preview-loading" role="status">
          <LoaderCircle className="animate-spin" aria-hidden="true" size={18} />
          <span>Preparing preview</span>
        </div>
      )}
      {error && (
        <div className="preview-error" role="alert">
          <AlertCircle aria-hidden="true" size={18} />
          <div>
            <strong>Preview unavailable</strong>
            <p>{error}</p>
          </div>
        </div>
      )}
      <div className="preview-mount" ref={hostRef} aria-hidden={loading || !!error} />
    </div>
  );
}
