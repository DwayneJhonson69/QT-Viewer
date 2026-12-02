/**
 * AudioClip previewer with native HTML5 playback, metadata readout, and file download.
 */

import { downloadSingleAsset } from "../export/export-manager.js";

export function mountAudioPreview(container, asset) {
  const { playable, mime, audioBytes, duration, sampleRate, channels, bitsPerSample, codec, reason } = asset.previewData;

  const wrapper = document.createElement("div");
  wrapper.className = "preview-audio-shell";

  const toolbar = document.createElement("div");
  toolbar.className = "preview-toolbar";
  toolbar.innerHTML = `
    <div class="preview-toolbar-group">
      <span class="pill">${escapeHtml(codec || "Audio")}</span>
      <span class="pill">${formatDuration(duration)}</span>
      <span class="pill">${sampleRate ? `${sampleRate} Hz` : "Unknown Hz"}</span>
      <span class="pill">${channels ? `${channels} ch` : "Unknown ch"}</span>
      ${bitsPerSample ? `<span class="pill">${bitsPerSample}-bit</span>` : ""}
    </div>
    <div class="preview-toolbar-group">
      <button type="button" class="btn-sm btn-primary" data-action="download">Download ${escapeHtml((asset.extension || "audio").toUpperCase())}</button>
    </div>
  `;

  const body = document.createElement("div");
  body.className = "audio-stage";

  let blobUrl = null;
  if (playable && audioBytes) {
    const blob = new Blob([audioBytes], { type: mime || "audio/wav" });
    blobUrl = URL.createObjectURL(blob);

    const card = document.createElement("div");
    card.className = "audio-player-card";

    const title = document.createElement("h3");
    title.textContent = asset.name;

    const audioEl = document.createElement("audio");
    audioEl.controls = true;
    audioEl.src = blobUrl;
    audioEl.preload = "metadata";

    const metaLine = document.createElement("p");
    metaLine.className = "muted-note";
    metaLine.textContent = `${codec} • ${formatDuration(duration)} • ${sampleRate} Hz • ${channels} channel(s)`;

    card.append(title, audioEl, metaLine);
    body.appendChild(card);
  } else {
    const card = document.createElement("div");
    card.className = "audio-player-card";
    const title = document.createElement("h3");
    title.textContent = asset.name;
    const msg = document.createElement("p");
    msg.className = "preview-notice";
    msg.textContent = reason || "Audio format cannot be played natively in the browser.";
    card.append(title, msg);
    body.appendChild(card);
  }

  toolbar.querySelector('[data-action="download"]').addEventListener("click", () => {
    downloadSingleAsset(asset);
  });

  wrapper.append(toolbar, body);
  container.replaceChildren(wrapper);

  return () => {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  };
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const mins = Math.floor(sec / 60);
  const rem = (sec % 60).toFixed(1).padStart(4, "0");
  return `${mins}:${rem}`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
