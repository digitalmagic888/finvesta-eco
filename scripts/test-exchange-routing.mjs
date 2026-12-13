// Run with node --test scripts/test-exchange-routing.mjs. No wallet or RPC required.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the implementation in the single-file exchange without starting the browser.
const html = readFileSync(new URL("../public/exchange/index.html", import.meta.url), "utf8");
function section(from, until) {
  const start = html.indexOf(from);
  const end = html.indexOf(until, start + from.length);
  assert.ok(start >= 0 && end > start, `Missing exchange section ${from}`);
  return html.slice(start, end);
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const math = { same, MIN_TICK: -887272, MAX_TICK: 887272 };
runInNewContext(
  section("  function poolMid(", "  function renderSwapImpact(") +
    section("  function sqrtRatioAtTick(", "  function tickAtSqrtRatio("),
  math
);

test("impact has a sign and preserves tiny differences and missing data", () => {
  const mid = { num: 100000n, den: 1n };
  assert.equal(math.signedImpact(mid, 101000n).text, "+1.00%");
  assert.equal(math.signedImpact(mid, 100000n).text, "0.00%");
  assert.equal(math.signedImpact(mid, 99999n).text, "−<0.01%");
  assert.equal(math.signedImpact(mid, 95000n).high, true);
  assert.equal(math.signedImpact(null, 500n), null);
});

test("mid prices compose across hops, invert for reverse swaps and weight splits by input", () => {
  const sqrt = 2n << 96n;
  const rates = [math.poolMid(sqrt, true), math.poolMid(sqrt, false)];
  const multi = math.routeMidOutput({ kind: "multihop", amountIn: 100n }, rates);
  assert.equal(math.signedImpact(multi, 98n).text, "−2.00%");
  const split = math.routeMidOutput({
    kind: "split", amountIn: 100n, routes: [{ amountIn: 20n }, { amountIn: 80n }]
  }, rates);
  assert.equal(math.signedImpact(split, 99n).text, "−1.00%");
});

test("BOHM indicative impact stops at a possible liquidity change", () => {
  const token = { address: "token0" };
  const pool = {
    live: true, token0: token, sqrtPriceX96: 1n << 96n, tick: 0,
    liquidity: 1000000000000n, fee: 120000, spacing: 480
  };
  const reverse = { address: "token1" };
  const quote = math.betaRangeEstimate(pool, reverse, 1000000n, 3000, 500);
  assert.ok(quote.out > 585000n && quote.out < 585201n);
  assert.equal(quote.impact.text, "−41.48%");
  assert.equal(math.betaRangeEstimate(pool, reverse, pool.liquidity, 3000, 500), null);
});

test("no direct pool is required and raw intermediate amounts stay intact", async () => {
  const fixture = {
    same, state: { quoteNonce: 7 }, HOP_TOKENS: [{ address: "X" }, { address: "Y" }],
    quoteDualBatchAtSnapshot: async (_, a, b, amount) => {
      const market = { AX: [10n, 31n], XY: [31n, 7n], YB: [7n, 5600n] }[a + b];
      if (!market) return { best: null };
      assert.equal(amount, market[0]);
      return { best: { amountOut: market[1] } };
    }
  };
  runInNewContext(section("  async function quoteHopPaths(", "  async function bestDirectSplit("), fixture);
  const result = await fixture.quoteHopPaths({}, "A", "B", 10n, false, 7);
  assert.equal(result.partial, false);
  assert.equal(result.paths.length, 1);
  assert.equal(result.paths[0].totalOut, 5600n);
  assert.equal(result.paths[0].routes.length, 3);
  const stale = await fixture.quoteHopPaths({}, "A", "B", 10n, false, 6);
  assert.equal(stale.paths.length, 0);
});

test("a failed top path cannot skip the next protected alternative", async () => {
  const fixture = {
    readRouteMid: async () => null,
    buildDualExecution: (plan, account, nativeIn, nativeOut, deadline, mode) => ({ plan, mode }),
    simulateDualExecution: async (tx) => {
      if (tx.plan.totalOut === 125n) throw Error("Test revert");
      tx.measuredOut = tx.plan.totalOut;
      return tx;
    }
  };
  runInNewContext(section("  async function measureAndProtectDualPlan(", "  function dualExecutionFingerprint("), fixture);
  const path = totalOut => ({ kind: "multihop", totalOut, routes: [{ amountOut: 3n }, { amountOut: totalOut }] });
  const plan = { ...path(125n), alternatives: [path(119n)] };
  const result = await fixture.measureAndProtectDualPlan(plan, "wallet", false, false, 42n);
  assert.equal(result.execution.mode, "protected");
  assert.equal(result.execution.measuredOut, 119n);
  assert.equal(result.plan.reselected, true);
});
