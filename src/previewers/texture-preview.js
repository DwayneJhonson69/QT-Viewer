/**
 * Interactive Texture2D & Sprite previewer with zoom, pan, checkerboard transparency,
 * and PNG download.
 */

import { downloadSingleAsset } from "../export/export-manager.js";

export function mountTexturePreview(container, asset) {
  const { width, height, rgba, formatName, mipCount, hasAlpha } = asset.previewData;

  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;

  const wrapper = document.createElement("div");
  wrapper.className = "preview-texture-shell";

  const toolbar = document.createElement("div");
  toolbar.className = "preview-toolbar";
  toolbar.innerHTML = `
    <div class="preview-toolbar-group">
      <span class="pill">${width} &times; ${height}</span>
      <span class="pill">${escapeHtml(formatName)}</span>
      <span class="pill">Mips: ${mipCount}</span>
      <span class="pill">${hasAlpha ? "Alpha: Yes" : "Opaque"}</span>
    </div>
    <div class="preview-toolbar-group">
      <button type="button" class="btn-sm" data-action="zoom-out" aria-label="Zoom out">-</button>
      <span class="zoom-readout" aria-live="off">100%</span>
      <button type="button" class="btn-sm" data-action="zoom-in" aria-label="Zoom in">+</button>
      <button type="button" class="btn-sm" data-action="fit">Fit</button>
      <button type="button" class="btn-sm" data-action="one-to-one">1:1</button>
      <button type="button" class="btn-sm btn-primary" data-action="download">Download PNG</button>
    </div>
  `;

  const stage = document.createElement("div");
  stage.className = "texture-stage checkerboard";
  stage.tabIndex = 0;
  stage.setAttribute("role", "region");
  stage.setAttribute("aria-label", `Texture preview for ${asset.name}`);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.className = "texture-canvas";
  const ctx = canvas.getContext("2d");
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);

  stage.appendChild(canvas);
  wrapper.appendChild(toolbar);
  wrapper.appendChild(stage);
  container.replaceChildren(wrapper);

  const zoomReadout = toolbar.querySelector(".zoom-readout");

  function applyTransform() {
    canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    canvas.style.imageRendering = zoom >= 2 ? "pixelated" : "auto";
    zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
  }

  function fitToStage() {
    const rect = stage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const pad = 32;
      const fitZoom = Math.min((rect.width - pad) / width, (rect.height - pad) / height, 4);
      zoom = Math.max(0.05, Math.min(fitZoom, 1));
    } else {
      zoom = 1;
    }
    panX = 0;
    panY = 0;
    applyTransform();
  }

  requestAnimationFrame(fitToStage);

  toolbar.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "zoom-in") {
      zoom = Math.min(16, zoom * 1.25);
      applyTransform();
    } else if (action === "zoom-out") {
      zoom = Math.max(0.05, zoom / 1.25);
      applyTransform();
    } else if (action === "fit") {
      fitToStage();
    } else if (action === "one-to-one") {
      zoom = 1;
      panX = 0;
      panY = 0;
      applyTransform();
    } else if (action === "download") {
      downloadSingleAsset(asset);
    }
  });

  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoom = Math.max(0.05, Math.min(16, zoom * factor));
    applyTransform();
  }, { passive: false });

  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startPanX = panX;
    startPanY = panY;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add("grabbing");
  });

  stage.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    panX = startPanX + (e.clientX - dragStartX);
    panY = startPanY + (e.clientY - dragStartY);
    applyTransform();
  });

  const endDrag = () => {
    isDragging = false;
    stage.classList.remove("grabbing");
  };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  return () => {
    // Cleanup if needed
  };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
