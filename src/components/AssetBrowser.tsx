import { useMemo } from "react";
import { Crown, FileArchive, Play, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AppState, AssetRecord, ParsedBundle } from "@/types";

interface AssetBrowserProps {
  state: AppState;
  bundle: ParsedBundle | null;
  filteredAssets: AssetRecord[];
  visibleAssets: AssetRecord[];
  mobileActive: boolean;
  onSearch: (query: string) => void;
  onSerializedFileChange: (file: string) => void;
  onStatusChange: (status: AppState["filters"]["status"]) => void;
  onCategoryChange: (category: string) => void;
  onSelectAsset: (assetId: string) => void;
  onToggleAsset: (assetId: string, checked: boolean) => void;
  onToggleFiltered: (checked: boolean) => void;
  onShowMore: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AssetBrowser({
  state,
  bundle,
  filteredAssets,
  visibleAssets,
  mobileActive,
  onSearch,
  onSerializedFileChange,
  onStatusChange,
  onCategoryChange,
  onSelectAsset,
  onToggleAsset,
  onToggleFiltered,
  onShowMore,
}: AssetBrowserProps) {
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set("All", bundle?.assets.length ?? 0);
    for (const asset of bundle?.assets ?? []) {
      counts.set(asset.category, (counts.get(asset.category) ?? 0) + 1);
    }
    return [...counts.entries()];
  }, [bundle]);

  const spineSkeletons = useMemo(
    () => (bundle?.assets ?? []).filter((asset) => asset.extracted && asset.previewData.kind === "spine-skeleton"),
    [bundle],
  );

  const extractableFiltered = filteredAssets.filter((asset) => asset.extracted);
  const selectedFiltered = extractableFiltered.filter((asset) => state.checkedAssetIds.has(asset.id)).length;
  const checkedState = selectedFiltered === 0
    ? false
    : selectedFiltered === extractableFiltered.length
      ? true
      : "indeterminate";

  return (
    <nav
      id="browser-pane"
      className="workspace-pane browser-pane"
      data-mobile-active={mobileActive}
      aria-label="Asset Browser"
    >
      <div className="pane-heading browser-heading">
        <div>
          <h2>Asset browser</h2>
          <p>{bundle ? `${bundle.assets.length.toLocaleString()} objects` : "Local files only"}</p>
        </div>
        {bundle && <Badge variant="outline">{bundle.serializedFiles.length} files</Badge>}
      </div>

      {bundle && (
        <details className="bundle-info-box">
          <summary>Bundle information</summary>
          <dl className="bundle-info-list">
            <dt>Signature</dt><dd>{bundle.bundle.signature} (v{bundle.bundle.formatVersion})</dd>
            <dt>Unity engine</dt><dd>{bundle.bundle.engineVersion || "Unknown"}</dd>
            <dt>Player version</dt><dd>{bundle.bundle.unityVersion || "Unknown"}</dd>
            <dt>File size</dt><dd>{formatBytes(bundle.bundle.fileSize)}</dd>
            <dt>Compression</dt><dd>{(bundle.bundle.blockCompressions || [bundle.bundle.headerCompression]).join(", ")}</dd>
            <dt>Blocks</dt><dd>{bundle.bundle.blockCount}</dd>
            <dt>Objects</dt><dd>{bundle.assets.length.toLocaleString()}</dd>
          </dl>
        </details>
      )}

      <div className="browser-filters">
        <label className="search-field">
          <Search aria-hidden="true" size={15} />
          <span className="sr-only">Search assets</span>
          <Input
            type="search"
            value={state.filters.query}
            placeholder="Search name, type, or PathID"
            autoComplete="off"
            onChange={(event) => onSearch(event.currentTarget.value)}
          />
        </label>
        <div className="filter-row-split">
          <Select value={state.filters.serializedFile} onValueChange={onSerializedFileChange} disabled={!bundle}>
            <SelectTrigger aria-label="Filter by serialized file">
              <SelectValue placeholder="All files" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All serialized files</SelectItem>
              {bundle?.serializedFiles.map((file) => (
                <SelectItem key={file.name} value={file.name}>
                  {file.name} ({file.objectCount})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={state.filters.status}
            onValueChange={(value) => onStatusChange(value as AppState["filters"]["status"])}
          >
            <SelectTrigger aria-label="Filter by extraction status">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="extracted">Extractable</SelectItem>
              <SelectItem value="metadata_only">Metadata only</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Tabs
          value={state.filters.category}
          onValueChange={onCategoryChange}
          aria-label="Asset categories"
          className="category-tabs"
        >
          <TabsList className="category-tab-list">
            {categoryCounts.map(([category, count]) => (
              <TabsTrigger key={category} value={category} className="category-tab">
                {category}
                <span>{count}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="asset-list-heading">
        <label className="select-all-label">
          <Checkbox
            checked={checkedState}
            disabled={extractableFiltered.length === 0}
            onCheckedChange={(checked) => onToggleFiltered(checked === true)}
            aria-label="Select all extractable matching assets"
          />
          <span>{filteredAssets.length.toLocaleString()} matching</span>
        </label>
        <span className="asset-list-hint">Select to export</span>
      </div>

      {spineSkeletons.length > 0 && (
        <div className="spine-quick-jump">
          <div className="spine-quick-jump-copy">
            <Crown aria-hidden="true" size={13} />
            <span>
              {spineSkeletons.length === 1
                ? `Spine animation: ${spineSkeletons[0].name}`
                : `${spineSkeletons.length} Spine animations found`}
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSelectAsset(spineSkeletons[0].id)}
          >
            <Play aria-hidden="true" />
            View
          </Button>
        </div>
      )}

      <div className="asset-list-scroll">
        {!bundle ? (
          <div className="browser-empty">
            <FileArchive aria-hidden="true" size={20} />
            <p>Open a local bundle to browse its contents.</p>
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="browser-empty">
            <Search aria-hidden="true" size={20} />
            <p>No assets match these filters.</p>
          </div>
        ) : (
          <table className="asset-table">
            <caption className="sr-only">Unity assets and extraction status</caption>
            <thead>
              <tr>
                <th scope="col" className="col-check"><span className="sr-only">Export</span></th>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col" className="col-size">Size</th>
              </tr>
            </thead>
            <tbody>
              {visibleAssets.map((asset) => (
                <tr
                  key={asset.id}
                  className={asset.id === state.selectedAssetId ? "asset-row is-selected" : "asset-row"}
                  aria-selected={asset.id === state.selectedAssetId}
                >
                  <td className="col-check">
                    <Checkbox
                      checked={state.checkedAssetIds.has(asset.id)}
                      disabled={!asset.extracted}
                      aria-label={`Select ${asset.name} for export`}
                      onCheckedChange={(checked) => onToggleAsset(asset.id, checked === true)}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="asset-name-btn"
                      title={asset.name}
                      aria-pressed={asset.id === state.selectedAssetId}
                      onClick={() => onSelectAsset(asset.id)}
                    >
                      {asset.name}
                    </button>
                  </td>
                  <td>
                    <Badge
                      className="type-pill"
                      variant={asset.extracted ? "secondary" : "outline"}
                      title={asset.previewData.kind === "spine-skeleton" ? "Spine skeleton animation (Pro player)" : undefined}
                    >
                      {asset.previewData.kind === "spine-skeleton" ? "Spine · Pro" : asset.className}
                    </Badge>
                  </td>
                  <td className="col-size">{formatBytes(asset.byteSize)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {filteredAssets.length > visibleAssets.length && (
          <div className="asset-list-more">
            <Button variant="outline" size="sm" onClick={onShowMore}>
              Show more ({(filteredAssets.length - visibleAssets.length).toLocaleString()} remaining)
            </Button>
          </div>
        )}
      </div>
    </nav>
  );
}
