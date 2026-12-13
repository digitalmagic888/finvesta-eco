// No RPC or wallet required.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {contracts, dayIndex, readBalances, series, valueAt, verifyHistory} from "../public/exchange/brains/metrics.mjs";

const data = JSON.parse(readFileSync(new URL("../public/exchange/brains/history.json", import.meta.url), "utf8"));
const samples = verifyHistory(data);

test("archive holds 90 consecutive daily closes for both brain addresses", () => {
  assert.equal(samples.length, 90);
  assert.equal(new Set(samples.map(p => p.hash)).size, 90);
  for (let i = 1; i < samples.length; i++) {
    assert.equal(dayIndex(samples[i]) - dayIndex(samples[i-1]), 1);
  }
  assert.throws(() => verifyHistory({...data, chainId:1}));
  assert.throws(() => verifyHistory({...data, wgpp:data.gasMoney}));
  assert.throws(() => verifyHistory({...data, samples:[samples[1],samples[0]]}));
  assert.throws(() => verifyHistory({...data, samples:[{...samples[0],wpls:"0"}]}));
});

test("the USD estimate uses reserves at each sample and the correct decimals", () => {
  const p = {gasMoney:"2000000000000000000", wgpp:"1000000000000000000", usdc:"1500000", wpls:"3000000000000000000"};
  assert.deepEqual(valueAt(p,"gasMoney"), {pls:2,usd:1});
  assert.deepEqual(valueAt(p,"wgpp"), {pls:1,usd:0.5});
  assert.deepEqual(valueAt({...p,usdc:"750000"},"gasMoney"), {pls:2,usd:0.5});
});

test("each date has one reading and a newer finalized point supersedes a same-day sample", () => {
  const close = samples.at(-1);
  const next = {...close, time:close.time+86400, block:close.block+1};
  for (const n of [7,30,90]) {
    const result = series(samples,next,n);
    assert.equal(result.at(-1),next);
    assert.equal(result.length,n+1);
    assert.equal(series(samples,close,n).at(-1),close);
    assert.equal(series(samples,samples[0],n).at(-1),close);
    assert.deepEqual(series([],next,n),[next]);
  }
  assert.deepEqual(series([],null,7),[]);
});

test("live reads pin balances, supervisor mapping and reserves to one finalized hash", async t => {
  const word = n => BigInt(n).toString(16).padStart(64,"0");
  const hash = "0x"+word(369), time = Math.floor(Date.now()/1000)-100;
  let secondBrain = contracts.wgpp;
  t.mock.method(globalThis,"fetch", async (_url, options) => {
    const requests = JSON.parse(options.body);
    const results = requests.map(({id, method, params}) => {
      let result;
      if (method==="eth_chainId") result="0x171";
      else if (method==="eth_getBlockByNumber") {
        assert.deepEqual(params,["finalized",false]);
        result={hash,number:"0x123",timestamp:"0x"+time.toString(16)};
      } else {
        assert.deepEqual(params[1],{blockHash:hash,requireCanonical:true});
        if (method==="eth_getBalance") result=params[0]===contracts.gasMoney?"0xa":"0xb";
        else {
          assert.equal(method,"eth_call");
          const selector = params[0].data;
          if (selector==="0x0902f1ac") result="0x"+word(80)+word(25)+word(time);
          if (selector==="0x0dfe1681") result="0x"+word(contracts.usdc);
          if (selector==="0xd21220a7") result="0x"+word(contracts.wpls);
          if (selector==="0x7eba594f") result="0x"+word(324);
          if (selector.startsWith("0x097553cb")) result="0x"+word(selector.endsWith("0")?contracts.gasMoney:secondBrain);
        }
      }
      return {id,result};
    });
    return Response.json(results.reverse());
  });
  const p=await readBalances("test");
  assert.deepEqual([p.gasMoney,p.wgpp,p.upkeeps,p.usdc,p.wpls],["10","11",324n,"80","25"]);
  secondBrain=contracts.gasMoney;
  await assert.rejects(readBalances("test"), /Unexpected supervisor/);
});
