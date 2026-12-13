// Read-only PulseChain data. Each observation uses the same block for
// the two native balances and the bridged USDC / WPLS reserves.
export const contracts = {
  supervisor: "0x9C94a054DC3c496A6C8960169A95B9cc7655b1A8",
  gasMoney: "0x3D07A35EBaf3563D19838aeD0d3Ce0DBBc14585e",
  wgpp: "0x07BfA7FdBC4715441632E773E5E859f0d3B4507D",
  pair: "0x8eBe62D5e9D26b637673d91f56900233d6A4910d",
  usdc: "0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07",
  wpls: "0xA1077a294dDE1B09bB078844df40758a5D0f9a27"
};

const equal = (a, b) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
const hashPattern = /^0x[0-9a-f]{64}$/i;
export const day = 86400;
export const dayIndex = point => Math.floor(point.time / day);

function validPoint(p) {
  return p && Number.isSafeInteger(p.block) && p.block > 0 && hashPattern.test(p.hash) &&
    Number.isSafeInteger(p.time) && p.time > 0 && p.time <= Date.now()/1000 + 120 &&
    ["gasMoney", "wgpp", "usdc", "wpls"].every(key => typeof p[key] === "string" && /^\d{1,78}$/.test(p[key])) &&
    BigInt(p.wpls) > 0n && BigInt(p.usdc) > 0n;
}

export function verifyHistory(history) {
  if (history?.chainId !== 369 || !["gasMoney","wgpp","pair"].every(k => equal(history[k], contracts[k])) ||
      !Array.isArray(history.samples) || !history.samples.length ||
      !history.samples.every((p, i, a) => validPoint(p) && (!i || (p.block > a[i-1].block && dayIndex(p) > dayIndex(a[i-1]))))) {
    throw Error("Invalid brain balance history");
  }
  return history.samples;
}

// Convert only at display precision. Preserve the raw balances for the ledger.
export function valueAt(point, key) {
  const wei = BigInt(point[key]);
  const microUsd = wei * BigInt(point.usdc) / BigInt(point.wpls);
  return { pls: Number(wei) / 1e18, usd: Number(microUsd) / 1e6 };
}

export function series(history, latest, days) {
  const end = latest && (!history.length || latest.block > history.at(-1).block) ? latest : history.at(-1);
  if (!end) return [];
  const start = dayIndex(end) - days;
  const points = history.filter(p => dayIndex(p) >= start && dayIndex(p) < dayIndex(end));
  return points.concat(end);
}

async function batch(endpoint, calls) {
  const res = await fetch(endpoint, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify(calls.map(([method, ...params], id) => ({jsonrpc:"2.0", id, method, params}))),
    signal: AbortSignal.timeout(9500), credentials: "omit", referrerPolicy: "no-referrer"
  });
  if (!res.ok) throw Error("RPC unavailable");
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length !== calls.length) throw Error("Incomplete RPC response");
  return calls.map((_, id) => {
    const row = rows.find(r => r.id === id);
    if (row?.error || row?.result == null) throw Error("Missing chain data");
    return row.result;
  });
}

function uint(hex) {
  if (typeof hex !== "string" || !/^0x[0-9a-f]{1,64}$/i.test(hex)) throw Error("Malformed amount");
  return BigInt(hex);
}

export async function readBalances(endpoint) {
  const [chain, header] = await batch(endpoint, [["eth_chainId"], ["eth_getBlockByNumber", "finalized", false]]);
  if (uint(chain) !== 369n || !hashPattern.test(header.hash)) throw Error("Unexpected chain");
  const block = Number(uint(header.number)), time = Number(uint(header.timestamp));
  const tag = {blockHash:header.hash, requireCanonical:true};
  const call = (to, data) => ["eth_call", {to, data}, tag];
  const brain = i => call(contracts.supervisor, "0x097553cb" + String(i).padStart(64, "0")); // brains(uint256)
  const [gasMoney, wgpp, reserves, token0, token1, brain0, brain1, count] = await batch(endpoint, [
    ["eth_getBalance",contracts.gasMoney,tag], ["eth_getBalance",contracts.wgpp,tag],
    call(contracts.pair,"0x0902f1ac"), call(contracts.pair,"0x0dfe1681"), call(contracts.pair,"0xd21220a7"),
    brain(0), brain(1), call(contracts.supervisor,"0x7eba594f") // totalUpkeeps()
  ]);
  if (![token0,token1,brain0,brain1].every((value,i) =>
    hashPattern.test(value) && uint(value) === BigInt([contracts.usdc,contracts.wpls,contracts.gasMoney,contracts.wgpp][i])) ||
    !/^0x[0-9a-f]{192}$/i.test(reserves)) throw Error("Unexpected supervisor or pricing pair");
  const sample = {
    block, hash:header.hash, time, gasMoney:String(uint(gasMoney)), wgpp:String(uint(wgpp)),
    usdc:String(uint(reserves.slice(0,66))), wpls:String(uint("0x"+reserves.slice(66,130))),
    upkeeps:uint(count)
  };
  if (!validPoint(sample) || Date.now()/1000-time > 3600) throw Error("Stale or invalid block");
  return sample;
}
