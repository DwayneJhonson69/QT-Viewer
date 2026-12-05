import test from "node:test";
import assert from "node:assert/strict";

import { resolveClerkProxyUrl, resolveConfig } from "../src/lib/config.ts";
import { getNetlifyRedirectUrl } from "../src/lib/redirect.ts";

test("resolveConfig validates NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and Ko-fi URL", () => {
  const validConfig = resolveConfig({
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_vercel123"
  });
  assert.equal(validConfig.clerkEnabled, true);
  assert.equal(validConfig.clerkKeyError, null);
  assert.equal(validConfig.clerkPublishableKey, "pk_live_vercel123");
  assert.equal(validConfig.kofiUrl, "https://ko-fi.com/twixies");

  const missingConfig = resolveConfig({});
  assert.equal(missingConfig.clerkEnabled, false);
  assert.match(missingConfig.clerkKeyError ?? "", /NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY/);

  const invalidConfig = resolveConfig({
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "sk_test_not_publishable"
  });
  assert.equal(invalidConfig.clerkEnabled, false);
  assert.match(invalidConfig.clerkKeyError ?? "", /pk_/);
});

test("getNetlifyRedirectUrl redirects GitHub Pages hosts to twixies.vercel.app", () => {
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "dwaynejhonson69.github.io",
      pathname: "/twixie",
      search: "",
      hash: ""
    }),
    "https://twixies.vercel.app/"
  );
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "DwayneJhonson69.github.io",
      pathname: "/Twixie/preview",
      search: "?tab=1",
      hash: "#top"
    }),
    "https://twixies.vercel.app/preview?tab=1#top"
  );
  assert.equal(
    getNetlifyRedirectUrl({
      hostname: "twixies.vercel.app",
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

test("resolveClerkProxyUrl enables /__clerk only for live keys on *.vercel.app", () => {
  assert.equal(
    resolveClerkProxyUrl("pk_live_abc", { hostname: "twixies.vercel.app", origin: "https://twixies.vercel.app" }),
    "https://twixies.vercel.app/__clerk"
  );
  assert.equal(
    resolveClerkProxyUrl("pk_test_abc", { hostname: "twixies.vercel.app", origin: "https://twixies.vercel.app" }),
    undefined
  );
  assert.equal(
    resolveClerkProxyUrl("pk_live_abc", { hostname: "localhost", origin: "http://localhost:5173" }),
    undefined
  );
});
