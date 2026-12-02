/**
 * Main UI controller for QT-Viewer.
 */

import { createAppState, getActiveBundle, getFilteredAssets } from "./state.js";
import { BundleLoader } from "./bundle-loader.js";
import { mountTexturePreview } from "../previewers/texture-preview.js";
import { mountMeshPreview, mountMaterialPreview } from "../previewers/mesh-preview.js";
import { mountAudioPreview } from "../previewers/audio-preview.js";
import { mountTextPreview } from "../previewers/text-preview.js";
import { mountMetadataPreview } from "../previewers/metadata-preview.js";
import { downloadAssetsZip, downloadSingleAsset, sanitizeFilename } from "../export/export-manager.js";

const state = createAppState();
const loader = new BundleLoader();
let unmountActivePreview = null;

const el = {
  fileInput: document.getElementById("file-input"),
  btnOpen: document.getElementById("btn-open-bundle"),
  btnEmptyOpen: document.getElementById("btn-empty-open"),
  btnCancel: document.getElementById("btn-cancel-load"),
  btnExportSelected: document.getElementById("btn-export-selected"),
  btnExportAll: document.getElementById("btn-export-all"),
  chkIncludeReport: document.getElementById("chk-include-report"),
  btnClear: document.getElementById("btn-clear-workspace"),
  bundleSelect: document.getElementById("bundle-select"),
  bundleNameLabel: document.getElementById("bundle-name-label"),
  bundleStatusBadge: document.getElementById("bundle-status-badge"),
  bundleInfoDl: document.getElementById("bundle-info-dl"),
  assetSearch: document.getElementById("asset-search"),
  sfFilter: document.getElementById("sf-filter"),
  statusFilter: document.getElementById("status-filter"),
  categoryTabs: document.getElementById("category-tabs"),
  chkSelectVisible: document.getElementById("chk-select-visible"),
  assetCountLabel: document.getElementById("asset-count-label"),
  assetTableBody: document.getElementById("asset-table-body"),
  assetListMore: document.getElementById("asset-list-more"),
  btnShowMore: document.getElementById("btn-show-more"),
  dropOverlay: document.getElementById("drop-overlay"),
  emptyState: document.getElementById("empty-state"),
  loadingState: document.getElementById("loading-state"),
  loadingTitle: document.getElementById("loading-title"),
  loadingDetail: document.getElementById("loading-detail"),
  loadingProgress: document.getElementById("loading-progress"),
  loadingStages: document.getElementById("loading-stages"),
  errorState: document.getElementById("error-state"),
  errorTitle: document.getElementById("error-title"),
  errorMessage: document.getElementById("error-message"),
  btnErrorReset: document.getElementById("btn-error-reset"),
  previewMount: document.getElementById("preview-mount"),
  inspectorContent: document.getElementById("inspector-content"),
  liveStatus: document.getElementById("live-status")
};

function announce(msg) {
  el.liveStatus.textContent = msg;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function disposePreview() {
  if (unmountActivePreview) {
    try { unmountActivePreview(); } catch (_) {}
    unmountActivePreview = null;
  }
  el.previewMount.innerHTML = "";
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  for (const file of files) {
    await loadSingleBundleFile(file);
  }
}

async function loadSingleBundleFile(file) {
  disposePreview();
  state.error = null;
  state.loading = { active: true, stage: "reading", percent: 2, detail: `Reading ${file.name}...` };
  el.loadingTitle.textContent = `Loading ${file.name}`;
  updateViewStates();
  setHeaderLoading(true, file.name);

  try {
    const parsed = await loader.loadFile(file, (stage, percent, detail) => {
      state.loading = { active: true, stage, percent, detail: detail || "" };
      renderLoadingProgress();
    });

    parsed.assetsById = new Map(parsed.assets.map((a) => [a.id, a]));
    state.bundles.push(parsed);
    state.activeBundleIdx = state.bundles.length - 1;
    state.selectedAssetId = parsed.assets[0]?.id || null;
    state.checkedAssetIds.clear();
    state.visibleLimit = 250;
    state.filters = { query: "", serializedFile: "all", status: "all", category: "All" };
    el.assetSearch.value = "";
    el.statusFilter.value = "all";

    state.loading.active = false;
    setHeaderLoading(false);
    renderAll();
    announce(`Loaded ${file.name} with ${parsed.assets.length} objects.`);
  } catch (err) {
    state.loading.active = false;
    setHeaderLoading(false);
    if (err.code === "CANCELLED") {
      updateViewStates();
      announce("Bundle loading cancelled.");
      return;
    }
    state.error = {
      title: err.name === "UnsupportedFormatError" ? "Unsupported Bundle Format" : "Failed to Parse AssetBundle",
      message: err.message || String(err)
    };
    updateViewStates();
    el.bundleStatusBadge.textContent = "Error";
    el.bundleStatusBadge.className = "status-badge status-error";
    announce(`Error loading ${file.name}: ${err.message}`);
  }
}

function setHeaderLoading(isLoading, fileName = "") {
  el.btnCancel.hidden = !isLoading;
  el.btnOpen.disabled = isLoading;
  if (isLoading) {
    el.bundleNameLabel.textContent = fileName;
    el.bundleStatusBadge.textContent = "Loading";
    el.bundleStatusBadge.className = "status-badge status-loading";
  }
}

function renderLoadingProgress() {
  const { stage, percent, detail } = state.loading;
  el.loadingDetail.textContent = detail || stage;
  if (typeof percent === "number") {
    el.loadingProgress.value = percent;
  } else {
    el.loadingProgress.removeAttribute("value");
  }

  const order = ["reading", "identifying", "decompressing", "parsing_serialized", "extracting", "ready"];
  const curIdx = order.indexOf(stage);
  el.loadingStages.querySelectorAll("li").forEach((li) => {
    const idx = order.indexOf(li.dataset.stage);
    li.classList.toggle("is-done", idx !== -1 && idx < curIdx);
    li.classList.toggle("is-active", idx === curIdx);
  });
}

function updateViewStates() {
  const active = getActiveBundle(state);
  const hasError = !!state.error;
  const isLoading = state.loading.active;

  el.loadingState.hidden = !isLoading;
  el.errorState.hidden = isLoading || !hasError;
  el.emptyState.hidden = isLoading || hasError || !!active;
  el.previewMount.hidden = isLoading || hasError || !active;

  if (isLoading) renderLoadingProgress();
  if (hasError) {
    el.errorTitle.textContent = state.error.title;
    el.errorMessage.textContent = state.error.message;
  }
}

function renderAll() {
  updateViewStates();
  renderHeader();
  renderBundleInfo();
  renderFilters();
  renderAssetTable();
  renderSelectedPreview();
  renderInspector();
  updateExportButtons();
}

function renderHeader() {
  const active = getActiveBundle(state);
  if (!active) {
    el.bundleSelect.hidden = true;
    el.bundleNameLabel.hidden = false;
    el.bundleNameLabel.textContent = "No bundle loaded";
    el.bundleStatusBadge.textContent = "Idle";
    el.bundleStatusBadge.className = "status-badge status-idle";
    el.btnClear.disabled = true;
    return;
  }

  el.btnClear.disabled = false;
  if (state.bundles.length > 1) {
    el.bundleSelect.hidden = false;
    el.bundleNameLabel.hidden = true;
    el.bundleSelect.innerHTML = "";
    state.bundles.forEach((b, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = `${b.bundle.fileName} (${b.assets.length})`;
      if (idx === state.activeBundleIdx) opt.selected = true;
      el.bundleSelect.appendChild(opt);
    });
  } else {
    el.bundleSelect.hidden = true;
    el.bundleNameLabel.hidden = false;
    el.bundleNameLabel.textContent = active.bundle.fileName;
  }

  el.bundleStatusBadge.textContent = "Ready";
  el.bundleStatusBadge.className = "status-badge status-ready";
}

function renderBundleInfo() {
  const active = getActiveBundle(state);
  el.bundleInfoDl.innerHTML = "";
  if (!active) {
    addKv(el.bundleInfoDl, "Status", "Awaiting file");
    return;
  }
  const b = active.bundle;
  const rows = [
    ["Signature", `${b.signature} (v${b.formatVersion})`],
    ["Unity Engine", b.engineVersion],
    ["Player Version", b.unityVersion],
    ["File Size", formatBytes(b.fileSize)],
    ["Compression", (b.blockCompressions || [b.headerCompression]).join(", ")],
    ["Blocks", String(b.blockCount ?? 0)],
    ["Serialized Files", String(active.serializedFiles.length)],
    ["Total Objects", String(active.assets.length)]
  ];
  for (const [k, v] of rows) {
    addKv(el.bundleInfoDl, k, v);
  }
}

function renderFilters() {
  const active = getActiveBundle(state);
  el.sfFilter.innerHTML = '<option value="all">All Serialized Files</option>';
  el.categoryTabs.innerHTML = "";
  if (!active) return;

  for (const sf of active.serializedFiles) {
    const opt = document.createElement("option");
    opt.value = sf.name;
    opt.textContent = `${sf.name} (${sf.objectCount})`;
    if (state.filters.serializedFile === sf.name) opt.selected = true;
    el.sfFilter.appendChild(opt);
  }

  const counts = new Map([["All", active.assets.length]]);
  for (const a of active.assets) {
    counts.set(a.category, (counts.get(a.category) || 0) + 1);
  }

  for (const [cat, count] of counts.entries()) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn";
    btn.textContent = `${cat} (${count})`;
    btn.setAttribute("aria-pressed", String(state.filters.category === cat));
    btn.addEventListener("click", () => {
      state.filters.category = cat;
      state.visibleLimit = 250;
      renderFilters();
      renderAssetTable();
    });
    el.categoryTabs.appendChild(btn);
  }
}

function renderAssetTable() {
  const filtered = getFilteredAssets(state);
  el.assetCountLabel.textContent = `${filtered.length} asset${filtered.length === 1 ? "" : "s"}`;
  el.chkSelectVisible.disabled = filtered.length === 0;

  const visible = filtered.slice(0, state.visibleLimit);
  const frag = document.createDocumentFragment();

  for (const asset of visible) {
    const tr = document.createElement("tr");
    tr.className = "asset-row";
    if (asset.id === state.selectedAssetId) {
      tr.classList.add("is-selected");
    }

    const tdCheck = document.createElement("td");
    tdCheck.className = "col-check";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = state.checkedAssetIds.has(asset.id);
    cb.disabled = !asset.extracted;
    cb.setAttribute("aria-label", `Select ${asset.name} for export`);
    cb.addEventListener("click", (e) => e.stopPropagation());
    cb.addEventListener("change", () => {
      if (cb.checked) state.checkedAssetIds.add(asset.id);
      else state.checkedAssetIds.delete(asset.id);
      updateExportButtons();
    });
    tdCheck.appendChild(cb);

    const tdName = document.createElement("td");
    const nameBtn = document.createElement("button");
    nameBtn.type = "button";
    nameBtn.className = "asset-name-btn";
    nameBtn.textContent = asset.name;
    nameBtn.addEventListener("click", () => selectAsset(asset.id));
    tdName.appendChild(nameBtn);

    const tdType = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = "type-pill" + (asset.extracted ? " is-extracted" : "");
    pill.textContent = asset.className;
    tdType.appendChild(pill);

    const tdSize = document.createElement("td");
    tdSize.className = "col-size";
    tdSize.textContent = formatBytes(asset.byteSize);

    tr.append(tdCheck, tdName, tdType, tdSize);
    tr.addEventListener("click", () => selectAsset(asset.id));
    frag.appendChild(tr);
  }

  el.assetTableBody.innerHTML = "";
  el.assetTableBody.appendChild(frag);
  el.assetListMore.hidden = filtered.length <= visible.length;
  el.btnShowMore.textContent = `Show more (${filtered.length - visible.length} remaining)`;
}

function selectAsset(assetId) {
  state.selectedAssetId = assetId;
  renderAssetTable();
  renderSelectedPreview();
  renderInspector();
}

function selectByPathId(serializedFile, pathId) {
  const active = getActiveBundle(state);
  if (!active) return;
  const target = active.assets.find((a) => a.serializedFile === serializedFile && a.pathId === String(pathId));
  if (target) {
    selectAsset(target.id);
  }
}

function renderSelectedPreview() {
  disposePreview();
  const active = getActiveBundle(state);
  if (!active) return;

  const asset = active.assetsById.get(state.selectedAssetId);
  if (!asset) {
    const p = document.createElement("p");
    p.className = "inspector-empty";
    p.style.padding = "24px";
    p.textContent = "Select an asset in the Asset Browser to preview.";
    el.previewMount.appendChild(p);
    return;
  }

  const kind = asset.previewData?.kind;
  if (asset.extracted && kind === "texture") {
    unmountActivePreview = mountTexturePreview(el.previewMount, asset);
  } else if (asset.extracted && kind === "mesh") {
    unmountActivePreview = mountMeshPreview(el.previewMount, asset);
  } else if (asset.extracted && kind === "material") {
    unmountActivePreview = mountMaterialPreview(el.previewMount, asset);
  } else if (asset.extracted && kind === "audio") {
    unmountActivePreview = mountAudioPreview(el.previewMount, asset);
  } else if (asset.extracted && kind === "text") {
    unmountActivePreview = mountTextPreview(el.previewMount, asset);
  } else {
    unmountActivePreview = mountMetadataPreview(el.previewMount, asset);
  }
}

function renderInspector() {
  const active = getActiveBundle(state);
  el.inspectorContent.innerHTML = "";
  if (!active) {
    const p = document.createElement("p");
    p.className = "inspector-empty";
    p.textContent = "Select an asset from the Asset Browser to inspect its properties, metadata, and dependencies.";
    el.inspectorContent.appendChild(p);
    return;
  }

  const asset = active.assetsById.get(state.selectedAssetId);
  if (!asset) {
    const p = document.createElement("p");
    p.className = "inspector-empty";
    p.textContent = "No asset selected.";
    el.inspectorContent.appendChild(p);
    return;
  }

  const title = document.createElement("h3");
  title.className = "inspector-asset-title";
  title.textContent = asset.name;
  el.inspectorContent.appendChild(title);

  const coreDl = document.createElement("dl");
  coreDl.className = "kv-list";
  addKv(coreDl, "Type", `${asset.className} (${asset.classId})`);
  addKv(coreDl, "Object PathID", asset.pathId);
  addKv(coreDl, "Serialized File", asset.serializedFile);
  addKv(coreDl, "Byte Size", formatBytes(asset.byteSize));
  addKv(coreDl, "Byte Offset", `0x${asset.byteOffset.toString(16)}`);
  addKv(coreDl, "Status", asset.extracted ? "Extracted" : "Metadata Only");

  if (asset.previewData?.width && asset.previewData?.height) {
    addKv(coreDl, "Dimensions", `${asset.previewData.width} × ${asset.previewData.height}`);
  }
  el.inspectorContent.appendChild(coreDl);

  if (asset.extracted && asset.exportBytes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-primary";
    btn.textContent = `Export .${asset.extension || "bin"}`;
    btn.addEventListener("click", () => downloadSingleAsset(asset));
    el.inspectorContent.appendChild(btn);
  }

  const metaEntries = Object.entries(asset.metadata || {});
  if (metaEntries.length > 0) {
    const sec = document.createElement("div");
    sec.className = "inspector-block";
    const h = document.createElement("h3");
    h.textContent = "Metadata";
    const dl = document.createElement("dl");
    dl.className = "kv-list";
    for (const [k, v] of metaEntries) {
      addKv(dl, k, typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));
    }
    sec.append(h, dl);
    el.inspectorContent.appendChild(sec);
  }

  if (asset.dependencies && asset.dependencies.length > 0) {
    const sec = document.createElement("div");
    sec.className = "inspector-block";
    const h = document.createElement("h3");
    h.textContent = `Dependencies (${asset.dependencies.length})`;
    const ul = document.createElement("ul");
    ul.className = "dep-link-list";
    for (const dep of asset.dependencies) {
      const li = document.createElement("li");
      if (dep.fileId === 0) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dep-jump-btn";
        btn.textContent = `${dep.slot}: ${dep.resolvedName || "Object"} (${dep.pathId})`;
        btn.addEventListener("click", () => selectByPathId(asset.serializedFile, dep.pathId));
        li.appendChild(btn);
      } else {
        li.textContent = `${dep.slot}: Ext#${dep.fileId} (${dep.pathId})`;
      }
      ul.appendChild(li);
    }
    sec.append(h, ul);
    el.inspectorContent.appendChild(sec);
  }
}

function updateExportButtons() {
  const active = getActiveBundle(state);
  if (!active) {
    el.btnExportSelected.disabled = true;
    el.btnExportSelected.textContent = "Export Selected (0)";
    el.btnExportAll.disabled = true;
    return;
  }

  const exportableCount = active.assets.filter((a) => a.extracted).length;
  el.btnExportAll.disabled = exportableCount === 0;
  el.btnExportSelected.disabled = state.checkedAssetIds.size === 0;
  el.btnExportSelected.textContent = `Export Selected (${state.checkedAssetIds.size})`;
}

function buildWorkspaceReportContext(active) {
  return {
    bundles: [active.bundle],
    assets: active.assets
  };
}

function addKv(dl, key, value) {
  const dt = document.createElement("dt");
  dt.textContent = key;
  const dd = document.createElement("dd");
  dd.textContent = value;
  dd.title = value;
  dl.append(dt, dd);
}

// --- Event Wiring ---
el.btnOpen.addEventListener("click", () => el.fileInput.click());
el.btnEmptyOpen.addEventListener("click", () => el.fileInput.click());
el.fileInput.addEventListener("change", (e) => {
  if (e.target.files?.length) {
    handleFiles(e.target.files);
    e.target.value = "";
  }
});

el.btnCancel.addEventListener("click", () => {
  loader.cancel();
  state.loading.active = false;
  setHeaderLoading(false);
  updateViewStates();
});

el.btnErrorReset.addEventListener("click", () => {
  state.error = null;
  renderAll();
});

el.btnClear.addEventListener("click", () => {
  loader.cancel();
  disposePreview();
  state.bundles = [];
  state.activeBundleIdx = -1;
  state.selectedAssetId = null;
  state.checkedAssetIds.clear();
  state.error = null;
  renderAll();
  announce("Workspace cleared.");
});

el.bundleSelect.addEventListener("change", (e) => {
  state.activeBundleIdx = Number(e.target.value);
  const active = getActiveBundle(state);
  state.selectedAssetId = active?.assets[0]?.id || null;
  state.checkedAssetIds.clear();
  state.visibleLimit = 250;
  renderAll();
});

el.assetSearch.addEventListener("input", (e) => {
  state.filters.query = e.target.value;
  state.visibleLimit = 250;
  renderAssetTable();
});

el.sfFilter.addEventListener("change", (e) => {
  state.filters.serializedFile = e.target.value;
  state.visibleLimit = 250;
  renderAssetTable();
});

el.statusFilter.addEventListener("change", (e) => {
  state.filters.status = e.target.value;
  state.visibleLimit = 250;
  renderAssetTable();
});

el.btnShowMore.addEventListener("click", () => {
  state.visibleLimit += 250;
  renderAssetTable();
});

el.chkSelectVisible.addEventListener("change", (e) => {
  const filtered = getFilteredAssets(state);
  for (const a of filtered) {
    if (!a.extracted) continue;
    if (e.target.checked) state.checkedAssetIds.add(a.id);
    else state.checkedAssetIds.delete(a.id);
  }
  renderAssetTable();
  updateExportButtons();
});

el.btnExportSelected.addEventListener("click", () => {
  const active = getActiveBundle(state);
  if (!active) return;
  const targets = active.assets.filter((a) => state.checkedAssetIds.has(a.id));
  const stem = sanitizeFilename(active.bundle.fileName.replace(/\.(unity3d|bundle|assets)$/i, ""));
  downloadAssetsZip(targets, buildWorkspaceReportContext(active), `${stem}_selected.zip`, el.chkIncludeReport.checked);
  announce(`Exported ${targets.length} selected assets.`);
});

el.btnExportAll.addEventListener("click", () => {
  const active = getActiveBundle(state);
  if (!active) return;
  const stem = sanitizeFilename(active.bundle.fileName.replace(/\.(unity3d|bundle|assets)$/i, ""));
  downloadAssetsZip(active.assets, buildWorkspaceReportContext(active), `${stem}_extracted.zip`, el.chkIncludeReport.checked);
  announce(`Exported bundle archive for ${active.bundle.fileName}.`);
});

// Window drag and drop
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  el.dropOverlay.hidden = false;
});
window.addEventListener("dragover", (e) => {
  e.preventDefault();
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) el.dropOverlay.hidden = true;
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  el.dropOverlay.hidden = true;
  if (e.dataTransfer?.files?.length) {
    handleFiles(e.dataTransfer.files);
  }
});

renderAll();
