import assert from "node:assert/strict";
import { test } from "node:test";
import { api, AuthenticationRedirectError } from "./client-api";

function installWindowStub() {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const redirects: string[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      location: {
        pathname: "/top-up",
        href: "http://localhost:3000/top-up",
        replace: (url: string) => redirects.push(url),
      },
    },
  });
  return {
    redirects,
    restore() {
      if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
      else Reflect.deleteProperty(globalThis, "window");
    },
  };
}

test("401 API responses redirect to sign-in instead of surfacing an error", async () => {
  const windowStub = installWindowStub();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
  try {
    await assert.rejects(api("/api/top-ups/quote"), AuthenticationRedirectError);
    assert.deepEqual(windowStub.redirects, ["/login"]);
  } finally {
    globalThis.fetch = originalFetch;
    windowStub.restore();
  }
});

test("a followed redirect to the sign-in page is treated as an auth failure", async () => {
  const windowStub = installWindowStub();
  const originalFetch = globalThis.fetch;
  const response = new Response("<html>sign in</html>", {
    status: 200,
    headers: { "Content-Type": "text/html" },
  });
  Object.defineProperty(response, "redirected", { value: true });
  Object.defineProperty(response, "url", { value: "http://localhost:3000/login?callbackUrl=%2Ftop-up" });
  globalThis.fetch = async () => response;
  try {
    await assert.rejects(api("/api/top-ups/quote"), AuthenticationRedirectError);
    assert.deepEqual(windowStub.redirects, ["/login"]);
  } finally {
    globalThis.fetch = originalFetch;
    windowStub.restore();
  }
});
