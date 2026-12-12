import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const stateURL = "https://bonfire.page/api/state";
const rpcURL = process.env.PULSECHAIN_RPC_URL || "https://rpc.pulsechain.com";
const tokenAddress = "0x1c81b4358246d3088ab4361ab755f3d8d4dd62d2";
const canonicalDead = "0x000000000000000000000000000000000000dead";
const initialSupply = 21_000_000;
const outputDirectory = new URL("../data/", import.meta.url);
const output = fileURLToPath(new URL("finvesta-burn-snapshot.json", outputDirectory));

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.json();
}

async function rpc(requests) {
  const batch = requests.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const result = await fetchJSON(rpcURL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(batch),
  });
  assert(Array.isArray(result) && result.length === batch.length, "Incomplete RPC batch");
  const replies = new Map(result.map(reply => [reply.id, reply]));
  return batch.map(({ id, method }) => {
    const reply = replies.get(id);
    assert(reply?.jsonrpc === "2.0" && !reply.error && reply.result != null,
      `${method} failed: ${reply?.error?.message ?? "missing result"}`);
    return reply.result;
  });
}

function timestamp(seconds, maxAgeSeconds, source) {
  const age = Date.now() / 1000 - seconds;
  assert(Number.isSafeInteger(seconds) && age >= -120 && age <= maxAgeSeconds,
    `Invalid or stale ${source} timestamp`);
  return new Date(seconds * 1000).toISOString();
}

function quantity(value) {
  assert(typeof value === "string" && /^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(value), "Invalid RPC quantity");
  const result = Number(BigInt(value));
  assert(Number.isSafeInteger(result), "RPC quantity exceeds safe integer range");
  return result;
}

function uint256(hex) {
  assert(typeof hex === "string" && /^0x[0-9a-f]{64}$/i.test(hex), "Invalid ABI uint256");
  return BigInt(hex);
}

function percentage(raw, denominator) {
  const scale = 1_000_000n;
  const rounded = (raw * 100n * scale + denominator / 2n) / denominator;
  return `${rounded / scale}.${String(rounded % scale).padStart(6, "0")}`;
}

async function collect() {
  const [state, [chainID, finalized]] = await Promise.all([
    fetchJSON(stateURL),
    rpc([["eth_chainId", []], ["eth_getBlockByNumber", ["finalized", false]]]),
  ]);
  const token = state?.tokens?.finvesta;
  assert(token?.id === "finvesta", "Bonfire FINVESTA record missing or misidentified");
  assert(token.stale === false, "Bonfire did not mark FINVESTA as fresh");
  assert(typeof state.meta?.stale === "boolean", "Invalid Bonfire feed metadata");
  const bonfireUpdatedAt = timestamp(state.meta.updated_at, 3600, "Bonfire");
  // The feed-wide flag can be set while FINVESTA is fresh. Bonfire supplies the
  // address list only. All published balances are read at one finalized block.
  if (state.meta.stale) {
    console.warn(`Bonfire feed (${bonfireUpdatedAt}) flagged stale. FINVESTA is marked fresh. Verifying balances on PulseChain.`);
  }
  const supply = token.supply;
  assert(supply?.initial === initialSupply && supply.dead && typeof supply.dead === "object" &&
    !Array.isArray(supply.dead), "Invalid Bonfire supply or address list");
  const entries = Object.entries(supply.dead);
  const addresses = entries.map(([key, balance]) => {
    assert(/^0x[0-9a-f]{40}$/i.test(key) && Number.isFinite(balance) && balance >= 0 && balance <= initialSupply,
      "Malformed Bonfire address or balance");
    return key.toLowerCase();
  }).sort();
  assert(addresses.includes(canonicalDead) && new Set(addresses).size === addresses.length,
    "Missing conventional burn address or duplicate Bonfire addresses");
  const publishedSum = entries.reduce((sum, [, value]) => sum + value, 0);
  assert(Number.isFinite(supply.burned) && Math.abs(publishedSum - supply.burned) <= 0.00001,
    "Bonfire address list disagrees with its published total");

  assert(quantity(chainID) === 369, "RPC is not PulseChain");
  assert(/^0x[0-9a-f]{64}$/i.test(finalized.hash), "Invalid finalized block hash");
  const block = {
    number: quantity(finalized.number),
    hash: finalized.hash.toLowerCase(),
    timestamp: timestamp(quantity(finalized.timestamp), 7200, "finalized block"),
  };
  // An EIP-1898 hash pins every eth_call to the same canonical state, even across batches.
  const reference = { blockHash: block.hash, requireCanonical: true };
  const calls = ["0x313ce567", "0x18160ddd", ...addresses.map(a => "0x70a08231" + a.slice(2).padStart(64, "0"))]
    .map(data => ["eth_call", [{ to: tokenAddress, data }, reference]]);
  const values = [];
  for (let i = 0; i < calls.length; i += 24) {
    const results = await rpc(calls.slice(i, i + 24));
    values.push(...results.map(uint256));
  }
  const [precision, totalSupply, ...balances] = values;
  assert(precision === 8n && totalSupply > 0n, "Unexpected FINVESTA decimals or zero total supply");
  const initial = BigInt(initialSupply) * 10n ** precision;
  const tracked = balances.reduce((sum, balance) => sum + balance, 0n);
  const canonical = balances[addresses.indexOf(canonicalDead)];
  assert(tracked <= totalSupply && tracked <= initial && canonical > 0n, "Invalid on-chain burn balances");
  return {
    schemaVersion: 1,
    chainId: 369,
    tokenAddress,
    decimals: Number(precision),
    block,
    bonfireUpdatedAt,
    initialSupplyRaw: initial.toString(),
    totalSupplyRaw: totalSupply.toString(),
    trackedBalanceRaw: tracked.toString(),
    canonicalDeadBalanceRaw: canonical.toString(),
    trackedPercent: percentage(tracked, initial),
    canonicalDeadPercent: percentage(canonical, initial),
    addresses: addresses.map((address, index) => ({ address, balanceRaw: balances[index].toString() })),
  };
}

async function publish(snapshot) {
  await mkdir(outputDirectory, { recursive: true });
  const lockPath = output + ".lock";
  // Serialize the compare-and-rename, including local processes outside scheduled CI runs.
  const lock = await open(lockPath, "wx");
  const staged = output + "." + randomUUID() + ".tmp";
  try {
    const priorData = await readFile(output, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (priorData !== undefined) {
      const prior = JSON.parse(priorData);
      assert(prior.schemaVersion === 1 && prior.chainId === 369 && prior.tokenAddress === tokenAddress &&
        Number.isSafeInteger(prior.block?.number), "Unexpected existing snapshot");
      assert(snapshot.block.number >= prior.block.number, "Refusing an older finalized block");
      if (snapshot.block.number === prior.block.number) {
        assert(snapshot.block.hash === prior.block.hash, "Finalized block hash changed");
        return false;
      }
      assert(snapshot.block.timestamp > prior.block.timestamp && snapshot.bonfireUpdatedAt >= prior.bonfireUpdatedAt,
        "Refusing an older block or Bonfire timestamp");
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
  const snapshot = await collect();
  const changed = await publish(snapshot);
  console.log(`${changed ? "Saved" : "Already recorded"} FINVESTA at finalized block ${snapshot.block.number} (${snapshot.trackedPercent}%).`);
} catch (error) {
  console.error("FINVESTA snapshot refresh failed:", error.message);
  process.exitCode = 1;
}
