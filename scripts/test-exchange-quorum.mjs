// Offline tests of the exact RPC snapshot and pinned-read code served by the exchange.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";

const app=readFileSync(new URL("../public/exchange/app.js",import.meta.url),"utf8");
const start=app.indexOf("  function createReadProvider(");
const end=app.indexOf("  async function criticalNextNonce(",start);
assert(start>=0&&end>start);
const rpcSource=app.slice(start,end);
const quantity=n=>"0x"+n.toString(16);
const hash=n=>"0x"+n.toString(16).padStart(64,"0");
const account="0x"+"11".repeat(20);
const offline=()=>{throw Error("offline")};

function fixture(ids=["official","public"]){
  const calls=[],waits=[],head=28425645,time=Math.floor(Date.now()/1000);
  const rpc={
    latest:()=>head, chain:()=>"0x171",
    header:(_id,_tag,block)=>block,
    data:()=>"0x1234"
  };
  const entries=ids.map(id=>({id,provider:{
    async send(method,params){
      calls.push([id,method,params]);
      if(method==="eth_chainId")return rpc.chain(id);
      if(method==="eth_getBlockByNumber"){
        const [tag,full]=params;
        assert.equal(full,false);
        const height=tag==="latest"?rpc.latest(id):Number(tag);
        return rpc.header(id,tag,{number:quantity(height),timestamp:quantity(time+(height-head)*10),
          hash:hash(height),baseFeePerGas:"0x2722e1254d9ed"});
      }
      assert(["eth_getBalance","eth_call","eth_getCode"].includes(method));
      assert.equal(params[1].requireCanonical,true);
      assert.match(params[1].blockHash,/^0x[0-9a-f]{64}$/);
      return rpc.data(id,method,params);
    }
  }}));
  const ctx={RPC_PRESETS:entries,CHAIN:{id:369n},RPC_MAX_BLOCK_AGE_SECONDS:180,
    E:{toQuantity:quantity,isHexString:(s,n)=>typeof s==="string"&&/^0x[0-9a-f]+$/i.test(s)&&s.length===2+2*n,getAddress:a=>a},
    waitMs:async n=>{waits.push(n)},safeError:e=>e?.message||"error"};
  runInNewContext(rpcSource,ctx);
  ctx.criticalPresetProvider=entry=>entry;
  return {ctx,rpc,entries,calls,waits,head};
}

test("signer binding recovers from complete timeout then throttling on a fresh anchor, with a bounded retry budget",async()=>{
  const {ctx,rpc,head,waits}=fixture(),progress=[];
  rpc.chain=()=>{
    if(!waits.length)throw Object.assign(Error("request"),{code:"TIMEOUT"});
    if(waits.length===1)throw {info:{error:{message:"rate limit",code:-32005}}};
    return "0x171";
  };
  rpc.latest=()=>head+waits.length;
  const s=await ctx.criticalRpcSnapshot("Wallet signer chain binding",true,(...args)=>progress.push(args),true);
  assert.deepEqual(waits,[400,800]);
  assert.deepEqual(progress,[[1,400,"transport"],[2,800,"transport"]]);
  assert.equal(s.blockNumber,head+2);
  assert.equal(s.blockHash,hash(head+2));
  assert.equal(s.baseFeePerGas,0x2722e1254d9edn);
  assert.equal(s.singleOperator,false);
  rpc.chain=offline;
  waits.length=0;
  await assert.rejects(ctx.activeSwapRpcSnapshot("Preview"),e=>e.rpcKind==="transport");
  assert.deepEqual(waits,[400,800]);
  waits.length=0;
  await assert.rejects(ctx.activeSwapRpcSnapshot("Display",()=>assert.fail("speculated")),e=>e.rpcKind==="transport");
  assert.deepEqual(waits,[],"the display job owns its retry budget");
});

test("only swap jobs may use one operator and only after a fresh numbered recheck",async()=>{
  for(const mode of ["offline","stale","429"]){
    const {ctx,rpc,calls,waits,head}=fixture();
    rpc.latest=id=>{
      if(id==="official")return head;
      if(mode==="stale")return head-22;
      if(mode==="429")throw {status:429};
      return offline();
    };
    const s=await ctx.activeSwapRpcSnapshot("Quote");
    assert.equal(s.verification.singleOperator,"official");
    assert.equal(s.singleOperator,true);
    assert.equal(s.members.length,1);
    assert.equal(s.blockNumber,head);
    assert.deepEqual(calls.filter(([,m,[tag]])=>m==="eth_getBlockByNumber"&&tag!=="latest").map(([id,,[tag]])=>[id,tag]),
      [["official",quantity(head)]]);
    assert.equal(BigInt(await ctx.criticalSnapshotBalance(s,"Funding",account)),0x1234n);
    assert.equal(await ctx.criticalSnapshotCode(s,"Code",account),"0x1234");
    assert.equal((await ctx.criticalEthCall("Swap allowance",account,"0x",null,0n,true,true)).data,"0x1234");
    assert.equal(ctx.criticalSnapshotCache,null);
    await assert.rejects(ctx.criticalRpcSnapshot("Unrelated action",false),/quorum is unavailable/);
    assert.deepEqual(waits,[400,800]);
    assert.equal(ctx.criticalSnapshotCache,null);
    rpc.latest=()=>head;
    assert.equal((await ctx.activeSwapRpcSnapshot("Recheck")).singleOperator,false);
  }
});

test("a stale official node can recover while the other preset is unavailable",async()=>{
  const {ctx,rpc,head,waits}=fixture();
  rpc.latest=id=>id==="public"?offline():waits.length?head:head-9;
  const snapshot=await ctx.activeSwapRpcSnapshot("Swap");
  assert.deepEqual(waits,[400]);
  assert.equal(snapshot.blockNumber,head);
  assert.equal(snapshot.verification.singleOperator,"official");
});

test("wallet binding still rejects the wrong network or a lagging wallet with one RPC offline",async()=>{
  const {ctx,rpc,head}=fixture();
  rpc.chain=id=>id==="official"?"0x171":offline();
  let chain="0x171",height=head,signers=0;
  Object.assign(ctx,{formatInteger:String,ensurePulseChain:async()=>{},state:{account,browserProvider:{
    send:async method=>{assert.equal(method,"eth_chainId");return chain},
    getBlockNumber:async()=>height,
    getSigner:async address=>{signers++;return {address}}
  }}});
  const begin=app.indexOf("  async function getSigner("),end=app.indexOf("  async function loadToken(",begin);
  assert(begin>=0&&end>begin);
  runInNewContext(app.slice(begin,end),ctx);
  assert.equal((await ctx.getSigner(true)).address,account);
  await assert.rejects(ctx.getSigner(),/quorum is unavailable/);
  chain="0x1";
  await assert.rejects(ctx.getSigner(true),/not on PulseChain/);
  chain="0x171";
  height=head-25;
  await assert.rejects(ctx.getSigner(true),/differ by 25 blocks/);
  assert.equal(signers,1);
});

test("an offline peer never overrides bad chain, malformed data, reorg or same-height disagreement",async()=>{
  for(const mode of ["chain","hash","number","malformed","baseFee","timestamp","mismatch","unconfirmed"]){
    const {rpc,ctx,waits}=fixture();
    rpc.chain=id=>id==="official"?"0x171":mode==="chain"?"0x1":"0x171";
    rpc.header=(id,tag,h)=>{
      if(id==="public"){
        if(mode==="mismatch")return {...h,hash:hash(999)};
        if(mode==="malformed")return {...h,number:"0x0000"};
        if(mode==="baseFee")return {...h,baseFeePerGas:"0x123"};
        return offline();
      }
      if(tag==="latest")return h;
      if(mode==="hash")return {...h,hash:hash(999)};
      if(mode==="number")return {...h,number:"0x1"};
      if(mode==="timestamp")return {...h,timestamp:quantity(Number(h.timestamp)+1)};
      if(mode==="unconfirmed")return offline();
      return h;
    };
    await assert.rejects(ctx.activeSwapRpcSnapshot("Final"),e=>e.rpcKind===(mode==="unconfirmed"?"transport":"disagreement"),mode);
    if(mode!=="unconfirmed")assert.deepEqual(waits,[]);
  }
  const {ctx}=fixture(["official","official"]);
  await assert.rejects(ctx.activeSwapRpcSnapshot("Swap"),/independent/);
});

test("the freshest common height wins over lagging and unavailable presets",async()=>{
  const {ctx,rpc,head,calls}=fixture(["official","slow","public","backup"]);
  rpc.latest=id=>id==="slow"?head-8:id==="backup"?offline():id==="public"?head-1:head;
  const s=await ctx.activeSwapRpcSnapshot("Quote");
  assert.equal(s.blockNumber,head-1);
  assert.deepEqual(Array.from(s.members,m=>m.id),["official","public"]);
  await ctx.criticalSnapshotEthCall(s,"Call",account,"0x");
  assert.deepEqual(calls.filter(([,m])=>m==="eth_call").map(([id,,[,tag]])=>[id,tag.blockHash]),
    [["official",hash(head-1)],["public",hash(head-1)]]);
});

test("a lagging endpoint considered online for general reads cannot anchor an expired swap price",async()=>{
  const {ctx,rpc,head}=fixture();
  rpc.latest=id=>id==="official"?head:head-10;
  const strict=await ctx.criticalRpcSnapshot("General read",true);
  assert.equal(strict.blockNumber,head-10);
  assert.equal(strict.singleOperator,false);
  const swap=await ctx.activeSwapRpcSnapshot("Swap");
  assert.equal(swap.blockNumber,head);
  assert.equal(swap.verification.singleOperator,"official");
});

test("overlapping discovery and confirmed reads share one survivor and cannot combine two partial providers",async()=>{
  const {ctx,rpc}=fixture();
  let speculative;
  const s=await ctx.activeSwapRpcSnapshot("Display",early=>{speculative={...early}});
  assert.equal(s.verification,speculative.verification);
  assert.equal(s.singleOperator,false);
  rpc.data=id=>id==="official"?"0xabcd":offline();
  assert.equal(await ctx.criticalSnapshotEthCall(speculative,"Price",account,"0x"),"0xabcd");
  assert.equal(s.singleOperator,true);
  assert.equal(s.verification.singleOperator,"official");
  rpc.data=id=>id==="official"?offline():"0xaaaa";
  await assert.rejects(ctx.criticalSnapshotCode(s,"Manifest",account),/operator changed/);
  rpc.data=()=>"0x1234";
  assert.equal(await ctx.criticalSnapshotCode(s,"Manifest",account),"0x1234");
  assert.equal(s.verification.singleOperator,"official");
  const next=await ctx.activeSwapRpcSnapshot("Final");
  assert.equal(next.singleOperator,false);
});

test("same-block conflicts, reverts, malformed responses and unclassified errors cannot trigger the one-provider exception",async()=>{
  const {ctx,rpc}=fixture(),s=await ctx.activeSwapRpcSnapshot("Preview");
  for(const [bad,kind] of [
    [()=>"0x5678","disagreement"],
    [()=>"0x123","disagreement"],
    [()=>{throw Error("execution reverted: rate limited by token")},"disagreement"],
    [()=>{throw Error("unexpected")},"unknown"]
  ]){
    rpc.data=id=>id==="official"?"0x1234":bad();
    await assert.rejects(ctx.criticalSnapshotEthCall(s,"Simulate",account,"0x"),e=>ctx.rpcFailureKind(e)===kind);
    assert.equal(s.singleOperator,false);
  }
  rpc.data=()=>{throw {code:"CALL_EXCEPTION",data:"0xbeef",message:"execution reverted"}};
  await assert.rejects(ctx.criticalSnapshotEthCall(s,"Simulate",account,"0x"),e=>ctx.rpcFailureKind(e)==="revert");
  const strict=await ctx.criticalRpcSnapshot("Other action",true);
  rpc.data=id=>id==="official"?"0x1234":offline();
  await assert.rejects(ctx.criticalSnapshotCode(strict,"Strict code",account),e=>ctx.rpcFailureKind(e)==="transport");
  assert.equal(strict.singleOperator,false);
});

test("nested transport failures and unavailable state are distinct from EVM reverts and unsupported selectors",()=>{
  const {ctx}=fixture();
  const wrapped=error=>({code:"CALL_EXCEPTION",shortMessage:"missing revert data",info:{error}});
  assert.equal(ctx.rpcFailureKind(wrapped({code:-32005,message:"rate limit exceeded"})),"transport");
  assert.equal(ctx.rpcFailureKind(wrapped({code:-32602,message:"invalid block selector"})),"unknown");
  assert.equal(ctx.rpcFailureKind(wrapped({code:-32602,message:"Archive requests require a personal token"})),"stale");
  const archive={code:-32602,message:"Archive requests require a personal token. Get one at: https://crypto.allnodes.com/publicnode"};
  assert.equal(ctx.rpcFailureKind({code:"SERVER_ERROR",shortMessage:"server response 403 Forbidden",
    info:{responseStatus:"403 Forbidden",responseBody:JSON.stringify({jsonrpc:"2.0",error:archive,id:1})}}),"stale");
  assert.equal(ctx.rpcFailureKind(wrapped({code:-32000,message:"header not found"})),"stale");
  assert.equal(ctx.rpcFailureKind(wrapped({code:3,message:"execution reverted: timeout"})),"revert");
  assert.equal(ctx.rpcFailureKind({code:4001,message:"cancelled by wallet"}),"unknown");
  const cyclic={error:{code:"ETIMEDOUT"}};
  cyclic.cause=cyclic;
  assert.equal(ctx.rpcFailureKind(cyclic),"transport");
});

test("an archive-only outage keeps PulseX history on the same surviving operator as the quote",async()=>{
  const {ctx,rpc,head}=fixture(),snapshot=await ctx.activeSwapRpcSnapshot("Preview");
  const old={...snapshot,blockNumber:head-30,blockHash:hash(head-30)};
  rpc.data=(id,_method,[,tag])=>{
    if(id==="public"&&tag.blockHash===old.blockHash)
      throw {code:"CALL_EXCEPTION",info:{error:{code:-32602,message:"Archive requests require a personal token"}}};
    return "0xabcd";
  };
  const [before,after]=await Promise.all([old,snapshot].map(s=>ctx.criticalSnapshotEthCall(s,"TWAP",account,"0x")));
  assert.equal(before,after);
  assert.equal(snapshot.verification.singleOperator,"official");
  rpc.data=id=>id==="public"?"0x1234":offline();
  await assert.rejects(ctx.criticalSnapshotCode(snapshot,"Verify",account),/operator changed/);
});

test("reverts are not replayed and height-only endpoints must prove canonicality before and after each read",async()=>{
  const {ctx,head}=fixture();
  const log=[];
  let mode="revert";
  ctx.normalizeRpcUrl=u=>u;
  ctx.RPC_TIMEOUT_MS=9000;
  ctx.E.FetchRequest=class {};
  ctx.E.JsonRpcProvider=class{
    async send(method,[,tag]){
      log.push(method);
      if(method==="eth_getBlockByHash")return {number:quantity(head),hash:hash(head)};
      if(method==="eth_getBlockByNumber")return {number:quantity(head),hash:mode==="reorg"&&log.at(-2)==="eth_call"?hash(head+1):hash(head)};
      if(typeof tag==="string"){
        assert.equal(tag,quantity(head));
        return "0x10";
      }
      if(mode==="revert")throw Error("execution reverted");
      if(mode==="timeout")throw Error("request timeout");
      throw {code:"CALL_EXCEPTION",info:{error:{code:-32602,message:"unsupported selector"}}};
    }
  };
  const provider=ctx.createReadProvider("test",1);
  const call=()=>provider.send("eth_call",[{to:account},ctx.criticalBlockSelector(hash(head))]);
  await assert.rejects(call(),e=>e.rpcKind==="revert"&&e.pinnedBlockVerified===true);
  assert.deepEqual(log.splice(0),["eth_call"]);
  mode="timeout";
  await assert.rejects(call(),e=>e.rpcKind==="transport");
  assert.deepEqual(log.splice(0),["eth_call"]);
  mode="unsupported";
  assert.equal(await call(),"0x10");
  assert.deepEqual(log.splice(0),["eth_call","eth_getBlockByHash","eth_getBlockByNumber","eth_call","eth_getBlockByNumber"]);
  mode="reorg";
  await assert.rejects(call(),e=>e.bbuUnpinned&&e.rpcKind==="disagreement");
});

test("historical snapshots still require two agreeing operators and an exact numbered block",async()=>{
  const {ctx,rpc,head}=fixture();
  const s=await ctx.criticalRpcSnapshotAt("Historical",head-500);
  assert.equal(s.blockHash,hash(head-500));
  rpc.chain=id=>id==="official"?"0x171":offline();
  await assert.rejects(ctx.criticalRpcSnapshotAt("Historical",head-500),/did not agree/);
});
