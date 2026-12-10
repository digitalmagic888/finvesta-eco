import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { finvestaAddress } from "../data/finvesta-contract.js";

const token = finvestaAddress.toLowerCase();
const rpcUrl = process.env.PULSECHAIN_RPC_URL || "https://rpc.pulsechain.com";
const output = fileURLToPath(new URL("../data/finvesta-lp-snapshot.json", import.meta.url));
const minimumReserve = 1500;
const scale = 100_000_000n;
const pageSize = 100;
const versions = [
  { version: "V1", index: "pulsex", factory: "0x1715a3e4a142d8b698131108995174f37aeba10d" },
  { version: "V2", index: "pulsexv2", factory: "0x29ea7545def87022badc76323f373ea1e707c523" },
];
// The guide uses names for Gas Money and MISSOR, whose contract symbols are emoji.
const labels = {
  "0xa1077a294dde1b09bb078844df40758a5d0f9a27": { name: "WPLS", description: "Wrapped PLS" },
  "0x042b48a98b37042d58bc8defeeb7ca4ec76e6106": { name: "Gas Money" },
  "0x063e79cf6a555dac9033eaa3c61a8f02f1020759": { name: "MISSOR" },
};
const metaFields = "block { number hash } hasIndexingErrors";

async function post(url, body) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30_000), body: JSON.stringify(body),
      });
      if (response.ok) return await response.json();
      throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
    } catch (error) {
      if (attempt >= 2) throw error;
      await wait(1000 * (attempt + 1));
    }
  }
}

async function rpc(calls) {
  const batch = calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const data = await post(rpcUrl, batch);
  assert(Array.isArray(data) && data.length === batch.length, "Incomplete PulseChain RPC batch");
  const replies = new Map(data.map(reply => [reply.id, reply]));
  return batch.map(({ id, method }) => {
    const reply = replies.get(id);
    assert(reply?.jsonrpc === "2.0" && !reply.error && reply.result != null,
      `${method} failed: ${reply?.error?.message ?? "missing result"}`);
    return reply.result;
  });
}

async function graph(index, query, variables) {
  const reply = await post(`https://graph.pulsechain.com/subgraphs/name/pulsechain/${index}`, { query, variables });
  assert(!reply.errors?.length && reply.data?._meta?.hasIndexingErrors === false,
    `${index} reported an error: ${reply.errors?.[0]?.message ?? "unhealthy index"}`);
  return reply.data;
}

function uint(hex) {
  assert(typeof hex === "string" && /^0x[0-9a-f]+$/i.test(hex), "Invalid RPC quantity");
  const value = Number(BigInt(hex));
  assert(Number.isSafeInteger(value), "Invalid block number or timestamp");
  return value;
}

async function commonBlock() {
  const [chain, ...heads] = await Promise.all([
    rpc([["eth_chainId", []], ["eth_getBlockByNumber", ["finalized", false]]]),
    ...versions.map(({ index }) => graph(index, `{ _meta { ${metaFields} } }`)),
  ]);
  assert(uint(chain[0]) === 369, "RPC is not PulseChain");
  const heights = heads.map(({ _meta }) => _meta.block.number);
  assert(heights.every(n => Number.isSafeInteger(n) && n > 0), "Invalid PulseX index height");
  const number = Math.min(uint(chain[1].number), ...heights);
  const [block] = await rpc([["eth_getBlockByNumber", ["0x" + number.toString(16), false]]]);
  assert(uint(block.number) === number && /^0x[0-9a-f]{64}$/i.test(block.hash), "Invalid common block");
  const time = uint(block.timestamp) * 1000;
  const age = Date.now() - time;
  assert(age >= -120_000 && age <= 2 * 60 * 60_000, "Common finalized and indexed block is stale");
  return { number, hash: block.hash.toLowerCase(), timestamp: new Date(time).toISOString() };
}

const validAddress = value => typeof value === "string" && /^0x[0-9a-f]{40}$/.test(value);

async function listPairs(source, side, block) {
  const query = `query ($cursor: ID!, $token: String!, $block: Block_height!) {
    _meta(block: $block) { ${metaFields} }
    pairs(first: ${pageSize}, orderBy: id, orderDirection: asc, block: $block,
      where: { id_gt: $cursor, token${side}: $token }) {
      id token0 { id name symbol } token1 { id name symbol } reserve0 reserve1
    }
  }`;
  const pairs = [];
  let cursor = "0x0000000000000000000000000000000000000000";
  for (;;) {
    const page = await graph(source.index, query, { cursor, token, block: { hash: block.hash } });
    assert(page._meta.block.number === block.number && page._meta.block.hash === block.hash,
      "PulseX index returned a different block");
    assert(Array.isArray(page.pairs) && page.pairs.length <= pageSize, "Invalid index page");
    for (const pair of page.pairs) {
      assert(validAddress(pair.id) && pair.id > cursor, "Duplicate or out-of-order pair in index");
      assert(pair[`token${side}`]?.id === token, "Index returned a different token");
      const counter = pair[`token${1 - side}`];
      assert(validAddress(counter?.id) && counter.id !== token, "Invalid counter-token address");
      pairs.push({ ...pair, side, counter, source });
      cursor = pair.id;
    }
    if (page.pairs.length < pageSize) break;
  }
  // Both positions have permanent, historically observed direct pairs on each factory.
  assert(pairs.length, `Missing ${source.version} token${side} pair inventory`);
  return pairs;
}

function indexedRaw(value) {
  assert(typeof value === "string" && /^\d+(?:\.\d{1,8})?$/.test(value), "Invalid indexed FINVESTA reserve");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(8, "0"));
}

function displayReserve(raw) {
  const fraction = String(raw % scale).padStart(8, "0").replace(/0+$/, "");
  return String(raw / scale) + (fraction ? "." + fraction : "");
}

function abiAddress(word) {
  assert(/^0x0{24}[0-9a-f]{40}$/i.test(word), "Malformed ABI address");
  return "0x" + word.slice(-40).toLowerCase();
}

function tokenLabel(counter) {
  if (labels[counter.id]) return labels[counter.id];
  for (const text of [counter.symbol, counter.name]) {
    if (typeof text === "string" && text.trim() && text.trim().length <= 64 &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text)) return { name: text.trim() };
  }
  return { name: `${counter.id.slice(0, 6)}…${counter.id.slice(-4)}` };
}

async function collect() {
  const block = await commonBlock();
  const inventory = (await Promise.all(versions.flatMap(source => [0, 1].map(side => listPairs(source, side, block))))).flat();
  const discovered = new Set(inventory.map(pair => pair.id));
  assert(discovered.size === inventory.length, "Duplicated pool across index queries");
  console.log(`Checking reserves for ${discovered.size} direct FINVESTA pairs at finalized block ${block.number}.`);
  const reference = { blockHash: block.hash, requireCanonical: true };
  const call = (to, data) => ["eth_call", [{ to, data }, reference]];
  const [decimals] = await rpc([call(token, "0x313ce567")]);
  assert(/^0x[0-9a-f]{64}$/i.test(decimals) && BigInt(decimals) === 8n, "Unexpected FINVESTA decimals");

  const selected = [];
  // Keep batches small for the public RPC and allow at most two reserve requests in flight.
  const batchSize = 8;
  for (let i = 0; i < inventory.length; i += 2 * batchSize) {
    const group = inventory.slice(i, i + 2 * batchSize);
    const calls = group.map(pair => call(pair.id, "0x0902f1ac")); // getReserves()
    const batches = [calls.slice(0, batchSize), calls.slice(batchSize)].filter(batch => batch.length);
    const results = (await Promise.all(batches.map(rpc))).flat();
    for (const [index, pair] of group.entries()) {
      const words = results[index];
      assert(/^0x[0-9a-f]{192}$/i.test(words), "Malformed pair reserves");
      const reserves = [BigInt(words.slice(0, 66)), BigInt("0x" + words.slice(66, 130))];
      const raw = reserves[pair.side];
      assert(raw === indexedRaw(pair[`reserve${pair.side}`]), `Index and RPC reserves differ at ${pair.id}`);
      if (raw >= BigInt(minimumReserve) * scale && reserves[1 - pair.side] > 0n) selected.push({ ...pair, raw });
    }
  }
  console.log(`Verifying factory registration and token identities for ${selected.length} qualifying pools.`);
  const groups = new Map();
  for (const { id, source, token0, token1, counter, raw } of selected) {
    const args = [token0.id, token1.id].map(address => address.slice(2).padStart(64, "0")).join("");
    const words = await rpc([call(id, "0x0dfe1681"), call(id, "0xd21220a7"), call(id, "0xc45a0155"),
      call(source.factory, "0xe6a43905" + args)]); // token0(), token1(), factory(), getPair(address,address)
    assert.deepEqual(words.map(abiAddress), [token0.id, token1.id, source.factory, id], `Pool identity mismatch: ${id}`);
    if (!groups.has(counter.id)) groups.set(counter.id, { address: counter.id, ...tokenLabel(counter), pools: [] });
    groups.get(counter.id).pools.push({ address: id, version: source.version, reserve: displayReserve(raw) });
  }
  const descending = (a, b) => {
    const left = indexedRaw(a.reserve);
    const right = indexedRaw(b.reserve);
    if (left === right) return a.address.localeCompare(b.address);
    return left > right ? -1 : 1;
  };
  const assets = [...groups.values()];
  for (const asset of assets) asset.pools.sort(descending);
  assets.sort((a, b) => descending(a.pools[0], b.pools[0]));
  return { snapshot: { block, minimumReserve, assets }, discovered };
}

async function publish({ snapshot, discovered }) {
  // Serialize the comparison and atomic rename so a slower, older run cannot win.
  const lockPath = output + ".lock";
  const lock = await open(lockPath, "wx");
  const staged = output + "." + randomUUID() + ".tmp";
  try {
    const existing = await readFile(output, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (existing !== undefined) {
      const prior = JSON.parse(existing);
      assert(Number.isSafeInteger(prior.block?.number) && Array.isArray(prior.assets), "Invalid previous snapshot");
      for (const asset of prior.assets) for (const pool of asset.pools) {
        assert(discovered.has(pool.address), `Previously recorded pair is missing from the index: ${pool.address}`);
      }
      assert(snapshot.block.number >= prior.block.number, "Refusing an older block");
      if (snapshot.block.number === prior.block.number) {
        assert.deepEqual(snapshot, prior, "Different observations at the same finalized block");
        return false;
      }
      assert(snapshot.block.timestamp > prior.block.timestamp, "Refusing an older block timestamp");
    }
    await writeFile(staged, JSON.stringify(snapshot, null, 2) + "\n", { flag: "wx", flush: true });
    await rename(staged, output);
    return true;
  } finally {
    await rm(staged, { force: true });
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

try {
  const result = await collect();
  const changed = await publish(result);
  const { block, assets } = result.snapshot;
  const count = assets.reduce((n, asset) => n + asset.pools.length, 0);
  console.log(`${changed ? "Saved" : "Already recorded"} ${count} qualifying pools of ${result.discovered.size} direct pairs at block ${block.number} (${block.timestamp}).`);
} catch (error) {
  console.error("FINVESTA liquidity snapshot refresh failed:", error.message);
  process.exitCode = 1;
}
