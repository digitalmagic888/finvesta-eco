import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const rpcUrl = process.env.PULSECHAIN_RPC_URL || "https://rpc.pulsechain.com";
const explorer = "https://api.scan.pulsechain.com/api";
const directory = new URL("../public/exchange/brains/", import.meta.url);
const output = fileURLToPath(new URL("history.json", directory));
const identity = {
  chainId: 369,
  gasMoney: "0x3D07A35EBaf3563D19838aeD0d3Ce0DBBc14585e",
  wgpp: "0x07BfA7FdBC4715441632E773E5E859f0d3B4507D",
  pair: "0x8eBe62D5e9D26b637673d91f56900233d6A4910d",
};
const usdc = "0x15d38573d2feeb82e7ad5187ab8c1d52810b1f07";
const wpls = "0xa1077a294dde1b09bb078844df40758a5d0f9a27";
const pulseXv2 = "0x29ea7545def87022badc76323f373ea1e707c523";
const day = 86400;
const windowDays = 90;
const dateOf = time => new Date(time * 1000).toISOString().slice(0, 10);

async function json(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

async function rpc(calls) {
  const batch = calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const data = await json(rpcUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch) });
  assert(Array.isArray(data) && data.length === batch.length, "Incomplete PulseChain RPC batch");
  const replies = new Map(data.map(reply => [reply.id, reply]));
  return batch.map(({ id, method }) => {
    const reply = replies.get(id);
    assert(reply?.jsonrpc === "2.0" && !reply.error && reply.result != null,
      `${method}: ${reply?.error?.message || "missing result"}`);
    return reply.result;
  });
}

const blockAt = n => ["eth_getBlockByNumber", [n, false]];
const hex = n => "0x" + n.toString(16);
const hashIsValid = x => typeof x === "string" && /^0x[0-9a-f]{64}$/i.test(x);
const contractCall = (to, data, ref) => ["eth_call", [{ to, data }, ref]];

function quantity(raw) {
  assert(typeof raw === "string" && /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(raw), "Invalid RPC quantity");
  return BigInt(raw);
}

function number(raw) {
  const n = Number(quantity(raw));
  assert(Number.isSafeInteger(n), "Invalid block number or timestamp");
  return n;
}

async function finalizedHead() {
  const [chain, head] = await rpc([["eth_chainId", []], blockAt("finalized")]);
  assert(number(chain) === identity.chainId && hashIsValid(head.hash), "Unexpected chain or finalized hash");
  const timestamp = number(head.timestamp);
  const age = Date.now() / 1000 - timestamp;
  assert(age >= -120 && age <= 7200, "Stale finalized block");
  const ref = { blockHash: head.hash, requireCanonical: true };
  const [a, b, factory, decimals0, decimals1] = await rpc([
    contractCall(identity.pair, "0x0dfe1681", ref), contractCall(identity.pair, "0xd21220a7", ref),
    contractCall(identity.pair, "0xc45a0155", ref),
    contractCall(usdc, "0x313ce567", ref), contractCall(wpls, "0x313ce567", ref),
  ]);
  const word = address => "0x" + address.slice(2).padStart(64, "0");
  assert.deepEqual([a, b, factory].map(x => x.toLowerCase()), [usdc, wpls, pulseXv2].map(word), "Unexpected PulseX pair identity");
  assert.equal(BigInt(decimals0), 6n);
  assert.equal(BigInt(decimals1), 18n);
  return { number: number(head.number), timestamp };
}

async function collectDay(dayStart, finalizedNumber, verifyBrains) {
  const midnight = dayStart + day;
  const lookup = await json(`${explorer}?module=block&action=getblocknobytime&timestamp=${midnight - 1}&closest=before`);
  assert(lookup.status === "1" && /^\d+$/.test(lookup.result?.blockNumber), "Missing block locator result");
  const n = Number(lookup.result.blockNumber);
  assert(Number.isSafeInteger(n) && n > 0 && n < finalizedNumber, "Closing block and successor must be finalized");
  const [block, next] = await rpc([blockAt(hex(n)), blockAt(hex(n + 1))]);
  const time = number(block.timestamp);
  assert(number(block.number) === n && number(next.number) === n + 1 && hashIsValid(block.hash) && next.parentHash === block.hash &&
    time >= dayStart && time < midnight && number(next.timestamp) >= midnight, "RPC did not confirm the UTC closing block");

  const ref = { blockHash: block.hash, requireCanonical: true };
  const calls = [
    ["eth_getBalance", [identity.gasMoney, ref]], ["eth_getBalance", [identity.wgpp, ref]],
    contractCall(identity.pair, "0x0902f1ac", ref),
  ];
  if (verifyBrains) calls.push(["eth_getCode", [identity.gasMoney, ref]], ["eth_getCode", [identity.wgpp, ref]]);
  const [gas, wgpp, reserves, ...code] = await rpc(calls);
  assert(code.every(x => /^0x(?:[a-f0-9]{2})+$/i.test(x)), "Brain contract missing at closing block");
  assert(typeof reserves === "string" && /^0x[0-9a-f]{192}$/i.test(reserves), "Invalid getReserves result");
  const usdcReserve = BigInt(reserves.slice(0, 66));
  const wplsReserve = BigInt("0x" + reserves.slice(66, 130));
  assert(usdcReserve > 0n && wplsReserve > 0n && usdcReserve < 2n ** 112n && wplsReserve < 2n ** 112n, "Invalid pair reserves");
  return { block: n, hash: block.hash.toLowerCase(), time, gasMoney: quantity(gas).toString(), wgpp: quantity(wgpp).toString(),
    usdc: usdcReserve.toString(), wpls: wplsReserve.toString() };
}

async function retry(label, run) {
  for (let attempt = 1; ; attempt++) {
    try { return await run(); } catch (error) {
      if (attempt >= 3) throw new Error(`${label}: ${error.message}`);
      await wait(attempt * 1250);
    }
  }
}

function parseHistory(text) {
  if (text == null) return [];
  const existing = JSON.parse(text);
  for (const [key, value] of Object.entries(identity)) assert.equal(existing[key], value, "History identity mismatch");
  assert(Array.isArray(existing.samples) && existing.samples.length <= windowDays, "Invalid history samples");
  let lastBlock = 0, lastDay = -1;
  for (const row of existing.samples) {
    assert(Number.isSafeInteger(row.block) && row.block > lastBlock && Number.isSafeInteger(row.time) &&
      Math.floor(row.time / day) > lastDay && hashIsValid(row.hash), "Duplicate or invalid history block");
    for (const key of ["gasMoney", "wgpp", "usdc", "wpls"]) {
      assert(typeof row[key] === "string" && /^(0|[1-9]\d*)$/.test(row[key]), `Invalid history ${key}`);
      const reserve = key === "usdc" || key === "wpls";
      assert(BigInt(row[key]) < (reserve ? 2n ** 112n : 2n ** 256n) && (!reserve || row[key] !== "0"), "Invalid history balance or reserve");
    }
    lastBlock = row.block;
    lastDay = Math.floor(row.time / day);
  }
  return existing.samples;
}

async function readExisting() {
  return readFile(output, "utf8").catch(error => { if (error.code !== "ENOENT") throw error; return null; });
}

async function refresh() {
  const initial = await readExisting();
  const stored = parseHistory(initial);
  const head = await retry("Finalized PulseChain head", finalizedHead);
  const today = Math.floor(head.timestamp / day) * day;
  assert(!stored.length || stored.at(-1).time < today, "Refusing a finalized head older than the saved history");
  const days = Array.from({ length: windowDays }, (_, i) => today - (windowDays - i) * day);
  const byDay = new Map(stored.map(row => [Math.floor(row.time / day) * day, row]));
  const missing = days.filter(d => !byDay.has(d));
  console.log(`Checking ${missing.length} missing UTC closes in ${dateOf(days[0])}–${dateOf(days.at(-1))}.`);
  for (let start = 0; start < missing.length; start += 3) {
    const group = missing.slice(start, start + 3);
    const result = await Promise.all(group.map(d => retry(dateOf(d), () => collectDay(d, head.number, d === missing[0]))));
    group.forEach((d, i) => byDay.set(d, result[i]));
    if ((start + group.length) % 15 === 0) console.log(`Verified ${start + group.length}/${missing.length} UTC closes.`);
  }
  const samples = days.map(d => byDay.get(d));
  // One compact sample per line keeps daily changes reviewable.
  const header = JSON.stringify(identity, null, 2).replace(/\n}$/, ",");
  const body = header + '\n  "samples": [\n' + samples.map(row => "    " + JSON.stringify(row)).join(",\n") + "\n  ]\n}\n";
  parseHistory(body);
  if (initial === body) { console.log("All 90 completed UTC days are already recorded."); return; }

  await mkdir(directory, { recursive: true });
  const lockPath = output + ".lock";
  const staged = output + "." + randomUUID() + ".tmp";
  const lock = await open(lockPath, "wx");
  try {
    assert((await readExisting()) === initial, "Another history refresh finished first; retry");
    await writeFile(staged, body, { flag: "wx", flush: true });
    await rename(staged, output);
  } finally {
    await rm(staged, { force: true });
    await lock.close();
    await rm(lockPath, { force: true });
  }
  console.log(`Saved ${samples.length} UTC closes through block ${samples.at(-1).block}.`);
}

refresh().catch(error => {
  console.error("Printer brain history refresh failed:", error.message);
  process.exitCode = 1;
});
