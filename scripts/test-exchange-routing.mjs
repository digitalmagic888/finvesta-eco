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
  const rates = [math.poolMid(sqrt, true, 0), math.poolMid(sqrt, false, 0)];
  const multi = math.routeMidOutput({ kind: "multihop", amountIn: 100n }, rates);
  assert.equal(math.signedImpact(multi, 98n).text, "−2.00%");
  const split = math.routeMidOutput({
    kind: "split", amountIn: 100n, routes: [{ amountIn: 20n }, { amountIn: 80n }]
  }, rates);
  assert.equal(math.signedImpact(split, 99n).text, "−1.00%");
});

test("pool fees alone have no impact on direct, serial or split prices", () => {
  const one = 1n << 96n;
  const rates = [math.poolMid(one, true, 2500), math.poolMid(one, false, 10000)];
  const single = math.routeMidOutput({ kind: "single", amountIn: 1000000n }, [rates[0]]);
  assert.equal(math.signedImpact(single, 997500n).text, "0.00%");
  const mid = math.routeMidOutput({ kind: "multihop", amountIn: 1000000n }, rates);
  assert.equal(math.signedImpact(mid, 987525n).text, "0.00%");
  const split = math.routeMidOutput({
    kind: "split", amountIn: 1000000n, routes: [{amountIn: 800000n}, {amountIn: 200000n}]
  }, rates);
  assert.equal(math.signedImpact(split, 996000n).text, "0.00%");
  const plan = { kind: "single", totalOut: 987525n, mid: single };
  assert.equal(math.swapImpact(plan).text, "−1.00%");
  const injected = {
    kind: "injected-direct", amountIn: 1000000n, sqrtPriceX96: one, inputIsToken0: true,
    routes: [{fee: 10000}], totalOut: 990000n
  };
  assert.equal(math.swapImpact(injected).text, "0.00%");
  assert.equal(math.swapImpact({...injected, totalOut: 0n}), null);
});

test("USD comparison uses unrounded values and omits unreliable prices", () => {
  const ctx = {};
  runInNewContext(section("  function quoteUsdDifference(", "  function displayQuoteDifference("), ctx);
  const usd = ctx.quoteUsdDifference;
  const input = {value: 5.843}, output = {value: 5.843 * 1.0055};
  assert.equal(usd(input, output).percent, "+0.55%");
  assert.equal(usd(input, output).dollars, "+$0.03");
  assert.equal(usd(output, input).dollars, "−$0.03");
  assert.equal(usd(input, input).positive, false);
  assert.equal(usd(input, input).percent, "0.00%");
  assert.equal(usd(input, {value: 5.84301}).percent, "+<0.01%");
  for (const bad of [null, {value: 0}, {value: Infinity}, {...output, stale:true},
    {...output, thin:true}, {...output, derived:true}]) {
    assert.equal(usd(input, bad), null);
    assert.equal(usd(bad, output), null);
  }
});

test("fee breakdown uses each leg's input amount and denomination", () => {
  const from = {symbol: "USDC", decimals: 6}, to = {symbol: "pNAS", decimals: 18};
  const ctx = {
    state: {from, to}, esc: String, dualVenue: () => ({name: "V3"}),
    hopToken: () => ({symbol: "PCOCK", decimals: 18}),
    quoteTokenUnits: (raw, digits) => Number(raw) / 10 ** digits
  };
  runInNewContext(html.match(/  function feeLabel\(fee\).*$/m)[0] +
    section("  function feeSummary(", "  function displayQuoteFees("), ctx);
  const a = {fee: 2500, amountIn: 8000000n};
  const b = {fee: 10000, amountIn: 2000000n};
  const split = {kind: "split", amountIn: 10000000n, routes: [a, b]};
  assert.equal(ctx.feeSummary(split), "0.25% / 1%");
  assert.match(ctx.feeDetails(split), /80% of input.*0\.02 USDC.*20% of input.*0\.02 USDC/);
  const serial = {kind: "multihop", routes: [a, {...b, amountIn: 300n * 10n ** 18n}]};
  assert.equal(ctx.feeSummary(serial), "0.25% → 1%");
  assert.match(ctx.feeDetails(serial), /0\.02 USDC.*3 PCOCK/);
  assert.equal(ctx.feeSummary({routes: [{fee: 120000}]}), "12%");
});

test("the execution figure comes first and the external price comparison is separate", () => {
  const quote = section('id="swapPriceImpact"', 'id="quoteFreshness"');
  assert.ok(quote.includes('id="swapQuoteFees"'));
  assert.ok(quote.indexOf('id="swapQuoteFees"') < quote.indexOf('id="swapUsdDifference"'));
  assert.match(quote, /external market prices/);
});

test("buyback share uses the actual supply and suppresses invalid reads", () => {
  const ctx = {};
  runInNewContext(section("function bbuSupplyPercent(", "function bbuRenderSupply("), ctx);
  assert.equal(ctx.bbuSupplyPercent(63687296636868180990730063547n,83507331709000000000000000000n),"76.27%");
  assert.equal(ctx.bbuSupplyPercent(0n,1n),"0.00%");
  assert.equal(ctx.bbuSupplyPercent(10n,10n),"100.00%");
  for (const total of [undefined,null,0n,9n]) assert.equal(ctx.bbuSupplyPercent(10n,total),null);
});

test("BOHM requires an explicit opt-in, including when storage is blocked", () => {
  const source = section("  function betaTaxRouteDefault(", "  var bohmOptIn=");
  for (const value of [null, "off", "invalid", "on"]) {
    const context = {localStorage: {getItem: () => value}};
    runInNewContext(source, context);
    assert.equal(context.betaTaxRouteDefault(), value === "on");
  }
  assert.equal(runInNewContext(source + "betaTaxRouteDefault()", {}), false);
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
  assert.equal(quote.impact.high, false);
  assert.equal(quote.impact.text, "−<0.01%");
  const plan = {pool, tokenIn: reverse, amount: 1000000n, taxIn: 3000, taxOut: 500, net: quote.out};
  assert.equal(math.betaImpact(plan).text, quote.impact.text);
  assert.equal(math.betaImpact({...plan, sqrtLimit: pool.sqrtPriceX96 + 1n}), undefined);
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
