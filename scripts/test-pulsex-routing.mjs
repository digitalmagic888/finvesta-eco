// Offline tests of the functions and ABI shipped in the single-file exchange.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext,Script} from "node:vm";

const html=readFileSync(new URL("../public/exchange/index.html",import.meta.url),"utf8");
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
const app=scripts.find(s=>s.includes("function helperExecution("));
new Script(app);
function section(a,b){
  const start=app.indexOf(a),end=app.indexOf(b,start+a.length);
  assert(start>=0&&end>start,a);
  return app.slice(start,end);
}
const sandbox={TextEncoder,TextDecoder,Uint8Array};
sandbox.self=sandbox;
runInNewContext(scripts.find(s=>s.includes("exports.zeroPadValue=zeroPadValue")),sandbox);
const E=sandbox.ethers;
const same=(a,b)=>Boolean(a&&b&&a.toLowerCase()===b.toLowerCase());
const helper="0xa341497AAC84Ab8AFBf00fA7e132898eE7DE3F1E";
const dual="0xcB3dd3Fa0b24c53a7B87AbBcB6D79c57A2bA9137";
const fixture=()=>{
  const toggles={finvestaOnlyRoutes:{checked:false},pulseXRoutes:{checked:true}};
  const ctx={E,same,$:id=>toggles[id],state:{settings:{slippageBps:50},quoteNonce:10},swapNativeInput:()=>false,
    criticalSnapshotCode:async()=>{throw Error("unverified")},conservativeFeeData:async()=>({maxFeePerGas:1n})};
  runInNewContext(section("  var ADDR = Object.freeze(","  var INJECTED_DIRECT=")+
    section("  var DUAL_V3_FEES=","  function initialSwapPair(")+
    section("  function finvestaOnlyRoutes(","  function activeSwapVenueLabel(")+
    section("  async function quoteDualSplitGrid(","  async function bestDirectSplit(")+
    section("  function dualProtectedMinimum(","  async function simulateDualExecution(")+
    section("  function dualExecutionFingerprint(","  async function simulateInjectedDirectAtSnapshot(")+
    section("  function dualRouteName(","  function renderHopPlan(")+
    section("  function poolMid(","  function betaImpact(")+
    section("  function assertApprovalSpender(","  async function openTokenApproval("),ctx);
  ctx.dualVenue=v=>ctx.DUAL_V3_MANIFEST[v];
  return ctx;
};
const payer="0x0000000000000000000000000000000000000001";
function sample(c){
  const {eUSDC,WPLS,pDAI}=c.PX_ASSETS;
  const q=c.quotePulseX([{...c.PX_PAIRS[0],r0:323982358189n,r1:61113951766110138468364891276n}],eUSDC,WPLS,100000000n)[0];
  const r=c.quotePulseX([{...c.PX_PAIRS[5],r0:144554411267992730000000000n,r1:49597465980985700000000000000n}],WPLS,pDAI,q.amountOut)[0];
  return {tokenIn:eUSDC,tokenOut:pDAI,amountIn:q.amountIn,totalOut:r.amountOut,routes:[q,r],kind:"multihop",useHelper:true,
    aggregatorCodeHash:c.HOP_AGGREGATOR_HASH,venueMode:"dual"};
}
function protect(c,plan){
  return c.buildDualExecution(plan,payer,false,false,1700000000n,"protected",plan.totalOut,plan.routes.map(r=>r.amountOut));
}

test("PulseX registry is address-based and optional with a Finvesta-only override",async()=>{
  const c=fixture();
  assert.equal(c.ROUTE_HELPER,helper);
  assert.equal(c.PX_PAIRS.length,16);
  for(const p of c.PX_PAIRS){
    assert(BigInt(p.token0)<BigInt(p.token1));
    assert.equal(E.getAddress(p.pool),p.pool);
    assert([2,3].includes(p.venue));
  }
  assert.match(html,/id="pulseXRoutes" type="checkbox" checked/);
  const args=[{},c.PX_ASSETS.eUSDC,c.PX_ASSETS.pNAS,100n,c.HOP_AGGREGATOR_HASH,10];
  assert.equal(await c.comparePulseX({},payer,c.PX_ASSETS.pNAS,5n),null);
  c.$("finvestaOnlyRoutes").checked=true;
  assert.equal(await c.comparePulseX(...args),null);
  c.$("finvestaOnlyRoutes").checked=false;
  c.$("pulseXRoutes").checked=false;
  assert.equal(await c.comparePulseX(...args),null);
  c.$("pulseXRoutes").checked=true;
  await assert.rejects(c.comparePulseX(...args),/unverified/);
  await assert.rejects(c.verifyHelper({},E.ZeroHash),/executor/);
  c.criticalSnapshotCode=async()=>"0x1234";
  await assert.rejects(c.verifyHelper({},c.HOP_AGGREGATOR_HASH),/dependency changed/);
});

test("the 0.29% fee is included once in both directions and isolated from price impact",()=>{
  const c=fixture(),plan=sample(c),leg=plan.routes[0];
  assert.equal(leg.amountOut,18802867325090939564846505n);
  assert.equal(leg.fee,2900);
  assert.equal(c.signedImpact(c.routeMidOutput({kind:"single",amountIn:leg.amountIn},[leg.midRate]),leg.amountOut).text,"−0.03%");
  const p={...c.PX_PAIRS[0],r0:100000n,r1:400000n};
  assert.equal(c.quotePulseX([p],p.token1,p.token0,4000n)[0].amountOut,987n);
  assert.equal(c.quotePulseX([p],p.token1,p.token0,1n).length,0);
});
test("helper encoding uses the release selector, exact input, positive floors and fee sentinel",()=>{
  const c=fixture(),plan=sample(c),execution=protect(c,plan);
  assert.equal(c.swapExecutor(plan),helper);
  assert.equal(c.swapExecutor({}),dual);
  assert.equal(execution.data.slice(0,10),"0x81d64853");
  const d=c.HELPER_ABI.decodeFunctionData("swapExactIn",execution.data);
  assert.equal(d[2],plan.amountIn);
  assert.equal(d[3][0][0],plan.amountIn);
  assert.equal(d[4],plan.totalOut*995n/1000n);
  assert.equal(d[6],false);
  assert.equal(execution.value,0n);
  d[3][0][1].forEach((hop,i)=>{
    assert.equal(hop[0],BigInt(i+2));assert.equal(hop[2],0n);
    assert.equal(hop[3],plan.routes[i].amountOut*995n/1000n);
  });
  assert.notEqual(c.dualExecutionFingerprint(execution),c.dualExecutionFingerprint({...execution,plan:{...plan,useHelper:false}}));
});
test("a PulseX route cannot be submitted through V3, changed to an unknown pool or applied to an imported asset",()=>{
  const c=fixture(),plan=sample(c);
  assert.throws(()=>protect(c,{...plan,useHelper:false}),/Invalid route quote/);
  assert.throws(()=>protect(c,{...plan,venueMode:"finvesta"}),/outside Finvesta/);
  assert.throws(()=>protect(c,{...plan,aggregatorCodeHash:E.ZeroHash}),/Unverified/);
  assert.throws(()=>protect(c,{...plan,tokenOut:payer}),/Invalid multi-hop token|Unsupported/);
  assert.throws(()=>c.assertApprovalSpender(helper,{address:payer},10n),/outside/);
  plan.routes[0].pool=payer;
  assert.throws(()=>protect(c,plan),/Unrecognized PulseX pool/);
});
test("the route comparator keeps V3 for small gains and missing gas data",()=>{
  const c=fixture(),candidate={routes:[{tokenOut:c.ADDR.wpls}],totalOut:1000000n};
  const base={routes:[{}],totalOut:900000n};
  assert.equal(c.helperBeatsV3(candidate,base,[],1n),false);
  assert.equal(c.helperBeatsV3(candidate,base,[],null),false);
  assert.equal(c.helperBeatsV3({...candidate,totalOut:2000000n},base,[],1n),true);
  assert.equal(c.helperBeatsV3(candidate,null,[],null),true);
});

test("a V3 split uses each venue and fee at most once per quoter call",async()=>{
  const c=fixture(),pools=[{venue:0,fee:2500,pool:"A"},{venue:1,fee:2500,pool:"B"}];
  let calls=0;
  c.normalizeDualQuote=q=>q;
  c.criticalSnapshotAggregatorCall=async(s,label,method,[a,b,requests])=>{
    calls++;
    assert.equal(method,"quoteDirectRequests");
    assert.equal(requests.length,2);
    assert.equal(new Set(requests.map(r=>r[0]+"/"+r[1])).size,2);
    return [pools.map((p,i)=>({...p,success:true,amountOut:requests[i][2]})),1000n];
  };
  const rows=await c.quoteDualSplitGrid({},"from","to",1000n,[10,50,90],pools,10);
  assert.equal(calls,3);
  assert.deepEqual(Array.from(rows,r=>r.routes[0].amountIn),[100n,500n,900n]);
});

test("search composes PulseX with either V3 venue or both, in execution order",async()=>{
  const c=fixture(),{eUSDC,WPLS,PCOCK,pNAS}=c.PX_ASSETS;
  c.verifyHelper=async()=>{};
  c.readPulseX=async()=>({pairs:[{...c.PX_PAIRS[0],r0:1000000n,r1:2000000n},{...c.PX_PAIRS[7],r0:2000000n,r1:900000n}]});
  const lookup=async(s,a,b,n)=>{
    let venue=same(a,WPLS)&&same(b,PCOCK)?1:same(a,PCOCK)&&same(b,pNAS)?0:null;
    return {best:venue==null?null:{venue,fee:venue===1?2500:10000,pool:c.expectedV3Pool(venue,a,b,venue===1?2500:10000),amountOut:2n*n}};
  };
  for(const [a,b,venueIds] of [[eUSDC,PCOCK,[2,1]],[WPLS,pNAS,[1,0]],[eUSDC,pNAS,[2,1,0]]]){
    const choices=await c.comparePulseX({},a,b,10000n,c.HOP_AGGREGATOR_HASH,10,lookup);
    if(a===WPLS)assert.equal(choices.paths.length,0);
    else{
      const plan={...choices.paths[0],tokenIn:a,tokenOut:b,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
      const data=c.HELPER_ABI.decodeFunctionData("swapExactIn",protect(c,plan).data);
      assert.deepEqual(Array.from(data[3][0][1],h=>Number(h[0])),venueIds);
      assert.deepEqual(Array.from(data[3][0][1],h=>Number(h[2])),venueIds.map(v=>v===2?0:v===1?2500:10000));
    }
  }
  const noLiberty=(s,a,b,n)=>same(a,WPLS)&&same(b,PCOCK)?{best:null}:lookup(s,a,b,n);
  const alt=await c.comparePulseX({},WPLS,pNAS,10000n,c.HOP_AGGREGATOR_HASH,10,noLiberty);
  assert.deepEqual(Array.from(alt.paths[0].routes,r=>r.venue),[3,0]);
});

test("FINVESTA is buy-only on the helper, with a separate editable net-receipt minimum",()=>{
  const c=fixture(),fin="0x1C81b4358246d3088Ab4361aB755F3D8D4dd62d2";
  assert.equal(c.PX_ASSETS.FINVESTA,fin);
  assert.equal(c.pxInput(fin),false);
  assert.equal(c.pxAsset(fin),true);
  assert.equal(c.estimatedReceipt(fin,100000000n),95000000n);
  assert.equal(c.dualProtectedMinimum(95000000n,fin),85500000n);
  assert.equal(c.dualProtectedMinimum(100000000n,c.PX_ASSETS.pNAS),99500000n);
  c.state.settings.finvestaBuyBps=175;
  assert.equal(c.dualProtectedMinimum(100000000n,fin),98250000n);
  assert.equal(c.dualProtectedMinimum(100000000n),99500000n);
  const rows=c.PX_PAIRS.filter(p=>c.pxPairMatches(p,c.ADDR.wpls,fin));
  assert.deepEqual(Array.from(rows,r=>r.venue),[2,3]);
  assert.match(html,/PulseX \+ V3 Aggregator \(LS\/Finvesta\)/);
});


test("buy notice follows the selected output and distinguishes pool, tax and wallet minimum",()=>{
  const c=fixture(),nodes=new Map();
  const $=id=>{
    assert.equal(html.split('id="'+id+'"').length,2,id);
    if(!nodes.has(id))nodes.set(id,{toggleAttribute(){},setAttribute(){}});
    return nodes.get(id);
  };
  const noop=()=>{};
  Object.assign(c,{$,renderInjectedQuote:noop,renderSwapUsd:noop,requestDisplayUsd:noop,renderSwapImpact:noop,
    swapAmount:()=>1000n,swapNativeInput:()=>true,swapNativeOutput:()=>false,swapBalance:noop,swapSymbol:t=>t.symbol,
    isInjectedProtocolToken:()=>false,dualAggregatorConfigured:()=>true,syncMobileSwapDock:noop,quoteTokenUnits:E.formatUnits,trimUnits:E.formatUnits});
  runInNewContext(section("  function refreshSwapState(","  async function approveSwap("),c);
  c.state.from={address:c.ADDR.wpls,symbol:"PLS"};
  c.state.to={address:c.PX_ASSETS.FINVESTA,decimals:8,symbol:"FINVESTA"};
  c.refreshSwapState();
  assert.equal($("finBuyProtection").hidden,false);
  assert.match($("finBuySettings").textContent,/10%/);
  assert.match($("finBuyTerms").textContent,/5% transfer tax.*14.5%/);
  c.state.swapPlan={tokenOut:c.state.to.address,amountIn:1000n,totalOut:100000000n,kind:"single"};
  c.state.simulatedOut=95000000n;
  c.state.minOut=85500000n;
  c.refreshSwapState();
  assert.match($("finBuyTerms").textContent,/Pool output 1.0 FINVESTA.*wallet simulation/);
  assert.equal($("detailMinimum").textContent,"0.855 FINVESTA");
  c.state.to={address:c.PX_ASSETS.pNAS,decimals:18,symbol:"pNAS"};
  c.state.swapPlan=null;c.state.simulatedOut=null;c.state.minOut=null;
  c.refreshSwapState();
  assert.equal($("finBuyProtection").hidden,true);
  assert.equal($("detailSlippage").textContent,"0.50%");
});

test("route advantage uses a comparable direct quote, including a competing executor and direct splits",()=>{
  const c=fixture(), amountIn=1000000000n;
  const direct={kind:"single",totalOut:29015000000n,amountIn};
  const plan={kind:"multihop",totalOut:54963617900n,amountIn,bestDirect:direct};
  const gain=c.routeComparison(plan);
  assert.equal(gain.percent,"89.43");
  assert.equal(gain.label,"best direct quote");
  assert.equal(gain.baseline,direct.totalOut);
  assert.equal(gain.share,52.78);
  const alternatives=[{...direct,totalOut:41000000000n,useHelper:true},{...direct,kind:"split",totalOut:42000000000n},
    {...direct,kind:"multihop",totalOut:49000000000n},{...direct,amountIn:9000000000n,totalOut:99000000000n}];
  assert.equal(c.routeComparison({...plan,alternatives}).baseline,42000000000n);
  assert.equal(c.routeComparison({...plan,kind:"split",bestSingle:direct,alternatives}).baseline,41000000000n);
  assert.equal(c.routeComparison({...plan,kind:"single",useHelper:true,v3Output:direct.totalOut}).label,"best V3 quote");
  for(const flag of ["partial","reselected","retainedV3","previewFailed","helperUnavailable"]){
    assert.equal(c.routeComparison({...plan,[flag]:true}),null,flag);
  }
  for(const totalOut of [0n,plan.totalOut,plan.totalOut+1n,plan.totalOut-1n]){
    assert.equal(c.routeComparison({...plan,bestDirect:{...direct,totalOut}}),null);
  }
  assert.equal(c.routeComparison({...plan,kind:"single"}),null);
  assert.equal(c.routeComparison({...plan,kind:"injected-direct"}),null);
});

test("route card keeps the gross quote separate from wallet credit and clears stale paths",()=>{
  const c=fixture(),nodes=new Map();
  const $=id=>{
    if(!nodes.has(id)){
      assert.equal(html.split('id="'+id+'"').length,2,id);
      nodes.set(id,{dataset:{},parentNode:{style:{setProperty(){}}}});
    }
    return nodes.get(id);
  };
  const {WPLS,eUSDC,FINVESTA}=c.PX_ASSETS;
  Object.assign(c,{$,CHAIN:{explorer:"https://scan.pulsechain.com"},swapNativeOutput:()=>false,
    isWpls:t=>same(t.address,WPLS),swapAssetLabel:t=>t.symbol,swapSymbol:t=>t.symbol,
    tokenMarkHtml:()=>"",esc:String,formatInteger:String,trimUnits:E.formatUnits,quoteTokenUnits:E.formatUnits,
    feeLabel:f=>f/10000+"%",shortAddress:s=>s.slice(0,6)});
  c.state.from={address:eUSDC,symbol:"eUSDC",decimals:6};
  c.state.to={address:FINVESTA,symbol:"FINVESTA",decimals:8};
  const plan={kind:"multihop",tokenIn:eUSDC,tokenOut:FINVESTA,amountIn:1000000000n,totalOut:54963617900n,
    bestDirect:{kind:"single",totalOut:29015000000n},useHelper:true,snapshot:{blockNumber:1},
    routes:[{tokenOut:WPLS,venue:2,fee:2900},{tokenOut:FINVESTA,venue:3,fee:2900}]};
  const show=(p=plan)=>c.renderSwapHighlight(p,plan.amountIn);
  show();
  assert.equal($("rfGain").textContent,"+89.43%");
  assert.equal($("rfBasis").textContent,"Before gas and token tax");
  assert.match($("rfTrack").innerHTML,/eUSDC.*WPLS.*FINVESTA/);
  assert.equal($("rfContract").href,c.CHAIN.explorer+"/address/"+helper);
  assert.match($("rfPermission").textContent,/Exact approval/);
  assert.equal($("rfChosen").textContent,"549.636179 FINVESTA");
  assert.equal($("rfExtra").textContent,"Difference · +259.486179 FINVESTA");
  $("rfCompare").open=true;
  show();
  assert.equal($("rfCompare").open,true);
  c.state.swapPreviewRequest=c.state.quoteNonce;
  show();
  assert.equal($("rfCompare").hidden,true);
  assert.equal($("rfCompare").open,false);
  c.state.swapPreviewRequest=null;
  c.state.simulatedOut=52215437000n;
  show();
  assert.equal($("rfCompare").hidden,true);
  c.state.simulatedOut=null;
  show({...plan,partial:true});
  assert.equal($("rfCompare").hidden,true);
  assert.match($("rfCaveat").textContent,/could not be quoted/);
  c.swapNativeInput=()=>true;
  c.state.from={address:WPLS,symbol:"PLS",decimals:18};
  show();
  assert.equal($("swapHighlight").hidden,true);
  const single={...plan,kind:"single",tokenIn:WPLS,useHelper:false,routes:[{venue:0,fee:10000}]};
  show(single);
  assert.equal($("rfContract").href,c.CHAIN.explorer+"/address/"+dual);
  assert.match($("rfPermission").textContent,/No approval/);
  assert.equal($("rfKind").textContent,"Direct route");
  c.renderSwapHighlight(single,plan.amountIn+1n);
  assert.equal($("swapHighlight").hidden,true);
  c.renderSwapHighlight(null,0n);
  assert.equal($("swapNotice").hidden,false);
});
