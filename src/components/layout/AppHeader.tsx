import type { RefObject } from "react";
import { AlertCircle, Archive, Ban, Check, Download, Trash2, Upload } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { AuthControls } from "@/components/AuthControls";
import type { AppState, ParsedBundle } from "@/types";

interface AppHeaderProps {
  state: AppState;
  activeBundle: ParsedBundle | null;
  authError: string | null;
  selectedCount: number;
  exportableCount: number;
  includeReport: boolean;
  announcement: string;
  announcementIsError: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onOpen: () => void;
  onFilesSelected: (files: FileList) => void;
  onCancel: () => void;
  onClear: () => void;
  onSelectBundle: (index: number) => void;
  onExportSelected: () => void;
  onExportAll: () => void;
  onIncludeReportChange: (include: boolean) => void;
}

export function AppHeader({
  state,
  activeBundle,
  authError,
  selectedCount,
  exportableCount,
  includeReport,
  announcement,
  announcementIsError,
  fileInputRef,
  onOpen,
  onFilesSelected,
  onCancel,
  onClear,
  onSelectBundle,
  onExportSelected,
  onExportAll,
  onIncludeReportChange,
}: AppHeaderProps) {
  const status = state.loading.active
    ? { label: "Loading", className: "status-loading" }
    : state.error
      ? { label: "Error", className: "status-error" }
      : activeBundle
        ? { label: "Ready", className: "status-ready" }
        : { label: "Idle", className: "status-idle" };

  return (
    <header className="app-header">
      <div className="brand-group" aria-label="Twixie">
        <img
          src={`${import.meta.env.BASE_URL}Glossy%20Twixie%20Cube%20Mascot%20Logo.png`}
          alt="Twixie"
          className="brand-logo"
          width="148"
          height="42"
        />
        <span className="brand-sub">Unity AssetBundle Studio</span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        className="sr-only"
        multiple
        accept=".unity3d,.bundle,.assets"
        aria-label="Choose Unity AssetBundle files"
        onChange={(event) => {
          if (event.currentTarget.files?.length) onFilesSelected(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />

      <div className="header-bundle-meta">
        {state.bundles.length > 1 ? (
          <Select
            value={String(state.activeBundleIdx)}
            onValueChange={(value) => onSelectBundle(Number(value))}
            disabled={state.loading.active}
          >
            <SelectTrigger className="bundle-select" aria-label="Switch loaded bundle">
              <SelectValue placeholder="Select bundle" />
            </SelectTrigger>
            <SelectContent>
              {state.bundles.map((bundle, index) => (
                <SelectItem key={`${bundle.bundle.fileName}:${index}`} value={String(index)}>
                  {bundle.bundle.fileName} ({bundle.assets.length})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="bundle-name-pill" title={activeBundle?.bundle.fileName || undefined}>
            {activeBundle?.bundle.fileName || "No bundle loaded"}
          </span>
        )}
        <Badge className={`status-badge ${status.className}`} variant="outline">
          {status.label}
        </Badge>
      </div>

      <div className="header-actions">
        {state.loading.active ? (
          <Button variant="outline" size="sm" onClick={onCancel}>
            <Ban aria-hidden="true" />
            Cancel
          </Button>
        ) : (
          <Button size="sm" onClick={onOpen}>
            <Upload aria-hidden="true" />
            Open bundle
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={selectedCount === 0 || !activeBundle}
          onClick={onExportSelected}
        >
          <Download aria-hidden="true" />
          Selected ({selectedCount})
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={exportableCount === 0 || !activeBundle}
          onClick={onExportAll}
        >
          <Archive aria-hidden="true" />
          Export ZIP
        </Button>
        <label className="report-toggle" htmlFor="include-report">
          <Checkbox
            id="include-report"
            checked={includeReport}
            onCheckedChange={(checked) => onIncludeReportChange(checked === true)}
          />
          <span>Report</span>
        </label>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Clear workspace"
          title="Clear workspace"
          disabled={!activeBundle && !state.error}
          onClick={onClear}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>

      <div className="header-account">
        <AuthControls error={authError} />
      </div>

      <div className="header-announcement">
        {announcement && (
          <>
            {announcementIsError
              ? <AlertCircle aria-hidden="true" size={13} />
              : <Check aria-hidden="true" size={13} />}
            {announcement}
          </>
        )}
      </div>
    </header>
  );
}
