import test from "node:test";
import assert from "node:assert/strict";

import { resolveConfig } from "../src/lib/config.ts";
import { getNetlifyRedirectUrl } from "../src/lib/redirect.ts";

test("resolveConfig validates VITE_CLERK_PUBLISHABLE_KEY and Ko-fi URL", () => {
  const validConfig = resolveConfig({
    VITE_CLERK_PUBLISHABLE_KEY: "pk_test_local123"
  });
  assert.equal(validConfig.clerkEnabled, true);
  assert.equal(validConfig.clerkKeyError, null);
  assert.equal(validConfig.clerkPublishableKey, "pk_test_local123");
  assert.equal(validConfig.kofiUrl, "https://ko-fi.com/twixies");

  const missingConfig = resolveConfig({});
  assert.equal(missingConfig.clerkEnabled, false);
  assert.match(missingConfig.clerkKeyError ?? "", /VITE_CLERK_PUBLISHABLE_KEY/);

  const invalidConfig = resolveConfig({
    VITE_CLERK_PUBLISHABLE_KEY: "sk_test_not_publishable"
  });
  assert.equal(invalidConfig.clerkEnabled, false);
  assert.match(invalidConfig.clerkKeyError ?? "", /pk_/);
});

test("getNetlifyRedirectUrl redirects GitHub Pages hosts to twixies.netlify.app", () => {
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "dwaynejhonson69.github.io",
      pathname: "/twixie",
      search: "",
      hash: ""
    }),
    "https://twixies.netlify.app/"
  );
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "DwayneJhonson69.github.io",
      pathname: "/Twixie/preview",
      search: "?tab=1",
      hash: "#top"
    }),
    "https://twixies.netlify.app/preview?tab=1#top"
  );
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "twixies.netlify.app",
      pathname: "/",
      search: "",
      hash: ""
    }),
    null
  );
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "localhost",
      pathname: "/",
      search: "",
      hash: ""
    }),
    null
  );
});
