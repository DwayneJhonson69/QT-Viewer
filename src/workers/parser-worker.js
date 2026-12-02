/**
 * Web Worker for CPU-intensive AssetBundle decompression, SerializedFile parsing,
 * and asset extraction without blocking the UI thread.
 */

import { extractBundleAssets } from "../core/asset-extractor.js";
import { CancelledError } from "../utils/errors.js";

let currentController = null;

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "cancel") {
    if (currentController) currentController.abort();
    return;
  }

  if (msg.type === "parse") {
    if (currentController) currentController.abort();
    currentController = new AbortController();
    const { requestId, file, buffer, fileName } = msg;

    const sendProgress = (stage, percent, detail) => {
      self.postMessage({ type: "progress", requestId, stage, percent, detail });
    };

    try {
      let bytes;
      if (file) {
        sendProgress("reading", 2, `Reading ${fileName || file.name}...`);
        const buf = await file.arrayBuffer();
        if (currentController.signal.aborted) throw new CancelledError();
        bytes = new Uint8Array(buf);
      } else if (buffer instanceof ArrayBuffer) {
        bytes = new Uint8Array(buffer);
      } else {
        throw new Error("No file or buffer provided to parser worker.");
      }

      const result = extractBundleAssets(bytes, {
        fileName: fileName || file?.name || "bundle.unity3d",
        signal: currentController.signal,
        onProgress: sendProgress
      });

      self.postMessage({ type: "result", requestId, result });
    } catch (err) {
      self.postMessage({
        type: "error",
        requestId,
        error: {
          name: err.name || "Error",
          code: err.code || "PARSE_ERROR",
          message: err.message || String(err)
        }
      });
    } finally {
      currentController = null;
    }
  }
};
