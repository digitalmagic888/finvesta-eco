// Run with node --test scripts/test-exchange-loading.mjs. No network or wallet.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";

const read = path => readFileSync(new URL("../public" + path, import.meta.url));
const html = read("/exchange/index.html").toString();
const app = read("/exchange/app.js").toString();
const presale = read("/exchange/presale.html.txt").toString();
const sha = (data, encoding = "hex") => createHash("sha256").update(data).digest(encoding);
function section(start, end) {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}

test("the entry page stays small and the presale and connectors are off its initial request path", () => {
  assert.ok(gzipSync(html).length < 120 * 1024);
  assert.doesNotMatch(html, /BOHM_PRESALE_PAYLOAD|data:image\/(png|webp);base64,/);
  assert.doesNotMatch(html, /<(?:script|iframe|link|image|img)\b[^>]*\b(?:src|href)="[^"]*(?:presale\.html\.txt|walletconnect|\/art\/bohm\.)/i);
  assert.ok(html.includes("app.js?v="+sha(app).slice(0,12)));
  assert.ok(html.includes('integrity="sha256-'+sha(app,"base64")+'"'));
  assert.ok(html.includes("presale.html.txt?v=" + sha(presale).slice(0,12)));
  assert.ok(html.includes("integrity:'sha256-" + sha(presale,"base64") + "'"));
});

test("only fingerprinted assets have long cache lifetimes and both apps verify their vendor scripts", () => {
  const headers = read("/_headers").toString();
  const immutable = headers.split(/\r?\n\r?\n/).filter(block => block.includes("immutable"))
    .map(block => block.split(/\r?\n/).find(line => line.startsWith("/")));
  assert.deepEqual(immutable, ["/exchange/art/*", "/exchange/vendor/*"]);
  for (const rule of immutable) {
    const dir = rule.slice(0,-1);
    for (const file of readdirSync(new URL("../public"+dir,import.meta.url))) {
      const bytes = read(dir+file);
      assert.ok(file.includes("."+sha(bytes).slice(0,12)+"."),file);
      assert.ok((html+app+presale).includes(dir+file),file);
    }
  }
  for (const doc of [html+app,presale]) {
    const refs = [...doc.matchAll(/(?:src=|script\.src=)"(\/exchange\/vendor\/[^"]+)"[;\s]+(?:script\.)?integrity="([^"]+)"/g)];
    assert.equal(refs.length, 2);
    for (const [, path, integrity] of refs) {
      assert.equal(integrity, "sha256-"+sha(read(path),"base64"));
    }
    for (const [,path] of doc.matchAll(/(\/exchange\/art\/[\w.-]+\.webp)/g)) assert.ok(read(path).length);
  }
});

const noop=()=>{};
function analytics(){
  let now = Date.now();
  const calls = [];
  const state = {poolRows:[],poolNonce:0,positionSort:"tvl",positionTab:"pools",positionsNonce:0};
  const token = id => ({address:id,id,decimals:18,symbol:id,name:id});
  const pool = {id:"pool",token0:token("A"),token1:token("B"),txCount:1,feeTier:10000,tickSpacing:200,
    liquidity:"5",sqrtPriceX96:"100",tvlToken0:10,tvlToken1:20};
  const complete = {data:[{...pool,tvlUSD:90,volumeUSD24h:0,volumeUSD7d:0,apr:{coverage24h:0,coverage7d:0}}]};
  const ctx = {
    state, setTimeout, clearTimeout, AbortController, Date:class extends Date{static now(){return now}},
    E:{isAddress:Boolean,getAddress:x=>x}, formatInteger:String, clampText:(s,f)=>s||f, safeError:e=>e.message,
    renderPositions:noop,queueTokenLogo:noop, localStorage:{getItem:()=>null,setItem:noop},
    deriveRatioAnchoredPrices:(_p,price0,price1)=>({price0,price1}),usableUsdReference:p=>p?.usd>0,
    primary:()=>new Response(null,{status:503}),
    fallback:()=>Response.json({data:{pools:[pool],_meta:{block:{number:10,timestamp:Math.floor(now/1000)}}}}),
    fetch:async (url,options)=>{
      assert.equal(options.credentials,"omit");
      const fallback=url===ctx.ANALYTICS.subgraph;
      calls.push(fallback?"goldsky":"primary");
      if(fallback){
        const {query,variables}=JSON.parse(options.body);
        assert.deepEqual(variables,{first:200,hours:200});
        assert.doesNotMatch(query.split("hourData(")[1],/txCount/);
      }
      return fallback?ctx.fallback():ctx.primary();
    },
    fetchTokenUsdPrices:async()=>{
      calls.push("prices");
      return {poolMarkets:new Map(),prices:new Map([["a",{usd:1}],["b",{usd:2}]])};
    }
  };
  runInNewContext(section("  var ANALYTICS =","  var VOLUME_LOOKBACK_SECONDS=")+
    section("  function analyticsSort()", "  async function loadManualPosition(")+
    section("  async function loadPositions(", "  function positionTickPct("), ctx);
  return {ctx,state,calls,complete,advance:ms=>{now+=ms}};
}

test("successful pool analytics need no fallback and background position reads still run",async()=>{
  const {ctx,calls,complete}=analytics();
  ctx.primary=()=>Response.json(complete);
  let owned=0;
  Object.assign(ctx,{$:()=>({classList:{contains:()=>false}}),positionViewAddress:()=>"owner",loadOwnedPositions:async()=>owned++});
  await ctx.loadPositions();
  assert.equal(owned,1);
  assert.deepEqual(calls,[]);
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary"]);
  assert.equal(ctx.state.poolSource,"analytics");
  assert.equal(ctx.state.poolWarning,null);
});

test("the hybrid notice separates additional pools from estimates and counts gaps after the merge",async()=>{
  const {ctx,state,complete,calls}=analytics();
  const pool=complete.data[0];
  // Two missing coverage values on one listed pool. The other 23 pools
  // have no hourly observations, so neither volume window is available.
  pool.apr={};
  ctx.primary=()=>Response.json(complete);
  const fallback=await ctx.fallback().json();
  for(let i=1;i<=23;i++)fallback.data.pools.push({...pool,id:"other"+i});
  ctx.fallback=()=>Response.json(fallback);
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","goldsky","prices"]);
  assert.equal(state.poolSource,"hybrid");
  assert.equal(state.poolRows.length,24);
  assert.equal(state.poolRows.find(row=>row.id==="pool").tvlUSD,90);
  assert.equal(state.poolRows.find(row=>row.id==="other1").volumeUSD24h,null);
  assert.equal(state.poolWarning,"Finvesta data includes estimates from Goldsky and DEX Screener for 23 additional pools and 2 metrics in 1 existing pool. 24h volume and 7d volume unavailable for 23 pools.");
});

test("pool counts keep missing metrics distinct from stale APR and genuine zero activity",()=>{
  const {ctx,complete}=analytics();
  const pool=complete.data[0];
  const stale={...pool,apr:{...pool.apr,stale:true}};
  const needs=ctx.analyticsFallbackNeeds([
    pool,stale,
    {...pool,tvlUSD:null,volumeUSD24h:null,volumeUSD7d:null,apr:{}},
    {...pool,volumeUSD24h:null,volumeUSD7d:5},
    {...pool,volumeUSD24h:7,lpFeesUSD24h:2,lpFeesUSD7d:2,apr:{coverage24h:1,coverage7d:1}},
  ]);
  assert.equal(needs.pools,4);
  assert.equal(needs.fields,11);
  assert.deepEqual({...needs.byMetric},{
    "stale APR":1,TVL:1,"24h volume":2,"7d volume":1,"24h APR coverage":1,"7d APR coverage":1,
    "7d LP fees":1,"24h fee details":1,"24h APR":1,"7d APR":1
  });
  assert.match(ctx.analyticsGapSummary(needs),/4 pools have incomplete data .*24h volume in 2/);
  assert.equal(ctx.analyticsGapSummary(ctx.analyticsFallbackNeeds([stale]))," APR is stale for 1 pool.");
});

test("the pool notice identifies no replacement, a complete repair and an additional pool alone",async()=>{
  const {ctx,state,complete}=analytics();
  const pool=complete.data[0];
  ctx.primary=()=>Response.json(complete);
  delete pool.volumeUSD7d;
  await ctx.loadPoolAnalytics();
  assert.equal(state.poolSource,"analytics");
  assert.match(state.poolWarning,/7d volume unavailable for 1 pool\./);
  pool.volumeUSD7d=0;
  delete pool.apr.coverage24h;
  await ctx.loadPoolAnalytics(true);
  assert.equal(state.poolSource,"hybrid");
  assert.equal(state.poolWarning,"1 pool includes estimates from Goldsky and DEX Screener.");
  pool.id="different";
  await ctx.loadPoolAnalytics(true);
  assert.equal(state.poolSource,"hybrid");
  assert.match(state.poolWarning,/for 1 additional pool\. 2 pools have incomplete data/);
  assert.doesNotMatch(state.poolWarning,/existing pool/);
});

test("concurrent sort changes and retries share the public fallback and retain the 30s display cache", async()=>{
  const {ctx,calls,state,advance}=analytics();
  const loading=ctx.loadPoolAnalytics();
  state.positionSort="volume";
  await Promise.all([loading,ctx.loadPoolAnalytics(),ctx.loadPoolAnalytics(true)]);
  assert.equal(state.poolSource,"subgraph+dex",state.poolError);
  assert.match(state.poolWarning,/estimates from Goldsky and DEX Screener\. 24h volume and 7d volume unavailable for 1 pool\./);
  assert.equal(state.poolRows[0].tvlUSD,50);
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","goldsky","prices"]);
  advance(30001);
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","goldsky","prices","primary","goldsky","prices"]);
});

test("rate limits affect only Goldsky and expired subgraph data never triggers price requests", async()=>{
  const {ctx,calls,state,advance,complete}=analytics();
  const good=ctx.fallback;
  ctx.fallback=()=>new Response(null,{status:429,headers:{"Retry-After":"12"}});
  await ctx.loadPoolAnalytics();
  ctx.fallback=good;
  await ctx.loadPoolAnalytics(true);
  assert.deepEqual(calls,["primary","goldsky","primary"]);
  ctx.primary=()=>Response.json(complete);
  await ctx.loadPoolAnalytics(true);
  assert.equal(state.poolSource,"analytics");
  advance(12001);
  ctx.primary=()=>new Response(null,{status:503});
  ctx.fallback=()=>Response.json({data:{pools:[],_meta:{block:{number:3,timestamp:1}}}});
  await ctx.loadPoolAnalytics(true);
  assert.match(state.poolError,/stale/);
  assert.equal(state.poolRows[0].tvlUSD,90);
  assert.ok(!calls.includes("prices"));
  ctx.fallback=good;
  await ctx.loadPoolAnalytics(true);
  assert.equal(state.poolSource,"subgraph+dex");
});

// Exercise raw JSON-RPC headers with the same quantity and hex checks as the page.
const vendor={TextEncoder,TextDecoder,Uint8Array};
vendor.self=vendor;
runInNewContext(read(html.match(/<script [^>]*src="(\/exchange\/vendor\/ethers-[^"]+\.js)"/)[1]).toString(),vendor);
const E=vendor.ethers;
const blockHash=n=>E.toBeHex(n,32);
function displayQuote(dual=false){
  const controls={finvestaOnlyRoutes:{checked:!dual},importTaxStatus:{dataset:{}}};
  const state={from:{address:E.getAddress(E.toBeHex(1,20))},to:{address:E.getAddress(E.toBeHex(2,20))},
    quoteNonce:0,swapAllowanceNonce:0,rpcGeneration:1};
  const rpc={block:100,amount:1n,heads:[],numbered:[],discovery:[],published:[]};
  const timestamp=Math.floor(Date.now()/1000);
  const operators=[1,2].map(id=>({id,provider:{
    async send(method,params){
      if(method==="eth_chainId")return "0x171";
      assert.equal(method,"eth_getBlockByNumber");
      const [tag,full]=params;
      assert.equal(full,false);
      const number=tag==="latest"?rpc.block+(id===2&&rpc.skew?1:0):E.getNumber(tag);
      if(tag==="latest")rpc.heads.push([id,number]);
      else rpc.numbered.push([id,tag]);
      const header={number:E.toQuantity(number),hash:blockHash(number),timestamp:E.toQuantity(timestamp)};
      return rpc.header?rpc.header(id,tag,header):header;
    }
  }}));
  const ctx={
    state, clearTimeout,setTimeout, $:id=>controls[id]??={}, E,same:(a,b)=>a===b,HOP_TOKENS:[],
    CHAIN:{id:369n},RPC_PRESETS:operators,RPC_MAX_BLOCK_AGE_SECONDS:180,criticalPresetProvider:p=>p,
    ADDR:{wpls:state.from.address}, DEFAULT_RECEIVE:"pNAS", DUAL_AGGREGATOR_ADDRESS:"test",HOP_AGGREGATOR_HASH:"hop",
    swapAmount:()=>rpc.amount,renderTransferCheck:checks=>{if(checks)rpc.published.push("taxes")},
    renderPoolState:noop,refreshSwapState:noop,estimatedReceipt:(_,n)=>n,showSwapOutput:()=>rpc.published.push("estimate"),
    dualAggregatorConfigured:()=>true,isInjectedProtocolToken:()=>false,requiresTransferCheck:()=>false,
    quoteReadSnapshot:s=>s,knownTaxBps:()=>0,pxEnabled:()=>false,readTransferChecks:async()=>({taxed:false}),
    verifyDualAggregatorManifest:async()=>({codeHash:"hop"}),readRouteMid:async()=>null,bestDirectSplit:async()=>null,
    computeSpotReference:()=>rpc.published.push("quote"),checkSwapAllowance:()=>rpc.published.push("allowance"),
    formatInteger:String,safeError:e=>e.message,
    quoteFinvestaBatchAtSnapshot:async(s,_a,_b,n)=>{
      rpc.discovery.push([s.blockNumber,s.blockHash]);
      return {quotes:[{success:true,pool:"pool",amountOut:n*BigInt(s.blockNumber)}]};
    }
  };
  ctx.quoteDualBatchAtSnapshot=ctx.quoteFinvestaBatchAtSnapshot;
  runInNewContext(section("var CRITICAL_RPC_QUORUM=","  function criticalOperatorId(")+
    section("  function validCriticalBlock(","  async function criticalRpcSnapshotAt(")+
    section("  function isPnasBuy(","  function isInjectedProtocolToken(")+
    section("  function byQuotedOutput(","  // Only the endpoints")+
    section("  async function quoteHopPaths(","  async function bestDirectSplit(")+
    section("  async function planDualV3Swap(","  function renderQuoteIssue(")+
    section("  async function discoverBestPool(","  // Apply the same V3 fee"),ctx);
  ctx.quotePause=async(_job,ms)=>{(rpc.backoff??=[]).push(ms)};
  return {ctx,state,controls,rpc};
}

test("same-amount refresh reads a new quorum, late responses lose and mismatched blocks fail closed",async()=>{
  const {ctx,state,controls,rpc}=displayQuote();
  await ctx.discoverBestPool();
  assert.equal(state.spotOut,100n,state.aggregatorError);
  rpc.block++;
  await ctx.discoverBestPool();
  assert.equal(state.spotOut,101n);
  assert.deepEqual(rpc.heads,[[1,100],[2,100],[1,101],[2,101]]);
  assert.deepEqual(rpc.numbered,[[1,"0x64"],[2,"0x64"],[1,"0x65"],[2,"0x65"]]);
  const quote=ctx.quoteFinvestaBatchAtSnapshot;
  const first=Promise.withResolvers(),release=Promise.withResolvers();
  ctx.quoteFinvestaBatchAtSnapshot=async(...args)=>{
    first.resolve();
    await release.promise;
    return quote(...args);
  };
  const old=ctx.discoverBestPool();
  await first.promise;
  ctx.quoteFinvestaBatchAtSnapshot=quote;
  rpc.amount=2n;
  rpc.block++;
  await ctx.discoverBestPool();
  release.resolve();
  await old;
  assert.equal(state.spotOut,204n);
  assert.match(controls.quoteFreshness.textContent,/block 102/);
  rpc.header=(id,_tag,h)=>({...h,hash:blockHash(rpc.block+id)});
  await ctx.discoverBestPool();
  assert.equal(state.swapPlan,null);
  assert.equal(state.spotOut,null);
  assert.match(state.aggregatorError,/did not agree/);
});

test("only matching heads overlap discovery and both numbered reads gate every visible result",async()=>{
  for(const skew of [false,true]){
    const {ctx,state,rpc}=displayQuote(true),gate=Promise.withResolvers();
    rpc.skew=skew;
    rpc.header=async(id,tag,h)=>{
      if(tag!=="latest"&&id===2)await gate.promise;
      return h;
    };
    const pending=ctx.discoverBestPool();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(rpc.heads,[[1,100],[2,skew?101:100]]);
    assert.deepEqual(rpc.numbered,[[1,"0x64"],[2,"0x64"]]);
    assert.deepEqual(rpc.discovery,skew?[]:[[100,blockHash(100)]]);
    assert.deepEqual(rpc.published,[]);
    assert.equal(state.swapPlan,null);
    assert.equal(state.spotOut,null);
    gate.resolve();
    await pending;
    assert.equal(state.spotOut,100n,state.aggregatorError);
    assert.deepEqual(rpc.discovery,[[100,blockHash(100)]]);
    assert.deepEqual(rpc.published,["taxes","estimate","quote","allowance"]);
    assert.equal(state.swapPlan.snapshot.blockHash,blockHash(100));
    assert.equal(ctx.criticalSnapshotCache,null);
  }
});

test("reorgs, wrong headers, total outages and cancellation discard speculative quotes",async()=>{
  for(const reason of ["reorg","height","timestamp","conflict","offline","cancel"]){
    const {ctx,state,rpc}=displayQuote(true),gate=Promise.withResolvers();
    rpc.header=async(id,tag,h)=>{
      if(tag==="latest")return h;
      await gate.promise;
      // Both operators can agree with each other but contradict the original head.
      if(reason==="reorg")return {...h,hash:blockHash(999)};
      if(reason==="height")return {...h,number:"0x63"};
      if(reason==="timestamp")return {...h,timestamp:E.toQuantity(E.getNumber(h.timestamp)-1)};
      if(reason==="conflict"&&id===2)return {...h,hash:blockHash(999)};
      if(reason==="offline")throw Error("offline");
      return h;
    };
    const pending=ctx.discoverBestPool();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(rpc.discovery,[[100,blockHash(100)]],reason);
    if(reason==="cancel")state.quoteNonce++;
    gate.resolve();
    await pending;
    assert.equal(state.swapPlan,null,reason);
    assert.equal(state.spotOut,null,reason);
    assert.deepEqual(rpc.published,[],reason);
    if(reason==="cancel")assert.equal(state.aggregatorError,null);
    else assert.match(state.aggregatorError,/block changed|did not agree/,reason);
  }
});

test("a malformed operator head cannot start discovery",async()=>{
  for(const bad of [{number:null},{number:"100"},{timestamp:"0x20000000000000"},{hash:"0x1234"}]){
    const {ctx,state,rpc}=displayQuote();
    rpc.header=(id,_tag,h)=>id===2?{...h,...bad}:h;
    await ctx.discoverBestPool();
    assert.match(state.aggregatorError,/quorum is unavailable/);
    assert.deepEqual(rpc.numbered,[]);
    assert.deepEqual(rpc.discovery,[]);
    assert.deepEqual(rpc.published,[]);
  }
});

test("an offline or lagging operator permits only a fresh, independently numbered survivor",async()=>{
  for(const mode of ["stale","offline"]){
    const {ctx,state,rpc}=displayQuote(true);
    rpc.header=(id,tag,h)=>{
      if(id===2&&mode==="stale")return {...h,number:"0x1",hash:blockHash(1),timestamp:"0x1"};
      if(id===2&&tag!=="latest")throw Error("offline");
      return h;
    };
    await ctx.discoverBestPool();
    assert.equal(state.spotOut,100n,state.aggregatorError);
    assert.equal(state.swapPlan.snapshot.singleOperator,true);
    assert.equal(state.swapPlan.snapshot.verification.singleOperator,1);
    assert.deepEqual(rpc.discovery,[[100,blockHash(100)]]);
    assert.deepEqual(rpc.numbered,mode==="stale"?[[1,"0x64"]]:[[1,"0x64"],[2,"0x64"]]);
  }
});

test("a failed header confirmation stops late reserve reads from launching transfer probes",async()=>{
  const {ctx,rpc,state}=displayQuote(),book=Promise.withResolvers();
  let reads=0,samples=0;
  runInNewContext(section("  var transferCache=","  async function transferReader(")+
    section("  async function readTransferChecks(","  function transferProfile("),ctx);
  Object.assign(ctx,{
    INJECTED_DIRECT:{},pxAsset:()=>true,transferReader:async()=>"0x01",criticalSnapshotCode:async()=>"0x01",
    readPulseX:async()=>{reads++;return book.promise},
    samplePoolTransfers:async()=>{samples++;return {}}
  });
  rpc.header=(_id,tag,h)=>tag==="latest"?h:{...h,hash:blockHash(999)};
  await ctx.discoverBestPool();
  assert.match(state.aggregatorError,/block changed|did not agree/);
  assert.equal(reads,3); // Fresh speculative work per retry, never a transfer probe.
  book.resolve({pairs:[{pool:"pool",token0:state.from.address,token1:state.to.address,r0:1000000n,r1:1000000n}]});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(samples,0);
  assert.deepEqual(rpc.published,[]);
});

test("a long Goldsky pause preserves partial API data, on-chain LP checks and protected deposit limits", async()=>{
  const {ctx,calls,state,advance,complete}=analytics();
  const pool=complete.data[0];
  delete pool.volumeUSD7d;
  ctx.primary=()=>Response.json(complete);
  ctx.fallback=()=>new Response(null,{status:429,headers:{"Retry-After":"120"}});
  await ctx.loadPoolAnalytics();
  advance(61000);
  await ctx.loadPoolAnalytics(true);
  assert.deepEqual(calls,["primary","goldsky","primary"]);
  assert.equal(state.poolStatus,"ready");
  assert.equal(state.poolSource,"analytics");
  assert.match(state.poolWarning,/Retry analytics in 59s/);
  assert.match(state.poolWarning,/7d volume unavailable for 1 pool\./);
  assert.equal(state.poolRows[0].tvlUSD,90);

  const opened=[],errors=[];
  let chainPool="pool";
  Object.assign(state,{account:"owner",feeTiers:[],modalNonce:1});
  Object.assign(ctx,{
    loadToken:async address=>({address}),same:(a,b)=>a===b,
    criticalSwapTopology:async(...args)=>{
      assert.deepEqual(args,["A","B",10000,true]);
      calls.push("chain");
      return {pool:chainPool,tickSpacing:200};
    },
    openNewPositionModal:seed=>opened.push(seed.targetPool),toast:m=>errors.push(m)
  });
  runInNewContext(section("  function lpAmountMinimum(","  function liquidityPolicyRows(")+
    section("  async function openPoolLiquidity(","  // Pinned to the deployed PulseChain release"),ctx);
  await ctx.openPoolLiquidity(state.poolRows[0]);
  chainPool="changed";
  await ctx.openPoolLiquidity(state.poolRows[0]);
  assert.deepEqual(calls.slice(3),["chain","chain"]);
  assert.deepEqual(opened,["pool"]);
  assert.match(errors[0],/factory registry/);

  const policy={advanced:false,slippageBps:50};
  const params={amount0Desired:1000n,amount1Desired:2000n,
    amount0Min:ctx.lpAmountMinimum(1000n,policy),amount1Min:ctx.lpAmountMinimum(2000n,policy)};
  assert.equal(params.amount0Min,995n);
  const preview={liquidity:10n,amount0:1000n,amount1:2000n};
  ctx.assertLiquidityExecution(preview,params,preview,policy);
  assert.throws(()=>ctx.assertLiquidityExecution({...preview,amount0:994n},params,preview,policy),/minimums/);
  assert.throws(()=>ctx.assertLiquidityExecution({...preview,liquidity:9n},params,preview,policy),/changed/);
  advance(60000);
  await ctx.loadPoolAnalytics(true);
  assert.equal(calls.at(-1),"goldsky");
});

test("wallet discovery keeps the same tap target and never reuses a handler for a replacement provider",()=>{
  const list={children:[],insertBefore(button,before){
    button.remove();
    this.children.splice(before?this.children.indexOf(before):this.children.length,0,button);
  }};
  const status={},selected=[];
  function element(){
    return {dataset:{},disabled:false,append:noop,addEventListener(k,fn){this[k]=fn},
      remove(){const i=list.children.indexOf(this);if(i!==-1)list.children.splice(i,1)}};
  }
  const injected={kind:"injected-legacy",provider:{},info:{name:"Browser",uuid:"legacy:providers:0"}};
  const remote={kind:"walletconnect",info:{name:"WalletConnect",uuid:"finvesta-walletconnect"}};
  const ctx={
    $:id=>id==="walletList"?list:status,document:{createElement:element},
    walletChooserIsOpen:()=>true,state:{walletConnecting:false},walletConnectPendingModal:null,
    walletChoices:()=>[injected,remote],isWalletConnectChoice:c=>c.kind==="walletconnect",
    connectWallet:choice=>selected.push(choice.provider),setBusy:(b,pending)=>{b.disabled=pending}
  };
  runInNewContext(section("  var walletRows=","  function startWalletDiscoveryBurst("),ctx);
  ctx.renderWalletChoices(1);
  const [button,qr]=list.children;
  ctx.walletConnectPendingModal=1;
  ctx.renderWalletChoices(1);
  assert.equal(list.children[0],button);
  assert.equal(list.children[1],qr);
  assert.equal(qr.disabled,true);
  assert.equal(button.disabled,false);
  const next={...injected,provider:{}};
  ctx.walletChoices=()=>[next,remote];
  ctx.walletConnectPendingModal=null;
  ctx.renderWalletChoices(1);
  assert.equal(list.children.length,2);
  assert.equal(list.children[1],qr);
  assert.equal(qr.disabled,false);
  assert.notEqual(list.children[0],button);
  list.children[0].click();
  assert.equal(selected.length,1);
  assert.equal(selected[0],next.provider);
});

test("later pages preserve reported zero volumes and target only the remaining gaps on Goldsky",async()=>{
  const {ctx,state,complete,calls}=analytics();
  const id=n=>"0x"+String(n).padStart(40,"0");
  const row=n=>({...complete.data[0],id:id(n),indexedBlock:10});
  const meta={sort:"tvl",indexedBlock:10,nextCursor:"100"};
  const pages=[
    {data:[{...row(1),tvlUSD:null}],meta},
    {data:[row(2),row(3)],meta:{...meta,nextCursor:null}}
  ];
  const urls=[];
  const graph=await ctx.fallback().json();
  graph.data.pools[0].id=id(1);
  // A server returning an unrequested pool cannot add it to a scoped repair.
  graph.data.pools.push({...graph.data.pools[0],id:id(4)});
  pages[0].data.push(row(5));
  ctx.fetch=async(url,options)=>{
    if(url!==ctx.ANALYTICS.subgraph){
      urls.push(url);
      if(urls.length===2)assert.equal(state.poolRows.length,2);
      return Response.json(pages.shift());
    }
    const {query,variables}=JSON.parse(options.body);
    assert.deepEqual(variables,{first:1,hours:200});
    assert(query.includes('id_in:["'+id(1)+'"]'));
    assert(!query.includes(id(2)));
    return Response.json(graph);
  };
  await Promise.all([ctx.loadPoolAnalytics(),ctx.loadPoolAnalytics(true)]);
  assert.equal(urls.length,2);
  assert.match(urls[1],/limit=100&sort=tvl&cursor=100$/);
  assert.equal(state.poolSource,"hybrid",state.poolWarning);
  assert.deepEqual(calls,["prices"]);
  assert.equal(state.poolRows.length,4);
  assert.equal(state.poolRows.find(p=>p.id===id(1)).tvlUSD,50);
  assert.equal(state.poolRows.find(p=>p.id===id(2)).volumeUSD7d,0);
  assert.equal(state.poolRows.find(p=>p.id===id(2)).volumeUSD24h,0);
  assert.equal(ctx.analyticsFallbackNeeds(state.poolRows).fields,0);
});

test("failed, duplicate, malformed or out-of-block continuation keeps the validated first page",async()=>{
  for(const condition of ["timeout","status","sort","block","row","duplicate","invalid","loop","cursor"]){
    const {ctx,state,complete}=analytics();
    const meta={sort:"tvl",indexedBlock:10,nextCursor:condition==="cursor"?"100&sort=other":"100"};
    let count=0;
    ctx.fetch=async(url)=>{
      assert.notEqual(url,ctx.ANALYTICS.subgraph);
      if(++count===1)return Response.json({...complete,meta});
      if(condition==="timeout")throw Object.assign(Error("timeout"),{name:"AbortError"});
      if(condition==="status")return new Response(null,{status:429});
      const next={...meta,nextCursor:condition==="loop"?"100":null};
      if(condition==="sort")next.sort="volume";
      if(condition==="block")next.indexedBlock=11;
      const id=condition==="duplicate"?"pool":condition==="invalid"?"":"second";
      return Response.json({data:[{...complete.data[0],id,indexedBlock:condition==="row"?9:10}],meta:next});
    };
    await ctx.loadPoolAnalytics();
    assert.equal(count,condition==="cursor"?1:2,condition);
    assert.equal(state.poolRows.length,condition==="loop"?2:1,condition);
    assert.equal(state.poolSource,"analytics");
    assert.match(state.poolWarning,/pools are missing/);
  }
});

test("pagination stops at three pages and only a complete validated index can restrict discovery",async()=>{
  const {ctx,state,complete}=analytics();
  let count=0;
  ctx.fetch=async()=>Response.json({
    data:[{...complete.data[0],id:"page"+(++count),indexedBlock:8}],
    meta:{indexedBlock:8,sort:"tvl",nextCursor:String(count*100)}
  });
  await ctx.loadPoolAnalytics();
  assert.equal(count,3);
  assert.equal(state.poolRows.length,3);
  assert.match(state.poolWarning,/pools are missing/);
  const rows=[{...complete.data[0],id:"0x"+"a".repeat(40),tvlUSD:null}];
  const base={rows,meta:{nextCursor:null}};
  assert.deepEqual(Array.from(ctx.fallbackPoolIds(base)),[rows[0].id]);
  for(const mismatch of [{invalid:1},{incomplete:true},{meta:{}},{rows:[{...rows[0],id:"invalid"}]}]){
    assert.equal(ctx.fallbackPoolIds({...base,...mismatch}),null);
  }
});

// Drive the browser's recovery and request-abort timers on the fixture clock.
function priceOutage() {
  const fixture=analytics();
  const {ctx,state,complete,advance}=fixture;
  const now=ctx.Date.now(), indexedAt=new Date(now-20000).toISOString();
  const row={...complete.data[0],indexedBlock:10,indexedAt,pricingStatus:"ready",
    token0:{...complete.data[0].token0,priceUsd:1}};
  const meta={sort:"tvl",nextCursor:null,indexedBlock:10,indexedAt};
  const saved={version:1,savedAt:now-10000,source:"analytics",meta:{...meta},rows:[row]};
  const unpriced={...complete.data[0],pricingStatus:"unavailable",tvlUSD:0,
    lpFeesUSD24h:0,lpFeesUSD7d:0,grossFeesUSD24h:0,protocolFeesUSD24h:0,
    apr:{coverage24h:0,coverage7d:0,lpNet24hPct:0,lpNet7dPct:0,gross24hPct:0}};
  const view={active:true,modal:false,restored:0}, timers=new Map(), writes=[];
  const collapsed=()=>Response.json({data:[unpriced],meta});
  const recovered=()=>Response.json({data:[{...row,tvlUSD:123}],meta});
  Object.assign(ctx,{
    document:{hidden:false},
    $:id=>id==="view-positions"?{classList:{contains:()=>view.active}}:{hidden:!view.modal},
    renderPositionsPreservingFocus:()=>view.restored++,
    localStorage:{getItem:()=>JSON.stringify(saved),setItem:(_,value)=>writes.push(JSON.parse(value))},
    primary:collapsed,
    setTimeout(fn,ms){timers.set(fn,ctx.Date.now()+ms);return fn},
    clearTimeout:fn=>timers.delete(fn)
  });
  async function tick(ms){
    advance(ms);
    for(const [fn,deadline] of [...timers]){
      if(deadline<=ctx.Date.now()&&timers.delete(fn)){
        fn();
        await state.poolPromise;
      }
    }
  }
  return {...fixture,saved,unpriced,writes,view,collapsed,recovered,tick};
}

test("a price collapse keeps the original saved and index times until one visible recovery",async()=>{
  const {ctx,state,saved,calls,writes,view,recovered,tick}=priceOutage();
  const older=new Date(ctx.Date.now()-110000).toISOString();
  saved.source=saved.meta.source=saved.rows[0].metricSource="hybrid";
  saved.meta.fallback={indexedAt:older};
  saved.rows[0].fallbackIndexedAt=older;
  await ctx.loadPoolAnalytics();
  assert.equal(state.poolSource,"saved-snapshot");
  assert.equal(state.poolStatus,"ready");
  assert.equal(state.poolSnapshotAt,saved.savedAt);
  assert.equal(state.poolRows[0].indexedAt,saved.meta.indexedAt);
  assert.equal(state.poolRows[0].tvlUSD,90);
  assert.ok(state.poolWarning.includes(older.slice(11,19)+" UTC"));
  ctx.primary=recovered;
  await tick(44999);
  assert.deepEqual(calls,["primary"]);
  assert.equal(writes.length,0);
  await tick(1);
  assert.equal(state.poolSource,"analytics");
  assert.equal(state.poolRows[0].tvlUSD,123);
  assert.equal(state.poolWarning,null);
  assert.equal(view.restored,1);
  assert.equal(writes.length,1);
  assert.equal(writes[0].savedAt,ctx.Date.now());
  await tick(90000);
  assert.deepEqual(calls,["primary","primary"]);
});

test("an unrecovered outage neither renews the in-memory snapshot nor schedules repeated work",async()=>{
  const {ctx,state,calls,writes,collapsed,recovered,tick}=priceOutage();
  ctx.primary=recovered;
  await ctx.loadPoolAnalytics();
  const original=state.poolLoadedAt;
  await tick(31000);
  ctx.primary=collapsed;
  await ctx.loadPoolAnalytics();
  await tick(45000);
  await tick(45000);
  assert.deepEqual(calls,["primary","primary","primary"]);
  assert.equal(writes.length,1);
  assert.equal(state.poolSnapshotAt,original);
  assert.equal(state.poolLoadedAt,original);
  assert.equal(state.poolSource,"saved-snapshot");
  assert.equal(state.poolRows[0].tvlUSD,123);
});

test("hidden pages, other tabs, dialogs and manual refresh suppress pending price checks",async()=>{
  for(const reason of ["hidden","inactive","positions","modal","manual"]){
    const {ctx,state,calls,view,recovered,tick}=priceOutage();
    await ctx.loadPoolAnalytics();
    ctx.primary=recovered;
    if(reason==="hidden")ctx.document.hidden=true;
    if(reason==="inactive")view.active=false;
    if(reason==="positions")state.positionTab="active";
    if(reason==="modal")view.modal=true;
    if(reason==="manual")await ctx.loadPoolAnalytics(true);
    const before=calls.length;
    await tick(45000);
    assert.equal(calls.length,before,reason);
    assert.equal(view.restored,0);
    assert.equal(state.poolRows[0].tvlUSD,reason==="manual"?123:90);
  }
});

test("only a complete recent index can defer cold history during an outage",async()=>{
  for(const reason of ["absent","saved","meta","row","future","hybrid","fallback","block","partial","stale"]){
    const {ctx,state,saved,calls}=priceOutage();
    const old=new Date(ctx.Date.now()-180001).toISOString();
    if(reason==="absent")ctx.localStorage.getItem=()=>null;
    if(reason==="saved")saved.savedAt=ctx.Date.now()-180001;
    if(reason==="meta")saved.meta.indexedAt=old;
    if(reason==="row")saved.rows[0].indexedAt=old;
    if(reason==="future")saved.rows[0].indexedAt=new Date(ctx.Date.now()+1).toISOString();
    if(reason==="hybrid"){saved.meta.source="hybrid";saved.meta.fallback={indexedAt:old}}
    if(reason==="fallback"){saved.rows[0].metricSource="hybrid";saved.rows[0].fallbackIndexedAt=old}
    if(reason==="block")saved.rows[0].indexedBlock=11;
    if(reason==="partial")saved.meta.nextCursor="100";
    if(reason==="stale")saved.rows[0].apr.stale=true;
    await ctx.loadPoolAnalytics();
    assert.deepEqual(calls,["primary","goldsky","prices"],reason);
    assert.equal(state.poolSource,"subgraph+dex",reason);
    assert.equal(state.poolRows[0].tvlUSD,50);
  }
});

test("a stale, malformed or excessively future primary timestamp cannot publish priced rows",async()=>{
  for(const age of [1800001,-60001,NaN]){
    const {ctx,state,complete,calls}=analytics();
    const indexedAt=Number.isFinite(age)?new Date(ctx.Date.now()-age).toISOString():"unknown";
    ctx.primary=()=>Response.json({...complete,meta:{indexedAt}});
    await ctx.loadPoolAnalytics();
    assert.deepEqual(calls,["primary","goldsky","prices"]);
    assert.equal(state.poolSource,"subgraph+dex");
  }
});

async function anchoredHistory(ctx) {
  const graph=await ctx.fallback().json();
  const hour=Math.floor(graph.data._meta.block.timestamp/3600)*3600;
  const recent={periodStartUnix:hour-3600,tvlToken0:10,tvlToken1:20,volumeToken0:2,volumeToken1:3,
    grossFeesToken0:3,grossFeesToken1:0,lpFeesToken0:2,lpFeesToken1:0,protocolFeesToken0:1,protocolFeesToken1:0};
  // This observation sets opening TVL. Its own volume and fees are outside both windows.
  graph.data.pools[0].anchor=[{...recent,periodStartUnix:hour-8*86400,tvlToken0:20,volumeToken0:999,lpFeesToken0:99}];
  graph.data.pools[0].hourData=[recent];
  return graph;
}

test("an unpriced zero gets estimates while genuine priced zeroes survive a mixed snapshot",async()=>{
  const {ctx,state,calls,unpriced}=priceOutage();
  const priced={...unpriced,id:"idle",pricingStatus:"ready",token0:{...unpriced.token0,priceUsd:1}};
  ctx.primary=()=>Response.json({data:[unpriced,priced]});
  const graph=await anchoredHistory(ctx);
  ctx.fallback=()=>Response.json(graph);
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","goldsky","prices"]);
  assert.equal(state.poolSource,"hybrid",state.poolWarning);
  const repaired=state.poolRows.find(row=>row.id==="pool"), idle=state.poolRows.find(row=>row.id==="idle");
  assert.equal(repaired.tvlUSD,50);
  assert.equal(repaired.volumeUSD24h,8);
  assert.equal(repaired.volumeUSD7d,8);
  assert.equal(repaired.lpFeesUSD24h,2);
  assert.equal(repaired.grossFeesUSD24h,3);
  assert.equal(repaired.protocolFeesUSD24h,1);
  assert.ok(repaired.apr.lpNet7dPct>0);
  assert.equal(repaired.metricSources.volume24h,"subgraph+dex");
  assert.equal(idle.metricSource,"analytics");
  for(const key of ["tvlUSD","volumeUSD24h","volumeUSD7d","lpFeesUSD24h","lpFeesUSD7d","protocolFeesUSD24h","grossFeesUSD24h"]){
    assert.equal(idle[key],0,key);
  }
  assert.equal(idle.apr.lpNet7dPct,0);
});

test("the opening observation preserves both windows of time-weighted TVL without adding old activity",async()=>{
  const {ctx}=analytics(), graph=await anchoredHistory(ctx);
  const raw=graph.data.pools[0],prices={price0:{usd:1},price1:{usd:2}};
  const full=ctx.normalizeSubgraphPool({...raw,hourData:raw.hourData.concat(raw.anchor),anchor:[]});
  const trimmed=ctx.normalizeSubgraphPool(raw);
  const noAnchor=ctx.normalizeSubgraphPool({...raw,anchor:[]});
  for(const seconds of [86400,604800]){
    const measure=pool=>ctx.subgraphWindowMetrics(pool,prices,graph.data._meta.block.timestamp,seconds,50);
    const result=measure(trimmed);
    assert.deepEqual(result,measure(full));
    assert.equal(result.coverage,1);
    assert.ok(result.averageTvl>50&&result.averageTvl<60);
    assert.ok(measure(noAnchor).coverage<1);
    assert.equal(result.volume,8);
    assert.equal(result.lp,2);
  }
});

function historyBrowser() {
  const fixture=analytics(), {ctx,calls}=fixture, original=ctx.fetch;
  const requests=[];
  ctx.location={protocol:"https:"};
  ctx.fetch=async(url,options)=>{
    requests.push({url,options});
    if(url!==ctx.ANALYTICS.history)return original(url,options);
    calls.push("history");
    return ctx.history();
  };
  return {...fixture,requests};
}

test("a shared history response is consumed once without a direct browser Goldsky call",async()=>{
  const {ctx,state,calls,requests}=historyBrowser();
  const graph=await anchoredHistory(ctx);
  ctx.history=()=>Response.json(graph,{headers:{"X-Finvesta-History":"1"}});
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","history","prices"]);
  assert.equal(requests[1].url,"/exchange/api/pool-history");
  assert.equal(requests[1].options.credentials,"omit");
  assert.equal(requests[1].options.method??"GET","GET");
  assert.equal(requests[1].options.body,undefined);
  assert.equal(state.poolSource,"subgraph+dex");
  assert.equal(state.poolRows[0].apr.coverage7d,1);
});

test("shared rate limits and handled failures never cause duplicate Goldsky queries",async()=>{
  for(const [status,marked] of [[429,true],[429,false],[503,true]]){
    const {ctx,state,calls,advance}=historyBrowser();
    const headers={"Retry-After":"120"};
    if(marked)headers["X-Finvesta-History"]="1";
    ctx.history=()=>new Response(null,{status,headers});
    await ctx.loadPoolAnalytics();
    assert.equal(state.poolStatus,"error");
    assert.deepEqual(calls,["primary","history"]);
    advance(119000);
    await ctx.loadPoolAnalytics(true);
    assert.deepEqual(calls,["primary","history","primary"]);
    assert.match(state.poolError,/Retry analytics in 1s/);
    advance(1000);
    await ctx.loadPoolAnalytics(true);
    assert.deepEqual(calls,["primary","history","primary","primary","history"]);
  }
});

test("a static host falls back once to the same bounded history window and anchor",async()=>{
  for(const history of [
    ()=>new Response("not found",{status:404}),()=>new Response("<html></html>"),
    ()=>{throw new TypeError("No static endpoint")}
  ]){
    const {ctx,state,calls,requests}=historyBrowser();
    ctx.history=history;
    await ctx.loadPoolAnalytics();
    assert.deepEqual(calls,["primary","history","goldsky","prices"]);
    assert.equal(state.poolSource,"subgraph+dex");
    const {query,variables}=JSON.parse(requests[2].options.body);
    const cutoff=Math.floor((ctx.Date.now()/1000-604800-1800)/3600)*3600;
    assert.deepEqual(variables,{first:200,hours:200});
    assert.ok(query.includes("periodStartUnix_gt:"+cutoff));
    assert.ok(query.includes("anchor:hourData(first:1,orderBy:periodStartUnix,orderDirection:desc,where:{periodStartUnix_lte:"+cutoff+"})"));
  }
});

test("the API can supply exact-block estimates without a second browser history request",async()=>{
  for(const mode of ["valid","token","block","time","duplicate","fee","count","missing"]){
    const {ctx,state,calls,saved}=priceOutage();
    const raw=(await anchoredHistory(ctx)).data.pools[0];
    saved.meta.indexedAt=saved.rows[0].indexedAt=new Date(Math.floor(ctx.Date.now()/1000)*1000-20000).toISOString();
    raw.id="0x"+"f".repeat(40);
    const row={...saved.rows[0],id:raw.id,tvlUSD:null};
    if(mode==="token")raw.token0.id="wrong";
    if(mode==="block")row.indexedBlock++;
    if(mode==="time")row.indexedAt=new Date(ctx.Date.now()-80000).toISOString();
    if(mode==="duplicate")raw.hourData.push(raw.hourData[0]);
    if(mode==="fee")raw.feeTier++;
    if(mode==="count")raw.txCount++;
    const urls=[];
    ctx.fetch=async(url,options)=>{
      urls.push(url);
      if(url===ctx.ANALYTICS.subgraph){
        assert.deepEqual(JSON.parse(options.body).variables,{first:1,hours:200});
        return new Response(null,{status:503});
      }
      assert.equal(new URL(url).searchParams.get("history"),"gaps");
      return Response.json({meta:saved.meta,data:[row,{...saved.rows[0],id:"other"}],history:mode==="missing"?[]:[raw]});
    };
    await ctx.loadPoolAnalytics();
    assert.equal(urls.length,mode==="valid"?1:2,mode);
    assert.equal(state.poolRows.find(p=>p.id===raw.id).tvlUSD,mode==="valid"?50:null,mode);
    assert.deepEqual(calls,mode==="valid"?["prices"]:[],mode);
  }
});

test("a service snapshot is dated, never re-saved, and replaced on price recovery",async()=>{
  const {ctx,state,calls,writes,saved,recovered,tick}=priceOutage();
  ctx.localStorage.getItem=()=>null;
  ctx.primary=()=>Response.json({data:saved.rows,meta:{...saved.meta,pricingStatus:"last-good"}});
  await ctx.loadPoolAnalytics();
  assert.equal(state.poolSource,"saved-snapshot");
  assert.equal(state.poolSnapshotAt,Date.parse(saved.meta.indexedAt));
  assert.ok(state.poolWarning.includes(saved.meta.indexedAt.slice(11,19)+" UTC"));
  assert.equal(writes.length,0);
  ctx.primary=recovered;
  await tick(45000);
  assert.deepEqual(calls,["primary","primary"]);
  assert.equal(writes.length,1);
  assert.equal(state.poolSource,"analytics");
});

test("a pricing 503 keeps a recent index with known partial pools and original snapshot age",async()=>{
  const {ctx,state,calls,writes,saved}=priceOutage();
  saved.rows.push({...saved.rows[0],id:"thin",pricingStatus:"partial",tvlUSD:null});
  ctx.primary=()=>Response.json({error:"pricing_unavailable"},{status:503});
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary"]);
  assert.equal(state.poolSnapshotAt,saved.savedAt);
  assert.equal(state.poolRows.length,2);
  assert.match(state.poolWarning,/TVL unavailable for 1 pool/);
  assert.equal(writes.length,0);
});

test("a failed second page on automatic recovery cannot leave the table loading",async()=>{
  const {ctx,state,saved,tick}=priceOutage();
  ctx.localStorage.getItem=()=>null;
  ctx.fallback=()=>new Response(null,{status:503});
  await ctx.loadPoolAnalytics();
  assert.equal(state.poolStatus,"error");
  let pages=0;
  ctx.primary=()=>++pages===1?Response.json({data:saved.rows,meta:{...saved.meta,nextCursor:"100"}}):new Response(null,{status:503});
  await tick(45000);
  assert.equal(pages,2);
  assert.equal(state.poolStatus,"error");
  assert.equal(state.poolRows.length,0);
  assert.equal(state.poolPromise,null);
});

test("overlapping or in-window opening observations cannot double count fee estimates",async()=>{
  const {ctx}=analytics();
  const graph=await anchoredHistory(ctx), raw=graph.data.pools[0];
  raw.anchor=[raw.hourData[0]];
  assert.throws(()=>ctx.normalizeSubgraphPool(raw,graph.data._meta.block.timestamp),/opening observation/);
  raw.anchor=[];
  raw.hourData.push(raw.hourData[0]);
  assert.throws(()=>ctx.normalizeSubgraphPool(raw,graph.data._meta.block.timestamp),/Repeated/);
});

function historyOutage(){
  const f=priceOutage(),{ctx,saved}=f;
  const at=ctx.Date.now()-600000;
  const row=saved.rows[0];
  row.indexedAt=saved.meta.indexedAt=new Date(at).toISOString();
  saved.savedAt=at+5000;
  Object.assign(row,{volumeUSD24h:120,volumeUSD7d:450,lpFeesUSD24h:2,lpFeesUSD7d:4,
    apr:{coverage24h:0.45,coverage7d:0.6,lpNet24hPct:12,lpNet7dPct:35}});
  ctx.primary=()=>Response.json({error:"pricing_unavailable"},{status:503});
  return {...f,row,at,display:()=>ctx.displayPoolRows(f.state.poolRows,f.state.poolHistory)[0]};
}

test("outage history survives partial writes and reload without changing raw rows or original time",async()=>{
  const {ctx,state,at,display,calls,writes,advance}=historyOutage();
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","goldsky","prices"]);
  for(let i=0;i<3;i++){
    const live=state.poolRows[0],shown=display(),stored=writes.at(-1);
    assert.equal(shown.tvlUSD,50);
    assert.equal(shown.lpFeesUSD24h,null);
    assert.equal(shown.volumeUSD24h,120);
    assert.equal(shown.volumeUSD7d,450);
    assert.equal(shown.apr.lpNet7dPct,35);
    assert.equal(shown.apr.lpNet24hPct,12);
    assert.equal(shown.apr.coverage7d,0.6);
    assert.equal(shown.saved.apr7d,at);
    assert.equal(shown.saved.volume24h,at);
    assert.equal(live.volumeUSD24h,null);
    assert.equal(live.apr.lpNet7dPct,null);
    assert.equal(live.saved,undefined);
    assert.equal(stored.rows[0].volumeUSD24h,null);
    assert.equal(stored.rows[0].apr.lpNet24hPct,null);
    assert.ok(ctx.analyticsFallbackNeeds(state.poolRows).fields>0);
    if(i===2)break;
    advance(60000);
    ctx.localStorage.getItem=()=>JSON.stringify(stored);
    if(i===1)state.poolRows=[];
    await ctx.loadPoolAnalytics(true);
  }
  assert.equal(calls.filter(x=>x==="goldsky").length,3);
  advance(at+21600000-ctx.Date.now());
  assert.equal(display().volumeUSD24h,null);
  assert.equal(display().apr.lpNet7dPct,null);
  await ctx.loadPoolAnalytics(true);
  assert.equal(writes.at(-1).historyGaps,undefined);
});

test("a live 24h APR and real zero volume win over saved values in both display and ordering",async()=>{
  const {ctx,state,display,recovered,tick,writes}=historyOutage();
  await ctx.loadPoolAnalytics();
  const live=state.poolRows[0];
  live.apr.lpNet24hPct=3;
  live.apr.coverage24h=0.8;
  live.volumeUSD24h=0;
  const shown=display(),other={...live,id:"other",apr:{lpNet7dPct:6},volumeUSD24h:2};
  assert.equal(shown.apr.lpNet7dPct,35);
  assert.equal(shown.apr.coverage24h,0.8);
  assert.equal(shown.saved.apr24h,undefined);
  assert.equal(shown.saved.volume24h,undefined);
  assert.equal(shown.volumeUSD24h,0);
  assert.equal(ctx.preferSevenDayApr(shown),false);
  for(const sort of ["apr7d","volume24h"])assert.equal(ctx.sortAnalyticsRows([shown,other],sort)[0],other);
  ctx.primary=recovered;
  await tick(45000);
  assert.equal(state.poolSource,"analytics");
  assert.equal(state.poolHistory,null);
  assert.equal(writes.at(-1).historyGaps,undefined);
});

test("saved figures require matching contracts, order, decimals, fee, timestamps, source and APR coverage",async()=>{
  for(const change of ["pool","reverse","token","decimals","fee","future","index","oldPrices","stale","coverage","source"]){
    const {ctx,row,saved,at,display}=historyOutage();
    if(change==="pool")row.id="other";
    if(change==="reverse")[row.token0,row.token1]=[row.token1,row.token0];
    if(change==="token")row.token1.address="C";
    if(change==="decimals")row.token0.decimals=6;
    if(change==="fee")row.feeTier=500;
    if(change==="future")row.indexedAt=saved.meta.indexedAt=new Date(ctx.Date.now()+100).toISOString();
    if(change==="index")row.indexedBlock++;
    if(change==="oldPrices")saved.meta.pricesFetchedAt=new Date(at-21600000).toISOString();
    if(change==="stale")row.apr.stale=true;
    if(change==="coverage"){row.apr.coverage24h=0.01;row.apr.coverage7d=1.1}
    if(change==="source")row.metricSource="unknown";
    await ctx.loadPoolAnalytics();
    assert.equal(display().apr.lpNet7dPct,null,change);
    assert.equal(display().apr.lpNet24hPct,null,change);
    assert.equal(display().volumeUSD24h,change==="coverage"?120:null,change);
  }
});

test("hybrid fields carry the original repair time and reject invalid stored entries",async()=>{
  const {ctx,row,at,saved,writes,display}=historyOutage();
  row.metricSource=saved.meta.source="hybrid";
  row.metricSources={apr7d:"subgraph+dex",volume24h:"analytics"};
  row.fallbackIndexedBlock=9;
  row.fallbackIndexedAt=new Date(at-30000).toISOString();
  saved.meta.fallback={indexedBlock:9,indexedAt:row.fallbackIndexedAt};
  await ctx.loadPoolAnalytics();
  assert.equal(display().saved.apr7d,at-30000);
  assert.equal(display().saved.volume24h,at);
  const stored=writes.at(-1),entry=Object.values(stored.historyGaps)[0];
  entry.apr7d.coverage=2;
  entry.volume24h.value=-500;
  ctx.localStorage.getItem=()=>JSON.stringify(stored);
  assert.equal(ctx.loadPersistedPoolSnapshot().historyGaps,null);
});

test("rate limits and secondary price feeds preserve pre-stage history but ordinary missing data does not",async()=>{
  for(const mode of ["429","mixed","geckoterminal","dexscreener"]){
    const {ctx,saved,complete,display,calls,writes}=historyOutage();
    const indexedAt=new Date(ctx.Date.now()-5000).toISOString();
    const row={...complete.data[0],indexedAt,indexedBlock:11,volumeUSD24h:null};
    ctx.primary=()=>mode==="429"?new Response(null,{status:429}):Response.json({data:[row],
      meta:{...saved.meta,indexedAt,indexedBlock:11,pricingSource:mode}});
    await ctx.loadPoolAnalytics();
    assert.deepEqual(calls,["primary","goldsky","prices"]);
    assert.equal(display().volumeUSD24h,mode==="dexscreener"?null:120,mode);
    assert.equal(writes[0].rows[0].volumeUSD24h,null);
  }
});

test("only verified idle windows get zero volume, never made-up fees or APR",async()=>{
  for(const mode of ["quiet","week","noAnchor","mismatch","malformed","old","missingMeta","unaligned"]){
    const {ctx,state,calls}=historyBrowser();
    const graph=await anchoredHistory(ctx),{_meta,pools}=graph.data,pool=pools[0];
    _meta.hasIndexingErrors=false;
    pool.tvlToken0=pool.anchor[0].tvlToken0="10.00000000000000001";
    pool.tvlToken1=pool.anchor[0].tvlToken1="20";
    const h=pool.hourData.pop();
    if(mode==="week")pool.hourData=[{...h,periodStartUnix:h.periodStartUnix-86400,tvlToken0:pool.tvlToken0,tvlToken1:"20"}];
    if(mode==="noAnchor")pool.anchor=[];
    if(mode==="mismatch")pool.tvlToken0="10.00000000000000002";
    if(mode==="malformed")pool.hourData=[{...h,lpFeesToken0:null}];
    if(mode==="old")_meta.block.timestamp-=320;
    if(mode==="missingMeta")delete _meta.hasIndexingErrors;
    if(mode==="unaligned")pool.anchor[0].periodStartUnix++;
    ctx.history=()=>Response.json(graph,{headers:{"X-Finvesta-History":"1"}});
    await ctx.loadPoolAnalytics();
    assert.deepEqual(calls,["primary","history","prices"]);
    const row=state.poolRows[0];
    assert.equal(row.volumeUSD24h,mode==="quiet"||mode==="week"?0:null,mode);
    assert.equal(row.volumeUSD7d,mode==="quiet"?0:mode==="week"?8:null,mode);
    assert.equal(row.lpFeesUSD24h,null);
    assert.equal(row.apr.lpNet24hPct,null);
    if(mode!=="week")assert.equal(row.apr.lpNet7dPct,null);
  }
});

test("rapid automatic starts share the settled outage while manual retry stays available",async()=>{
  for(const cold of [false,true]){
    const {ctx,calls,advance,recovered,state}=priceOutage();
    if(cold){
      ctx.localStorage.getItem=()=>null;
      ctx.fetchTokenUsdPrices=async()=>({poolMarkets:new Map(),prices:new Map()});
    }
    await ctx.loadPoolAnalytics();
    advance(1500);
    await ctx.loadPoolAnalytics();
    assert.deepEqual(calls,cold?["primary","goldsky"]:["primary"]);
    ctx.primary=recovered;
    await ctx.loadPoolAnalytics(true);
    assert.equal(calls.filter(c=>c==="primary").length,2);
    assert.equal(state.poolSource,"analytics");
  }
});

test("expired last-good prices cannot be renewed with a fresh block, or mixed across pages",async()=>{
  const {ctx,saved,state,calls}=priceOutage();
  ctx.localStorage.getItem=()=>null;
  const old=new Date(ctx.Date.now()-330000).toISOString();
  ctx.primary=()=>Response.json({data:saved.rows,meta:{...saved.meta,pricingStatus:"last-good",pricesFetchedAt:old}});
  await ctx.loadPoolAnalytics();
  assert.deepEqual(calls,["primary","goldsky","prices"]);
  assert.equal(state.poolSource,"subgraph+dex");
  for(const mismatch of [{pricingSource:"mixed"},{pricesFetchedAt:old}]){
    const meta={...saved.meta,pricingSource:"dexscreener",pricesFetchedAt:saved.meta.indexedAt};
    const primary={rows:saved.rows,meta:{...meta,nextCursor:"100"},history:[]};
    ctx.primary=()=>Response.json({data:[{...saved.rows[0],id:"other"}],meta:{...meta,...mismatch}});
    await ctx.completePrimaryPools(primary,"tvl",state.poolNonce);
    assert.equal(primary.incomplete,true);
    assert.equal(primary.rows.length,1);
  }
});

test("a timeout and 429 re-anchor the whole quote with backoff and one publication",async()=>{
  const {ctx,state,rpc}=displayQuote(),quote=ctx.quoteFinvestaBatchAtSnapshot;
  const seen=[];
  state.swapNativePls=true;
  state.account="synthetic";
  ctx.quoteFinvestaBatchAtSnapshot=async(s,...args)=>{
    seen.push([s.blockNumber,s.blockHash]);
    if(seen.length===1){rpc.block++;throw Error("timeout")}
    if(seen.length===2){rpc.block++;throw Error("HTTP 429 rate limit")}
    return quote(s,...args);
  };
  await Promise.all([ctx.discoverBestPool(),ctx.discoverBestPool()]);
  assert.deepEqual(rpc.backoff,[600,1200]);
  assert.deepEqual(seen,[100,101,102].map(n=>[n,blockHash(n)]));
  assert.equal(rpc.published.filter(x=>x==="quote").length,1);
  assert.equal(state.swapPlan.snapshot.blockNumber,102);
  assert.equal(state.quoteRecovery,null);
  assert.equal(state.account,"synthetic");
  assert.equal(state.swapNativePls,true);
});

test("an edited amount cancels the previous recovery without publishing its error or restarting it",async()=>{
  const {ctx,state,rpc}=displayQuote(),quote=ctx.quoteFinvestaBatchAtSnapshot;
  const wait=Promise.withResolvers();
  ctx.quotePause=job=>new Promise(resolve=>{job.wake=resolve;wait.resolve()});
  ctx.quoteFinvestaBatchAtSnapshot=async()=>{throw Error("Failed to fetch")};
  const old=ctx.discoverBestPool();
  await wait.promise;
  assert.equal(state.swapPlan,null);
  assert.match(state.quoteRecovery,/retry 1 of 2/);
  ctx.quoteFinvestaBatchAtSnapshot=quote;
  rpc.amount=2n;
  await Promise.all([ctx.discoverBestPool(),old]);
  assert.equal(state.spotOut,200n);
  assert.equal(state.aggregatorError,null);
  assert.equal(rpc.heads.length,4);
});

test("outage exhaustion clears the prior plan and a manual retry can restore it",async()=>{
  const {ctx,state,rpc}=displayQuote();
  await ctx.discoverBestPool();
  state.simulatedOut=100n;state.minOut=99n;
  rpc.header=()=>{throw Error("Failed to fetch")};
  await ctx.discoverBestPool();
  assert.equal(state.quoteKind,"transport");
  assert.deepEqual(rpc.backoff,[600,1200]);
  for(const key of ["swapPlan","spotOut","simulatedOut","minOut","swapAllowance","quoteRecovery"])assert.equal(state[key],null);
  rpc.header=null;
  rpc.block++;
  await ctx.discoverBestPool();
  assert.equal(state.spotOut,101n);
  assert.equal(state.quoteKind,null);
});

test("contract reverts, missing liquidity and unsafe prices have distinct outcomes and no automatic retry",async()=>{
  for(const [kind,error] of [["revert",Error("execution reverted")],["liquidity",Error("No positive direct or multi-hop quote")],
    ["unsafe",Object.assign(Error("Estimated gas exceeds this purchase"),{quoteKind:"unsafe"})]]){
    const {ctx,state,rpc}=displayQuote();
    ctx.quoteFinvestaBatchAtSnapshot=async()=>{throw error};
    await ctx.discoverBestPool();
    assert.equal(state.quoteKind,kind);
    assert.equal(state.swapPlan,null);
    assert.equal(rpc.backoff,undefined);
    assert.equal(rpc.heads.length,2);
  }
});
