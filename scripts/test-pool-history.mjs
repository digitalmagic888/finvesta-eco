// node --test scripts/test-pool-history.mjs. No real network or POP cache.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const path = "/exchange/api/pool-history";
const time = 1800002345;
const cutoff = Math.floor((time - 604800 - 1800) / 3600) * 3600;
const hour = periodStartUnix => ({
  periodStartUnix, tvlToken0: "1.4", tvlToken1: "10", volumeToken0: "3", volumeToken1: "1",
  grossFeesToken0: "0.2", grossFeesToken1: "0", protocolFeesToken0: "0.1", protocolFeesToken1: "0",
  lpFeesToken0: "0.1", lpFeesToken1: "0"
});
const token = n => ({ id: "0x" + n.repeat(40), name: n, symbol: n, decimals: 18 });
const payload = () => ({ data: {
  _meta: { hasIndexingErrors: false, block: { number: 123, timestamp: time } },
  pools: [{
    id: token("a").id, token0: token("b"), token1: token("c"), tickSpacing: 200, feeTier: 10000,
    tvlToken0: "1", tvlToken1: "2", txCount: "15", liquidity: "100", sqrtPriceX96: "1000",
    hourData: [hour(cutoff + 3600)], anchor: [hour(cutoff)]
  }]
} });

let instance = 0;
const isolate = async () => (await import("../functions/exchange/api/pool-history.js?test=" + (++instance))).onRequest;
async function setup(t) {
  const env = { clock: time, upstream: () => Response.json(payload()), handler: await isolate() };
  t.mock.method(Date, "now", () => env.clock * 1000);
  env.fetch = t.mock.method(globalThis, "fetch", (...args) => env.upstream(...args));
  const previous = globalThis.caches;
  t.after(() => { if (previous === undefined) delete globalThis.caches; else globalThis.caches = previous; });
  globalThis.caches = { default: {
    match: async key => key.url === env.key ? env.cached.clone() : undefined,
    put: async (key, entry) => { env.key = key.url; env.cached = entry; }
  } };
  env.get = async (suffix = "", method = "GET") => {
    const request = new Request("https://finvesta.eco" + path + suffix, { method, headers: { Cookie: "local=only", Authorization: "test" } });
    const pending = [];
    const response = await env.handler({ request, waitUntil: work => pending.push(work) });
    await Promise.all(pending);
    assert.equal(response.headers.get("X-Finvesta-History"), "1");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    return response;
  };
  return env;
}

test("only the exact Pages route runs and only a query-free GET can reach Goldsky", async t => {
  const routes = JSON.parse(readFileSync(new URL("../public/_routes.json", import.meta.url)));
  assert.deepEqual(routes, { version: 1, include: [path], exclude: [] });
  const env = await setup(t);
  for (const method of ["OPTIONS", "HEAD", "POST", "DELETE"]) {
    const response = await env.get("", method);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("Allow"), "GET");
  }
  assert.equal((await env.get("?first=999")).status, 400);
  assert.equal(env.fetch.mock.callCount(), 0);
});

test("one fixed anonymous query includes both sides of the window and is shared for 90 seconds", async t => {
  const env = await setup(t);
  assert.deepEqual(await (await env.get()).json(), payload());
  const [target, init] = env.fetch.mock.calls[0].arguments;
  assert.equal(target, "https://api.goldsky.com/api/public/project_cms5kyxvg6njc01q95rtj9vvc/subgraphs/finvesta-v3/1.0.0/gn");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "manual");
  assert.deepEqual(init.headers, { "Content-Type": "application/json", Accept: "application/json" });
  const { query, variables } = JSON.parse(init.body);
  assert.deepEqual(variables, { first: 200, hours: 200 });
  assert.ok(query.includes("hourData(first:$hours,orderBy:periodStartUnix,orderDirection:desc,where:{periodStartUnix_gt:" + cutoff + "})"));
  assert.ok(query.includes("anchor:hourData(first:1,orderBy:periodStartUnix,orderDirection:desc,where:{periodStartUnix_lte:" + cutoff + "})"));
  assert.equal(query.split("{" + Object.keys(hour(0)).join(" ") + "}").length, 3);
  assert.equal(env.cached.headers.get("Cache-Control"), "public, max-age=90");
  env.handler = await isolate();
  env.clock += 89;
  assert.deepEqual(await (await env.get()).json(), payload());
  assert.equal(env.fetch.mock.callCount(), 1);
  env.clock++;
  assert.equal((await env.get()).status, 200);
  assert.equal(env.fetch.mock.callCount(), 2);
});

test("overlapping cold arrivals each get a readable response from a single short lookup", async t => {
  const env = await setup(t);
  const started = Promise.withResolvers(), pending = Promise.withResolvers();
  env.upstream = () => { started.resolve(); return pending.promise; };
  const first = env.get();
  await started.promise;
  const second = env.get();
  await new Promise(resolve => setTimeout(resolve, 5));
  pending.resolve(Response.json(payload()));
  assert.deepEqual(await (await first).json(), payload());
  assert.deepEqual(await (await second).json(), payload());
  assert.equal(env.fetch.mock.callCount(), 1);
});

test("the edge lifetime cannot outlive the original indexed data", async t => {
  const env = await setup(t);
  env.clock += 1798;
  assert.equal((await env.get()).status, 200);
  assert.equal(env.cached.headers.get("Cache-Control"), "public, max-age=2");
  env.clock += 3;
  assert.equal((await env.get()).status, 503);
  assert.equal(env.fetch.mock.callCount(), 2);
});

test("invalid data never enters the success cache and retries after the short pause", async t => {
  const env = await setup(t);
  for (const corrupt of [
    p => p.errors = [{ message: "unavailable" }], p => p.data._meta.hasIndexingErrors = true,
    p => p.data._meta.block.timestamp -= 1801, p => p.data._meta.block.timestamp += 61,
    p => delete p.data._meta.block, p => p.data.pools.push(p.data.pools[0]), p => p.data.pools = [],
    p => p.data.pools[0].hourData.push(hour(cutoff + 3600)),
    p => p.data.pools[0].token0.id = "bad", p => delete p.data.pools[0].anchor,
    p => p.data.pools[0].anchor[0].periodStartUnix++, p => p.data.pools[0].hourData[0].tvlToken0 = null,
    p => p.data.pools[0].hourData[0].lpFeesToken1 = "1e999", p => p.data.pools[0].hourData[0].volumeToken1 = "-1"
  ]) {
    const bad = payload();
    bad.data._meta.block.timestamp = env.clock;
    corrupt(bad);
    env.upstream = () => Response.json(bad);
    const result = await env.get();
    assert.equal(result.status, 503, String(corrupt));
    assert.equal(result.headers.get("Retry-After"), "10");
    assert.equal(env.cached.headers.get("X-History-Status"), "503");
    env.clock += 10;
  }
  env.upstream = () => new Response("<!doctype html>");
  assert.equal((await env.get()).status, 503);
  env.clock += 10;
  env.upstream = () => Response.json(payload());
  assert.equal((await env.get()).status, 200);
});

test("429 seconds and 503 HTTP dates count down across different isolates in the POP", async t => {
  const env = await setup(t);
  for (const status of [429, 503]) {
    const hint = status === 429 ? "120" : new Date((env.clock + 120) * 1000).toUTCString();
    env.upstream = () => new Response(null, { status, headers: { "Retry-After": hint } });
    assert.equal((await env.get()).headers.get("Retry-After"), "120");
    env.handler = await isolate();
    env.clock += 119;
    const retry = await env.get();
    assert.equal(retry.status, status);
    assert.equal(retry.headers.get("Retry-After"), "1");
    env.clock++;
  }
  assert.equal(env.fetch.mock.callCount(), 2);
});

test("absent and failed POP caches do not prevent delivery or local backoff", async t => {
  const env = await setup(t);
  const fail = () => { throw new Error("offline"); };
  globalThis.caches = { default: { match: fail, put: fail } };
  assert.equal((await env.get()).status, 200);
  delete globalThis.caches;
  env.clock += 90;
  assert.equal((await env.get()).status, 200);
  env.clock += 90;
  env.upstream = fail;
  assert.equal((await env.get()).status, 503);
  assert.equal((await env.get()).status, 503);
  assert.equal(env.fetch.mock.callCount(), 3);
});

test("a stalled cache and stalled upstream body have separate bounded waits", async t => {
  const env = await setup(t);
  const waits = [];
  t.mock.method(globalThis, "setTimeout", (fn, ms) => { waits.push(ms); queueMicrotask(fn); });
  globalThis.caches.default.match = () => new Promise(() => {});
  env.upstream = () => ({ ok: true, text: () => new Promise(() => {}) });
  assert.equal((await env.get()).status, 503);
  assert.deepEqual(waits, [500, 10000, 2000]);
  assert.equal(env.fetch.mock.calls[0].arguments[1].signal.aborted, true);
});
