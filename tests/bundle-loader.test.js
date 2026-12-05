import test from "node:test";
import assert from "node:assert/strict";

import { BundleLoader } from "../src/app/bundle-loader.js";

test("cancelling a worker-backed load rejects its pending promise", async () => {
  const originalWorker = globalThis.Worker;
  let workerInstance;

  class FakeWorker {
    messages = [];
    terminated = false;

    constructor() {
      workerInstance = this;
    }

    postMessage(message) {
      this.messages.push(message);
    }

    terminate() {
      this.terminated = true;
    }
  }

  globalThis.Worker = FakeWorker;
  try {
    const file = new Blob(["fixture"]);
    Object.defineProperty(file, "name", { value: "fixture.bundle" });
    const loader = new BundleLoader();
    const pending = loader.loadFile(file);

    loader.cancel();

    await assert.rejects(pending, (error) => error.code === "CANCELLED");
    assert.equal(workerInstance.terminated, true);
    assert.deepEqual(workerInstance.messages.map((message) => message.type), ["parse", "cancel"]);
  } finally {
    if (originalWorker === undefined) delete globalThis.Worker;
    else globalThis.Worker = originalWorker;
  }
});
