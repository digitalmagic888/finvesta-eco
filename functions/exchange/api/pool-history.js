const SUBGRAPH = "https://api.goldsky.com/api/public/project_cms5kyxvg6njc01q95rtj9vvc/subgraphs/finvesta-v3/1.0.0/gn";
const MAX_AGE = 1800;
const METRICS = "tvlToken0 tvlToken1 volumeToken0 volumeToken1 grossFeesToken0 grossFeesToken1 protocolFeesToken0 protocolFeesToken1 lpFeesToken0 lpFeesToken1";
const now = () => Math.floor(Date.now() / 1000);
const address = value => typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value);
const token = t => address(t?.id) && Number.isInteger(t.decimals) && t.decimals >= 0 && t.decimals <= 255;

// Goldsky sends decimal strings. Ordinary decimals with at most 308 digits
// are always finite, so avoid floating-point conversion on every hourly field.
function amount(n) {
  if (n === "0") return true;
  if (typeof n !== "string") return Number.isFinite(n) && n >= 0;
  if (n.length <= 308 && /^\d+(?:\.\d+)?$/.test(n)) return true;
  return /^\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(n) && Number.isFinite(+n);
}

// Keep the last observation before the window for the initial time-weighted TVL.
function historyQuery(cutoff) {
  return {
    query: "query PoolFallback($first:Int!,$hours:Int!){" +
      "_meta{block{number timestamp} hasIndexingErrors} " +
      "pools(first:$first,orderBy:txCount,orderDirection:desc,where:{initialized:true}){" +
      "id feeTier tickSpacing sqrtPriceX96 liquidity tvlToken0 tvlToken1 txCount token0{id symbol name decimals} token1{id symbol name decimals} " +
      "hourData(first:$hours,orderBy:periodStartUnix,orderDirection:desc,where:{periodStartUnix_gt:" + cutoff + "}){periodStartUnix " + METRICS + "} " +
      "anchor:hourData(first:1,orderBy:periodStartUnix,orderDirection:desc,where:{periodStartUnix_lte:" + cutoff + "}){periodStartUnix " + METRICS + "}}}",
    variables: { first: 200, hours: 200 }
  };
}

function validatedTimestamp(payload, cutoff) {
  const { _meta, pools } = payload?.data || {};
  const timestamp = _meta?.block?.timestamp;
  if ((payload?.errors != null && (!Array.isArray(payload.errors) || payload.errors.length)) ||
      _meta?.hasIndexingErrors !== false || !Number.isSafeInteger(_meta.block?.number) || _meta.block.number <= 0 ||
      !Number.isSafeInteger(timestamp) || timestamp < now() - MAX_AGE || timestamp > now() + 60 ||
      !Array.isArray(pools) || !pools.length || pools.length > 200) return null;
  const ids = new Set();
  function validHour(row, recent) {
    return Number.isSafeInteger(row?.periodStartUnix) && row.periodStartUnix > 0 && row.periodStartUnix <= timestamp &&
      (row.periodStartUnix > cutoff) === recent && amount(row.tvlToken0) && amount(row.tvlToken1) &&
      amount(row.volumeToken0) && amount(row.volumeToken1) && amount(row.lpFeesToken0) && amount(row.lpFeesToken1) &&
      amount(row.grossFeesToken0) && amount(row.grossFeesToken1) && amount(row.protocolFeesToken0) && amount(row.protocolFeesToken1);
  }
  for (const pool of pools) {
    if (!address(pool?.id) || ids.has(pool.id.toLowerCase()) || !token(pool.token0) || !token(pool.token1) ||
        !Number.isInteger(pool.feeTier) || pool.feeTier < 0 || pool.feeTier > 1000000 ||
        !Number.isInteger(pool.tickSpacing) || pool.tickSpacing <= 0 || !amount(pool.tvlToken0) || !amount(pool.tvlToken1) ||
        ![pool.sqrtPriceX96, pool.liquidity, pool.txCount].every(n => amount(n) && /^\d+$/.test(n)) ||
        !Array.isArray(pool.hourData) || pool.hourData.length > 200 || !pool.hourData.every((row, i) =>
          validHour(row, true) && (i === 0 || row.periodStartUnix < pool.hourData[i - 1].periodStartUnix)) ||
        !Array.isArray(pool.anchor) || pool.anchor.length > 1 || !pool.anchor.every(row => validHour(row, false))) return null;
    ids.add(pool.id.toLowerCase());
  }
  return timestamp;
}

function reply(status, body, extra) {
  return new Response(body, { status, headers: {
    "Content-Type": "application/json", "Cache-Control": "no-store", "X-Finvesta-History": "1", ...extra
  } });
}

async function bounded(task, ms, controller) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller?.abort(); reject(new Error("Timeout")); }, ms);
  });
  try { return await Promise.race([task, timeout]); }
  finally { clearTimeout(timer); }
}

function failure(status = 503, hint) {
  const seconds = /^\d+$/.test(hint) ? Number(hint) : Math.ceil(Date.parse(hint) / 1000) - now();
  const delay = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 10;
  return { status, until: now() + delay, body: '{"error":"Pool history temporarily unavailable"}' };
}

async function loadHistory(signal) {
  const cutoff = Math.floor((now() - 604800 - MAX_AGE) / 3600) * 3600;
  const response = await fetch(SUBGRAPH, {
    method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(historyQuery(cutoff)), signal
  });
  if (!response.ok) return failure(response.status === 429 ? 429 : 503, response.headers.get("Retry-After"));
  const body = await response.text();
  const timestamp = validatedTimestamp(JSON.parse(body), cutoff);
  if (!timestamp) return failure();
  return { status: 200, body, until: Math.min(now() + 90, timestamp + MAX_AGE) };
}

// Share only completed public text in this isolate. Streams, promises and
// timers belong to the individual Cloudflare request that created them.
let latest, loadingUntil = 0;
export async function onRequest(context) {
  const { request } = context;
  if (request.method !== "GET") return reply(405, '{"error":"GET required"}', { Allow: "GET" });
  if (request.url.includes("?")) return reply(400, '{"error":"Query parameters are not supported"}');
  const key = new Request(new URL("/exchange/api/pool-history?edge=1", request.url));
  let cache, result;
  try {
    cache = globalThis.caches?.default;
    const hit = cache && await bounded(cache.match(key), 500);
    if (hit) {
      const status = Number(hit.headers.get("X-History-Status"));
      const until = Number(hit.headers.get("X-History-Until"));
      if (until > now() && [200, 429, 503].includes(status)) result = { status, until, body: hit.body };
    }
  } catch { /* The fixed upstream is available without the POP cache. */ }
  // An isolate cannot transfer an in-flight response to another request.
  // Followers wait for the finished public text or the original timeout.
  const deadline = Date.now() + 10500;
  for (let delay = 50; !result && loadingUntil > Date.now(); delay = Math.min(delay * 2, 250)) {
    if (Date.now() >= deadline) return reply(503, '{"error":"Pool history is busy"}', { "Retry-After": "2" });
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  if (!result && latest?.until > now()) result = latest;
  if (!result) {
    const controller = new AbortController();
    loadingUntil = Date.now() + 10250;
    try { result = await bounded(loadHistory(controller.signal), 10000, controller); }
    catch { result = failure(); }
    latest = result;
    loadingUntil = 0;
    const ttl = result.until - now();
    if (cache && ttl > 0) {
      // Cache an internal 200 envelope so a 429/503 also suppresses repeated requests.
      const entry = new Response(result.body, { headers: {
        "Cache-Control": "public, max-age=" + ttl, "X-History-Status": String(result.status),
        "X-History-Until": String(result.until)
      } });
      const write = Promise.resolve().then(() => cache.put(key, entry));
      const completion = bounded(write, 2000).catch(() => {});
      context.waitUntil?.(completion);
    }
  }
  return reply(result.status, result.body, result.status === 200 ? {} : {
    "Retry-After": String(Math.max(1, result.until - now()))
  });
}
