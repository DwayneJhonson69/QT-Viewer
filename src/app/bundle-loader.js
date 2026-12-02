/**
 * Manages AssetBundle loading via Web Worker (with main-thread fallback).
 */

import { extractBundleAssets } from "../core/asset-extractor.js";
import { CancelledError } from "../utils/errors.js";

export class BundleLoader {
  constructor() {
    this.worker = null;
    this.activeAbort = null;
    this.requestSeq = 0;
  }

  cancel() {
    if (this.activeAbort) {
      this.activeAbort.abort();
    }
    if (this.worker) {
      this.worker.postMessage({ type: "cancel" });
      this.worker.terminate();
      this.worker = null;
    }
  }

  async loadFile(file, onProgress = () => {}) {
    this.cancel();
    const requestId = ++this.requestSeq;

    if (typeof Worker !== "undefined") {
      try {
        return await this._loadInWorker(file, requestId, onProgress);
      } catch (err) {
        if (err.code === "CANCELLED") throw err;
        if (err.isWorkerInitError) {
          return this._loadOnMainThread(file, onProgress);
        }
        throw err;
      }
    }

    return this._loadOnMainThread(file, onProgress);
  }

  _loadInWorker(file, requestId, onProgress) {
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(new URL("../workers/parser-worker.js", import.meta.url), { type: "module" });
      } catch (initErr) {
        const err = new Error(`Worker init failed: ${initErr.message}`);
        err.isWorkerInitError = true;
        reject(err);
        return;
      }

      this.worker = worker;
      let settled = false;

      worker.onmessage = (event) => {
        const msg = event.data;
        if (!msg || msg.requestId !== requestId) return;

        if (msg.type === "progress") {
          onProgress(msg.stage, msg.percent, msg.detail);
        } else if (msg.type === "result") {
          settled = true;
          worker.terminate();
          if (this.worker === worker) this.worker = null;
          resolve(msg.result);
        } else if (msg.type === "error") {
          settled = true;
          worker.terminate();
          if (this.worker === worker) this.worker = null;
          const e = new Error(msg.error?.message || "Unknown worker error");
          e.name = msg.error?.name || "Error";
          e.code = msg.error?.code || "PARSE_ERROR";
          reject(e);
        }
      };

      worker.onerror = (ev) => {
        if (settled) return;
        settled = true;
        worker.terminate();
        if (this.worker === worker) this.worker = null;
        const err = new Error(ev.message || "Parser worker failed");
        err.isWorkerInitError = true;
        reject(err);
      };

      worker.postMessage({ type: "parse", requestId, file, fileName: file.name });
    });
  }

  async _loadOnMainThread(file, onProgress) {
    const controller = new AbortController();
    this.activeAbort = controller;

    onProgress("reading", 2, `Reading ${file.name}...`);
    const buf = await file.arrayBuffer();
    if (controller.signal.aborted) throw new CancelledError();

    return extractBundleAssets(new Uint8Array(buf), {
      fileName: file.name,
      signal: controller.signal,
      onProgress
    });
  }
}
