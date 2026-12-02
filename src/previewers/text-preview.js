/**
 * Safe TextAsset / binary hex viewer.
 * Never executes or injects raw HTML/scripts from extracted assets.
 */

import { downloadSingleAsset } from "../export/export-manager.js";

export function mountTextPreview(container, asset) {
  const { isBinary, text, rawBytes, byteLength, lineCount } = asset.previewData;
  let wrapLines = true;

  const wrapper = document.createElement("div");
  wrapper.className = "preview-text-shell";

  const toolbar = document.createElement("div");
  toolbar.className = "preview-toolbar";
  toolbar.innerHTML = `
    <div class="preview-toolbar-group">
      <span class="pill">${isBinary ? "Binary Bytes" : "UTF-8 Text"}</span>
      <span class="pill">${byteLength.toLocaleString()} bytes</span>
      ${!isBinary ? `<span class="pill">${lineCount.toLocaleString()} lines</span>` : ""}
    </div>
    <div class="preview-toolbar-group">
      <button type="button" class="btn-sm active" data-action="wrap" aria-pressed="true">Wrap Lines</button>
      ${!isBinary ? `<button type="button" class="btn-sm" data-action="copy">Copy Text</button>` : ""}
      <button type="button" class="btn-sm btn-primary" data-action="download">Download</button>
    </div>
  `;

  const pre = document.createElement("pre");
  pre.className = "text-viewer-pre wrap";
  pre.setAttribute("role", "region");
  pre.setAttribute("aria-label", `Text content for ${asset.name}`);
  pre.tabIndex = 0;

  const code = document.createElement("code");
  if (isBinary) {
    code.textContent = formatHexDump(rawBytes, 16384);
  } else {
    const maxChars = 250000;
    code.textContent = text.length > maxChars
      ? `${text.slice(0, maxChars)}\n\n... [Preview truncated at ${maxChars.toLocaleString()} characters; download full file to view all ${text.length.toLocaleString()} characters]`
      : text;
  }
  pre.appendChild(code);

  toolbar.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "wrap") {
      wrapLines = !wrapLines;
      pre.classList.toggle("wrap", wrapLines);
      btn.classList.toggle("active", wrapLines);
      btn.setAttribute("aria-pressed", String(wrapLines));
    } else if (action === "copy" && !isBinary) {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = "Copy Text"; }, 1200);
      } catch (_) {}
    } else if (action === "download") {
      downloadSingleAsset(asset);
    }
  });

  wrapper.append(toolbar, pre);
  container.replaceChildren(wrapper);
  return () => {};
}

function formatHexDump(bytes, maxBytes = 16384) {
  const limit = Math.min(bytes.length, maxBytes);
  const lines = [];
  for (let i = 0; i < limit; i += 16) {
    const addr = i.toString(16).padStart(8, "0");
    const hexParts = [];
    let ascii = "";
    for (let j = 0; j < 16; j++) {
      if (i + j < limit) {
        const b = bytes[i + j];
        hexParts.push(b.toString(16).padStart(2, "0"));
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
      } else {
        hexParts.push("  ");
        ascii += " ";
      }
    }
    lines.push(`${addr}  ${hexParts.slice(0, 8).join(" ")}  ${hexParts.slice(8).join(" ")}  |${ascii}|`);
  }
  if (bytes.length > maxBytes) {
    lines.push(`\n... [Hex preview truncated at ${maxBytes.toLocaleString()} of ${bytes.length.toLocaleString()} bytes]`);
  }
  return lines.join("\n");
}
