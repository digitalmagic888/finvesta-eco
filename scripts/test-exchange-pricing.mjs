import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const app=readFileSync(new URL("../public/exchange/app.js",import.meta.url),"utf8");
function section(start,end){
  const i=app.indexOf("  "+start),j=app.indexOf("  "+end,i+1);
  assert(i>=0&&j>i,start);
  return app.slice(i,j);
}
const wpls={address:"0xA1077a294dDE1B09bB078844df40758a5D0f9a27",symbol:"WPLS",decimals:18};
const dai={address:"0x6B175474E89094C44Da98b954EedeAC495271d0F",symbol:"DAI",decimals:18};
const usdc={address:"0x15d38573d2feeb82e7ad5187ab8c1d52810b1f07",symbol:"USDC",decimals:6};
const v2={chainId:"pulsechain",dexId:"pulsex",pairAddress:"0xaE8429918FdBF9a5867e3243697637Dc56aa76A1",
  baseToken:wpls,quoteToken:dai,priceNative:"0.003462",priceUsd:"0.00000521",
  liquidity:{usd:483410.86},volume:{h24:93025.44},txns:{h24:{buys:9273,sells:12780}}};
const v1={...v2,pairAddress:"0x947b4633e32E0c7f2c76753B43F008480715416D",
  priceNative:"0.003463",liquidity:{usd:47788.37}};
const outlier={...v2,dexId:"9inch",pairAddress:"0xbd5b029b8bD5e087eA5BaCde82ae21bE3d875203",
  baseToken:dai,quoteToken:wpls,priceNative:"1168464201.6236",priceUsd:"5904.79",
  liquidity:{usd:2031844249.57},priceChange:{h24:524565170},volume:{},txns:{h24:{buys:3,sells:0}}};
const usdPair={...v2,pairAddress:"0xD38c0Cc3e91b1fF87c2B831eB8A172F4a949b44f",baseToken:dai,
  quoteToken:usdc,priceNative:"0.001503",priceUsd:"0.001503",liquidity:{usd:552.64},volume:{h24:62.78}};

function exchange(pairs){
  const calls=[];
  const ctx={calls,state:{dexCache:new Map()},E:{getAddress:a=>a,ZeroAddress:"zero"},
    same:(a,b)=>a.toLowerCase()===b.toLowerCase(),clampText:(s,d)=>s||d,
    MIN_TICK:-887272,MAX_TICK:887272,Q96:1n<<96n,Q192:1n<<192n,
    fetchDexJson:async(path,cached)=>{
      calls.push({path,cached});
      return path.startsWith("/latest/")?{pairs}:pairs;
    }};
  runInNewContext(section("var DEX =","var ANALYTICS =")+
    section("function integerSqrt(","function formatUsd(")+
    section("function anomalousDexMarket(","async function dexMarketForPosition(")+
    section("async function fetchTokenUsdPrices(","function usableUsdReference(")+
    section("function initialSqrtPrice(","function percentageChips("),ctx);
  return ctx;
}

test("the 9inch outlier cannot set a starting price, token USD estimate or full-range deposit ratio",async()=>{
  const x=exchange([outlier,v1,v2]);
  const ref=await x.findDexMarketReference(wpls,dai);
  assert.equal(ref.pairAddress,v2.pairAddress);
  assert.equal(ref.price,"0.003462");
  assert.equal(x.calls.length,2);
  assert.ok(x.calls.every(c=>c.cached&&c.path.startsWith("/token-pairs/")));
  const inverse=await x.findDexMarketReference(dai,wpls);
  assert.equal(inverse.pairAddress,v2.pairAddress);
  assert.ok(Math.abs(Number(inverse.price)*Number(ref.price)-1)<1e-12);
  const sqrt=x.initialSqrtPrice(ref.price,wpls,dai,dai,wpls);
  const amount=x.allocateRangePercent(1,50,3854731434281560137856n,534448727693610000000000n,sqrt,-887200,887200);
  assert.equal(amount.mode,"both");
  assert.equal(amount.amount1/10n**18n,267224n);
  assert.equal(amount.amount0/10n**18n,925n);
  assert.equal(x.dexPairPrice(outlier,dai,wpls),null);
  assert.equal(x.dexTokenUsdReference(outlier,dai),null);
  const data=await x.fetchTokenUsdPrices([{token0:dai,token1:wpls,poolAddress:outlier.pairAddress}]);
  assert.equal(data.poolMarkets.size,0);
  assert.equal(data.prices.get(dai.address.toLowerCase()).pairAddress,v2.pairAddress);
  assert.equal(data.prices.get(wpls.address.toLowerCase()).pairAddress,v2.pairAddress);
});

test("pDAI MAX still sizes the six-decimal eUSDC side at the direct pair rate",async()=>{
  const x=exchange([outlier,usdPair,v1,v2]);
  const ref=await x.findDexMarketReference(dai,usdc);
  assert.equal(ref.price,"0.001503");
  assert.equal(ref.thin,true);
  const sqrt=x.initialSqrtPrice(ref.price,dai,usdc,usdc,dai);
  const amount=x.allocateRangePercent(1,100,25332129n,3854731434281560137856n,sqrt,-887200,887200);
  assert.equal(amount.amount0,5793661n);
  assert.equal(amount.amount1/10n**18n,3854n);
});

test("a distinct active majority wins even when the outlier reports volume and a much larger TVL",async()=>{
  const anomalous={...outlier,priceChange:{},volume:{h24:1e8},txns:{h24:{buys:50,sells:45}}};
  const other={...v1,priceNative:"0.003461"};
  const x=exchange([anomalous,anomalous,v2,other]);
  for(const [a,b] of [[wpls,dai],[dai,wpls]]){
    assert.equal((await x.findDexMarketReference(a,b)).pairAddress,v2.pairAddress);
    await assert.rejects(exchange([anomalous,v1,v1]).findDexMarketReference(a,b),/disagree/);
  }
});

test("reject unpriced, inactive, conflicting or wrong-chain sources, including an uncached refresh",async()=>{
  for(const patch of [{volume:{}},{volume:{h24:0}},{liquidity:{usd:0}},{txns:{h24:{buys:0,sells:0}}},
    {chainId:"ethereum"},{priceNative:"0"},{volume:{h24:true}},{txns:{h24:{buys:-1,sells:20}}}]){
    const x=exchange([{...v2,...patch}]);
    await assert.rejects(x.findDexMarketReference(wpls,dai));
    await assert.rejects(x.refreshDexMarketReference(v2,wpls,dai),/no longer/);
    assert.equal(x.calls.at(-1).cached,false);
  }
  const x=exchange([outlier]);
  assert.equal(x.anomalousDexMarket({...outlier,priceChange:{}}),true);
  assert.equal(x.anomalousDexMarket({...v2,txns:{},volume:{}}),false);
  await assert.rejects(x.refreshDexMarketReference(outlier,dai,wpls),/no longer/);
  const fresh=await exchange([v2]).refreshDexMarketReference(v2,wpls,dai);
  assert.equal(fresh.price,v2.priceNative);
  assert.ok(x.decimalDeviationBps("0.0036",fresh.price)>BigInt(x.DEX.maxDeviationBps));
});

test("USD cross uses distinct active sources and cannot reintroduce the excluded pair on refresh",async()=>{
  const base={...v2,quoteToken:usdc,priceNative:"0.00000521"};
  const pairs=[outlier,base,usdPair];
  const x=exchange(pairs);
  const cross=await x.findDexMarketReference(dai,wpls);
  assert.equal(cross.sourceKind,"usd-cross");
  assert.equal(cross.sourceA.pairAddress,usdPair.pairAddress);
  assert.equal(cross.sourceB.pairAddress,base.pairAddress);
  assert.ok(Number(cross.price)>288&&Number(cross.price)<289);
  assert.equal((await x.refreshDexMarketReference(cross,dai,wpls)).price,cross.price);
  assert.equal(x.calls.filter(c=>!c.cached).length,2);
  pairs[1]={...base,volume:{}};
  await assert.rejects(x.refreshDexMarketReference(cross,dai,wpls),/no longer/);
});
