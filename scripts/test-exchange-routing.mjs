// Run with node --test scripts/test-exchange-routing.mjs. No wallet or RPC required.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the implementation in the exchange without starting the browser.
const app = readFileSync(new URL("../public/exchange/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../public/exchange/index.html", import.meta.url), "utf8");
function section(from, until, source = app) {
  const start = source.indexOf(from);
  const end = source.indexOf(until, start + from.length);
  assert.ok(start >= 0 && end > start, `Missing exchange section ${from}`);
  return source.slice(start, end);
}

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const official = "https://rpc.pulsechain.com";
const publicNode = "https://pulsechain-rpc.publicnode.com";
const rpcSource = section("  var CHAIN = Object.freeze(", "  function createReadProvider(");
function rpcFixture(preferred, last, presale) {
  const values = new Map([
    ["finvesta.v3.rpcPreference.v1", JSON.stringify({mode:"preferred", url:preferred})],
    ["finvesta.v3.rpcLastHealthy.v1", last], ["bohm.rpc", presale]
  ]);
  // Exercise the real hostname normalization and cleanup with fixture domains.
  const fingerprints = Array.from(rpcSource.matchAll(/"(0x[a-f0-9]{64})"/g), m => m[1]);
  assert.equal(fingerprints.length, 2);
  const hashes = new Map([["retired.example", fingerprints[0]], ["old.stats.example", fingerprints[1]]]);
  const ctx = { URL, E:{ id:hostname=>hashes.get(hostname) }, values,
    localStorage:{getItem:k=>values.get(k), removeItem:k=>values.delete(k)} };
  runInNewContext(rpcSource, ctx);
  return ctx;
}

test("retired providers are removed from preferences, cached successes and the BOHM frame", () => {
  const rpc=rpcFixture("https://Rpc.RETIRED.example./x", "https://old.stats.example:8545/", "https://retired.example");
  assert.equal(rpc.values.size,0);
  assert.deepEqual([...rpc.rpcCandidateUrls()], [official, publicNode]);
  assert.deepEqual(Array.from(rpc.RPC_PRESETS,p=>p.url), [official, publicNode]);
  assert.equal(rpc.CHAIN.rpc,official);
  assert.throws(()=>rpc.normalizeRpcUrl("https://old.stats.example/path?x=1"),/closed/);
  assert.ok(app.includes("CRITICAL_RPC_QUORUM=2"));
  const frame=readFileSync(new URL("../public/exchange/presale.html.txt", import.meta.url), "utf8");
  assert.ok(frame.includes("if(RPCS.includes(saved))"));
  assert.ok(frame.includes("const RPCS=['"+official+"','"+publicNode+"']"));
  for(const document of [app,frame]){
    const path=document.match(/"(\/exchange\/vendor\/walletconnect[^"]+\.js)"/)[1];
    const connector=readFileSync(new URL("../public"+path,import.meta.url),"utf8");
    assert.ok(connector.includes('C9="'+official+'"'));
  }
});

test("a working preferred RPC survives while the two critical operators stay separate", () => {
  const custom="https://read.example/endpoint";
  const rpc=rpcFixture(custom,publicNode,official);
  assert.equal(rpc.values.size,3);
  assert.deepEqual([...rpc.rpcCandidateUrls()], [custom, official, publicNode]);
  assert.deepEqual([...rpc.rpcCandidateUrls(new Set([custom]))], [official, publicNode]);
  assert.deepEqual(Array.from(rpc.RPC_PRESETS.filter(x=>x.history),p=>p.url), [official,publicNode]);
});

const wpls = "0xA1077a294dDE1B09bB078844df40758a5D0f9a27";
const pnas = "0xB709276c0e8d3A5372A13d4fEA886496F396feA1";
const eusdc = "0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07";
const pdai = "0x6B175474E89094C44Da98b954EedeAC495271d0F";
const picker = { ADDR: { wpls }, same, state: { swapNativePls: true } };
runInNewContext(
  section("  var SWAP_PICKS=", "  var DEFAULT_TOKEN_ADDRESSES=") +
    section("  function isWpls(", "  function swapName("),
  picker
);

test("fresh swaps use PLS and pNAS while shared and one-sided links keep their explicit assets", () => {
  const pair = query => ({...picker.initialSwapPair(new URLSearchParams(query))});
  assert.deepEqual(pair(""), {from:wpls, to:pnas});
  assert.deepEqual(pair({from:eusdc, to:pdai}), {from:eusdc, to:pdai});
  assert.deepEqual(pair({from:pnas.toLowerCase()}), {from:pnas.toLowerCase(), to:wpls});
  assert.deepEqual(pair({to:wpls}), {from:pnas, to:wpls});
  assert.deepEqual(pair({from:wpls, settle:"wpls", to:eusdc}), {from:wpls, to:eusdc});
});

test("hot picks use exact contracts, local icons and separate native and wrapped settlement", () => {
  assert.deepEqual(Array.from(picker.SWAP_PICKS, p => [p.label, p.address]), [
    ["PLS",wpls], ["eUSDC",eusdc], ["pNAS",pnas], ["pDAI",pdai], ["FINVESTA","0x1C81b4358246d3088Ab4361aB755F3D8D4dd62d2"]
  ]);
  for (const {label,address} of picker.SWAP_PICKS) {
    assert.equal(picker.swapSymbol({address:address.toLowerCase(),symbol:"raw"}), label);
    const bytes = readFileSync(new URL("../public/exchange/"+address+".png", import.meta.url));
    assert.equal(bytes.subarray(0,8).toString("hex"), "89504e470d0a1a0a");
  }
  assert.equal(picker.swapAssetLabel({address:wpls,symbol:"WPLS"},false), "WPLS");
  assert.equal(picker.swapAssetLabel({address:"0xefD766cCb38EaF1dfd701853BFCe31359239F305",symbol:"DAI"},false), "DAI");
});

test("printer names use the token address and preserve unknown symbols", () => {
  for (const [address,label] of [
    ["0x770CFA2FB975E7bCAEDDe234D92c3858C517Adca","WGPP"],
    ["0x042b48a98B37042D58Bc8defEEB7cA4eC76E6106","Gas Money"],
    ["0xe3B3f5F95d263edc6A5e3D4b7314728A390a4342","PLSPUP"]
  ]) {
    assert.equal(picker.swapSymbol({address:address.toLowerCase(),symbol:"raw"}),label);
  }
  assert.equal(picker.swapSymbol({address:"0x1111111111111111111111111111111111111111",symbol:"OTHER"}),"OTHER");
});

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
  runInNewContext(app.match(/  function feeLabel\(fee\).*$/m)[0] +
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
  const quote = section('id="swapPriceImpact"', 'id="quoteFreshness"', html);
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
    same, isPnasBuy: () => false, state: { quoteNonce: 7 }, HOP_TOKENS: [{ address: "X" }, { address: "Y" }],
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
    isPnasBuy: () => false,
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
