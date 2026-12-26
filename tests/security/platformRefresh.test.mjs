import assert from "node:assert/strict";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { once } from "node:events";
import test from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return next("next/dist/compiled/server-only/empty.js", context);
    return next(specifier, context);
  },
});
const { loadPlatform, siteId } = await import("../../lib/platformStore.ts");
const { defaults } = await import("../../lib/platform.ts");
hooks.deregister();

async function mockBackend(t, respond) {
  const calls = [];
  const server = createServer((req, res) => {
    calls.push({ method: req.method, url: new URL(req.url, "http://localhost") });
    respond(res, calls.length);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const before = { ...process.env };
  t.after(() => {
    server.close();
    server.closeAllConnections();
    for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
  process.env.SUPABASE_URL = "http://127.0.0.1:" + server.address().port;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-only";
  return calls;
}

test("platform read recovers after a peer closes without sending headers", async t => {
  const calls = await mockBackend(t, (res, n) => {
    if (n === 1) return res.destroy();
    res.end(JSON.stringify([{ title: "rev", body: JSON.stringify({ ...defaults, name: "Recovered" }) }]));
  });
  assert.equal((await loadPlatform()).site.name, "Recovered");
  assert.equal(calls.length, 2);
  for (const { method, url } of calls) {
    assert.equal(method, "GET");
    assert.equal(url.pathname, "/rest/v1/announcements");
    assert.equal(url.searchParams.get("id"), "eq." + siteId);
  }
});

test("persistent disconnects stop after one retry and reject instead of caching defaults", async t => {
  const calls = await mockBackend(t, res => res.destroy());
  await assert.rejects(loadPlatform());
  assert.equal(calls.length, 2);
});

test("platform permission errors are not retried", async t => {
  const calls = await mockBackend(t, res => {
    res.writeHead(403);
    res.end("{}");
  });
  await assert.rejects(loadPlatform(), { status: 403 });
  assert.equal(calls.length, 1);
});

test("TLS reset retries with a distinct signal", async t => {
  await mockBackend(t, res => res.end("[]"));
  const signals = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    signals.push(init.signal);
    if (signals.length === 1) {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ECONNRESET" }) });
    }
    return Response.json([]);
  });
  assert.equal((await loadPlatform()).revision, null);
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => signal instanceof AbortSignal));
  assert.notEqual(signals[0], signals[1]);
});
