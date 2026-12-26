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
        assert.deepEqual(variables,{first:100,hours:200});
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

// Use the real snapshot selection, route planner and final publication guard.
// Each mock operator observes the same moving chain, with an adjustable quote.
test("same-amount refresh reads a new quorum, late responses lose and mismatched blocks fail closed",async()=>{
  const controls = {finvestaOnlyRoutes:{checked:true},importTaxStatus:{dataset:{}}};
  const state = {from:{address:"A"}, to:{address:"B"}, quoteNonce:0,swapAllowanceNonce:0};
  let block=100, amount=1n, disagree=false;
  const heads=[];
  const operators=[1,2].map(id=>({id,provider:{
    send:async()=>369,
    async getBlock(tag){
      if(tag==="latest")heads.push([id,block]);
      const number=tag==="latest"?block:tag;
      const hash="0x"+(number+(disagree?id:0)).toString(16).padStart(64,"0");
      return {number,hash,timestamp:Math.floor(Date.now()/1000)};
    }
  }}));
  const ctx={
    state, clearTimeout, $:id=>controls[id]??={}, E:{getAddress:x=>x},same:(a,b)=>a===b,
    CHAIN:{id:369n},RPC_PRESETS:operators,RPC_MAX_BLOCK_AGE_SECONDS:180,criticalPresetProvider:p=>p,
    ADDR:{wpls:"A"}, DEFAULT_RECEIVE:"pNAS", DUAL_AGGREGATOR_ADDRESS:"test",HOP_AGGREGATOR_HASH:"hop",
    swapAmount:()=>amount,renderTransferCheck:noop,renderPoolState:noop,refreshSwapState:noop,
    dualAggregatorConfigured:()=>true,isInjectedProtocolToken:()=>false,requiresTransferCheck:()=>false,
    quoteReadSnapshot:s=>s, knownTaxBps:()=>0,pxEnabled:()=>false,readTransferChecks:async()=>null,
    verifyDualAggregatorManifest:async()=>({codeHash:"direct"}),readRouteMid:async()=>null,
    computeSpotReference:noop,checkSwapAllowance:noop,formatInteger:String,safeError:e=>e.message,
    quoteFinvestaBatchAtSnapshot:async(s,_a,_b,n)=>({
      quotes:[{success:true,pool:"pool",amountOut:n*BigInt(s.blockNumber)}]
    })
  };
  runInNewContext(section("var CRITICAL_RPC_QUORUM=","  function criticalOperatorId(")+
    section("  function validCriticalBlock(","  async function criticalRpcSnapshotAt(")+
    section("  function isPnasBuy(","  function isInjectedProtocolToken(")+
    section("  function byQuotedOutput(","  // Only the endpoints")+
    section("  async function planDualV3Swap(","  function renderQuoteIssue(")+
    section("  async function discoverBestPool(","  // Apply the same V3 fee"),ctx);
  await ctx.discoverBestPool();
  assert.equal(state.spotOut,100n,state.aggregatorError);
  block++;
  await ctx.discoverBestPool();
  assert.equal(state.spotOut,101n);
  assert.deepEqual(heads,[[1,100],[2,100],[1,101],[2,101]]);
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
  amount=2n;
  block++;
  await ctx.discoverBestPool();
  release.resolve();
  await old;
  assert.equal(state.spotOut,204n);
  assert.match(controls.quoteFreshness.textContent,/block 102/);
  disagree=true;
  await ctx.discoverBestPool();
  assert.equal(state.swapPlan,null);
  assert.equal(state.spotOut,null);
  assert.match(state.aggregatorError,/did not agree/);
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
