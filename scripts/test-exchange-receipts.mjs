// Exercise the actual exchange polling code without a browser, wallet or RPC.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const app=readFileSync(new URL("../public/exchange/app.js",import.meta.url),"utf8");
const start=app.indexOf("  function transactionData(");
const end=app.indexOf("  async function waitForReadBlock(",start);
assert(start>=0&&end>start);
const source=app.slice(start,end);
function section(a,b){
  const first=app.indexOf(a),last=app.indexOf(b,first+a.length);
  assert(first>=0&&last>first);
  return app.slice(first,last);
}
const quorum=section("  function criticalStableValue(","  async function criticalQuorumRead(")+
  section("  function criticalBlockSelector(","  async function criticalEthCall(");

// Match the timing of the delayed eUSDC approval. All identities are synthetic.
const hash="0x"+"11".repeat(32),otherHash="0x"+"22".repeat(32),blockHash="0x"+"33".repeat(32);
const blockNumber=28297278,head=blockNumber+15;
const intent={
  from:"0x"+"aa".repeat(20),to:"0x"+"bb".repeat(20),value:0n,chainId:369n,nonce:1115526,
  data:"0x095ea7b3"+"cc".repeat(20).padStart(64,"0")+(1109040).toString(16).padStart(64,"0")
};
const wallet={...intent,hash};
function record(changes={},receiptChanges={}){
  const tx={...wallet,blockNumber,blockHash,...changes};
  const receipt={hash:tx.hash,blockNumber,blockHash,status:1,logs:[],...receiptChanges};
  return {tx,receipt,block:{number:blockNumber,hash:blockHash}};
}
const mined=record();

function fixture(rounds=[[mined,mined]],replacement=null){
  const calls=[];
  let round=0,timers=0;
  const ctx={
    CHAIN:{id:369n},CRITICAL_RPC_QUORUM:2,CRITICAL_RECEIPT_POLL_MS:1,
    same:(a,b)=>!!a&&!!b&&a.toLowerCase()===b.toLowerCase(),
    safeError:e=>e.message,
    setTimeout:fn=>{
      if(++timers>8)throw Error("Unexpected receipt polling loop");
      return setTimeout(fn,0);
    },clearTimeout,
    criticalRpcSnapshot:async()=>{
      const entries=rounds[Math.min(round++,rounds.length-1)];
      calls.push("snapshot");
      return {blockNumber:head,members:entries.map((item,i)=>({provider:{
        async getTransaction(h){assert.equal(h,hash);return item?.tx??null},
        async getTransactionReceipt(h){
          calls.push("receipt"+i);
          assert.equal(h,hash);
          return item?.receipt??null;
        },
        async getBlock(n){assert.equal(n,blockNumber);return item.block}
      }}))};
    }
  };
  ctx.waitMs=()=>new Promise(resolve=>ctx.setTimeout(resolve));
  runInNewContext(source,ctx);
  ctx.canonicalNonceTransactionOnce=async(review,firstBlock,label,snapshot)=>{
    calls.push("nonce");
    assert.equal(review.nonce,intent.nonce);
    assert.equal(snapshot.blockNumber,head);
    return {record:replacement,snapshot};
  };
  return {calls,ctx,confirm:()=>ctx.confirmExactTransaction(wallet,intent,"Approval",()=>{})};
}

test("a receipt older than the nonce scan window settles by hash without scanning blocks",async()=>{
  const {calls,confirm}=fixture();
  assert.equal(await confirm(),mined.receipt);
  assert.deepEqual(calls,["snapshot","receipt0","receipt1"]);
});

test("a missing receipt is checked by hash again on the next poll",async()=>{
  const {calls,confirm}=fixture([[null,null],[mined,mined]]);
  assert.equal(await confirm(),mined.receipt);
  assert.deepEqual(calls,["snapshot","receipt0","receipt1","nonce","snapshot","receipt0","receipt1"]);
});

test("one provider reporting success cannot override disagreement or a noncanonical block",async()=>{
  const inconsistent=record({},{status:0});
  const {ctx}=fixture([[mined,inconsistent]]);
  await assert.rejects(ctx.canonicalTransactionOnce(hash,"Approval"),/disagree/i);
  const orphan={...mined,block:{number:blockNumber,hash:otherHash}};
  const {ctx:stale}=fixture([[orphan,orphan]]);
  await assert.rejects(stale.canonicalTransactionOnce(hash,"Approval"),/canonical/i);
});

test("polling waits through temporary RPC disagreement before accepting a verified receipt",async()=>{
  const inconsistent=record({},{status:0}),recovered=record();
  const {calls,confirm}=fixture([[mined,inconsistent],[recovered,recovered]]);
  assert.equal(await confirm(),recovered.receipt);
  assert.deepEqual(calls,["snapshot","receipt0","receipt1","snapshot","receipt0","receipt1"]);
});

test("a same-nonce speed-up must match the reviewed sender, target, data and value",async()=>{
  const speedup=record({hash:otherHash});
  const {calls,confirm}=fixture([[null,null]],speedup);
  assert.equal(await confirm(),speedup.receipt);
  assert.deepEqual(calls,["snapshot","receipt0","receipt1","nonce"]);
  for(const changes of [{from:intent.to},{to:intent.from},{data:"0xabcdef"},{value:1n},{nonce:intent.nonce+1}]){
    const replacement=record({hash:otherHash,...changes});
    const changed=fixture([[null,null]],replacement);
    await assert.rejects(changed.confirm(),err=>err.code==="TRANSACTION_REPLACED"&&!err.cancelled&&err.receipt===replacement.receipt);
  }
});

test("a confirmed cancellation is distinct from an approval or a revert",async()=>{
  const cancel=record({hash:otherHash,to:intent.from,data:"0x"});
  const {confirm}=fixture([[null,null]],cancel);
  await assert.rejects(confirm(),err=>err.code==="TRANSACTION_REPLACED"&&err.cancelled&&err.receipt===cancel.receipt);
});

test("a mined revert is terminal even when the submitted hash was found immediately",async()=>{
  const reverted=record({},{status:0});
  const {calls,confirm}=fixture([[reverted,reverted]]);
  await assert.rejects(confirm(),err=>err.code==="TRANSACTION_REVERTED"&&err.receipt===reverted.receipt);
  assert(!calls.includes("nonce"));
});

test("manual recheck wakes the existing poll without a second send or an extra timer",async()=>{
  const {ctx,calls}=fixture([[null,null],[mined,mined]]);
  ctx.assertWalletOnPulseChain=async()=>{};
  let submitted=0,woken=0,cleared=0;
  ctx.setTimeout=()=>123;
  ctx.clearTimeout=id=>{assert.equal(id,123);cleared++};
  const receipt=await ctx.sendExactTransaction("Approval",intent,async nonce=>{
    assert.equal(nonce,intent.nonce);
    submitted++;
    return wallet;
  },(stage,detail)=>{
    if(stage==="waiting"){
      assert.equal(++woken,1);
      detail.checkNow();
    }
  });
  assert.equal(receipt,mined.receipt);
  assert.equal(submitted,1);
  assert.equal(cleared,1);
  assert.equal(calls.filter(c=>c==="snapshot").length,2);
});

// Use the real nonce search and quorum code. Only the providers are mocked.
function nonceLookup({pending=false,conflict=false,wrongHash=false}={}){
  const replacement=record({hash:otherHash}),quantity=n=>"0x"+n.toString(16);
  const ctx={CHAIN:{id:369n},CRITICAL_RPC_QUORUM:2,E:{toQuantity:quantity},
    same:(a,b)=>!!a&&!!b&&a.toLowerCase()===b.toLowerCase(),safeError:e=>e.message};
  runInNewContext(quorum+source,ctx);
  const blocks=[],counts=[],receipts=[];
  const snapshot={blockNumber:head,blockHash:"0x"+"44".repeat(32)};
  snapshot.members=[0,1].map(id=>({id,provider:{
    async send(method,[a,b]){
      if(method==="eth_getTransactionCount"){
        assert.equal(a,intent.from);
        if(typeof b==="object"){
          assert.equal(b.blockHash,snapshot.blockHash);
          assert.equal(b.requireCanonical,true);
          counts.push(head);
          return quantity(intent.nonce+(pending||conflict&&id===1?0:1));
        }
        const height=Number(b);
        counts.push(height);
        return quantity(intent.nonce+(height>=blockNumber?1:0));
      }
      assert.equal(method,"eth_getBlockByNumber");
      assert.equal(b,true);
      blocks.push(Number(a));
      return {number:a,hash:blockHash,transactions:[
        {...wallet,nonce:quantity(intent.nonce-1)},
        {...replacement.tx,nonce:quantity(intent.nonce),hash:wrongHash&&id===1?hash:otherHash}
      ]};
    },
    async getTransaction(h){assert.equal(h,otherHash);return replacement.tx},
    async getTransactionReceipt(h){receipts.push(h);return replacement.receipt},
    async getBlock(n){assert.equal(n,blockNumber);return replacement.block}
  }}));
  return {blocks,counts,receipts,lookup:()=>ctx.canonicalNonceTransactionOnce(intent,null,"Approval",snapshot)};
}

test("a still-pending nonce reads two pinned counts and no full blocks",async()=>{
  const {lookup,counts,blocks,receipts}=nonceLookup({pending:true});
  assert.equal((await lookup()).record,null);
  assert.deepEqual(counts,[head,head]);
  assert.deepEqual(blocks,[]);
  assert.deepEqual(receipts,[]);
});

test("an old consumed nonce leads to a single block per provider and a verified replacement",async()=>{
  const {lookup,blocks,receipts}=nonceLookup();
  const {record}=await lookup();
  assert.deepEqual(blocks,[blockNumber,blockNumber]);
  assert.deepEqual(receipts,[otherHash,otherHash]);
  assert.equal(record.receipt.hash,otherHash);
  assert.equal(record.tx.nonce,intent.nonce);
});

test("nonce or replacement hash disagreement cannot confirm a transaction",async()=>{
  const split=nonceLookup({conflict:true});
  await assert.rejects(split.lookup(),/conflicting values/);
  assert.deepEqual(split.blocks,[]);
  const mismatch=nonceLookup({wrongHash:true});
  await assert.rejects(mismatch.lookup(),/replacement hash/i);
  assert.deepEqual(mismatch.receipts,[]);
});

// Swap approvals have separate lifetimes per account, token and spender.
// No provider, storage or wallet from a browser is used here.
function approvalFixture(){
  const storage=new Map(),timers=new Set();
  const token={address:intent.to,symbol:"USDC",decimals:6};
  const state={account:intent.from,from:token,to:{address:"0x"+"77".repeat(20)},
    swapPlan:{useHelper:true,tokenIn:token.address,tokenOut:"0x"+"77".repeat(20),amountIn:1109040n},
    swapAllowanceNonce:0,modalNonce:3,walletChain:369n,swapNativePls:true};
  const helper="0x"+"cc".repeat(20),dual="0x"+"dd".repeat(20);
  const ctx={state,PX_ASSETS:{FINVESTA:"0x"+"99".repeat(20)},CHAIN:{id:369n},ROUTE_HELPER:helper,DUAL_AGGREGATOR_ADDRESS:dual,
    E:{MaxUint256:2n**256n-1n,formatUnits:String,parseUnits:v=>BigInt(v)},
    same:(a,b)=>Boolean(a&&b&&a.toLowerCase()===b.toLowerCase()),safeError:e=>e.message,
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    clearTimeout:t=>timers.delete(t),setTimeout:fn=>{timers.add(fn);return fn},
    swapNativeInput:()=>false,dualAggregatorConfigured:()=>true,refreshSwapState(){},
    swapExecutor:plan=>plan?.useHelper?helper:dual,swapAmount:()=>1109040n,pxEnabled:()=>true,
    betaWriteEnabled:()=>false,$:()=>({classList:{contains:()=>true}}),
    criticalAllowance:async()=>({value:1109040n,snapshot:{blockNumber}}),
    confirmedNonceAt:async()=>intent.nonce,openTokenApproval:async(t,v,s,options)=>{ctx.options=options},
    handleSwapCta:async()=>{ctx.previews++},previews:0,toast:s=>{throw Error(s)},
    reviewTransaction:opts=>{ctx.review=opts}
  };
  runInNewContext(section("  var ADDR = Object.freeze(", "  var INJECTED_DIRECT=")+
    section("  var SWAP_PICKS=", "  function initialSwapPair(")+
    section("  function isPnasBuy(", "  function finvestaOnlyRoutes(")+
    section("  function taxSaleAsset(", "  function transferTaxLabel(")+
    section("  var pendingApprovals=", "  async function criticalDualAllowanceAtSnapshot(")+
    section("  async function approveSwap(", "  function swapCallPlan(")+
    section("  function parseAmountStrict(", "  function allocateRangePercent(")+
    section("  function approvalAmountValue(", "  function approvalLauncherHtml(")+
    section("  function reviewSelectedAllowance(", "  function liquidityPolicyIdentity("),ctx);
  const key=ctx.approvalTrackingKey(state.account,token.address,helper);
  return {ctx,state,key,helper,token,storage,timers};
}

test("a pending approval survives reload, blocks duplicates and refreshes from the confirmed limit",async()=>{
  const {ctx,state,key,storage,timers}=approvalFixture();
  ctx.trackApproval(key,wallet);
  ctx.pendingApprovals.clear();
  assert.equal(ctx.pendingApproval(key).hash,hash);
  assert.equal(ctx.pendingApproval(ctx.approvalTrackingKey(state.account,state.from.address,ctx.DUAL_AGGREGATOR_ADDRESS)),null);
  ctx.clearApprovalTracking(key,otherHash);
  await ctx.approveSwap();
  assert.equal(ctx.options,undefined);
  assert.equal(state.pendingSwapApproval.hash,hash);
  assert.equal(timers.size,1);
  ctx.confirmedNonceAt=async()=>intent.nonce+1;
  await ctx.checkSwapAllowance();
  assert.equal(state.pendingSwapApproval,null);
  assert.equal(state.swapAllowance,1109040n);
  assert.equal(ctx.previews,0);
  assert.equal(timers.size,0);
  assert.equal(storage.size,0);
});

test("a consumed approval nonce never substitutes for a refreshed allowance or authorizes a changed swap",async()=>{
  const {ctx,state,key}=approvalFixture();
  ctx.trackApproval(key,wallet);
  ctx.confirmedNonceAt=async()=>intent.nonce+1;
  ctx.criticalAllowance=async()=>({value:0n,snapshot:{blockNumber}});
  await ctx.checkSwapAllowance();
  assert.equal(state.swapAllowance,0n);
  await ctx.approveSwap();
  await assert.rejects(ctx.options.continue(),/spending limit/);
  assert.equal(ctx.previews,0);
  ctx.criticalAllowance=async()=>({value:1109040n,snapshot:{blockNumber}});
  await ctx.options.continue();
  assert.equal(ctx.previews,1);
  state.swapPlan={...state.swapPlan,useHelper:false};
  await assert.rejects(ctx.options.continue(),/inputs or wallet changed/);
  assert.equal(ctx.previews,1);
});

test("helper allowance options retain explicit unlimited choice, two reviews for a reset and zero-only revocation",async()=>{
  const {ctx,helper,token,state}=approvalFixture();
  await ctx.approveSwap(true);
  const opts=ctx.options;
  assert(opts.manual&&opts.swapApproval&&!opts.exactOnly);
  const review=(value,current,mode,options=opts)=>ctx.reviewSelectedAllowance(token,1109040n,helper,value,current,mode,state.account,options);
  review(2000000n,90n,"custom");
  assert.match(ctx.review.title,/Reset/);
  await ctx.review.autoContinue();
  assert.equal(ctx.review.rows[3][1],"2000000 USDC");
  review(ctx.E.MaxUint256,0n,"unlimited");
  assert.match(ctx.review.title,/unlimited/i);
  assert.throws(()=>ctx.approvalAmountValue("custom",String(ctx.E.MaxUint256),1109040n,token),/acknowledge/);
  review(0n,90n,"custom");
  assert.match(ctx.review.confirmLabel,/Revoke/);
  assert.throws(()=>review(2000000n,0n,"custom",{exactOnly:true}),/exact reviewed/);
  await opts.continue();
  assert.equal(ctx.previews,0);
});

test("stale allowance reads cannot change a new wallet or spender",async()=>{
  const {ctx,state}=approvalFixture();
  const read=ctx.checkSwapAllowance();
  state.account=otherHash.slice(0,42);
  await read;
  assert.equal(state.swapAllowance,null);
  const read2=ctx.checkSwapAllowance();
  state.swapPlan={...state.swapPlan,useHelper:false};
  await read2;
  assert.equal(state.swapAllowance,null);
});

for(const asset of ["FINVESTA","pTGC"])test(asset+" cannot use a stale V3 or helper allowance when a sale quote is missing",async()=>{
  const {ctx,state}=approvalFixture();
  ctx.PX_ASSETS[asset]=state.from.address;
  for(const plan of [state.swapPlan,{...state.swapPlan,useHelper:false},null]){
    state.swapPlan=plan;
    await assert.rejects(ctx.approveSwap(true),/PulseX sale quote/);
    assert.equal(ctx.options,undefined);
  }
});
