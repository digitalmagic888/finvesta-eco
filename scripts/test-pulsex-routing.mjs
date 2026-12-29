// Offline tests of the functions and ABI shipped in the exchange.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext,Script} from "node:vm";

const html=readFileSync(new URL("../public/exchange/index.html",import.meta.url),"utf8");
const app=readFileSync(new URL("../public/exchange/app.js",import.meta.url),"utf8");
new Script(app);
function section(a,b){
  const start=app.indexOf(a),end=app.indexOf(b,start+a.length);
  assert(start>=0&&end>start,a);
  return app.slice(start,end);
}
const sandbox={TextEncoder,TextDecoder,Uint8Array};
sandbox.self=sandbox;
const ethersSrc=html.match(/<script [^>]*src="(\/exchange\/vendor\/ethers-[^"]+\.js)"/)[1];
runInNewContext(readFileSync(new URL("../public"+ethersSrc,import.meta.url),"utf8"),sandbox);
const E=sandbox.ethers;
const same=(a,b)=>Boolean(a&&b&&a.toLowerCase()===b.toLowerCase());
const helper="0xa341497AAC84Ab8AFBf00fA7e132898eE7DE3F1E";
const dual="0xcB3dd3Fa0b24c53a7B87AbBcB6D79c57A2bA9137";
const multicall="0xcA11bde05977b3631167028862bE2a173976CA11";
const imported="0x1111111111111111111111111111111111111111";
function loadToken(c,address,decimals=18,symbol="TEST"){
  c.state.tokens.set(address.toLowerCase(),{address:E.getAddress(address),decimals,symbol,name:"Test token"});
}
function pair(c,venue,a,b){
  const [token0,token1]=BigInt(a)<BigInt(b)?[a,b]:[b,a];
  return {venue,token0,token1,pool:c.expectedPulseXPool(venue,a,b)};
}
const fixture=()=>{
  const toggles={finvestaOnlyRoutes:{checked:false},pulseXRoutes:{checked:true}};
  const ctx={E,same,$:id=>toggles[id],state:{settings:{slippageBps:50},quoteNonce:10},swapNativeInput:()=>false,
    criticalSnapshotCode:async()=>{throw Error("unverified")},conservativeFeeData:async()=>({maxFeePerGas:1n})};
  runInNewContext(section("  var ADDR = Object.freeze(","  var TOKEN_LOGO_OVERRIDES=")+
    section("  var BETA_CONFIG = Object.freeze(","});")+"});\n"+
    section("  function isPnasBuy(","  function activeSwapVenueLabel(")+
    section("  async function quoteDualSplitGrid(","  async function bestDirectSplit(")+
    section("  function dualProtectedMinimum(","  async function simulateDualExecution(")+
    section("  function dualExecutionFingerprint(","  async function simulateInjectedDirectAtSnapshot(")+
    section("  function dualRouteName(","  function renderHopPlan(")+
    section("  function poolMid(","  function betaImpact(")+
    section("  function assertApprovalSpender(","  async function openTokenApproval("),ctx);
  ctx.quoteReadSnapshot=s=>s;
  ctx.verifyDualAggregatorManifest=ctx.quoteDualBatchAtSnapshot=ctx.quoteFinvestaBatchAtSnapshot=async()=>{throw Error("V3 unavailable")};
  ctx.renderQuoteIssue=()=>{};
  ctx.renderTransferCheck=()=>{};
  ctx.dualVenue=v=>ctx.DUAL_V3_MANIFEST[v];
  ctx.state.tokens=new Map();
  for(const address of ctx.DEFAULT_TOKEN_ADDRESSES){
    const pick=ctx.SWAP_PICKS.find(p=>same(address,p.address));
    const decimals=pick?.label==="eUSDC"?6:pick?.label==="FINVESTA"||/^0x(2260|2b59)/i.test(address)?8:18;
    loadToken(ctx,address,decimals,ctx.hopToken(address)?.symbol??pick?.label??ctx.printerLabel(address));
  }
  return ctx;
};
function unpricedFixture(){
  // Isolate shared reads and cancellation in tests without price history.
  const c=fixture();
  c.selectPnasRoutes=async choices=>choices.map(row=>({...row,mid:{num:row.totalOut,den:1n},safety:{}}));
  return c;
}
const payer="0x0000000000000000000000000000000000000001";
function sample(c){
  const {eUSDC,WPLS,pDAI}=c.PX_ASSETS;
  const q=c.quotePulseX([{...pair(c,2,eUSDC,WPLS),r0:323982358189n,r1:61113951766110138468364891276n}],eUSDC,WPLS,100000000n)[0];
  const r=c.quotePulseX([{...pair(c,3,WPLS,pDAI),r0:144554411267992730000000000n,r1:49597465980985700000000000000n}],WPLS,pDAI,q.amountOut)[0];
  return {tokenIn:eUSDC,tokenOut:pDAI,amountIn:q.amountIn,totalOut:r.amountOut,routes:[q,r],kind:"multihop",useHelper:true,
    aggregatorCodeHash:c.HOP_AGGREGATOR_HASH,venueMode:"dual"};
}
function protect(c,plan){
  return c.buildDualExecution(plan,payer,false,false,1700000000n,"protected",plan.totalOut,plan.routes.map(r=>r.amountOut));
}

test("PulseX registry is address-based and optional with a Finvesta-only override",async()=>{
  const c=fixture();
  assert.equal(c.ROUTE_HELPER,helper);
  const {WPLS,WGPP,GAS,PLSPUP}=c.PX_ASSETS;
  for(const [venue,token,pool] of [
    [2,WGPP,"0x28A9563F8B48Ef9bC7F1746991bDFa61d5BbA5B7"],
    [3,WGPP,"0xcC9504195f1225A220a5310aaa97A9c11d777cdA"],
    [3,GAS,"0x8220342E1a61Abd28D65f6B1d9EB653d8DfD1c85"],
    [3,PLSPUP,"0x6E649BE4ABdA660519baB8AB760001EC1663BD16"]
  ]){
    assert.equal(c.expectedPulseXPool(venue,WPLS,token),pool);
    assert.equal(c.expectedPulseXPool(venue,token,WPLS),pool);
  }
  assert.match(html,/id="pulseXRoutes" type="checkbox" checked/);
  const args=[{},c.PX_ASSETS.eUSDC,c.PX_ASSETS.pDAI,100n,c.HOP_AGGREGATOR_HASH,10];
  assert.equal(await c.comparePulseX({},payer,c.PX_ASSETS.pNAS,5n),null);
  c.$("finvestaOnlyRoutes").checked=true;
  assert.equal(await c.comparePulseX(...args),null);
  c.$("finvestaOnlyRoutes").checked=false;
  c.$("pulseXRoutes").checked=false;
  assert.equal(await c.comparePulseX(...args),null);
  c.$("pulseXRoutes").checked=true;
  c.readPulseX=async()=>({pairs:[],partial:false});
  await assert.rejects(c.comparePulseX(...args),/unverified/);
  await assert.rejects(c.verifyHelper({},E.ZeroHash),/executor/);
  const checked=[];
  c.criticalSnapshotCode=async(s,label,address)=>{checked.push(address);return "0x1234"};
  await assert.rejects(c.verifyHelper({},c.HOP_AGGREGATOR_HASH),/dependency changed/);
  assert(checked.includes(multicall));
});

function fillFixture(){
  const c=fixture(),{pDAI,pNAS}=c.PX_ASSETS;
  const input={value:""},toasts=[],waits=[],calls=[],quotes=[];
  const fields={amountIn:input,amountInHint:{},toastStack:{children:toasts},"view-swap":{classList:{contains:()=>true}}};
  const head=28425680,balance=E.parseEther("180.125"),timestamp=E.toQuantity(Math.floor(Date.now()/1000));
  const rpc={head:()=>head+waits.length,fee:id=>({maxFeePerGas:BigInt(id+5)}),
    balance:(_id,method)=>method==="eth_getBalance"?E.toQuantity(balance):E.toBeHex(balance,32)};
  const entries=[0,1].map(id=>({id,provider:{
    async getFeeData(){return rpc.fee(id)},
    async send(method,[target,pin]){
      if(method==="eth_chainId")return "0x171";
      if(method==="eth_getBlockByNumber"){
        const number=target==="latest"?rpc.head(id):Number(target);
        return {number:E.toQuantity(number),hash:E.toBeHex(number,32),timestamp};
      }
      assert(pin.requireCanonical);
      calls.push([id,method,target,pin.blockHash]);
      return rpc.balance(id,method);
    }
  }}));
  Object.assign(c.state,{from:c.state.tokens.get(pDAI.toLowerCase()),to:c.state.tokens.get(pNAS.toLowerCase()),
    swapFillNonce:0,account:payer,walletChain:369n,swapNativePls:true,balanceBlock:head});
  Object.assign(c,{CHAIN:{id:369n},RPC_PRESETS:entries,RPC_MAX_BLOCK_AGE_SECONDS:180,NATIVE_MAX_GAS_UNITS:1500000n,
    $:id=>fields[id],betaWriteEnabled:()=>false,waitMs:async ms=>waits.push(ms),renderTokenSides(){},
    toast:(textContent,type)=>toasts.push({textContent,type}),safeError:e=>e.message,trimUnits:String,
    updateShareUrlAndQuote:()=>quotes.push(input.value),readProvider:{getFeeData:async()=>{throw Error("Failed to fetch")}}});
  runInNewContext(section("var CRITICAL_RPC_QUORUM=","  async function criticalNextNonce(")+
    section("  function nativeGasReserve(","  function swapAssetLabel(")+
    section("  function requireRecentSwapBlock(","  async function runSwapQuote(")+
    section("  function swapFillError(","  function bindUi("),c);
  c.criticalPresetProvider=entry=>entry;
  return {c,input,quotes,toasts,calls,rpc,waits,balance,head,fill:c.fillSwapFraction};
}

test("pDAI MAX coalesces repeated taps and reads the exact wallet balance through the surviving swap RPC",async()=>{
  const {c,quotes,toasts,calls,rpc,waits,balance,head,fill}=fillFixture();
  rpc.head=id=>{if(id)throw TypeError("Failed to fetch");return head};
  await Promise.all([fill(1),fill(1)]);
  assert.deepEqual(quotes,[E.formatEther(balance)]);
  assert.equal(c.state.from.balance,balance);
  assert.equal(calls.length,1);
  const [id,method,tx,hash]=calls[0];
  assert.equal(id,0);assert.equal(method,"eth_call");
  assert.equal(tx.to,c.PX_ASSETS.pDAI);
  assert.equal(c.TRANSFER_ABI.decodeFunctionData("balanceOf",tx.data)[0],payer);
  assert.equal(hash,E.toBeHex(head,32));
  assert.deepEqual(toasts,[]);assert.deepEqual(waits,[]);
});

test("a burst of percentages shares bounded retries and only quotes the last input on a new hash",async()=>{
  const {c,quotes,toasts,calls,rpc,waits,balance,head,fill}=fillFixture();
  rpc.balance=()=>{
    if(waits.length===0)throw TypeError("Failed to fetch");
    if(waits.length===1)throw {status:429};
    return E.toBeHex(balance,32);
  };
  await Promise.all([fill(1),fill(4),fill(2),fill(4,3)]);
  assert.deepEqual(waits,[400,800]);
  assert.deepEqual([...new Set(calls.map(row=>row[3]))],[head,head+1,head+2].map(h=>E.toBeHex(h,32)));
  assert.deepEqual(quotes,[E.formatEther(balance*3n/4n)]);
  assert.equal(c.state.balanceBlock,head+2);
  assert.deepEqual(toasts,[]);
});

test("MAX suppresses duplicate failures and never uses cached, malformed or conflicting balances",async()=>{
  for(const kind of ["offline","disagreement","malformed","revert","behind"]){
    const {c,input,quotes,toasts,rpc,waits,head,fill}=fillFixture();
    input.value="12";c.state.from.balance=777n;
    rpc.head=()=>kind==="behind"?head-1:head;
    rpc.balance=id=>{
      if(kind==="offline")throw TypeError("Failed to fetch");
      if(kind==="revert")throw Error("execution reverted");
      if(kind==="malformed")return "0x01";
      return E.toBeHex(kind==="disagreement"?id:1,32);
    };
    await Promise.all([fill(1),fill(1)]);
    assert.deepEqual(waits,["offline","behind"].includes(kind)?[400,800]:[]);
    await fill(1);
    assert.equal(input.value,"12");assert.equal(c.state.from.balance,777n);
    assert.deepEqual(quotes,[]);
    assert.equal(toasts.length,1);
    assert.equal(toasts[0].type,"error");
    assert.doesNotMatch(toasts[0].textContent,/Failed to fetch/);
  }
});

test("superseded MAX reads and errors cannot overwrite later edits or a new wallet or pair",async()=>{
  for(const change of ["account","from","to","settlement","amount","rpc","chain"]){
    const {c,input,quotes,toasts,rpc,waits,fill}=fillFixture();
    const gate=Promise.withResolvers(),started=Promise.withResolvers();
    rpc.balance=()=>{started.resolve();return gate.promise};
    const pending=fill(1);
    await started.promise;
    if(change==="amount")input.value="9";
    else if(change==="settlement")c.state.swapNativePls=false;
    else if(change==="rpc")c.state.rpcGeneration=99;
    else if(change==="chain")c.state.walletChain=1n;
    else c.state[change]=null;
    if(change==="account")gate.reject(TypeError("Failed to fetch"));
    else gate.resolve(E.toBeHex(100n,32));
    await pending;
    assert.equal(input.value,change==="amount"?"9":"");
    assert.deepEqual(quotes,[]);assert.deepEqual(toasts,[]);assert.deepEqual(waits,[]);
  }
});

test("native MAX keeps the largest available gas reserve and wrapped WPLS uses the token balance",async()=>{
  const {c,quotes,calls,rpc,fill,balance,toasts,waits}=fillFixture();
  c.state.from=c.state.tokens.get(c.ADDR.wpls.toLowerCase());
  const fee=rpc.fee;
  rpc.fee=id=>{if(!waits.length)throw TypeError("Failed to fetch");return fee(id)};
  await fill(1);
  assert.deepEqual(waits,[400]);
  const reserve=1500000n*6n*120n/100n;
  assert.equal(quotes[0],E.formatEther(balance-reserve),toasts.at(-1)?.textContent);
  assert(calls.every(([,method,target])=>method==="eth_getBalance"&&target===payer));
  assert.equal(c.state.nativeBalance,balance);
  rpc.balance=()=>E.toQuantity(reserve);
  await fill(1);
  assert.match(toasts.at(-1).textContent,/gas reserve/);
  assert.equal(quotes.length,1);
  rpc.balance=()=>E.toBeHex(balance,32);
  rpc.fee=()=>null;
  await fill(1);
  assert.equal(quotes.length,1,"missing fee data");
  c.state.swapNativePls=false;
  await fill(2);
  assert.equal(calls.at(-1)[1],"eth_call");
  assert.equal(quotes[1],E.formatEther(balance/2n));
});

test("pNAS locks the pair's route controls and restores both user preferences on other pairs",()=>{
  const c=fixture(),{WPLS,PCOCK,pNAS,eUSDC,pDAI}=c.PX_ASSETS;
  const eDAI="0xefD766cCb38EaF1dfd701853BFCe31359239F305";
  loadToken(c,eDAI);
  loadToken(c,imported,6,"PCOCK");
  const fin=c.$("finvestaOnlyRoutes"),px=c.$("pulseXRoutes"),finLabel={},pxLabel={},notice={};
  fin.closest=selector=>{assert.equal(selector,"label");return finLabel};
  const original=c.$;
  c.$=id=>id==="pulseXChoice"?pxLabel:id==="pnasRouteMode"?notice:original(id);
  runInNewContext(section("  function activeSwapVenueLabel(","  function isInjectedProtocolToken(")+
    section("  function swapRouteHint(","  function renderPoolState("),c);
  function select(input,output,native=false){
    Object.assign(c.state,{from:c.state.tokens.get(input.toLowerCase()),to:c.state.tokens.get(output.toLowerCase()),swapNativePls:native});
    c.syncPnasRouteMode();
  }
  for(const finPreference of [true,false])for(const pxPreference of [true,false]){
    fin.checked=finPreference;px.checked=pxPreference;
    select(WPLS,pDAI);
    for(const [input,native] of [[WPLS,true],[WPLS,false],[eUSDC],[eDAI],[imported]]){
      select(input,pNAS,native);
      assert(!fin.checked&&fin.disabled&&finLabel.hidden);
      assert(px.checked&&px.disabled&&pxLabel.hidden);
      assert(!notice.hidden&&notice.textContent.includes("PCOCK/pNAS"));
      assert.equal(c.swapRouteHint(),"PulseX V1/V2 + Finvesta V3");
      assert.equal(c.activeSwapVenueLabel(),c.swapRouteHint());
      // An old change event must not re-enable prohibited venue selection.
      fin.checked=true;px.checked=false;
      assert(c.pxEnabled()&&!c.finvestaOnlyRoutes());
      select(PCOCK,pNAS);
      assert(fin.checked&&!px.checked&&fin.disabled&&px.disabled);
      assert(!c.pxEnabled()&&c.finvestaOnlyRoutes());
      assert.match(c.swapRouteHint(),/^Finvesta V3 .*PCOCK\/pNAS 1%/);
    }
    select(pNAS,WPLS);
    assert.equal(fin.checked,finPreference);
    assert.equal(px.checked,pxPreference);
    assert(!fin.disabled&&!pxLabel.hidden&&!finLabel.hidden&&notice.hidden);
    assert.equal(px.disabled,finPreference);
    assert.equal(c.pxEnabled(),pxPreference&&!finPreference);
  }
});

test("loaded contracts are identified by address and decimals, never by their display symbol",()=>{
  const c=fixture(),{FINVESTA,PLSPUP,WGPP,GAS}=c.PX_ASSETS;
  for(const address of c.DEFAULT_TOKEN_ADDRESSES){
    const allowed=!same(address,c.INJECTED_DIRECT.token);
    assert.equal(c.pxAsset(address),allowed,address);
    assert.equal(c.pxInput(address),allowed&&![FINVESTA,PLSPUP,WGPP].includes(address),address);
  }
  assert(c.pxInput(GAS));
  for(const excluded of [c.BETA_CONFIG.token,c.INJECTED_DIRECT.token,E.ZeroAddress,helper,dual]){
    loadToken(c,excluded,18,"WPLS");
    assert.equal(c.pxAsset(excluded),false);
  }
  assert.equal(c.pxAsset(imported),false);
  for(const decimals of [-1,1.5,256,"18"]){
    loadToken(c,imported,decimals);
    assert.equal(c.pxAsset(imported),false);
  }
  loadToken(c,imported,6,"FINVESTA");
  assert(c.pxInput(imported));
  assert.equal(c.estimatedReceipt(imported,10000n),10000n);
  c.state.tokens.get(imported).address=GAS;
  assert.equal(c.pxAsset(imported),false);
});

// Decode the actual batch and respond as two factories and their pairs at one block.
// Unregistered CREATE2 addresses return successful empty data, as on chain.
const abi=new E.Interface([
  "function aggregate3((address,bool,bytes)[]) payable returns ((bool,bytes)[])",
  "function getPair(address,address) view returns (address)",
  "function getReserves() view returns (uint112,uint112,uint32)"
]);
const factories=["0x1715a3E4A142d8b698131108995174F37aEBA10D","0x29eA7545DEf87022BAdc76323F373EA1e707C523"];
function mockBook(c,rows){
  const snapshot={blockNumber:28294363},batches=[];
  c.criticalSnapshotEthCall=async(s,label,to,data)=>{
    assert.equal(s,snapshot);
    if(same(to,c.PX_ASSETS.pNAS)){
      assert.equal(label,"Live pNAS transfer limit");
      assert.equal(data,"0x8c0b5e22");
      return E.toBeHex(10n**18n,32);
    }
    assert.equal(to,multicall);
    const [calls]=abi.decodeFunctionData("aggregate3",data),out=[],seen=new Set();
    batches.push(seen);
    for(let i=0;i<calls.length;i+=2){
      const [factory,allowFailure,query]=calls[i],[pool,allowEmpty,reserves]=calls[i+1];
      const [a,b]=abi.decodeFunctionData("getPair",query),venue=2+factories.indexOf(factory);
      assert(venue>=2&&allowFailure&&allowEmpty);
      assert(BigInt(a)<BigInt(b));
      assert.equal(pool,c.expectedPulseXPool(venue,a,b));
      assert.equal(reserves,abi.encodeFunctionData("getReserves"));
      assert(!seen.has(pool));
      seen.add(pool);
      const row=rows.find(p=>p.pool===pool);
      out.push(row?.factoryFailed?[false,"0x"]:[true,abi.encodeFunctionResult("getPair",[row?.registered??row?.pool??E.ZeroAddress])]);
      out.push(row?.reservesFailed?[false,"0x"]:[true,row?abi.encodeFunctionResult("getReserves",[row.r0??1000000n,row.r1??2000000n,0]):"0x"]);
    }
    return abi.encodeFunctionResult("aggregate3",[out]);
  };
  return {snapshot,batches};
}

test("one bounded batch covers imported, default and bridge pools with distinct missing and partial results",async()=>{
  const c=fixture(),{GAS,WPLS,PCOCK}=c.PX_ASSETS;
  loadToken(c,imported,6);
  const rows=[pair(c,2,imported,GAS),pair(c,3,imported,WPLS),pair(c,2,PCOCK,WPLS),{...pair(c,3,GAS,WPLS),r0:0n}];
  const {snapshot,batches}=mockBook(c,rows);
  const read=()=>c.readPulseX(snapshot,imported,GAS);
  const book=await read();
  assert.equal(batches.length,1);
  assert.equal(batches[0].size,30); // six assets, fifteen distinct pairs, two versions
  assert.equal(book.partial,false);
  assert.deepEqual(Array.from(book.pairs,p=>p.pool).sort(),rows.slice(0,3).map(p=>p.pool).sort());
  rows[0].factoryFailed=true;
  rows[1].reservesFailed=true;
  const partial=await read();
  assert.equal(partial.partial,true);
  assert.deepEqual(Array.from(partial.pairs,p=>p.pool),[rows[2].pool]);
  rows[2].registered=payer;
  await assert.rejects(read(),/unexpected pool/);
  c.criticalSnapshotEthCall=async()=>abi.encodeFunctionResult("aggregate3",[[]]);
  await assert.rejects(read(),/Incomplete PulseX/);
});

test("imports and Gas Money quote both ways, while restricted helper sells are indicative only",async()=>{
  const c=fixture(),{GAS,FINVESTA,WGPP,PLSPUP,WPLS}=c.PX_ASSETS;
  loadToken(c,imported,6);
  c.verifyHelper=async()=>{};
  const rows=[pair(c,3,imported,GAS),...[WGPP,PLSPUP,FINVESTA].map(token=>pair(c,2,token,WPLS))];
  const {snapshot}=mockBook(c,rows);
  async function direct(a,b,referenceOnly){
    const choices=await c.comparePulseX(snapshot,a,b,10000n,c.HOP_AGGREGATOR_HASH,10,async()=>({best:null}));
    assert.equal(choices.referenceOnly,referenceOnly);
    assert.equal(choices.partial,false);
    const match=choices.paths.find(p=>p.kind==="single");
    assert(match?.totalOut>0n);
    const plan={...match,tokenIn:a,tokenOut:b,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
    const approve=()=>c.assertApprovalSpender(helper,{address:a},plan.amountIn);
    if(referenceOnly){
      assert.throws(approve,/outside/);
      assert.throws(()=>protect(c,plan),/Unsupported helper path/);
    }else{
      assert.doesNotThrow(approve);
      const execution=protect(c,plan);
      assert.equal(c.swapExecutor(plan),helper);
      assert.deepEqual(Array.from(execution.args).slice(0,3),[a,b,10000n]);
    }
    return plan;
  }
  const plan=await direct(imported,GAS,false);
  await direct(GAS,imported,false);
  for(const token of [WGPP,PLSPUP,FINVESTA]){
    await direct(WPLS,token,false);
    await direct(token,WPLS,true);
  }
  assert.throws(()=>protect(c,{...plan,tokenOut:WPLS}),/Unexpected direct helper endpoints/);
  c.state.tokens.delete(imported);
  assert.throws(()=>protect(c,plan),/Unsupported helper path/);
});

test("planner compares a new import without V3 liquidity and prevents stale or restricted execution",async()=>{
  const c=fixture(),{WPLS,PLSPUP}=c.PX_ASSETS;
  runInNewContext(section("  async function planDualV3Swap(","  async function discoverBestPool("),c);
  loadToken(c,imported,6);
  const rows=[pair(c,3,imported,WPLS),pair(c,2,PLSPUP,WPLS)];
  const {snapshot,batches}=mockBook(c,rows);
  Object.assign(c,{
    readTransferChecks:async()=>null,activeSwapRpcSnapshot:async()=>snapshot,quoteReadSnapshot:s=>s,
    verifyDualAggregatorManifest:async()=>({codeHash:c.HOP_AGGREGATOR_HASH}),
    verifyHelper:async()=>{},bestDirectSplit:async()=>null,
    quoteDualBatchAtSnapshot:async()=>({quotes:[],best:null}),readRouteMid:async()=>null
  });
  const plan=await c.planDualV3Swap(WPLS,imported,12345n);
  assert(plan.useHelper&&plan.helperChecked&&!plan.partial);
  assert.equal(plan.pxCount,1);
  assert.equal(plan.routes[0].venue,3);
  const native=c.buildDualExecution(plan,payer,true,false,1700000000n,"protected",plan.totalOut,[plan.totalOut]);
  assert.equal(native.value,12345n);
  assert.equal(native.method,"swapExactIn");
  assert.equal(c.estimatedReceipt(PLSPUP,10000n),9900n);
  assert.equal(c.swapTolerance(PLSPUP),50);
  c.verifySaleRouter=async()=>{};
  const sale=await c.planDualV3Swap(PLSPUP,WPLS,12345n);
  assert.equal(sale.sellVenue,2);
  assert.equal(sale.netInput,12345n*99n/100n);
  assert.equal(sale.useHelper,undefined);
  c.$("pulseXRoutes").checked=false;
  await assert.rejects(c.planDualV3Swap(WPLS,imported,12345n),/No positive/);
  assert.equal(batches.length,2);
  c.$("pulseXRoutes").checked=true;
  const helperFailure=Error("Route helper or dependency changed");
  c.verifyHelper=async()=>{throw helperFailure};
  await assert.rejects(c.planDualV3Swap(WPLS,imported,12345n),error=>error===helperFailure);
  c.verifyHelper=async()=>{c.state.quoteNonce++};
  await assert.rejects(c.planDualV3Swap(WPLS,imported,12345n),/superseded/);
});

test("the 0.29% fee is included once in both directions and isolated from price impact",()=>{
  const c=fixture(),plan=sample(c),leg=plan.routes[0];
  assert.equal(leg.amountOut,18802867325090939564846505n);
  assert.equal(leg.fee,2900);
  assert.equal(c.signedImpact(c.routeMidOutput({kind:"single",amountIn:leg.amountIn},[leg.midRate]),leg.amountOut).text,"−0.03%");
  const p={...pair(c,2,c.PX_ASSETS.eUSDC,c.ADDR.wpls),r0:100000n,r1:400000n};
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
test("a PulseX route cannot be submitted through V3, changed to an unknown pool or applied to an unloaded asset",()=>{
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
  const c=fixture(),{eUSDC,WPLS,PCOCK,pNAS,pDAI}=c.PX_ASSETS;
  c.verifyHelper=async()=>{};
  c.readPulseX=async()=>({pairs:[{...pair(c,2,eUSDC,WPLS),r0:1000000n,r1:2000000n},{...pair(c,3,WPLS,PCOCK),r0:2000000n,r1:900000n}]});
  const lookup=async(s,a,b,n)=>{
    let venue=same(a,WPLS)&&same(b,PCOCK)?1:same(a,PCOCK)&&(same(b,pNAS)||same(b,pDAI))?0:null;
    return {best:venue==null?null:{venue,fee:venue===1?2500:10000,pool:c.expectedV3Pool(venue,a,b,venue===1?2500:10000),amountOut:2n*n}};
  };
  for(const [a,b,venueIds] of [[eUSDC,PCOCK,[2,1]],[WPLS,pNAS,[3,0]],[eUSDC,pDAI,[2,1,0]]]){
    const choices=await c.comparePulseX({},a,b,10000n,c.HOP_AGGREGATOR_HASH,10,lookup);
    const path=choices.paths.find(p=>p.routes.map(r=>r.venue).join()===venueIds.join());
    assert(path,"missing mixed path "+venueIds);
    const plan={...path,tokenIn:a,tokenOut:b,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
    const data=c.HELPER_ABI.decodeFunctionData("swapExactIn",protect(c,plan).data);
    assert.deepEqual(Array.from(data[3][0][1],h=>Number(h[0])),venueIds);
    assert.deepEqual(Array.from(data[3][0][1],h=>Number(h[2])),venueIds.map(v=>v>=2?0:v===1?2500:10000));
  }
  // An unexpected LibertySwap quote cannot suppress the eligible PulseX
  // path or appear as a fallback. The execution guard also checks each leg.
  const mixed=await c.comparePulseX({},eUSDC,pNAS,10000n,c.HOP_AGGREGATOR_HASH,10,lookup);
  assert(mixed.paths.length>0&&mixed.paths.every(p=>p.routes.every(r=>r.venue!==1)));
  const invalid={...mixed.paths[0],routes:mixed.paths[0].routes.map((r,i)=>i===1?{...r,venue:1}:r)};
  assert.throws(()=>protect(c,{...invalid,tokenIn:eUSDC,tokenOut:pNAS,venueMode:"dual",
    aggregatorCodeHash:c.HOP_AGGREGATOR_HASH}),/Invalid pNAS buy route/);
  const noLiberty=(s,a,b,n)=>same(a,WPLS)&&same(b,PCOCK)?{best:null}:lookup(s,a,b,n);
  const alt=await c.comparePulseX({},WPLS,pNAS,10000n,c.HOP_AGGREGATOR_HASH,10,noLiberty);
  assert.deepEqual(Array.from(alt.paths[0].routes,r=>r.venue),[3,0]);
  const allowed=await c.comparePulseX({},eUSDC,pNAS,10000n,c.HOP_AGGREGATOR_HASH,10,noLiberty);
  const plan={...allowed.paths[0],tokenIn:eUSDC,tokenOut:pNAS,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
  const decoded=c.HELPER_ABI.decodeFunctionData("swapExactIn",protect(c,plan).data);
  assert.deepEqual(Array.from(decoded.routes[0].hops,h=>Number(h.venue)),[2,3,0]);
  assert.deepEqual(Array.from(decoded.routes[0].hops,h=>Number(h.fee)),[0,0,10000]);
});

test("pNAS buys only quote the pinned 1% Finvesta pool and cannot switch venue, fee or pool at execution",async()=>{
  const c=fixture(),{PCOCK,pNAS,WPLS}=c.PX_ASSETS;
  runInNewContext(section("  var ABI = Object.freeze(","  var POOL_EVENT_INTERFACE=")+
    section("  var DUAL_AGGREGATOR_INTERFACE=","  async function verifyDualAggregatorManifest(")+
    section("  function feeLabel(","  function rawRevertData(")+
    section("  async function quoteFinvestaBatchAtSnapshot(","  function dualRouteName("),c);
  const snapshot={blockNumber:123},pool="0xd454f13cba3f07eb8c546a33ee02d34967849468";
  const excluded="0x9376bd72d5b5f94fd1f99653806ee14a11971845";
  assert(same(c.expectedV3Pool(0,PCOCK,pNAS,10000),pool));
  assert(same(c.expectedPulseXPool(3,WPLS,pNAS),excluded));
  const abi=c.DUAL_AGGREGATOR_INTERFACE;
  let calls=0,reportedPool=pool;
  c.criticalSnapshotEthCall=async(s,label,to,data)=>{
    calls++;
    assert.equal(s,snapshot);
    assert.equal(to,dual);
    const args=abi.decodeFunctionData("quoteDirectRequests",data);
    assert.equal(args.tokenIn,PCOCK);
    assert.equal(args.tokenOut,pNAS);
    assert.equal(args.requests.length,1);
    assert.deepEqual(Array.from(args.requests[0]),[0n,10000n,20000n,0n]);
    return abi.encodeFunctionResult("quoteDirectRequests",[[[0,10000,reportedPool,true,30000n,1n,1]],30000n]);
  };
  const quote=input=>c.quoteFinvestaBatchAtSnapshot(snapshot,input,pNAS,20000n);
  assert.equal((await quote(WPLS)).best,null);
  assert.equal(calls,0);
  assert.equal(c.quotePulseX([salePool(c,3,WPLS,pNAS)],WPLS,pNAS,20000n).length,0);
  const leg={...(await quote(PCOCK)).best,amountIn:20000n};
  const plan={tokenIn:PCOCK,tokenOut:pNAS,amountIn:leg.amountIn,totalOut:leg.amountOut,
    routes:[leg],kind:"single",venueMode:"dual"};
  const tx=protect(c,plan);
  assert.equal(tx.method,"swapDirect");
  assert.equal(abi.decodeFunctionData(tx.method,tx.data).minAmountOut,29850n);
  for(const change of [{venue:1},{venue:3},{fee:2500},{pool:excluded},{pool:imported},{tokenIn:WPLS}]){
    assert.throws(()=>protect(c,{...plan,routes:[{...leg,...change}]}),/Invalid pNAS|pNAS buys require/);
  }
  assert.throws(()=>protect(c,{...plan,kind:"split"}),/Invalid pNAS buy route/);
  reportedPool=excluded;
  await assert.rejects(quote(PCOCK),/deterministic Finvesta manifest/);
  assert.equal(calls,2);
});

test("every pNAS buy candidate ends in PCOCK → pNAS at the main Finvesta pool, even with incomplete samples",async()=>{
  const c=unpricedFixture(),{WPLS,pNAS,PCOCK,eUSDC}=c.PX_ASSETS;
  const {snapshot}=mockBook(c,[
    salePool(c,3,WPLS,pNAS),salePool(c,2,WPLS,pNAS),
    salePool(c,3,WPLS,PCOCK),salePool(c,2,WPLS,eUSDC),salePool(c,3,eUSDC,PCOCK)
  ]);
  runInNewContext(section("  async function quoteFinvestaBatchAtSnapshot(","  function dualRouteName(")+
    section("  async function planDualV3Swap(","  async function discoverBestPool("),c);
  c.activeSwapRpcSnapshot=async()=>snapshot;
  c.verifyHelper=async()=>{};
  c.verifyDualAggregatorManifest=async()=>({codeHash:c.HOP_AGGREGATOR_HASH});
  c.readRouteMid=async()=>null;
  c.criticalSnapshotAggregatorCall=async(s,label,method,[a,b,requests])=>{
    assert.equal(s,snapshot);
    assert.equal(method,"quoteDirectRequests");
    if(same(b,pNAS)){
      assert.equal(a,PCOCK);
      assert.deepEqual(Array.from(requests,r=>[r[0],r[1]]),[[0,10000]]);
    }
    const quotes=requests.map(([venue,fee,n])=>{
      const success=same(b,pNAS)||same(a,WPLS)&&same(b,PCOCK)&&fee===100;
      return [venue,fee,success?c.expectedV3Pool(venue,a,b,fee):E.ZeroAddress,success,success?n:0n,1n,1];
    });
    return [quotes,quotes.reduce((total,q)=>total+q[4],0n)];
  };
  for(const partial of [false,true]){
    c.readTransferChecks=async()=>({taxed:false,partial});
    const plan=await c.planDualV3Swap(WPLS,pNAS,10000n);
    assert.equal(plan.pnasTransferCap,10n**18n);
    assert.equal(plan.partial,partial);
    const candidates=[plan,...plan.alternatives];
    assert(candidates.every(p=>p.useHelper));
    assert(candidates.every(p=>p.routes.slice(0,-1).some(leg=>[2,3].includes(leg.venue))));
    assert.equal(plan.bestDirect,undefined);
    assert.equal(plan.bestSingle,undefined);
    assert.equal(plan.v3Output,undefined);
    assert(candidates.some(p=>p.routes.length===3));
    for(const candidate of candidates){
      assert.equal(candidate.kind,"multihop");
      const last=candidate.routes.at(-1);
      assert.equal(last.tokenIn,PCOCK);
      assert.equal(last.tokenOut,pNAS);
      assert.equal(last.venue,0);
      assert.equal(last.fee,10000);
      assert.equal(last.pool.toLowerCase(),"0xd454f13cba3f07eb8c546a33ee02d34967849468");
      assert.equal(last.amountIn,candidate.routes.at(-2).amountOut);
      c.assertSwapVenuePolicy({...candidate,tokenIn:WPLS,tokenOut:pNAS});
    }
  }
  // The buy restriction is directional. PulseX can still quote the reverse.
  assert(c.quotePulseX([salePool(c,3,pNAS,WPLS)],pNAS,WPLS,10000n)[0].amountOut>0n);
});

// Synthetic two-operator market. Run the shipped planner, calldata decoders,
// gas-adjusted ranking, TickMath and cumulative-price checks without a wallet.
function pnasMarket(){
  const c=fixture(),{PCOCK,WPLS,pNAS}=c.PX_ASSETS;
  runInNewContext(section("  var ABI = Object.freeze(","  var POOL_EVENT_INTERFACE=")+
    section("  var DUAL_AGGREGATOR_INTERFACE=","  async function verifyDualAggregatorManifest(")+
    section("  function rpcFailure(","  function unavailableRpc(")+
    section("  function criticalStableValue(","  async function criticalQuorumRead(")+
    section("  function criticalRpcTransaction(","  async function criticalSnapshotCode(")+
    section("  function sqrtRatioAtTick(","  function tickAtSqrtRatio(")+
    section("  async function quoteFinvestaBatchAtSnapshot(","  function dualRouteName(")+
    section("  async function simulateDualExecution(","  function dualExecutionFingerprint(")+
    section("  async function planDualV3Swap(","  function renderQuoteIssue("),c);
  const snapshot={blockHash:E.id("synthetic price block"),blockNumber:100,blockTimestamp:1700000000,baseFeePerGas:1000000n};
  const old={hash:E.id("earlier block"),number:"0x46",timestamp:E.toQuantity(snapshot.blockTimestamp-300)};
  const unit=10n**18n,amount=11000000n*unit;
  const pairs=[2,3].map(venue=>{
    const depth=(venue===2?100000000n:1000000000n)*unit;
    return salePool(c,venue,WPLS,PCOCK,depth,depth);
  });
  const aggregator=c.DUAL_AGGREGATOR_INTERFACE;
  const observe=new E.Interface(["function observe(uint32[]) view returns(int56[],uint160[])"]);
  const cumulative=new E.Interface(["function price0CumulativeLast() view returns(uint256)",
    "function price1CumulativeLast() view returns(uint256)"]);
  const market={tickDelta:0n,liquidity:1n,finalBps:10000n,offset:0n,pxPremium:0n};
  const calls=[[],[]];
  snapshot.members=calls.map((log,id)=>({id,provider:{async send(method,[tx,pin]){
    if(method==="eth_getBlockByNumber"){
      assert.equal(tx,old.number);assert.equal(pin,false);
      return old;
    }
    assert.equal(method,"eth_call");
    assert.equal(pin.requireCanonical,true);
    const historical=pin.blockHash===old.hash;
    if(!historical)assert.equal(pin.blockHash,snapshot.blockHash);
    log.push([tx.to,pin.blockHash]);
    if(same(tx.to,multicall)){
      const [batch]=abi.decodeFunctionData("aggregate3",tx.data);
      const rows=batch.map(call=>{
        const pair=pairs.find(p=>same(p.pool,call[0]));
        if(call[2]===abi.encodeFunctionData("getReserves")){
          return [true,abi.encodeFunctionResult("getReserves",[pair.r0,pair.r1,snapshot.blockTimestamp-305])];
        }
        const fn=cumulative.parseTransaction({data:call[2]}).name;
        const extra=historical?0n:market.pxPremium*300n*(1n<<112n)/100n;
        return [true,cumulative.encodeFunctionResult(fn,[extra])];
      });
      return abi.encodeFunctionResult("aggregate3",[rows]);
    }
    assert(!historical);
    if(tx.from){
      assert.equal(tx.from,payer);
      return market.simulate(tx);
    }
    if(same(tx.to,pNAS))return E.toBeHex(100n,32);
    if(same(tx.to,dual)){
      const [a,b,requests]=aggregator.decodeFunctionData("quoteDirectRequests",tx.data);
      assert.equal(a,PCOCK);assert.equal(b,pNAS);
      assert.equal(requests.length,1);
      const out=requests[0][2]*99n*market.finalBps/1000000n+market.offset;
      return aggregator.encodeFunctionResult("quoteDirectRequests",[[[0,10000,c.PNAS_MAIN_BUY_POOL,true,out,1n,1]],out]);
    }
    assert(same(tx.to,c.PNAS_MAIN_BUY_POOL));
    assert.deepEqual(Array.from(observe.decodeFunctionData("observe",tx.data)[0]),[300n,0n]);
    return observe.encodeFunctionResult("observe",[[0n,market.tickDelta],[0n,market.liquidity]]);
  }}}));
  Object.assign(c,{
    MIN_TICK:-887272,MAX_TICK:887272,CRITICAL_RPC_QUORUM:2,safeError:e=>e.message,decodeAggregatorRevert:()=>null,
    activeSwapRpcSnapshot:async()=>snapshot,verifyHelper:async()=>{},
    verifyDualAggregatorManifest:async()=>({codeHash:c.HOP_AGGREGATOR_HASH}),
    readTransferChecks:async()=>({taxed:false,book:{pairs,partial:false}}),
    readPoolSpot:async(s,pool)=>{assert.equal(s,snapshot);assert(same(pool,c.PNAS_MAIN_BUY_POOL));return 1n<<96n}
  });
  c.$("finvestaOnlyRoutes").checked=true;
  c.$("pulseXRoutes").checked=false;
  return {c,market,snapshot,calls,old,amount,quote:(input,size=amount)=>c.planDualV3Swap(input,pNAS,size,null,{nativeIn:same(input,WPLS)})};
}

test("12% and higher adverse impact warns on direct PCOCK buys without excluding a quote",async()=>{
  const {c,market,amount,quote,calls,old}=pnasMarket(),{WPLS,PCOCK}=c.PX_ASSETS;
  const mixed=await quote(WPLS);
  assert.deepEqual(Array.from(mixed.routes,r=>r.venue),[3,0]);
  assert.equal(mixed.alternatives.length,1);
  c.assertPnasEconomics(mixed,mixed.totalOut);
  assert.deepEqual(calls[0],calls[1]);
  assert(calls[0].some(([pool,hash])=>same(pool,multicall)&&hash===old.hash));
  const small=await quote(WPLS,10n**18n);
  assert.equal(small.alternatives.length,1);
  market.finalBps=8800n;
  for(const offset of [1n,0n,-1n]){
    market.offset=offset;
    const direct=await quote(PCOCK);
    assert.equal(direct.kind,"single");
    assert.equal(direct.routes[0].pool.toLowerCase(),c.PNAS_MAIN_BUY_POOL);
    assert.equal(direct.alternatives.length,0);
    assert.equal(direct.totalOut,amount*99n*88n/10000n+offset);
    c.assertPnasEconomics(direct,direct.totalOut);
    assert.equal(c.swapImpact(direct).text,"−12.00%");
    assert.equal(c.swapImpact(direct).high,offset<=0n);
    assert.equal(Boolean(c.pnasImpactWarning(direct)),offset<=0n);
  }
  market.finalBps=5000n;
  for(const input of [PCOCK,WPLS]){
    const plan=await quote(input);
    c.assertPnasEconomics(plan,plan.totalOut);
    assert.equal(Boolean(c.pnasImpactWarning(plan)),input===PCOCK);
    assert.equal(c.swapImpact(plan).high,input===PCOCK);
    assert.equal(c.pnasQuoteWarning(plan),"");
  }
  market.finalBps=12000n;
  assert.equal(c.pnasImpactWarning(await quote(PCOCK)),"");
});

test("time-weighted gas conversion requires price history without imposing an impact cutoff",async()=>{
  const {c,market,quote}=pnasMarket(),{WPLS,PCOCK}=c.PX_ASSETS;
  market.tickDelta=-600000n;
  assert.equal(c.pnasImpactWarning(await quote(PCOCK)),"");
  market.tickDelta=0n;
  market.pxPremium=25n;
  c.assertPnasBuyRoute(await quote(WPLS));
  market.liquidity=0n;
  await assert.rejects(quote(WPLS),/No reliable V3 price history/);
});

test("direct and mixed pNAS simulations warn on a lower wallet receipt and protect the measured amount",async()=>{
  const {c,market,quote,calls}=pnasMarket(),{WPLS,pNAS,PCOCK}=c.PX_ASSETS;
  market.finalBps=6500n;
  for(const input of [WPLS,PCOCK]){
    const plan=await quote(input);
    let credit=plan.totalOut*90n/100n;
    market.simulate=tx=>{
      if(same(tx.to,helper)){
        const args=c.HELPER_ABI.decodeFunctionData("swapExactIn",tx.data);
        assert.equal(BigInt(tx.value),plan.amountIn);
        const output=same(args.tokenOut,pNAS)?credit:plan.routes[0].amountOut;
        return c.HELPER_ABI.encodeFunctionResult("swapExactIn",[output]);
      }
      assert.equal(tx.to,dual);
      const args=c.DUAL_AGGREGATOR_INTERFACE.decodeFunctionData("swapDirect",tx.data);
      assert.equal(args.recipient,payer);
      return c.DUAL_AGGREGATOR_INTERFACE.encodeFunctionResult("swapDirect",[credit]);
    };
    const measure=()=>c.measureAndProtectDualPlan(plan,payer,input===WPLS,false,1700001200n);
    const {execution}=await measure();
    assert.equal(c.pnasQuoteWarning(plan),"");
    assert.match(c.pnasQuoteWarning(plan,execution.measuredOut),/more than 5% below.*You can continue/);
    assert.equal(execution.minAmountOut,credit*995n/1000n);
    assert.equal(execution.routes.at(-1).minAmountOut,execution.minAmountOut);
    assert(execution.routes.every(r=>r.minAmountOut>0n));
    credit=c.pnasCost(plan.safety);
    await assert.rejects(measure(),/gas exceeds this purchase/);
    assert.throws(()=>c.assertPnasEconomics({...plan,snapshot:{blockHash:E.ZeroHash}},plan.totalOut),/verify its prices/);
    assert.deepEqual(calls[0],calls[1]);
  }
});

test("only a verified revert can reselect another protected pNAS path on the same spender",async()=>{
  const {c,market,quote}=pnasMarket(),{WPLS,pNAS}=c.PX_ASSETS;
  const plan=await quote(WPLS),alternative=plan.alternatives[0];
  let error="RPC timeout",usedAlternative=false;
  market.simulate=tx=>{
    assert.equal(tx.to,helper);
    const args=c.HELPER_ABI.decodeFunctionData("swapExactIn",tx.data);
    if(Number(args.routes[0].hops[0].venue)===plan.routes[0].venue)throw Error(error);
    usedAlternative=true;
    const output=same(args.tokenOut,pNAS)?alternative.totalOut:alternative.routes[0].amountOut;
    return c.HELPER_ABI.encodeFunctionResult("swapExactIn",[output]);
  };
  const measure=()=>c.measureAndProtectDualPlan(plan,payer,true,false,1700001200n);
  await assert.rejects(measure(),/RPC timeout/);
  assert.equal(usedAlternative,false);
  error="execution reverted";
  const result=await measure();
  assert(result.plan.reselected&&usedAlternative);
  assert.equal(result.plan.safety.key,alternative.safety.key);
  c.assertPnasBuyRoute(result.plan);
  c.assertPnasEconomics(result.plan,result.execution.measuredOut);
  assert.match(c.pnasQuoteWarning(result.plan,result.execution.measuredOut),/more than 5% below/);
  const refreshed=await c.refreshPnasRoute(result.plan,plan.snapshot,true,c.state.quoteNonce);
  assert.equal(refreshed.safety.key,alternative.safety.key);
  assert.match(c.pnasQuoteWarning(refreshed),/more than 5% below/);
});

test("pNAS ranks by net receipts and only warns strictly more than 5% below the best",()=>{
  const c=fixture(),input=c.ADDR.wpls,hash=E.id("one block");
  const row=(venues,out)=>({useHelper:true,tokenOut:c.PX_ASSETS.pNAS,amountIn:2000000n,totalOut:out,mid:{num:out,den:1n},average:{num:out,den:1n},
    routes:venues.map((venue,i)=>({venue,pool:E.toBeHex(i+1,20),fee:venue?2900:10000}))});
  const rank=rows=>c.rankPnasRoutes(rows,hash,input,{num:1n,den:1n},false);
  const best=row([3,0],1495000n),costly=row([2,3,0],1535000n);
  const [winner,edge]=rank([costly,best]);
  assert.equal(winner.net,1000000n);
  assert.equal(edge.net,950000n);
  assert(winner.totalOut<edge.totalOut);
  assert.equal(c.pnasQuoteWarning(winner),"");
  assert.equal(c.pnasQuoteWarning(edge),"");
  assert.equal(c.pnasQuoteWarning(edge,edge.totalOut+1n),"");
  assert.match(c.pnasQuoteWarning(edge,edge.totalOut,edge.safety.units+1n),/more than 5% below/);
  const [,lower]=rank([row([2,3,0],costly.totalOut-1n),best]);
  assert.match(c.pnasQuoteWarning(lower),/more than 5% below/);
  assert.equal(c.pnasQuoteWarning({...lower,tokenOut:input}),"");
  assert.throws(()=>rank([row([3,0],1000n)]),/gas exceeds this purchase/);
});

test("pNAS enumerates eligible paths for native, wrapped, stablecoin and imported inputs at both sizes",async()=>{
  const c=fixture(),{WPLS,PCOCK,pNAS,eUSDC,pDAI}=c.PX_ASSETS;
  const eDAI="0xefD766cCb38EaF1dfd701853BFCe31359239F305";
  loadToken(c,eDAI);loadToken(c,imported,8,"PCOCK");
  c.$("finvestaOnlyRoutes").checked=true;
  c.$("pulseXRoutes").checked=false;
  for(const [input,decimals,native] of [[WPLS,18,true],[WPLS,18,false],[eUSDC,6,false],[eDAI,18,false],[imported,8,false]]){
    const reserve=10n**BigInt(decimals+12);
    const bridge=pDAI;
    const pairs=[salePool(c,2,input,PCOCK,reserve,10n**30n),salePool(c,3,input,PCOCK,reserve,2n*10n**30n),
      salePool(c,2,input,bridge,reserve,10n**30n),salePool(c,3,bridge,PCOCK,10n**30n,10n**30n)];
    const snapshot={blockHash:E.id("one hash")};
    const lookup=async(s,a,b,n)=>{
      assert.equal(s,snapshot);
      assert(!same(a,input)||!same(b,PCOCK),"no V3-only first hop to PCOCK");
      if(same(b,pNAS))assert(same(a,PCOCK));
      const fee=same(b,pNAS)?10000:2500;
      return {best:{venue:0,fee,pool:c.expectedV3Pool(0,a,b,fee),amountOut:n}};
    };
    for(const amount of [E.parseUnits("0.1",decimals),E.parseUnits("11000000",decimals)]){
      const book={pairs,partial:false};
      const result=await c.comparePulseX(snapshot,input,pNAS,amount,c.HOP_AGGREGATOR_HASH,10,lookup,book);
      assert(!result.partial,result.failure?.message);
      assert.deepEqual(Array.from(result.paths,p=>p.routes.map(r=>r.venue).join()).sort(),
        ["0,3,0","2,0","2,0,0","2,3,0","3,0"]);
      for(const row of result.paths){
        const plan={...row,tokenIn:input,tokenOut:pNAS,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
        c.assertPnasBuyRoute(plan);
        const tx=c.buildDualExecution(plan,payer,native,false,1700000000n,"protected",plan.totalOut,plan.routes.map(r=>r.amountOut));
        assert.equal(tx.value,native?amount:0n);
        assert.equal(tx.method,"swapExactIn");
        assert.equal(plan.routes.at(-1).amountIn,plan.routes.at(-2).amountOut);
      }
    }
  }
});

test("a pNAS candidate failure preserves the other PulseX venue and retains the cause if all fail",async()=>{
  const c=fixture(),{WPLS,PCOCK,pNAS}=c.PX_ASSETS;
  const pairs=[salePool(c,2,WPLS,PCOCK),salePool(c,3,WPLS,PCOCK,10n**12n,10n**12n)];
  const problem=Error("RPC timeout");
  let all=false;
  const lookup=async(s,a,b,n)=>{
    if(all||n>10000n)throw problem;
    return {best:{venue:0,fee:10000,pool:c.PNAS_MAIN_BUY_POOL,amountOut:n}};
  };
  const search=()=>c.comparePulseX({},WPLS,pNAS,10000n,c.HOP_AGGREGATOR_HASH,10,lookup,{pairs,partial:false});
  const partial=await search();
  assert(partial.partial);
  assert.equal(partial.paths.length,1);
  assert.equal(partial.paths[0].routes[0].venue,3);
  const good={...partial.paths[0],tokenIn:WPLS,tokenOut:pNAS,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
  const [first,last]=good.routes;
  const v3={...first,venue:0,fee:100,pool:c.expectedV3Pool(0,WPLS,PCOCK,100)};
  for(const changed of [{routes:[v3,last]},{routes:[first,{...last,tokenIn:WPLS}]},
    {routes:[first,{...last,tokenOut:WPLS}]},{routes:[first,{...last,pool:imported}]},
    {routes:[{...first,venue:1},last]},{routes:[{...first,pool:imported},last]},
    {useHelper:false},{venueMode:"finvesta"},{kind:"split"}]){
    assert.throws(()=>protect(c,{...good,...changed}),/Invalid pNAS|pNAS buys require/);
  }
  all=true;
  const failed=await search();
  assert.equal(failed.paths.length,0);
  assert.equal(failed.failure,problem);
});

test("pNAS notices distinguish the verified wallet limit from a zero or unverified limit",()=>{
  const {pnasPolicyText}=fixture();
  for(const amount of ["1","0.25","2"]){
    assert.equal(pnasPolicyText(E.parseUnits(amount,18)),
      "You cannot sell or transfer more than "+amount+" pNAS from a personal wallet in a single transaction. The same limit applies in every pool and on every exchange, including Finvesta. This is an indefinite security measure with no scheduled end date. pNAS upkeep remains fully operational.");
  }
  assert.match(pnasPolicyText(null),/has not been verified/);
  assert.match(pnasPolicyText(0n),/no sale or transfer limit/);
});

test("pNAS limits are read in both directions and changed or malformed limits block a reviewed swap",async()=>{
  const c=fixture(),{WPLS,pNAS,PCOCK}=c.PX_ASSETS;
  const snapshot={blockNumber:123},review={blockNumber:124};
  const reads=[];
  let result=E.toBeHex(123n,32);
  c.criticalSnapshotEthCall=async(s,label,to,data)=>{
    reads.push(s.blockNumber);
    assert.equal(to,pNAS);
    assert.equal(data,"0x8c0b5e22");
    return result;
  };
  assert.equal(await c.readPnasTransferCap(snapshot,WPLS,PCOCK),null);
  assert.equal(await c.readPnasTransferCap(snapshot,pNAS,WPLS),123n);
  const plan={tokenIn:PCOCK,tokenOut:pNAS,pnasTransferCap:await c.readPnasTransferCap(snapshot,PCOCK,pNAS)};
  await c.assertReviewedPnasPolicy(review,plan);
  result=E.toBeHex(0n,32);
  await assert.rejects(c.assertReviewedPnasPolicy(review,plan),/restriction changed/);
  result="0x12";
  await assert.rejects(c.assertReviewedPnasPolicy(review,plan),/could not be verified/);
  assert.deepEqual(reads,[123,123,124,124,124]);
});

test("both mixed orders survive a better V3 quote on each leg of an imported route",async()=>{
  const c=fixture(),{WPLS,GAS}=c.PX_ASSETS;
  loadToken(c,imported);
  c.verifyHelper=async()=>{};
  const {snapshot}=mockBook(c,[pair(c,2,imported,WPLS),pair(c,3,WPLS,GAS)]);
  const lookup=async(s,a,b,n)=>{
    const venue=same(a,imported)&&same(b,WPLS)?1:same(a,WPLS)&&same(b,GAS)?0:null;
    return {best:venue==null?null:{venue,fee:2500,pool:c.expectedV3Pool(venue,a,b,2500),amountOut:3n*n}};
  };
  const quotes=await c.comparePulseX(snapshot,imported,GAS,10000n,c.HOP_AGGREGATOR_HASH,10,lookup);
  assert.equal(quotes.partial,false);
  for(const venues of [[2,0],[1,3]]){
    const choice=quotes.paths.find(p=>p.routes.map(r=>r.venue).join()===venues.join());
    assert(choice,"missing mixed path "+venues);
    assert.equal(choice.routes[1].amountIn,choice.routes[0].amountOut);
    const plan={...choice,tokenIn:imported,tokenOut:GAS,venueMode:"dual",aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
    const decoded=c.HELPER_ABI.decodeFunctionData("swapExactIn",protect(c,plan).data);
    assert.deepEqual(Array.from(decoded[3][0][1],hop=>Number(hop[0])),venues);
  }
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
  assert.equal(c.expectedPulseXPool(2,c.ADDR.wpls,fin),"0x3474c4E0447E72BEf593f7A409E5Ae67A6cec9aD");
  assert.equal(c.expectedPulseXPool(3,c.ADDR.wpls,fin),"0x615CfD552E98eB97e5557B03aa41D0E85e98167B");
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
  runInNewContext(section("  var saleComparison=null","  async function approveSwap("),c);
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
  assert.match($("rfCaveat").textContent,/Some alternatives were unavailable/);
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

// Match the entered amount from the FINVESTA sale report. Decode the final
// calldata independently of the exchange ABI and never connect to a wallet.
const saleAmount=E.parseUnits("56.844559",8);
const saleDeadline=1800000000n;
const saleRouters={2:"0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02",3:"0x165C3410fC91EF562C50559f7d2289fEbed552d9"};
function sales(c,pools){
  const {FINVESTA}=c.PX_ASSETS;
  const {snapshot}=mockBook(c,pools);
  const checked=new Set();
  c.verifySaleRouter=async(s,venue)=>{
    assert.equal(s,snapshot);
    checked.add(venue);
  };
  c.activeSwapRpcSnapshot=async()=>snapshot;
  c.readTransferChecks=async()=>null; // Fixed-tax fixtures use the pinned address rules.
  runInNewContext(section("  async function planDualV3Swap(","  async function discoverBestPool("),c);
  return {checked,snapshot,quote:(output,amount=saleAmount)=>c.planDualV3Swap(FINVESTA,output,amount)};
}
function salePool(c,venue,from,to,reserveIn=10n**12n,reserveOut=2n*10n**12n){
  const p=pair(c,venue,from,to);
  return {...p,...(same(p.token0,from)?{r0:reserveIn,r1:reserveOut}:{r0:reserveOut,r1:reserveIn})};
}
function checkSale(c,plan,path,native=false){
  const tx=c.buildSaleExecution(plan,payer,native,saleDeadline);
  assert.equal(tx.value,0n);
  assert.equal(tx.data.slice(0,10),native?"0x791ac947":"0x5c11d795");
  const [amount,min,assets,to,deadline]=E.AbiCoder.defaultAbiCoder().decode(
    ["uint256","uint256","address[]","address","uint256"],"0x"+tx.data.slice(10));
  assert.equal(amount,saleAmount);
  assert.equal(min,tx.minAmountOut);
  assert(min>0n);
  assert.deepEqual(Array.from(assets),path);
  assert.equal(to,payer);
  assert.equal(deadline,saleDeadline);
  return min;
}

test("FINVESTA to native PLS or WPLS prices the net input and spends the exact gross amount",async()=>{
  for(const venue of [2,3]){
    const c=fixture(),{FINVESTA,WPLS}=c.PX_ASSETS;
    const {quote,checked}=sales(c,[salePool(c,venue,FINVESTA,WPLS)]);
    const plan=await quote(WPLS);
    assert(checked.has(venue));
    assert.equal(plan.sellVenue,venue);
    assert.equal(c.swapExecutor(plan),saleRouters[venue]);
    assert.equal(plan.amountIn,saleAmount);
    assert.equal(plan.netInput,5400233105n);
    assert.equal(plan.routes[0].amountIn,plan.netInput);
    const paid=plan.netInput*9971n;
    assert.equal(plan.totalOut,paid*(2n*10n**12n)/(10n**16n+paid));
    assert.equal(c.swapImpact(plan).text,"−0.54%");
    for(const native of [true,false]){
      assert.equal(checkSale(c,plan,[FINVESTA,WPLS],native),plan.totalOut*995n/1000n);
    }
    const router=saleRouters[venue],token=c.state.tokens.get(FINVESTA.toLowerCase());
    assert.doesNotThrow(()=>c.assertApprovalSpender(router,token,saleAmount));
    assert.throws(()=>c.assertApprovalSpender(router,{...token,address:imported},saleAmount));
    assert.throws(()=>c.assertApprovalSpender(helper,token,saleAmount));
  }
});

test("FINVESTA to pDAI chooses the best single-router path and rejects changed pools or settlement",async()=>{
  const c=fixture(),{FINVESTA,WPLS,PCOCK,pDAI}=c.PX_ASSETS;
  const {quote}=sales(c,[
    salePool(c,2,FINVESTA,WPLS,10n**12n,10n**15n), // tempting first hop, no V1 continuation
    salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,PCOCK),salePool(c,3,PCOCK,pDAI),
    salePool(c,3,WPLS,pDAI),salePool(c,3,FINVESTA,pDAI)
  ]);
  const plan=await quote(pDAI);
  assert.equal(plan.sellVenue,3);
  assert(plan.totalOut>plan.bestDirect.totalOut);
  assert(plan.alternatives.some(row=>row.routes.length===2));
  assert([plan,...plan.alternatives].every(row=>row.routes.every(leg=>leg.venue===3)));
  assert.equal(checkSale(c,plan,[FINVESTA,WPLS,PCOCK,pDAI]),plan.totalOut*995n/1000n);
  assert.throws(()=>c.buildSaleExecution(plan,payer,true,saleDeadline));
  for(const altered of [{venue:2},{pool:payer},{tokenOut:imported}]){
    const routes=plan.routes.map((leg,i)=>i===1?{...leg,...altered}:leg);
    assert.throws(()=>c.buildSaleExecution({...plan,routes},payer,false,saleDeadline));
  }
});

test("FINVESTA cannot buy pNAS via PulseX even when direct and multi-hop pools have reserves",async()=>{
  const c=fixture(),{FINVESTA,WPLS,pNAS}=c.PX_ASSETS;
  const {quote,checked}=sales(c,[salePool(c,3,FINVESTA,pNAS),
    salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,pNAS)]);
  await assert.rejects(quote(pNAS),/taxed input cannot settle in the required pNAS Finvesta pool/);
  assert.equal(checked.size,0);
  // A previously valid sale cannot be redirected into the protected pNAS pair.
  const plan=await quote(WPLS);
  const routes=[...plan.routes,{venue:3,pool:c.expectedPulseXPool(3,WPLS,pNAS),
    tokenIn:WPLS,tokenOut:pNAS,amountIn:plan.totalOut,amountOut:1n,fee:2900}];
  assert.throws(()=>c.buildSaleExecution({...plan,tokenOut:pNAS,kind:"multihop",routes},payer,false,saleDeadline),
    /Invalid pNAS buy route/);
});

test("FINVESTA sale accounts separately for a taxed PLSPUP output before applying slippage",async()=>{
  const c=fixture(),{FINVESTA,PLSPUP}=c.PX_ASSETS;
  const {quote}=sales(c,[salePool(c,3,FINVESTA,PLSPUP)]);
  const plan=await quote(PLSPUP);
  const min=checkSale(c,plan,[FINVESTA,PLSPUP]);
  assert.equal(min,(plan.totalOut*99n/100n)*995n/1000n);
});

test("FINVESTA sale requires a current, registered pair, enabled PulseX and verified router",async()=>{
  const c=fixture(),{FINVESTA,WPLS}=c.PX_ASSETS;
  const {quote,snapshot}=sales(c,[salePool(c,3,FINVESTA,WPLS)]);
  c.$("pulseXRoutes").checked=false;
  await assert.rejects(quote(WPLS),/PulseX/i);
  c.$("pulseXRoutes").checked=true;
  c.$("finvestaOnlyRoutes").checked=true;
  await assert.rejects(quote(WPLS),/PulseX/i);
  c.$("finvestaOnlyRoutes").checked=false;
  await assert.rejects(quote(imported));
  loadToken(c,imported,8,"FINVESTA");
  await assert.rejects(c.planTaxSale(snapshot,imported,WPLS,saleAmount,c.state.quoteNonce));
  c.verifySaleRouter=async()=>{c.state.quoteNonce++};
  await assert.rejects(quote(WPLS),/superseded/i);
  c.verifySaleRouter=async()=>{throw Error("unverified router")};
  await assert.rejects(quote(WPLS),/verif|router/i);
});

test("FINVESTA simulations recheck router identity, exact sender, protected calldata and empty return bytes",async()=>{
  const c=fixture(),{FINVESTA,WPLS,pDAI}=c.PX_ASSETS;
  const verify=c.verifySaleRouter;
  const {quote,snapshot,checked}=sales(c,[salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,pDAI)]);
  const plan=await quote(pDAI);
  const tx=c.buildSaleExecution(plan,payer,false,saleDeadline);
  checked.clear();
  let calls=0,reply="0x";
  c.criticalSnapshotEthCall=async(s,label,target,data,from,value)=>{
    assert.equal(s,snapshot);
    assert.equal(target,saleRouters[3]);
    assert.equal(data,tx.data);
    assert.equal(from,payer);
    assert.equal(value,0n);
    calls++;
    return reply;
  };
  await c.simulateSaleAt(snapshot,tx);
  assert.deepEqual([...checked],[3]);
  assert.equal(calls,1);
  reply=E.ZeroHash;
  await assert.rejects(c.simulateSaleAt(snapshot,tx),/unexpected/i);
  for(const changed of [{account:imported},{data:"0x"},{value:1n},{minAmountOut:1n}]){
    await assert.rejects(c.simulateSaleAt(snapshot,{...tx,...changed}),/changed/i);
  }
  c.verifySaleRouter=verify;
  c.criticalSnapshotCode=async()=>"0x1234";
  await assert.rejects(c.simulateSaleAt(snapshot,tx),/verification failed/i);
  assert.equal(calls,2);
});

test("FINVESTA review revalidates the spender and protected call, then submits exactly the reviewed sale",async()=>{
  const c=fixture(),{FINVESTA,WPLS,pDAI}=c.PX_ASSETS;
  const {quote,snapshot}=sales(c,[salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,pDAI)]);
  snapshot.blockTimestamp=1800000000;
  const plan=await quote(pDAI),exchangeRead=c.criticalSnapshotEthCall,simulations=[],sends=[];
  const signer={
    getAddress:async()=>payer,
    estimateGas:async tx=>{assert.equal(tx.to,saleRouters[3]);return 750000n},
    sendTransaction:async tx=>{sends.push(tx);return {hash:E.ZeroHash}}
  };
  runInNewContext(section("  function routeReviewRows(","  async function handleSwapCta(")+
    section("  function impactReviewRow(","  function displayImpact(")+
    section("  function feeSummary(","  function feeDetails("),c);
  Object.assign(c.state,{swapPlan:plan,account:payer,walletChain:369n,modalNonce:1,
    from:c.state.tokens.get(FINVESTA.toLowerCase()),to:c.state.tokens.get(pDAI.toLowerCase())});
  c.state.settings.deadlineMinutes=10;
  runInNewContext(section("  function rpcFailureKind(","  function unavailableRpc("),c);
  const original=c.$,controls={"view-swap":{classList:{contains:()=>true}},quoteFreshness:{},detailQuoteSource:{}};
  let allowance=saleAmount;
  Object.assign(c,{
    $:id=>controls[id]||original(id),CHAIN:{id:369n},swapAmount:()=>saleAmount,
    getSigner:async()=>signer,swapNativeOutput:()=>false,betaWriteEnabled:()=>false,
    dualAggregatorConfigured:()=>true,criticalAllowanceAtSnapshot:async(s,t,owner,spender)=>{
      assert.equal(t,FINVESTA);assert.equal(spender,saleRouters[3]);assert.equal(owner,payer);return allowance;
    },
    criticalSnapshotEthCall:async(s,label,target,data,account,value)=>{
      if(target===multicall)return exchangeRead(s,label,target,data);
      assert.equal(target,saleRouters[3]);assert.equal(account,payer);assert.equal(value,0n);
      simulations.push(data);return "0x";
    },
    criticalSnapshotBalance:async()=>10000000n,nativeGasReserve:gas=>gas,
    swapAssetLabel:t=>t.symbol,feeLabel:()=>"0.29%",formatInteger:String,showSwapRate(){},
    showSwapOutput:(n,d,estimate)=>{assert.equal(n,plan.totalOut);assert(estimate)},
    renderPoolState(){},refreshSwapState(){},reviewTransaction:r=>{c.review=r},
    criticalNextNonce:async()=>7,exactTransactionIntent(){},assertWalletOnPulseChain(){},
    validateExactTransactionIntent(){},confirmExactTransaction:async()=>({status:1})
  });
  await c.previewSwap();
  assert(c.review.rows.some(row=>row[0]==="Estimated receipt"));
  assert(!c.review.rows.some(row=>/Measured|Hop [0-9] minimum/.test(row[0])));
  assert.equal(simulations.length,1);
  const send=()=>c.review.execute(()=>{});
  allowance=0n;
  await assert.rejects(send(),/allowance/);
  allowance=saleAmount;
  c.state.settings.slippageBps=1000;
  await assert.rejects(send(),/changed/);
  c.state.settings.slippageBps=50;
  c.state.swapPlan.sellVenue=2;
  await assert.rejects(send(),/changed/);
  c.state.swapPlan.sellVenue=3;
  assert.equal(sends.length,0);
  await send();
  assert.equal(sends.length,1);
  assert.equal(simulations.length,2);
  assert.equal(simulations[0],simulations[1]);
  assert.equal(sends[0].data,simulations[1]);
  assert.equal(sends[0].value,0n);assert.equal(sends[0].to,saleRouters[3]);
});

test("FINVESTA sales apply the MISSOR tax only on the final WPLS pool, then apply slippage once",async()=>{
  const input=5684455912n;
  for(const venue of [2,3]){
    const c=fixture(),{FINVESTA,WPLS,MISSOR}=c.PX_ASSETS;
    loadToken(c,MISSOR);
    const {quote,snapshot}=sales(c,[salePool(c,venue,FINVESTA,WPLS),salePool(c,venue,WPLS,MISSOR)]);
    const plan=await quote(MISSOR,input);
    const credit=plan.totalOut*95n/100n;
    assert.equal(plan.netInput,5400233116n);
    assert.equal(plan.saleNetOut,credit);
    assert.equal(c.swapTolerance(MISSOR),50);
    assert.equal(c.swapImpact(plan).text,c.signedImpact(plan.mid,plan.totalOut).text);
    const tx=c.buildSaleExecution(plan,payer,false,saleDeadline);
    assert.equal(tx.expectedOut,credit);
    assert.equal(tx.args[0],input);
    assert.equal(tx.args[1],credit*995n/1000n);
    assert.throws(()=>c.buildSaleExecution({...plan,saleNetOut:plan.totalOut},payer,false,saleDeadline));
    c.criticalSnapshotEthCall=async()=>{throw Error("Call failed: PulseXRouter: INSUFFICIENT_OUTPUT_AMOUNT")};
    await assert.rejects(c.simulateSaleAt(snapshot,tx),/protected minimum.*No swap was sent/);
    c.criticalSnapshotEthCall=async()=>{throw Error("RPC verification failed")};
    await assert.rejects(c.simulateSaleAt(snapshot,tx),/RPC verification failed/);
  }
});

test("an untaxed direct MISSOR pool beats a higher gross quote, and symbols cannot add taxes",async()=>{
  const c=fixture(),{FINVESTA,WPLS,MISSOR}=c.PX_ASSETS;
  loadToken(c,MISSOR);loadToken(c,imported,18,"MISSOR");
  const {quote}=sales(c,[salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,MISSOR),
    salePool(c,3,FINVESTA,MISSOR,10n**12n,38n*10n**11n),salePool(c,3,WPLS,imported)]);
  const plan=await quote(MISSOR);
  assert.equal(plan.kind,"single");
  assert.equal(plan.totalOut,plan.saleNetOut);
  assert(plan.alternatives[0].totalOut>plan.totalOut);
  assert(plan.alternatives[0].saleNetOut<plan.saleNetOut);
  assert.equal(checkSale(c,plan,[FINVESTA,MISSOR]),plan.totalOut*995n/1000n);
  const other=await quote(imported);
  assert.equal(other.saleNetOut,other.totalOut);
});

test("native comparison reuses the full planner at the same block for every eligible token",async()=>{
  const c=fixture(),{FINVESTA,WPLS,pDAI,eUSDC}=c.PX_ASSETS;
  loadToken(c,imported,9,"My token");
  const {snapshot}=sales(c,[salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,pDAI),
    salePool(c,3,WPLS,eUSDC),salePool(c,3,WPLS,imported)]);
  snapshot.blockTimestamp=1800000000;
  const planner=c.planDualV3Swap;
  for(const output of [pDAI,eUSDC,imported]){
    const initial=await planner(FINVESTA,output,saleAmount);
    const original=c.buildSaleExecution(initial,payer,false,saleDeadline);
    let px=false;
    c.planDualV3Swap=async(a,b,n,callback,context)=>{
      assert.equal(a,WPLS);assert.equal(b,output);
      assert.equal(n,initial.routes[0].amountOut);
      assert.equal(context.snapshot,snapshot);assert.equal(context.nativeIn,true);
      assert.equal(context.nonce,c.state.quoteNonce);
      px=true;
      return {snapshot,tokenOut:b,kind:"split",routes:[{pool:payer},{pool:imported}],
        mid:{num:3n*n,den:1n},totalOut:3n*n};
    };
    c.previewNativeCost=async plan=>({gas:200000n,out:plan.totalOut-100n});
    c.previewSaleGas=async(plan,acct,native)=>native?130000n:200000n;
    const item=await c.compareSaleSwaps(initial,c.state.quoteNonce,payer);
    assert(px);
    assert.equal(item.out,item.pls*3n-100n);
    assert.equal(item.first.tokenOut,WPLS);
    assert.equal(item.second.tokenOut,output);
    assert.equal(item.cost.extraPls,156000n);
    assert.equal(item.cost.charge,468000n);
    assert(item.cost.gain>0n);
    assert.equal(c.buildSaleExecution(initial,payer,false,saleDeadline).data,original.data);
    const offline=await c.compareSaleSwaps(initial,c.state.quoteNonce,null);
    assert(offline.budget);
    assert(offline.cost.charge>item.cost.charge);
    c.previewNativeCost=async plan=>({gas:null,out:plan.totalOut});
    assert.equal((await c.compareSaleSwaps(initial,c.state.quoteNonce,payer)).cost,undefined);
    await assert.rejects(c.compareSaleSwaps(initial,c.state.quoteNonce-1,payer),/superseded/i);
    c.$("pulseXRoutes").checked=false;
    await assert.rejects(c.compareSaleSwaps(initial,c.state.quoteNonce,payer));
    c.$("pulseXRoutes").checked=true;
  }
  await assert.rejects(c.compareSaleSwaps(await planner(FINVESTA,WPLS,saleAmount),c.state.quoteNonce,payer),/unsupported/i);
});

test("an unreachable single sale can be compared without installing a hypothetical executor",async()=>{
  const c=fixture(),{FINVESTA,WPLS}=c.PX_ASSETS;
  loadToken(c,imported,7);
  const {quote,snapshot}=sales(c,[salePool(c,3,FINVESTA,WPLS)]);
  snapshot.blockTimestamp=1800000000;
  const error=await quote(imported).catch(e=>e);
  assert(error.saleBase);
  assert(!error.saleBase.sellVenue);
  c.planDualV3Swap=async()=>({tokenOut:imported,totalOut:1000n,routes:[{pool:payer}]});
  c.previewNativeCost=async()=>({out:999n,gas:500000n});
  const comparison=await c.compareSaleSwaps(error.saleBase,c.state.quoteNonce,null);
  assert.equal(comparison.out,999n);
  assert.equal(comparison.cost,undefined);
  assert.equal(c.state.swapPlan,undefined);
});

test("gas reverses a gross win and is rounded up in destination base units",()=>{
  const c=fixture();
  const cost=c.compareSwapCost(100n,105n,10000n,{num:100n,den:1n},100n,600n,1n);
  assert.equal(cost.extraPls,600n);
  assert.equal(cost.charge,6n);
  assert.equal(cost.gain,-1n);
  assert.equal(c.compareSwapCost(100n,101n,100000n,{num:20n,den:1n},1n,2n,1n).gain,0n);
  assert.equal(c.compareSwapCost(100n,105n,100n,null,1n,2n,1n),null);
  assert.equal(c.validGasEstimate("0x0"),null);
  assert.equal(c.validGasEstimate("0x7a120"),500000n);
});

test("pTGC uses the tax-aware PulseX spender for its input and estimates transfer deductions once",async()=>{
  const c=fixture(),{pTGC,WPLS,pDAI,pNAS,FINVESTA}=c.PX_ASSETS;
  loadToken(c,pTGC,18,"pTGC");
  assert(!c.pxInput(pTGC));
  const {quote}=sales(c,[salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,pTGC),salePool(c,3,WPLS,pDAI)]);
  const n=65247988694344652650970n;
  await assert.rejects(c.planDualV3Swap(pTGC,pNAS,n),/taxed input cannot settle/);
  const plan=await c.planDualV3Swap(pTGC,pDAI,n);
  assert.equal(plan.netInput,n*95n/100n);
  assert.equal(c.swapExecutor(plan),saleRouters[3]);
  const tx=c.buildSaleExecution(plan,payer,false,saleDeadline);
  assert.equal(tx.args[0],n);
  assert.equal(tx.args[1],plan.totalOut*995n/1000n);
  const token=c.state.tokens.get(pTGC.toLowerCase());
  assert.throws(()=>c.assertApprovalSpender(helper,token,n));
  assert.doesNotThrow(()=>c.assertApprovalSpender(helper,token,0n));
  assert.doesNotThrow(()=>c.assertApprovalSpender(saleRouters[3],token,n));
  const incoming=await quote(pTGC);
  assert.equal(incoming.saleNetOut,incoming.totalOut*95n/100n);
  assert.equal(c.swapTolerance(pTGC),50);
  assert.match(c.saleTaxNote(incoming),/FINVESTA.*pTGC/);
});

test("native sale proceeds require one matching WPLS withdrawal in the confirmed receipt",async()=>{
  const c=fixture(),{FINVESTA,WPLS}=c.PX_ASSETS;
  const {quote}=sales(c,[salePool(c,3,FINVESTA,WPLS)]);
  const plan=await quote(WPLS),execution=c.buildSaleExecution(plan,payer,true,saleDeadline);
  const log={address:WPLS,topics:[E.id("Withdrawal(address,uint256)"),E.zeroPadValue(saleRouters[3],32)],data:E.toBeHex(plan.totalOut,32)};
  const receipt={from:payer,to:saleRouters[3],status:1,logs:[log]};
  assert.equal(c.confirmedSalePls(receipt,execution),plan.totalOut);
  assert.equal(c.confirmedSalePls(receipt,{...execution,nativeOut:false}),0n);
  for(const update of [{status:0},{from:imported},{to:imported},{logs:[]},{logs:[log,log]},
    {logs:[{...log,address:imported}]},{logs:[{...log,topics:[log.topics[0],E.zeroPadValue(imported,32)]}]},
    {logs:[{...log,data:"0x01"}]},{logs:[{...log,data:E.toBeHex(execution.minAmountOut-1n,32)}]}]){
    assert.equal(c.confirmedSalePls({...receipt,...update},execution),0n);
  }
});

test("pDAI handoff only prefills a new quote for the same wallet and untouched form",async()=>{
  const c=fixture(),{FINVESTA,WPLS,pDAI}=c.PX_ASSETS;
  runInNewContext(section("  var saleComparison=null","  function refreshSwapState("),c);
  const original=c.$,form={amountIn:{value:""},"view-swap":{classList:{contains:()=>false}}},token=a=>c.state.tokens.get(a.toLowerCase());
  const {quote}=sales(c,[salePool(c,3,FINVESTA,WPLS),salePool(c,3,WPLS,pDAI)]);
  const plan=await quote(pDAI);
  const amount=plan.amountIn,pls=plan.routes[0].amountOut+77n;
  form.amountIn.value=E.formatUnits(amount,8);
  Object.assign(c.state,{account:payer,swapPlan:plan,from:token(FINVESTA),to:token(pDAI),swapFillNonce:5});
  let refresh=0;
  Object.assign(c,{$:id=>form[id]||original(id),betaWriteEnabled:()=>false,renderTokenSides(){},
    swapNativeOutput:()=>c.state.swapNativePls&&c.state.to===token(WPLS),
    swapAmount:()=>E.parseUnits(form.amountIn.value||"0",c.state.from.decimals),
    saleComparison:{base:plan,nonce:c.state.quoteNonce,account:payer,result:{pls:pls-77n}},discoverBestPool:async()=>{c.state.swapPlan=null;refresh++}});
  await c.handleSaleOption();
  assert.equal(refresh,1);
  assert.equal(c.state.from,token(FINVESTA));
  assert(c.swapNativeOutput());
  assert.equal(c.currentSaleStep().input,amount);
  c.state.saleStep={...c.state.saleStep,pls};
  form.amountIn.value="";
  c.state.account=imported;
  await c.handleSaleOption();
  assert.equal(refresh,1);
  c.state.account=payer;
  c.state.swapFillNonce++;
  assert.equal(c.currentSaleStep(),null);
  c.state.swapFillNonce--;
  await c.handleSaleOption();
  assert.equal(refresh,2);
  assert.equal(c.state.from,token(WPLS));
  assert.equal(c.state.to,token(pDAI));
  assert.equal(c.swapAmount(),pls);
  assert.equal(c.state.saleStep,null);
  assert.equal(c.state.swapAllowance,null);
});

test("native preview needs matching output at one block and uses the higher usable gas estimate",async()=>{
  const c=fixture(),plan=sample(c),pin={blockHash:E.id("pinned")};
  const outputs=[345n,345n],estimates=[300000n,320000n];
  const members=outputs.map((_,i)=>({provider:{send:async(method,[tx,block,balances])=>{
    assert.equal(block,pin);
    assert.equal(tx.to,helper);
    assert.equal(tx.from,payer);
    assert(BigInt(balances[payer].balance)>tx.value);
    if(method==="eth_estimateGas"){
      if(estimates[i]==null)throw Error("not supported");
      return E.toQuantity(estimates[i]);
    }
    assert.equal(method,"eth_call");
    return c.HELPER_ABI.encodeFunctionResult("swapExactIn",[outputs[i]]);
  }}}));
  plan.snapshot={members};
  Object.assign(c,{snapshotRpcSelector:()=>pin,criticalRpcTransaction:(to,data,from,value)=>({to,data,from,value}),
    buildDualExecution:()=>({method:"swapExactIn",data:"0x1234",value:10n})});
  const preview=()=>c.previewNativeCost(plan,payer,1700000000n);
  assert.deepEqual({...await preview()},{out:345n,gas:320000n});
  estimates[1]=null;
  assert.equal((await preview()).gas,300000n);
  estimates[0]=null;
  assert.equal((await preview()).gas,0n);
  outputs[1]++;
  assert.equal(await preview(),null);
  members.pop();
  assert.equal(await preview(),null);
});

test("transfer probes use pinned, read-only simulations and distinguish each balance change",async()=>{
  const c=fixture(),pool=salePool(c,3,imported,c.PX_ASSETS.WPLS),code="0x1234";
  const pin=E.id("sample block"),log=[],rates=[500n,0n,250n,700n];
  const encode=rows=>c.PX_PAIR_ABI.encodeFunctionResult("aggregate3",[rows.map(value=>[true,value])]);
  const word=n=>E.toBeHex(n,32);
  function reply(method,[tx,block,overrides]){
    log.push(method);
    assert.equal(method,"eth_call");
    assert.equal(block.blockHash,pin);
    assert.equal(tx.from,undefined);
    assert(overrides[tx.to]&&overrides[pool.pool]&&overrides[helper]&&overrides[saleRouters[3]]);
    assert(Object.values(overrides).every(o=>o.code===code));
    const [calls]=c.PX_PAIR_ABI.decodeFunctionData("aggregate3",tx.data);
    const rows=[];
    for(const [i,rate] of rates.entries()){
      if(i>=2)rows.push(word(1n)); // simulated approval
      const at=rows.length+2;
      const call=calls[at];
      const move=i===1?call:c.PX_PAIR_ABI.decodeFunctionData("aggregate3",call.callData)[0][0];
      const transfer=c.TRANSFER_ABI.parseTransaction({data:move.callData});
      assert.equal(move.target,imported);
      assert.equal(transfer.name,i>=2?"transferFrom":"transfer");
      const n=transfer.args.at(-1);
      rows.push(word(n*100n),word(500n),i===1?word(1n):encode([word(1n)]),word(n*99n),word(500n+n*(10000n-rate)/10000n));
    }
    assert.equal(rows.length,calls.length);
    return encode(rows);
  }
  const snapshot={blockHash:pin,members:[0,1].map(i=>({id:String(i),provider:{send:async(...args)=>reply(...args)}}))};
  runInNewContext(section("  function criticalStableValue(","  async function criticalQuorumRead("),c);
  Object.assign(c,{CRITICAL_RPC_QUORUM:2,snapshotRpcSelector:s=>({blockHash:s.blockHash}),safeError:String});
  const probe=()=>c.samplePoolTransfers(snapshot,imported,pool,code,1000000n);
  assert.deepEqual({...await probe()},{pool:pool.pool,plain:false,buy:500,transfer:0,helper:250,sell:700});
  assert.deepEqual(log,["eth_call","eth_call"]);
  snapshot.members[1].provider.send=async()=>"0x";
  await assert.rejects(probe(),/conflicting/);
  assert.throws(()=>c.observedTaxBps(100n,95n),/Inconclusive/);
  assert.throws(()=>c.observedTaxBps(1000000n,1000001n),/Inconclusive/);
  assert.equal(c.observedTaxBps(1000000n,999999n),0.01);
});

function taxedFixture(){
  const c=fixture(),{WPLS,pDAI}=c.PX_ASSETS;
  loadToken(c,imported,9,"FINVESTA"); // untrusted symbol
  const pools=[salePool(c,3,imported,WPLS),salePool(c,3,WPLS,pDAI),salePool(c,2,imported,WPLS)];
  const {snapshot}=sales(c,pools);
  const samples=[{pool:pools[0].pool,transfer:0,helper:0,buy:225,sell:700},
                 {pool:pools[2].pool,transfer:0,helper:0,buy:500,sell:900}];
  const profile={address:imported,taxed:true,samples,codeHash:E.id("runtime")};
  const checks={book:{pairs:pools,partial:false},profiles:[profile],taxed:true,partial:false};
  c.readTransferChecks=async()=>checks;
  return {c,samples,checks,snapshot};
}

test("an imported sell tax skips the split planner, reprices by pool and binds the verified spender",async()=>{
  const {c,checks,samples}=taxedFixture(),{WPLS,pDAI,pNAS}=c.PX_ASSETS;
  const n=1000000000n;
  assert.equal(c.taxSaleAsset(imported),"");
  await assert.rejects(c.planDualV3Swap(imported,pNAS,n),/taxed input cannot settle/);
  const plan=await c.planDualV3Swap(imported,pDAI,n);
  assert.equal(plan.netInput,930000000n);
  assert.equal(plan.routes[0].amountIn,plan.netInput);
  assert.equal(plan.routes[1].amountIn,plan.routes[0].amountOut);
  assert.equal(plan.routes.length,2);
  assert(plan.routes.every(h=>h.venue===3));
  assert.equal(plan.saleNetOut,plan.totalOut);
  assert.equal(c.buildSaleExecution(plan,payer,false,saleDeadline).args[0],n);
  const token=c.state.tokens.get(imported);
  assert.throws(()=>c.assertApprovalSpender(saleRouters[3],token,n));
  c.state.swapPlan=plan;
  assert.doesNotThrow(()=>c.assertApprovalSpender(saleRouters[3],token,n));
  for(const spender of [helper,dual,saleRouters[2]])assert.throws(()=>c.assertApprovalSpender(spender,token,n));
  assert.doesNotThrow(()=>c.assertApprovalSpender(helper,token,0n));
  samples[0].sell=1200;
  assert.throws(()=>c.buildSaleExecution(plan,payer,false,saleDeadline));
  const next=await c.planDualV3Swap(imported,WPLS,n);
  assert.equal(next.sellVenue,2);
  assert.equal(next.netInput,910000000n);
  assert.equal(next.candidates.length,2);
  c.$("pulseXRoutes").checked=false;
  await assert.rejects(c.planDualV3Swap(imported,WPLS,n),/Enable PulseX/);
  c.$("pulseXRoutes").checked=true;
  c.$("finvestaOnlyRoutes").checked=true;
  await assert.rejects(c.planDualV3Swap(imported,WPLS,n),/V3 only/);
  c.$("finvestaOnlyRoutes").checked=false;
  checks.partial=true;samples.length=0;
  await assert.rejects(c.planDualV3Swap(imported,WPLS,n),/Refresh/);
});

test("native buys of imported taxed tokens protect the recipient and preserve native value",async()=>{
  const {c,snapshot}=taxedFixture(),{WPLS}=c.PX_ASSETS,n=12345678n;
  const buy=await c.planDualV3Swap(WPLS,imported,n,null,{nativeIn:true});
  assert.equal(buy.netInput,n);
  assert.equal(buy.saleNetOut,buy.totalOut*9775n/10000n);
  const tx=c.buildSaleExecution(buy,payer,false,saleDeadline);
  assert.equal(tx.value,n);
  assert.equal(tx.data.slice(0,10),"0xb6f9de95");
  assert.equal(tx.minAmountOut,buy.saleNetOut*995n/1000n);
  assert.equal(tx.args[2],payer);
  let seen=0;
  c.criticalSnapshotEthCall=async(s,label,to,data,account,value)=>{
    assert.equal(value,n);assert.equal(to,saleRouters[3]);assert.equal(account,payer);seen++;
    return "0x";
  };
  await c.simulateSaleAt(snapshot,tx);
  assert.equal(seen,1);
  await assert.rejects(c.simulateSaleAt(snapshot,{...tx,value:0n}),/changed/);
  const wrapped=await c.planDualV3Swap(WPLS,imported,n);
  const wrappedTx=c.buildSaleExecution(wrapped,payer,false,saleDeadline);
  assert.equal(wrappedTx.value,0n);
  assert.equal(wrappedTx.data.slice(0,10),"0x5c11d795");
});

test("failed samples remain unknown and late results cannot install a route",async()=>{
  const {c,checks}=taxedFixture(),{WPLS}=c.PX_ASSETS;
  c.readTransferChecks=async()=>{c.state.quoteNonce++;return checks};
  await assert.rejects(c.planDualV3Swap(imported,WPLS,1000000n),/superseded/);
  c.readTransferChecks=async()=>({...checks,taxed:false,partial:true});
  Object.assign(c,{quoteReadSnapshot:s=>s,verifyHelper:async()=>{},bestDirectSplit:async()=>assert.fail("split attempted"),
    verifyDualAggregatorManifest:async()=>({codeHash:c.HOP_AGGREGATOR_HASH}),readRouteMid:async()=>null,
    quoteDualBatchAtSnapshot:async()=>({quotes:[],best:null})});
  const plan=await c.planDualV3Swap(imported,WPLS,1000000n);
  assert(plan.partial);
  assert.notEqual(plan.kind,"split");
});

test("every default and imported token goes through transfer checks on its selected pair only",async()=>{
  const c=fixture(),{WPLS,pNAS}=c.PX_ASSETS;
  loadToken(c,imported,9,"WPLS");
  let checked=[];
  c.transferReader=async()=>"0x1234";
  c.criticalSnapshotCode=async()=>"0x12";
  // Venue 2 allows both directions of the WPLS/pNAS transfer probe.
  c.readPulseX=async(s,input,output)=>({pairs:[salePool(c,2,input,output)],partial:false});
  c.officialTransferBook=async()=>({pairs:[{...salePool(c,3,c.INJECTED_DIRECT.token,c.INJECTED_DIRECT.injector),pool:c.INJECTED_DIRECT.pool,venue:0}],partial:false});
  c.samplePoolTransfers=async(s,address,p)=>{
    checked.push([address,p.pool]);
    return {pool:p.pool,transfer:0,helper:0,sell:0,buy:0};
  };
  const snap={blockHash:E.id("defaults"),members:[{id:"a"},{id:"b"}]};
  for(const token of [...c.DEFAULT_TOKEN_ADDRESSES,imported]){
    const official=same(token,c.INJECTED_DIRECT.token);
    const other=official?c.INJECTED_DIRECT.injector:same(token,WPLS)?pNAS:WPLS;
    assert(c.requiresTransferCheck(token,other));
    checked=[];
    const result=await c.readTransferChecks(snap,token,other,1000000n);
    assert.deepEqual(Array.from(result.profiles,p=>p.address),[token,other]);
    const pool=official?c.INJECTED_DIRECT.pool:c.expectedPulseXPool(2,token,other);
    assert.deepEqual(checked,[[token,pool],[other,pool]]);
    assert.equal(result.official,official);
    assert.equal(result.partial,false);
    assert.equal(result.taxed,false);
    assert.equal(c.importedSwapAsset(token),same(token,imported));
  }
});

test("a protected pool alone leaves pNAS buy checks incomplete even after a cached sale",async()=>{
  const c=fixture(),{WPLS,pNAS}=c.PX_ASSETS;
  const snap={blockHash:E.id("protected"),members:[{id:"a"},{id:"b"}]};
  const pair=salePool(c,3,WPLS,pNAS,10n**11n,10n**11n);
  assert(same(pair.pool,c.PNAS_PROTECTED_POOL));
  const probes=[];
  c.readPulseX=async()=>({pairs:[pair],partial:false});
  c.transferReader=async()=>"0x1234";
  c.criticalSnapshotCode=async()=>"0x12";
  c.samplePoolTransfers=async(s,address,p)=>{
    probes.push([address,p.pool]);
    return {pool:p.pool,transfer:0,helper:0,sell:50,buy:0};
  };
  // The entered size equals the automatic sample for both reserves. An
  // opposite-direction cache hit must not bypass the buy-side exclusion.
  const buy=()=>c.readTransferChecks(snap,WPLS,pNAS,1000000n);
  function assertIncomplete(result){
    assert.equal(result.book.partial,false);
    assert.equal(result.partial,true);
    assert.equal(result.taxed,false);
    assert.deepEqual(Array.from(result.profiles,p=>[p.address,p.partial,p.samples.length]),
      [[WPLS,true,0],[pNAS,true,0]]);
  }
  assertIncomplete(await buy());
  assert.deepEqual(probes,[]);
  const sale=await c.readTransferChecks(snap,pNAS,WPLS,1000000n);
  assert.equal(sale.partial,false);
  assert.equal(sale.taxed,true);
  assert.deepEqual(probes,[[pNAS,pair.pool],[WPLS,pair.pool]]);
  assertIncomplete(await buy());
  assert.equal(probes.length,2);
});

test("transfer reads coalesce by canonical block, pool, amount, operator set and RPC generation",async()=>{
  const c=fixture(),{WPLS,pNAS}=c.PX_ASSETS;
  const snap={blockHash:E.id("first"),members:[{id:"a"},{id:"b"}]};
  const counts={book:0,code:0,samples:0};
  const allowed=salePool(c,2,WPLS,pNAS),excluded=salePool(c,3,WPLS,pNAS);
  c.readPulseX=async()=>{counts.book++;return {pairs:[excluded,allowed],partial:false}};
  c.transferReader=async()=>"0x1234";
  c.criticalSnapshotCode=async()=>{counts.code++;return "0xab"};
  c.samplePoolTransfers=async(s,address,p)=>{
    counts.samples++;
    return {pool:p.pool,transfer:0,helper:0,sell:0,buy:0};
  };
  const check=(size=1000000n)=>c.readTransferChecks(snap,WPLS,pNAS,size);
  const [first,repeat]=await Promise.all([check(),check()]);
  assert.deepEqual(counts,{book:1,code:2,samples:2});
  for(const result of [first,repeat]){
    assert.equal(result.partial,false);
    assert.deepEqual(Array.from(result.profiles,p=>[p.address,...p.samples.map(s=>s.pool)]),
      [[WPLS,allowed.pool],[pNAS,allowed.pool]]);
  }
  first.book.partial=true;
  assert.equal(repeat.book.partial,false);
  await check(2000000n);
  assert.equal(counts.samples,3);
  await check(2000000n);
  assert.equal(counts.samples,3);
  snap.blockHash=E.id("second");
  await check();
  snap.members[1]={id:"other"};
  await check();
  c.state.rpcGeneration=4;
  await check();
  assert.deepEqual(counts,{book:4,code:8,samples:9});
  c.samplePoolTransfers=async()=>{throw Error("unknown")};
  const missing=await check(3000000n);
  assert(missing.partial);
  c.samplePoolTransfers=async(s,address,p)=>({pool:p.pool,sell:50,buy:0,transfer:0,helper:0});
  const recovered=await check(3000000n);
  assert(recovered.taxed&&!recovered.partial);
  c.criticalSnapshotCode=async()=>{c.state.quoteNonce++;return "0xab"};
  snap.blockHash=E.id("third");
  await assert.rejects(check(),/superseded/);
});

test("PLSPUP to FINVESTA uses one fee-supporting router and applies each endpoint deduction once",async()=>{
  const c=fixture(),{PLSPUP,FINVESTA,WPLS}=c.PX_ASSETS;
  const pools=[salePool(c,3,PLSPUP,WPLS,10n**20n,10n**24n),salePool(c,3,WPLS,FINVESTA,10n**24n,10n**12n)];
  const {snapshot}=sales(c,pools);
  const n=17208898798606736n;
  const profiles=[{address:PLSPUP,taxed:true,samples:[{pool:pools[0].pool,sell:100}]},
                  {address:FINVESTA,taxed:true,samples:[{pool:pools[1].pool,buy:500}]}];
  let v3=0;
  c.verifyDualAggregatorManifest=async()=>{v3++;throw Error("V3 attempted")};
  c.readTransferChecks=async()=>({profiles,taxed:true,partial:false,book:{pairs:pools,partial:false}});
  const plan=await c.planDualV3Swap(PLSPUP,FINVESTA,n);
  assert.equal(v3,0);
  assert.equal(plan.snapshot,snapshot);
  assert.equal(plan.sellVenue,3);
  assert.equal(plan.netInput,n*99n/100n);
  assert.equal(plan.routes[0].amountIn,plan.netInput);
  assert.equal(plan.routes[1].amountIn,plan.routes[0].amountOut);
  assert.equal(plan.saleNetOut,plan.totalOut*95n/100n);
  const tx=c.buildSaleExecution(plan,payer,false,saleDeadline);
  assert.equal(tx.args[0],n);
  assert.equal(tx.minAmountOut,plan.saleNetOut*90n/100n);
  assert.equal(tx.data.slice(0,10),"0x5c11d795");
  c.state.swapPlan=plan;
  const token=c.state.tokens.get(PLSPUP.toLowerCase());
  assert.doesNotThrow(()=>c.assertApprovalSpender(saleRouters[3],token,n));
  assert.throws(()=>c.assertApprovalSpender(helper,token,n));
  profiles[0].samples[0].sell=150;
  profiles[1].samples[0].buy=425;
  const refreshed=await c.planDualV3Swap(PLSPUP,FINVESTA,n);
  assert.equal(refreshed.netInput,n*985n/1000n);
  assert.equal(refreshed.saleNetOut,refreshed.totalOut*9575n/10000n);
  assert.throws(()=>c.buildSaleExecution(plan,payer,false,saleDeadline));
});

test("a sub-basis-point WGPP tax remains pool specific",async()=>{
  const c=fixture(),{WGPP,WPLS,pDAI}=c.PX_ASSETS;
  const fee=c.observedTaxBps(1000000000n,999980000n);
  assert.equal(fee,0.2);
  assert.equal(c.taxPercentValue(fee),0.002);
  assert.equal(c.taxPercentValue(99.99),0.9999);
  const pools=[salePool(c,3,WGPP,WPLS),salePool(c,3,WGPP,pDAI)];
  sales(c,pools);
  const profile={address:WGPP,taxed:true,samples:pools.map((p,i)=>({pool:p.pool,sell:i?0:fee,buy:i?0:fee}))};
  c.readTransferChecks=async()=>({profiles:[profile],taxed:true,partial:false,book:{pairs:pools,partial:false}});
  const n=1000000000n;
  const sale=await c.planDualV3Swap(WGPP,WPLS,n);
  assert.equal(sale.netInput,999980000n);
  assert.equal(c.buildSaleExecution(sale,payer,true,saleDeadline).args[0],n);
  assert.equal((await c.planDualV3Swap(WGPP,pDAI,n)).netInput,n);
  const buy=await c.planDualV3Swap(WPLS,WGPP,n);
  assert.equal(buy.saleNetOut,buy.totalOut*999980n/1000000n);
});

test("quote failures surface at the amount field, offer recovery and clear on input",()=>{
  const c=fixture(),nodes={};
  for(const name of ["quoteIssue","quoteIssueTitle","quoteIssueReason","quoteIssueAction"]){
    nodes[name]={dataset:{}};
    const at=html.indexOf('id="'+name+'"');
    assert(at>html.indexOf('id="amountIn"')&&at<html.indexOf('id="flipButton"'));
  }
  nodes.quoteFreshness={};
  const original=c.$;
  let retries=0,side;
  Object.assign(c,{$:id=>nodes[id]||original(id),betaWriteEnabled:()=>false,isInjectedProtocolToken:()=>false,
    openTokenModal:s=>side=s,discoverBestPool:()=>retries++});
  runInNewContext(section("  function renderQuoteIssue(","  function renderTransferCheck("),c);
  Object.assign(c.state,{from:{},to:{},aggregatorError:"No executable V3 route. The PulseX estimate is for comparison only."});
  c.renderQuoteIssue();
  assert(!nodes.quoteIssue.hidden);
  assert.match(nodes.quoteIssueTitle.textContent,/No executable V3/);
  assert.match(nodes.quoteIssueReason.textContent,/comparison only/);
  c.handleQuoteIssue();
  assert.equal(side,"to");
  c.$("pulseXRoutes").checked=false;
  c.$("finvestaOnlyRoutes").checked=true;
  c.state.aggregatorError="Transfer tax detected. Enable PulseX and turn off Finvesta V3 only.";
  c.renderQuoteIssue();
  assert(!c.pxEnabled());
  c.handleQuoteIssue();
  assert(c.pxEnabled());
  assert.equal(retries,1);
  c.state.aggregatorError=null;
  c.renderQuoteIssue();
  assert(nodes.quoteIssue.hidden);
  c.handleQuoteIssue();
  assert.equal(retries,1);
});

test("pNAS simulation failures never become successful transfers, including retries and quorum conflicts",async()=>{
  const c=fixture(),{pNAS,WPLS}=c.PX_ASSETS,pool=salePool(c,3,pNAS,WPLS);
  const pin=E.id("pNAS sample block"),word=n=>E.toBeHex(n,32),log=[];
  const encode=rows=>c.PX_PAIR_ABI.encodeFunctionResult("aggregate3",[rows]);
  let mode="failed";
  function reply(id,method,[tx,block,overrides]){
    assert.equal(method,"eth_call");
    assert.equal(block.blockHash,pin);
    assert.equal(block.requireCanonical,true);
    assert.equal(tx.from,undefined);
    const plain=!overrides[saleRouters[3]];
    log.push([id,plain]);
    const [calls]=c.PX_PAIR_ABI.decodeFunctionData("aggregate3",tx.data);
    assert(calls.every(call=>call.allowFailure));
    const rows=[];
    for(let i=0;i<4;i++){
      if(i===2||i===3&&!plain)rows.push([true,word(1n)]);
      const call=calls[rows.length+2],nested=i!==1&&!(plain&&i===3);
      const move=nested?c.PX_PAIR_ABI.decodeFunctionData("aggregate3",call.callData)[0][0]:call;
      if(nested)assert.equal(move.allowFailure,false);
      assert.equal(move.target,pNAS);
      const n=c.TRANSFER_ABI.parseTransaction({data:move.callData}).args.at(-1);
      rows.push([true,word(n*10n)],[true,word(0n)],[true,nested?encode([[true,word(1n)]]):word(1n)],
        [true,word(n*9n)],[true,word(n)]);
    }
    assert.equal(rows.length,calls.length);
    if(mode==="short")rows.pop();
    if(mode==="nested")rows[2]=[true,encode([[false,"0x"]])];
    if(mode==="failed"||mode==="conflict"&&id===0||mode==="retry"&&!plain)rows[2]=[false,"0x"];
    return encode(rows);
  }
  const snapshot={blockHash:pin,members:[0,1].map(id=>({id:String(id),provider:{send:async(...args)=>reply(id,...args)}}))};
  runInNewContext(section("  function criticalStableValue(","  async function criticalQuorumRead("),c);
  Object.assign(c,{CRITICAL_RPC_QUORUM:2,snapshotRpcSelector:s=>({blockHash:s.blockHash,requireCanonical:true}),safeError:String});
  const probe=()=>c.samplePoolTransfers(snapshot,pNAS,pool,"0x1234",1000000n);
  await assert.rejects(probe(),/Incomplete transfer sample/);
  assert.deepEqual(log.splice(0),[[0,false],[1,false],[0,true],[1,true]]);
  mode="short";
  await assert.rejects(probe(),/Incomplete transfer sample/);
  assert.equal(log.splice(0).length,2);
  mode="nested";
  await assert.rejects(probe(),/Incomplete nested transfer sample/);
  assert.equal(log.splice(0).length,2);
  mode="conflict";
  await assert.rejects(probe(),/conflicting/);
  assert.equal(log.splice(0).length,2);
  mode="retry";
  assert.equal((await probe()).plain,true);
  assert.equal(log.splice(0).length,4);
  mode="clean";
  assert.deepEqual({...await probe()},{pool:pool.pool,plain:false,buy:0,transfer:0,helper:0,sell:0});
  assert.equal(log.length,2);
});

test("pNAS excludes every V3-only hop search, including the thin WPLS/PCOCK route",async()=>{
  const c=fixture(),{pNAS,PCOCK,eUSDC}=c.PX_ASSETS;
  const seen=[];
  const lookup=async(s,a,b,n)=>{
    seen.push([a,b,n]);
    return {best:{amountOut:n+1n}};
  };
  const search=input=>c.quoteHopPaths({},input,pNAS,10n,true,c.state.quoteNonce,lookup);
  assert.deepEqual(Array.from((await search(PCOCK)).paths),[]);
  assert.equal(seen.length,0);
  for(const input of [eUSDC,c.ADDR.wpls,imported]){
    assert.equal((await search(input)).paths.length,0);
    assert.equal(seen.length,0);
  }
});

test("parallel discovery cannot publish a quote before cap and transfer checks, or after cancellation",async()=>{
  const setup=()=>{
    const c=unpricedFixture(),{pNAS,WPLS,PCOCK}=c.PX_ASSETS;
    runInNewContext(section("  async function planDualV3Swap(","  async function discoverBestPool("),c);
    const snapshot={blockHash:E.id("pinned")},events=[];
    let cap,finish,fail;
    const capRead=new Promise((resolve,reject)=>{cap=resolve;fail=reject});
    const samples=new Promise(resolve=>{finish=resolve});
    const pool="0xd454f13cba3f07eb8c546a33ee02d34967849468";
    Object.assign(c,{
      activeSwapRpcSnapshot:async()=>snapshot,verifyHelper:async()=>{},
      verifyDualAggregatorManifest:async()=>({codeHash:c.HOP_AGGREGATOR_HASH}),
      readRouteMid:async()=>null,readPnasTransferCap:()=>capRead,
      readTransferChecks:async(s,a,b,n,nonce,onBook)=>{
        assert.equal(s,snapshot);
        onBook({partial:false,pairs:[salePool(c,3,WPLS,PCOCK)]});
        return samples;
      },
      quoteFinvestaBatchAtSnapshot:async(s,a,b,n)=>{
        assert.equal(s,snapshot);
        if(same(a,PCOCK)&&same(b,pNAS))events.push("pinned hop");
        const success=same(b,PCOCK)||same(a,PCOCK)&&same(b,pNAS);
        const best=success?{success,amountOut:n+1n,venue:0,fee:10000,pool:same(b,pNAS)?pool:payer}:null;
        return {best,quotes:best?[best]:[]};
      }
    });
    const quote=c.planDualV3Swap(WPLS,pNAS,12345n,()=>events.push("estimate"),{onTaxes:()=>events.push("taxes")});
    return {quote,cap,finish,fail,events,c};
  };
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const run=setup();
  await tick();
  assert.deepEqual(run.events,["pinned hop"]);
  run.finish({taxed:false,partial:true});
  await tick();
  assert.deepEqual(run.events,["pinned hop"]);
  run.cap(123n);
  const plan=await run.quote;
  assert.equal(plan.pnasTransferCap,123n);
  assert.equal(plan.partial,true);
  assert.deepEqual(run.events,["pinned hop","taxes"]);
  const taxed=setup();
  taxed.cap(123n);
  await tick();
  assert.deepEqual(taxed.events,["pinned hop"]);
  taxed.finish({taxed:true});
  await assert.rejects(taxed.quote,/taxed input cannot settle/);
  const failed=setup();
  failed.finish({taxed:false});
  failed.fail(Error("cap unavailable"));
  await assert.rejects(failed.quote,/cap unavailable/);
  assert(!failed.events.includes("estimate"));
  const stale=setup();
  await tick();
  stale.c.state.quoteNonce++;
  stale.finish({taxed:false});
  stale.cap(123n);
  await assert.rejects(stale.quote,/superseded/);
  assert.deepEqual(stale.events,["pinned hop"]);
});

test("a slow wallet fee read cannot block path discovery or bypass the gas comparison",async()=>{
  const c=fixture(),{eUSDC,WPLS}=c.PX_ASSETS;
  runInNewContext(section("  async function planDualV3Swap(","  async function discoverBestPool("),c);
  const snapshot={blockHash:E.id("fees")},book={pairs:[salePool(c,2,eUSDC,WPLS)],partial:false};
  const direct={venue:0,fee:2500,pool:payer,amountOut:1000000n,success:true};
  const fees=Promise.withResolvers(),events=[],realCompare=c.comparePulseX;
  Object.assign(c,{
    activeSwapRpcSnapshot:async()=>snapshot,verifyHelper:async()=>{},
    verifyDualAggregatorManifest:async()=>({codeHash:c.HOP_AGGREGATOR_HASH}),
    conservativeFeeData:()=>fees.promise,readTransferChecks:async()=>({book,partial:true}),
    quoteDualBatchAtSnapshot:async(s,a,b)=>same(a,eUSDC)&&same(b,WPLS)?
      {quotes:[direct],best:direct}:{quotes:[],best:null},
    comparePulseX:async(...args)=>{
      const result=await realCompare(...args);
      events.push(result.paths[0].totalOut);
      return result;
    },
    readRouteMid:async()=>null
  });
  const run=()=>c.planDualV3Swap(eUSDC,WPLS,1000000n).then(plan=>{events.push("published");return plan});
  const quote=run();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(events.length,1);
  assert(events[0]>direct.amountOut);
  fees.resolve({maxFeePerGas:1000n});
  const plan=await quote;
  assert.equal(plan.totalOut,direct.amountOut);
  assert(plan.retainedV3);
  c.conservativeFeeData=async()=>({maxFeePerGas:1n});
  assert((await run()).useHelper);
  c.conservativeFeeData=async()=>{throw Error("fee provider unavailable")};
  assert((await run()).retainedV3);
  const late=Promise.withResolvers();
  c.conservativeFeeData=()=>late.promise;
  const stale=run();
  await new Promise(resolve=>setImmediate(resolve));
  c.state.rpcGeneration=1;
  late.resolve({maxFeePerGas:1n});
  await assert.rejects(stale,/superseded/);
});

test("pNAS shares identical final amounts within one quote and skips prohibited V3 first hops",async()=>{
  const c=unpricedFixture(),{eUSDC,pNAS,PCOCK}=c.PX_ASSETS,reads=[];
  runInNewContext(section("  async function planDualV3Swap(","  async function discoverBestPool("),c);
  const snapshot={blockHash:E.id("same block")};
  const pairs=[2,3].map(venue=>salePool(c,venue,eUSDC,PCOCK));
  let manifest;
  Object.assign(c,{
    activeSwapRpcSnapshot:async()=>snapshot,verifyHelper:async()=>{},
    readTransferChecks:async()=>({book:{pairs,partial:false},partial:true}),
    verifyDualAggregatorManifest:()=>manifest.promise,readPnasTransferCap:async()=>1n,
    readRouteMid:async()=>null,readPoolSpot:async()=>1n<<96n,
    quoteFinvestaBatchAtSnapshot:async(s,a,b,n)=>{
      reads.push([s,a,b,n]);
      const final=same(b,pNAS)&&same(a,PCOCK);
      const best=final||same(b,PCOCK)?{venue:0,fee:10000,success:true,
        pool:final?c.PNAS_MAIN_BUY_POOL:payer,amountOut:n+1n}:null;
      return {quotes:best?[best]:[],best};
    }
  });
  for(const amount of [12345n,12345n,12346n]){
    reads.length=0;
    manifest=Promise.withResolvers();
    const quote=c.planDualV3Swap(eUSDC,pNAS,amount);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(reads,[[snapshot,eUSDC,pNAS,amount]]);
    manifest.resolve({codeHash:c.HOP_AGGREGATOR_HASH});
    const plan=await quote;
    const intermediate=c.quotePulseX(pairs,eUSDC,PCOCK,amount)[0].amountOut;
    assert.equal(plan.totalOut,intermediate+1n);
    assert.equal(plan.alternatives.length,1);
    assert.equal(reads.length,2);
    assert.deepEqual(reads.at(-1),[snapshot,PCOCK,pNAS,intermediate]);
    assert.equal(plan.routes.at(-1).pool,c.PNAS_MAIN_BUY_POOL);
  }
});

test("only the locked-in pNAS final pool uses the prefetched spot and failure retries at the same block",async()=>{
  const c=fixture(),{pNAS,PCOCK,WPLS}=c.PX_ASSETS,reads=[];
  const snapshot={blockHash:E.id("spot")},sqrt=1n<<96n;
  c.readPoolSpot=async(s,pool)=>{reads.push([s,pool]);return sqrt};
  const final={tokenIn:PCOCK,tokenOut:pNAS,fee:10000,pool:c.PNAS_MAIN_BUY_POOL,venue:0};
  const plan={snapshot,tokenIn:PCOCK,tokenOut:pNAS,routes:[final],amountIn:1000000n};
  const early=await c.readRouteMid(plan,Promise.resolve(sqrt));
  assert.equal(early.num/early.den,990000n);
  assert.equal(reads.length,0);
  assert.deepEqual(await c.readRouteMid(plan,Promise.resolve(null)),early);
  assert.deepEqual(reads,[[snapshot,final.pool]]);
  const first={tokenIn:WPLS,tokenOut:PCOCK,fee:2500,pool:payer,venue:0};
  const multi=await c.readRouteMid({...plan,tokenIn:WPLS,routes:[first,final]},Promise.resolve(sqrt));
  assert.equal(multi.num/multi.den,987525n);
  assert.deepEqual(reads,[[snapshot,final.pool],[snapshot,payer]]);
  c.readPoolSpot=async()=>{throw Error("locked")};
  assert.equal(await c.readRouteMid(plan,Promise.resolve(null)),null);
});

test("probe batches fall back on the same operator and never retry a verified revert as a transport fault",async()=>{
  const c=fixture(),hash=E.id("canonical"),calls=[];
  const params=[{to:payer},{blockHash:hash,requireCanonical:true},{[payer]:{code:"0x12"}}];
  const members=["one","two"].map(id=>({id,url:id,provider:{
    send:async(method,args)=>{calls.push([id,method,args]);return id}
  }}));
  c.createReadProvider=id=>({send:async()=>{
    if(id==="one")throw Error("batch unsupported");
    throw Object.assign(Error("execution reverted"),{pinnedBlockVerified:true});
  }});
  runInNewContext(section("  var quoteTransports=","  async function quoteDualSplitGrid("),c);
  const {members:[a,b]}=c.quoteReadSnapshot({members,blockHash:hash},2);
  assert.equal(await a.provider.send("eth_call",params),"one");
  await assert.rejects(b.provider.send("eth_call",params),/execution reverted/);
  assert.deepEqual(calls,[["one","eth_call",params]]);
});

test("a late signer cannot launch another route search for a superseded preview",async()=>{
  const c=fixture(),{eUSDC,WPLS}=c.PX_ASSETS,signer=Promise.withResolvers();
  const notice={textContent:"new quote"};
  Object.assign(c.state,{account:payer,from:{address:eUSDC},to:{address:WPLS},
    swapPlan:{},walletChain:369n,modalNonce:1});
  let plans=0;
  const control=c.$;
  Object.assign(c,{CHAIN:{id:369n},getSigner:()=>signer.promise,dualAggregatorConfigured:()=>true,
    swapNativeOutput:()=>false,swapAmount:()=>1000n,swapTolerance:()=>50,betaWriteEnabled:()=>false,
    planDualV3Swap:async()=>{plans++;throw Error("unexpected search")},
    $:id=>id==="view-swap"?{classList:{contains:()=>true}}:id==="quoteFreshness"?notice:control(id)});
  runInNewContext(section("  async function previewSwap(","  async function handleSwapCta("),c);
  const pending=c.previewSwap();
  c.state.quoteNonce++;
  signer.resolve({getAddress:async()=>payer});
  await assert.rejects(pending,/Swap inputs or wallet changed/);
  assert.equal(plans,0);
  assert.equal(notice.textContent,"new quote");
});

test("the split grid keeps all 9 coarse and 18 refined allocations and rejects a failed allocation",async()=>{
  const c=fixture(),{eUSDC,WPLS}=c.PX_ASSETS,points=[];
  const pools=[{venue:0,fee:2500,pool:"A"},{venue:1,fee:2500,pool:"B"}];
  runInNewContext(section("  async function bestDirectSplit(","  async function planDualV3Swap("),c);
  c.normalizeDualQuote=q=>q;
  let fail=false;
  c.criticalSnapshotAggregatorCall=async(s,label,method,[a,b,requests])=>{
    const left=requests[0][2],right=requests[1][2];
    assert.equal(left+right,100n);
    points.push(Number(left));
    if(fail&&left===49n)throw Error("incomplete");
    const delta=left-52n,out=5000n-delta*delta;
    return [pools.map((p,i)=>({...p,success:true,amountOut:i?right:out-right})),out];
  };
  const run=()=>c.bestDirectSplit({},eUSDC,WPLS,100n,pools,c.state.quoteNonce);
  const best=await run();
  assert.equal(best.pct,52);
  assert.equal(best.totalOut,5000n);
  assert.deepEqual(points,[10,20,30,40,50,60,70,80,90,41,42,43,44,45,46,47,48,49,51,52,53,54,55,56,57,58,59]);
  fail=true;
  await assert.rejects(run(),/Split comparison incomplete/);
});
