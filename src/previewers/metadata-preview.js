/**
 * Metadata and object reference previewer for assets without a visual/media renderer,
 * or where binary extraction is unsupported/unavailable.
 */

import { triggerBlobDownload, sanitizeFilename } from "../export/export-manager.js";

export function mountMetadataPreview(container, asset) {
  const wrapper = document.createElement("div");
  wrapper.className = "preview-metadata-shell";

  const toolbar = document.createElement("div");
  toolbar.className = "preview-toolbar";
  toolbar.innerHTML = `
    <div class="preview-toolbar-group">
      <span class="pill">${escapeHtml(asset.className)}</span>
      <span class="pill pill-warn">Metadata Only</span>
      <span class="pill">${asset.byteSize.toLocaleString()} bytes</span>
    </div>
    <div class="preview-toolbar-group">
      <button type="button" class="btn-sm" data-action="export-meta">Export Metadata JSON</button>
    </div>
  `;

  const notice = document.createElement("div");
  notice.className = "preview-notice";
  notice.textContent = asset.reason || `${asset.className} cannot be directly previewed; displaying extracted metadata.`;

  const pre = document.createElement("pre");
  pre.className = "text-viewer-pre wrap";
  pre.setAttribute("role", "region");
  pre.setAttribute("aria-label", `Metadata JSON for ${asset.name}`);
  pre.tabIndex = 0;

  const code = document.createElement("code");
  const payload = asset.previewData?.properties || asset.metadata || {};
  code.textContent = JSON.stringify(payload, null, 2);
  pre.appendChild(code);

  toolbar.querySelector('[data-action="export-meta"]').addEventListener("click", () => {
    const out = {
      name: asset.name,
      className: asset.className,
      classId: asset.classId,
      pathId: asset.pathId,
      serializedFile: asset.serializedFile,
      byteSize: asset.byteSize,
      reason: asset.reason || null,
      metadata: asset.metadata,
      dependencies: asset.dependencies || [],
      properties: asset.previewData?.properties || null
    };
    const bytes = new TextEncoder().encode(JSON.stringify(out, null, 2));
    triggerBlobDownload(bytes, "application/json; charset=utf-8", `${sanitizeFilename(asset.name)}.metadata.json`);
  });

  wrapper.append(toolbar, notice, pre);
  container.replaceChildren(wrapper);
  return () => {};
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
