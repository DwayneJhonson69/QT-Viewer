/**
 * Export manager for individual assets, selected asset batches, and full ZIP archives.
 */

import { zipSync } from "../../vendor/fflate.js";

export function sanitizeFilename(name) {
  const cleaned = String(name || "asset")
    .replace(/\.\.[\\/]/g, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\.\.+/g, "_")
    .replace(/^[_.\s]+|[_.\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "asset";
}

export function getAssetExportFilename(asset) {
  const base = sanitizeFilename(asset.name);
  const ext = asset.extension ? `.${asset.extension.replace(/^\./, "")}` : "";
  if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) {
    return base;
  }
  return `${base}${ext}`;
}

export function buildExtractionReport(workspaceData, exportedAssets) {
  const exportedIds = new Set(exportedAssets.map((a) => a.id));
  return {
    tool: "QT-Viewer",
    generatedAt: new Date().toISOString(),
    bundles: workspaceData.bundles.map((b) => ({
      fileName: b.fileName,
      fileSize: b.fileSize,
      signature: b.signature,
      formatVersion: b.formatVersion,
      unityVersion: b.unityVersion,
      engineVersion: b.engineVersion,
      headerCompression: b.headerCompression,
      blockCompressions: b.blockCompressions,
      serializedFileCount: b.serializedFileCount
    })),
    summary: {
      totalInspectedObjects: workspaceData.assets.length,
      extractedFilesExported: exportedAssets.length,
      metadataOnlyObjects: workspaceData.assets.filter((a) => !a.extracted).length
    },
    assets: workspaceData.assets.map((a) => ({
      id: a.id,
      name: a.name,
      category: a.category,
      classId: a.classId,
      className: a.className,
      pathId: a.pathId,
      serializedFile: a.serializedFile,
      byteSize: a.byteSize,
      status: a.extracted ? "extracted" : "metadata_only",
      exportedFile: exportedIds.has(a.id) ? `${a.category}/${getAssetExportFilename(a)}` : null,
      reason: a.reason || null,
      metadata: a.metadata || {}
    }))
  };
}

/**
 * Builds a ZIP archive byte array from extracted assets + optional metadata report.
 * Pure function so it can be unit-tested in Node without DOM APIs.
 */
export function buildExportZipBytes(assets, workspaceData = null, includeReport = true) {
  const extractable = assets.filter((a) => a.extracted && a.exportBytes instanceof Uint8Array);
  const files = {};
  const usedPaths = new Set();

  for (const asset of extractable) {
    const folder = sanitizeFilename(asset.category || "Other");
    const rawName = getAssetExportFilename(asset);
    let candidate = `${folder}/${rawName}`;

    if (usedPaths.has(candidate.toLowerCase())) {
      const dot = rawName.lastIndexOf(".");
      const stem = dot > 0 ? rawName.slice(0, dot) : rawName;
      const ext = dot > 0 ? rawName.slice(dot) : "";
      candidate = `${folder}/${stem}_${asset.pathId}${ext}`;
    }
    usedPaths.add(candidate.toLowerCase());
    files[candidate] = asset.exportBytes;
  }

  if (includeReport && workspaceData) {
    const report = buildExtractionReport(workspaceData, extractable);
    files["qt-viewer-extraction-report.json"] = new TextEncoder().encode(JSON.stringify(report, null, 2));
  }

  return zipSync(files, { level: 6 });
}

export function triggerBlobDownload(bytes, mimeType, filename) {
  const blob = new Blob([bytes], { type: mimeType || "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSingleAsset(asset) {
  if (!asset?.extracted || !(asset.exportBytes instanceof Uint8Array)) {
    throw new Error("Selected asset does not have an extractable binary payload.");
  }
  triggerBlobDownload(asset.exportBytes, asset.mimeType, getAssetExportFilename(asset));
}

export function downloadAssetsZip(assets, workspaceData, archiveName = "qt-viewer-export.zip", includeReport = true) {
  const zipBytes = buildExportZipBytes(assets, workspaceData, includeReport);
  triggerBlobDownload(zipBytes, "application/zip", archiveName);
  return zipBytes;
}
