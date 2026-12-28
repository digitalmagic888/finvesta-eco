// Read-only incident replay. Run from the project root:
// node scripts/replay-pnas.mjs [28425569|28425615|28425634|latest] [--fork] [--archive]
// If PublicNode no longer serves these historical states, --archive still
// compares both nodes' headers, but gets state only from the official RPC.
// For --fork, in another shell, substitute the same block number below:
// anvil --fork-url https://rpc.pulsechain.com --fork-block-number 28425569 \
//   --host 127.0.0.1 --port 18545 --accounts 0 --no-mining --no-cors --silent
// A fork is an extra cross-check and never counts towards the RPC quorum.
// Cold fork state fetches can take several minutes. Use --fork=PORT for a different local port.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const args=process.argv.slice(2);
const block=args.find(arg=>!arg.startsWith("--"))||"28425569";
// Canonical hash, V3-only wallet credit, mixed wallet credit (both in pNAS).
const historical={
  28425569:["0x7c941c29965a600bec26115be2d954a90cc5e312597caaf1b5d49c3c446a59ef","62264.742078850406340631","4111297.583225751618690909"],
  28425615:["0x00e6030f65a51d8b7be4c22a24ffc6a3d3c6ad3cc1901a0dbe048a5b0c9077ad","62264.742078850406340631","4127338.644094143960705345"],
  28425634:["0x21b1a8e49a1a9386dd8658c0b18011955ccab899115e40fc79629f15efdd3a46","62238.309299354915857217","4133049.983999777189816954"]
};
assert.ok(Object.hasOwn(historical,block)||block==="latest");
const nodes=["https://rpc.pulsechain.com","https://pulsechain-rpc.publicnode.com"];
const archive=args.includes("--archive");
if(archive)assert.notEqual(block,"latest");
const stateNodes=archive?[nodes[0]]:nodes;
const endpoints=[...nodes],stateSources=[...stateNodes];
const fork=args.find(arg=>arg.startsWith("--fork"));
if(fork){
  assert.match(fork,/^--fork(?:=\d{1,5})?$/);
  assert.notEqual(block,"latest");
  const local="http://127.0.0.1:"+(fork.split("=")[1]||18545);
  endpoints.push(local);
  stateSources.push(local);
}

const read=path=>readFileSync(new URL("../public"+path,import.meta.url),"utf8");
const app=read("/exchange/app.js");
function section(start,end) {
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,start);
  return app.slice(a,b);
}
const sandbox={TextEncoder,TextDecoder,Uint8Array};
sandbox.self=sandbox;
const vendor=read("/exchange/index.html").match(/<script [^>]*src="(\/exchange\/vendor\/ethers-[^"]+\.js)"/)[1];
runInNewContext(read(vendor),sandbox);
const E=sandbox.ethers;
const same=(a,b)=>Boolean(a&&b&&a.toLowerCase()===b.toLowerCase());
const c={E,same,MIN_TICK:-887272,MAX_TICK:887272,CRITICAL_RPC_QUORUM:2,safeError:String};
runInNewContext(
  section("  function criticalStableValue(","  async function criticalQuorumRead(")+
  section("  function sqrtRatioAtTick(","  function tickAtSqrtRatio(")+
  section("  var ADDR = Object.freeze(","  var TOKEN_LOGO_OVERRIDES=")+
  section("  var ABI = Object.freeze(","  var MAX_UINT128=")+
  section("  var DUAL_AGGREGATOR_INTERFACE=","  async function verifyDualAggregatorManifest(")+
  section("  function isPnasBuy(","  function activeSwapVenueLabel(")+
  section("  function normalizeDualQuote(","  function dualRouteName(")+
  section("  var HOP_TOKENS = Object.freeze(","  function pxEnabled(")+
  section("  function pxPairMatches(","  function swapExecutor(")+
  section("  function quotePulseX(","  function helperBeatsV3(")+
  section("  function poolMid(","  function betaImpact("),c);

async function rpc(endpoint,requests) {
  // Anvil populates each touched storage slot over the network on a cold
  // fork. Give each local call its own timeout and reuse its cached state.
  const local=endpoint.startsWith("http://127.0.0.1:");
  if(local&&requests.length>1){
    const results=[];
    for(const request of requests)results.push(...await rpc(endpoint,[request]));
    return results;
  }
  const payload=requests.map(([method,params],id)=>{
    assert.ok(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_call"].includes(method));
    return {jsonrpc:"2.0",method,params,id};
  });
  const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(local?240000:16000)});
  assert.ok(response.ok,endpoint+" HTTP "+response.status);
  const rows=await response.json();
  assert.equal(rows.length,payload.length);
  return payload.map(({id,method})=>{
    const row=rows.find(r=>r.id===id);
    assert.ok(row?.result!=null,endpoint+" "+method+" #"+id+" "+JSON.stringify(row?.error));
    return row.result;
  });
}
async function pinnedReads(requests,providers=stateSources) {
  const [first,...others]=await Promise.all(providers.map(url=>rpc(url,requests)));
  for(const other of others)assert.ok(other.every((value,i)=>value===first[i]),"Pinned responses disagree");
  return first;
}
async function latestCommonHeight() {
  const heights=await Promise.all(endpoints.map(async url=>{
    const [header]=await rpc(url,[["eth_getBlockByNumber",["latest",false]]]);
    return E.getNumber(header.number);
  }));
  return Math.min(...heights);
}
const tag=E.toQuantity(block==="latest"?await latestCommonHeight():Number(block));
async function anchor() {
  const heads=await Promise.all(endpoints.map(url=>rpc(url,[["eth_chainId",[]],["eth_getBlockByNumber",[tag,false]]])));
  const [,head]=heads[0];
  assert.ok(E.isHexString(head.hash,32));
  for(const [chain,header] of heads) {
    assert.equal(chain,"0x171");
    assert.equal(header.number,tag);
    assert.equal(header.hash,head.hash);
    assert.equal(header.timestamp,head.timestamp);
  }
  return head;
}
const head=await anchor();
if(historical[block])assert.equal(head.hash,historical[block][0]);
else assert.ok(Math.abs(Date.now()/1000-Number(head.timestamp))<180,"Stale head");
const pin={blockHash:head.hash,requireCanonical:true};
const {WPLS,PCOCK,pNAS}=c.PX_ASSETS;
const amount=E.parseEther("11000000");
const erc20=new E.Interface(c.ABI.erc20);
const pool=new E.Interface(c.ABI.pool);
const agg=c.DUAL_AGGREGATOR_INTERFACE;
const v3Pool=c.expectedV3Pool(0,WPLS,PCOCK,100);
const pxPool=c.expectedPulseXPool(3,WPLS,PCOCK);
const call=(to,data)=>["eth_call",[{to,data},pin]];
const quote=(tokenIn,tokenOut,fee,size)=>call(c.DUAL_AGGREGATOR_ADDRESS,
  agg.encodeFunctionData("quoteDirectRequests",[tokenIn,tokenOut,[[0,fee,size,0n]]]));
function decode(raw,address,fee) {
  const [[q],total]=agg.decodeFunctionResult("quoteDirectRequests",raw);
  assert.ok(q.success&&same(q.pool,address)&&q.fee===BigInt(fee)&&q.venue===0n&&q.amountOut===total&&total>0n);
  return c.normalizeDualQuote(q);
}
const [aggCode,helperCode,registered,reserves,thin,holding,v3Spot,lastSpot,limit]=await pinnedReads([
  ["eth_getCode",[c.DUAL_AGGREGATOR_ADDRESS,pin]],["eth_getCode",[c.ROUTE_HELPER,pin]],
  call(c.PX_FACTORIES[3].address,c.PX_PAIR_ABI.encodeFunctionData("getPair",[WPLS,PCOCK])),
  call(pxPool,c.PX_PAIR_ABI.encodeFunctionData("getReserves")),quote(WPLS,PCOCK,100,amount),
  call(PCOCK,erc20.encodeFunctionData("balanceOf",[v3Pool])),
  call(v3Pool,pool.encodeFunctionData("slot0")),call(c.PNAS_MAIN_BUY_POOL,pool.encodeFunctionData("slot0")),
  call(pNAS,"0x8c0b5e22")
]);
assert.equal(E.keccak256(aggCode),c.HOP_AGGREGATOR_HASH);
assert.equal(E.keccak256(helperCode),c.ROUTE_HELPER_HASH);
assert.equal(c.PX_PAIR_ABI.decodeFunctionResult("getPair",registered)[0],pxPool);
const [r0,r1]=c.PX_PAIR_ABI.decodeFunctionResult("getReserves",reserves);
const pair={venue:3,pool:pxPool,token0:WPLS,token1:PCOCK,r0,r1};
const [px]=c.quotePulseX([pair],WPLS,PCOCK,amount);
const v3={...decode(thin,v3Pool,100),tokenIn:WPLS,tokenOut:PCOCK,amountIn:amount};
const first=[v3,px];
const last=await pinnedReads(first.map(leg=>quote(PCOCK,pNAS,10000,leg.amountOut)));
function spot(raw) {
  const decoded=pool.decodeFunctionResult("slot0",raw);
  assert.ok(decoded[6],"Pool locked");
  return decoded[0];
}
const plans=first.map((leg,i)=>{
  const final={...decode(last[i],c.PNAS_MAIN_BUY_POOL,10000),tokenIn:PCOCK,tokenOut:pNAS,amountIn:leg.amountOut};
  const plan={tokenIn:WPLS,tokenOut:pNAS,kind:"multihop",useHelper:i===1,venueMode:"dual",
    amountIn:amount,totalOut:final.amountOut,routes:[leg,final],aggregatorCodeHash:c.HOP_AGGREGATOR_HASH};
  plan.mid=c.routeMidOutput(plan,[
    leg.midRate||c.poolMid(spot(v3Spot),BigInt(WPLS)<BigInt(PCOCK),100),
    c.poolMid(spot(lastSpot),BigInt(PCOCK)<BigInt(pNAS),10000)
  ]);
  return plan;
});

// Check the permitted route against time-weighted prices too. Anvil is fixed
// to one height, so use the remote state sources for the historical window.
const snapshot={blockHash:head.hash,blockNumber:Number(tag),blockTimestamp:Number(head.timestamp),
  members:nodes.map(url=>({id:url,provider:{send:async(method,params)=>(await rpc(url,[[method,params]]))[0]}}))};
c.criticalSnapshotEthCall=async(s,label,to,data)=>{
  const selector={blockHash:s.blockHash,requireCanonical:true};
  return (await pinnedReads([["eth_call",[{to,data},selector]]],stateNodes))[0];
};
const [pxRate,v3Rates]=await Promise.all([
  c.pnasPulseXRates(snapshot,[pair],()=>true),
  c.pnasV3Rates(snapshot,plans[1].routes[1],PCOCK,pNAS,spot(lastSpot))
]);
plans[1].average=c.routeMidOutput(plans[1],[pxRate(pair,true),v3Rates.average]);

// Encode the superseded V3 route only for historical comparison, never through
// a signer. A synthetic address has a temporary native balance in eth_call.
const sender="0x0000000000000000000000000000000000facade";
const deadline=BigInt(head.timestamp)+1200n;
const min=value=>value*995n/1000n;
const simulations=await pinnedReads(plans.map(plan=>{
  const helper=plan.useHelper;
  const hops=plan.routes.map(r=>helper?[r.venue,r.tokenOut,r.venue===3?0:r.fee,min(r.amountOut)]:
    [r.venue,r.tokenOut,r.fee,min(r.amountOut),0n]);
  const routes=[[amount,hops]];
  const data=helper?c.HELPER_ABI.encodeFunctionData("swapExactIn",[WPLS,pNAS,amount,routes,min(plan.totalOut),deadline,true,false]):
    agg.encodeFunctionData("swapRoutes",[WPLS,pNAS,routes,sender,deadline,min(plan.totalOut),true,false]);
  const tx={from:sender,to:helper?c.ROUTE_HELPER:c.DUAL_AGGREGATOR_ADDRESS,data,value:E.toQuantity(amount)};
  return ["eth_call",[tx,pin,{[sender]:{balance:E.toQuantity(amount*2n)}}]];
}));
assert.equal((await anchor()).hash,head.hash);
const results=plans.map((plan,i)=>{
  const net=BigInt(simulations[i]);
  assert.equal(net,plan.totalOut);
  const impact=c.signedImpact(plan.mid,net).text;
  let venueError;
  try{c.assertSwapVenuePolicy(plan)}catch(error){venueError=error.message}
  const averageImpact=plan.average?c.signedImpact(plan.average,net).text:undefined;
  const directImpactWarning=Boolean(c.pnasImpactWarning(plan));
  return {pools:plan.routes.map(leg=>leg.pool),quoted:E.formatEther(plan.totalOut),simulated:E.formatEther(net),
    impact,averageImpact,directImpactWarning,venueError,eligibleByVenue:!venueError};
});
console.log(JSON.stringify({block:Number(tag),hash:head.hash,headerSources:endpoints,stateSources,
  inputPLS:E.formatEther(amount),pnasTransferCap:E.formatEther(limit),
  thinPoolPCOCK:E.formatEther(holding),v3Only:results[0],mixed:results[1]},null,2));
assert.match(results[0].venueError,/Invalid pNAS buy route/);
if(historical[block]){
  assert.equal(results[0].quoted,historical[block][1]);
  assert.equal(results[1].quoted,historical[block][2]);
  assert.equal(results[0].impact,"−98.50%");
  assert.equal(results[0].eligibleByVenue,false);
  assert.equal(results[1].eligibleByVenue,true);
}
