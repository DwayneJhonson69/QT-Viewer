import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  Boxes,
  Eye,
  FileArchive,
  FolderOpen,
  LoaderCircle,
  Search,
  ShieldCheck,
} from "lucide-react";
import { AssetBrowser } from "@/components/AssetBrowser";
import { AssetPreview } from "@/components/AssetPreview";
import { AppHeader } from "@/components/layout/AppHeader";
import { ObjectInspector } from "@/components/ObjectInspector";
import { TermsDialog } from "@/components/TermsDialog";
import { config } from "@/lib/config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { getActiveBundle, getFilteredAssets, createAppState } from "@/app/state";
import { BundleLoader } from "@/app/bundle-loader.js";
import { downloadAssetsZip, downloadSingleAsset, sanitizeFilename } from "@/export/export-manager.js";
import type { AppState, AssetRecord, AuthState, ParsedBundle } from "@/types";

type MobilePanel = "browser" | "preview" | "inspector";

const loadingStages = [
  ["reading", "Reading file"],
  ["identifying", "Identifying format"],
  ["decompressing", "Decompressing bundle"],
  ["parsing_serialized", "Parsing serialized files"],
  ["extracting", "Extracting assets"],
  ["ready", "Ready"],
] as const;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    return String(error.code);
  }
  return undefined;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getErrorTitle(error: unknown): string {
  return error instanceof Error && error.name === "UnsupportedFormatError"
    ? "Unsupported bundle format"
    : "Unable to parse AssetBundle";
}

function makeExportContext(bundle: ParsedBundle) {
  return { bundles: [bundle.bundle], assets: bundle.assets };
}

export default function App({ auth }: { auth: AuthState }) {
  const [state, setState] = useState<AppState>(createAppState);
  const [loader] = useState(() => new BundleLoader());
  const [includeReport, setIncludeReport] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("preview");
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [announcementIsError, setAnnouncementIsError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const announcementTimer = useRef<number | null>(null);

  const announce = (message: string, isError = false) => {
    if (announcementTimer.current !== null) {
      window.clearTimeout(announcementTimer.current);
    }
    setAnnouncement(message);
    setAnnouncementIsError(isError);
    announcementTimer.current = window.setTimeout(() => {
      setAnnouncement("");
      announcementTimer.current = null;
    }, 5000);
  };

  const activeBundle = getActiveBundle(state);
  const selectedAsset = activeBundle?.assetsById.get(state.selectedAssetId ?? "") ?? null;
  const filteredAssets = useMemo(
    () => getFilteredAssets(state),
    [state.bundles, state.activeBundleIdx, state.filters],
  );
  const visibleAssets = filteredAssets.slice(0, state.visibleLimit);
  const selectedCount = state.checkedAssetIds.size;
  const exportableCount = activeBundle?.assets.filter((asset) => asset.extracted).length ?? 0;

  const loadSingleBundleFile = useCallback(async (file: File) => {
    setState((previous) => ({
      ...previous,
      error: null,
      loading: { active: true, stage: "reading", percent: 2, detail: `Reading ${file.name}...` },
    }));

    try {
      const parsed = await loader.loadFile(file, (stage: string, percent: number, detail: string) => {
        setState((previous) => ({
          ...previous,
          loading: { active: true, stage, percent, detail: detail || "" },
        }));
      });

      const parsedBundle: ParsedBundle = {
        ...parsed,
        assetsById: new Map<string, AssetRecord>(
          parsed.assets.map((asset: AssetRecord): [string, AssetRecord] => [asset.id, asset]),
        ),
      };

      const defaultAsset =
        parsedBundle.assets.find((asset) => asset.extracted && asset.previewData.kind === "spine-skeleton") ??
        parsedBundle.assets[0] ??
        null;

      setState((previous) => ({
        ...previous,
        bundles: [...previous.bundles, parsedBundle],
        activeBundleIdx: previous.bundles.length,
        selectedAssetId: defaultAsset?.id ?? null,
        checkedAssetIds: new Set<string>(),
        filters: { query: "", serializedFile: "all", status: "all", category: "All" },
        visibleLimit: 250,
        loading: { active: false, stage: null, percent: 100, detail: "" },
        error: null,
      }));
      setMobilePanel("preview");
      announce(`Loaded ${file.name} with ${parsedBundle.assets.length} objects.`);
    } catch (error) {
      const message = getErrorMessage(error);
      const cancelled = getErrorCode(error) === "CANCELLED";
      setState((previous) => ({
        ...previous,
        loading: { ...previous.loading, active: false },
        error: cancelled
          ? null
          : { title: getErrorTitle(error), message },
      }));
      announce(
        cancelled ? "Bundle loading cancelled." : `Error loading ${file.name}: ${message}`,
        !cancelled,
      );
    }
  }, [loader]);

  const handleFiles = useCallback(async (files: ArrayLike<File>) => {
    for (const file of Array.from(files)) {
      await loadSingleBundleFile(file);
    }
  }, [loadSingleBundleFile]);

  useEffect(() => () => loader.cancel(), [loader]);
  useEffect(() => () => {
    if (announcementTimer.current !== null) {
      window.clearTimeout(announcementTimer.current);
    }
  }, []);

  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDraggingFiles(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (Array.from(event.dataTransfer?.types ?? []).includes("Files")) event.preventDefault();
    };
    const onDragLeave = (event: DragEvent) => {
      if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDraggingFiles(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDraggingFiles(false);
      if (event.dataTransfer?.files.length) void handleFiles(event.dataTransfer.files);
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleFiles]);

  const updateFilters = (filters: Partial<AppState["filters"]>) => {
    setState((previous) => ({
      ...previous,
      filters: { ...previous.filters, ...filters },
      visibleLimit: 250,
    }));
  };

  const selectAsset = (assetId: string) => {
    setState((previous) => ({ ...previous, selectedAssetId: assetId }));
    setMobilePanel("preview");
  };

  const selectDependency = (serializedFile: string, pathId: string | number | bigint) => {
    const target = activeBundle?.assets.find(
      (asset) => asset.serializedFile === serializedFile && asset.pathId === String(pathId),
    );
    if (target) selectAsset(target.id);
  };

  const toggleAsset = (assetId: string, checked: boolean) => {
    setState((previous) => {
      const checkedAssetIds = new Set(previous.checkedAssetIds);
      if (checked) checkedAssetIds.add(assetId);
      else checkedAssetIds.delete(assetId);
      return { ...previous, checkedAssetIds };
    });
  };

  const toggleFilteredAssets = (checked: boolean) => {
    setState((previous) => {
      const checkedAssetIds = new Set(previous.checkedAssetIds);
      for (const asset of filteredAssets) {
        if (!asset.extracted) continue;
        if (checked) checkedAssetIds.add(asset.id);
        else checkedAssetIds.delete(asset.id);
      }
      return { ...previous, checkedAssetIds };
    });
  };

  const exportAsset = (asset: AssetRecord) => {
    try {
      downloadSingleAsset(asset);
      announce(`Exported ${asset.name}.`);
    } catch (error) {
      announce(`Export failed: ${getErrorMessage(error)}`, true);
    }
  };

  const exportSelected = () => {
    if (!activeBundle) return;
    const targets = activeBundle.assets.filter((asset) => state.checkedAssetIds.has(asset.id));
    const stem = sanitizeFilename(activeBundle.bundle.fileName.replace(/\.(unity3d|bundle|assets)$/i, ""));
    try {
      downloadAssetsZip(
        targets,
        makeExportContext(activeBundle),
        `${stem}_selected.zip`,
        includeReport,
      );
      announce(`Exported ${targets.length} selected assets.`);
    } catch (error) {
      announce(`Export failed: ${getErrorMessage(error)}`, true);
    }
  };

  const exportAll = () => {
    if (!activeBundle) return;
    const stem = sanitizeFilename(activeBundle.bundle.fileName.replace(/\.(unity3d|bundle|assets)$/i, ""));
    try {
      downloadAssetsZip(
        activeBundle.assets,
        makeExportContext(activeBundle),
        `${stem}_extracted.zip`,
        includeReport,
      );
      announce(`Exported bundle archive for ${activeBundle.bundle.fileName}.`);
    } catch (error) {
      announce(`Export failed: ${getErrorMessage(error)}`, true);
    }
  };

  const cancelLoading = () => {
    loader.cancel();
    setState((previous) => ({
      ...previous,
      loading: { ...previous.loading, active: false },
    }));
    announce("Bundle loading cancelled.");
  };

  const clearWorkspace = () => {
    loader.cancel();
    setState(createAppState());
    setMobilePanel("browser");
    announce("Workspace cleared.");
  };

  const selectBundle = (index: number) => {
    const bundle = state.bundles[index];
    setState((previous) => ({
      ...previous,
      activeBundleIdx: index,
      selectedAssetId: bundle?.assets[0]?.id ?? null,
      checkedAssetIds: new Set<string>(),
      visibleLimit: 250,
    }));
  };

  const activeStageIndex = loadingStages.findIndex(([stage]) => stage === state.loading.stage);

  return (
    <div className="app-shell">
      <AppHeader
        state={state}
        activeBundle={activeBundle}
        authError={config.clerkKeyError}
        selectedCount={selectedCount}
        exportableCount={exportableCount}
        includeReport={includeReport}
        announcement={announcement}
        announcementIsError={announcementIsError}
        fileInputRef={fileInputRef}
        onOpen={() => fileInputRef.current?.click()}
        onFilesSelected={(files) => void handleFiles(files)}
        onCancel={cancelLoading}
        onClear={clearWorkspace}
        onSelectBundle={selectBundle}
        onExportSelected={exportSelected}
        onExportAll={exportAll}
        onIncludeReportChange={setIncludeReport}
      />

      <main id="workspace-grid">
        <AssetBrowser
          state={state}
          bundle={activeBundle}
          filteredAssets={filteredAssets}
          visibleAssets={visibleAssets}
          mobileActive={mobilePanel === "browser"}
          onSearch={(query) => updateFilters({ query })}
          onSerializedFileChange={(serializedFile) => updateFilters({ serializedFile })}
          onStatusChange={(status) => updateFilters({ status })}
          onCategoryChange={(category) => updateFilters({ category })}
          onSelectAsset={selectAsset}
          onToggleAsset={toggleAsset}
          onToggleFiltered={toggleFilteredAssets}
          onShowMore={() => setState((previous) => ({ ...previous, visibleLimit: previous.visibleLimit + 250 }))}
        />

        <section
          id="preview-pane"
          className="workspace-pane preview-pane"
          data-mobile-active={mobilePanel === "preview"}
          aria-label="Asset Preview"
          tabIndex={-1}
        >
          <div className="preview-context">
            <div className="preview-context-title">
              <Eye aria-hidden="true" size={15} />
              <span>{selectedAsset?.name ?? "Preview"}</span>
            </div>
            {selectedAsset && (
              <Badge variant="outline">{selectedAsset.className}</Badge>
            )}
          </div>
          {state.loading.active ? (
            <div className="center-state">
              <Card className="state-card loading-card">
                <CardHeader>
                  <div className="state-icon"><LoaderCircle className="animate-spin" aria-hidden="true" /></div>
                  <CardTitle>Processing AssetBundle</CardTitle>
                  <CardDescription>{state.loading.detail || state.loading.stage || "Preparing parser"}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Progress value={Math.max(0, Math.min(100, state.loading.percent))} aria-label="Bundle parsing progress" />
                  <ol className="stage-list">
                    {loadingStages.map(([stage, label], index) => (
                      <li
                        key={stage}
                        className={index < activeStageIndex ? "is-done" : index === activeStageIndex ? "is-active" : ""}
                      >
                        {label}
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            </div>
          ) : state.error ? (
            <div className="center-state">
              <Card className="state-card error-card" role="alert">
                <CardHeader>
                  <div className="state-icon state-icon-error"><AlertCircle aria-hidden="true" /></div>
                  <CardTitle>{state.error.title}</CardTitle>
                  <CardDescription>{state.error.message}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button variant="outline" onClick={() => setState((previous) => ({ ...previous, error: null }))}>
                    Dismiss
                  </Button>
                </CardContent>
              </Card>
            </div>
          ) : selectedAsset ? (
            <AssetPreview
              asset={selectedAsset}
              bundleAssets={activeBundle?.assets ?? []}
              auth={auth}
              authError={config.clerkKeyError}
              onOpenTerms={() => setTermsOpen(true)}
            />
          ) : activeBundle ? (
            <div className="center-state">
              <div className="pane-empty preview-empty">
                <Search aria-hidden="true" size={24} />
                <h2>Select an asset to preview</h2>
                <p>Choose an object in the browser to inspect its image, mesh, audio, text, or metadata.</p>
                <Button variant="outline" onClick={() => setMobilePanel("browser")}>
                  Browse assets
                </Button>
              </div>
            </div>
          ) : (
            <div className="center-state">
              <Card className="state-card welcome-card">
                <CardHeader>
                  <div className="welcome-mark">
                    <img
                      src={`${import.meta.env.BASE_URL}Glossy%20Twixie%20Cube%20Mascot%20Logo.png`}
                      alt=""
                    />
                  </div>
                  <CardTitle>Explore a Unity bundle</CardTitle>
                  <CardDescription>
                    Open a local .unity3d, .bundle, or .assets file to inspect its contents.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button onClick={() => fileInputRef.current?.click()}>
                    <FolderOpen aria-hidden="true" />
                    Choose local files
                  </Button>
                  <ul className="capability-list">
                    <li><Boxes aria-hidden="true" /><span>Browse extracted objects and metadata</span></li>
                    <li><Archive aria-hidden="true" /><span>Preview supported textures, meshes, audio, and text</span></li>
                    <li><ShieldCheck aria-hidden="true" /><span>Parsing stays on this device. Files are not uploaded.</span></li>
                  </ul>
                  <p className="drop-hint">
                    You can also drop bundle files anywhere in this window.{" "}
                    <button type="button" className="terms-link-btn" onClick={() => setTermsOpen(true)}>
                      Terms and Conditions
                    </button>
                  </p>
                </CardContent>
              </Card>
            </div>
          )}
        </section>

        <ObjectInspector
          asset={selectedAsset}
          bundle={activeBundle?.bundle ?? null}
          formatBytes={formatBytes}
          onSelectDependency={selectDependency}
          onExportAsset={exportAsset}
          mobileActive={mobilePanel === "inspector"}
        />
      </main>

      <nav className="mobile-navigation" aria-label="Workspace panels">
        <Button
          variant={mobilePanel === "browser" ? "secondary" : "ghost"}
          size="sm"
          aria-current={mobilePanel === "browser" ? "page" : undefined}
          onClick={() => setMobilePanel("browser")}
        >
          <FileArchive aria-hidden="true" />
          Browse
        </Button>
        <Button
          variant={mobilePanel === "preview" ? "secondary" : "ghost"}
          size="sm"
          aria-current={mobilePanel === "preview" ? "page" : undefined}
          onClick={() => setMobilePanel("preview")}
        >
          <Eye aria-hidden="true" />
          Preview
        </Button>
        <Button
          variant={mobilePanel === "inspector" ? "secondary" : "ghost"}
          size="sm"
          aria-current={mobilePanel === "inspector" ? "page" : undefined}
          onClick={() => setMobilePanel("inspector")}
        >
          <Boxes aria-hidden="true" />
          Inspect
        </Button>
      </nav>

      {draggingFiles && (
        <div className="drop-overlay" aria-live="polite">
          <div className="drop-overlay-card">
            <FileArchive aria-hidden="true" size={24} />
            <span>Drop Unity AssetBundle files to inspect locally</span>
          </div>
        </div>
      )}
      <TermsDialog open={termsOpen} onClose={() => setTermsOpen(false)} />
      <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
    </div>
  );
}
