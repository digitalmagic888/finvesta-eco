// Unmodified web app, historical RPC reads, local synthetic wallet + receipt.
// NODE_USE_ENV_PROXY=1 CHROMIUM_PATH=/usr/bin/chromium node scripts/check-pnas-swap.cjs
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const {readFileSync,existsSync,writeFileSync}=require("node:fs");
const {resolve}=require("node:path");
const {createHash}=require("node:crypto");
let tag="0x"+(28425569).toString(16);
const sender="0x0000000000000000000000000000000000facade";
const helper="0xa341497aac84ab8afbf00fa7e132898ee7de3f1e";
const wpls="0xa1077a294dde1b09bb078844df40758a5d0f9a27",pnas="0xb709276c0e8d3a5372a13d4fea886496f396fea1";
const pdai="0x6b175474e89094c44da98b954eedeac495271d0f";
const balance="0x"+(22000000n*10n**18n).toString(16);
const sandbox={TextEncoder,TextDecoder,Uint8Array};
sandbox.self=sandbox;
const local=path=>readFileSync(resolve(__dirname,"../public","."+path),"utf8");
const vendor=local("/exchange/index.html").match(/src="(\/exchange\/vendor\/ethers-[^"]+\.js)"/)[1];
require("node:vm").runInNewContext(local(vendor),sandbox);
const E=sandbox.ethers;
const fullBalance="22285.12063627226224682",deposit=E.parseEther(fullBalance);
// pDAI uses the Dai balance and allowance mappings at slots 2 and 3.
// Model an already funded, exactly approved synthetic sender for eth_call only.
const slot=(address,base)=>E.keccak256(E.AbiCoder.defaultAbiCoder().encode(["address","uint256"],[address,base]));
const daiDiff={
  [slot(sender,2)]:E.toQuantity(deposit),
  [slot(helper,slot(sender,3))]:E.toQuantity(deposit)
};
const pcock="0xc10a4ed9b4042222d69ff0b374eddd47ed90fc1f",aggregator="0xcb3dd3fa0b24c53a7b87abbcb6d79c57a2ba9137";
const directAmount=E.parseEther("500000");
const pcockDiff={
  [slot(sender,0)]:E.toQuantity(directAmount),
  [slot(aggregator,slot(sender,1))]:E.toQuantity(directAmount)
};
let direct=false;
const daiTag=E.toQuantity(28425719);
let txHash="0x"+"aa".repeat(32);
const official="https://rpc.pulsechain.com";
const url="https://finvesta.test/exchange/?from="+wpls+"&to="+pnas+"&amount=11000000&settle=pls";
const cache=new Map(),queue=[],reviews=[],calls=[],errors=[];
let timer,header,tx,receipt,publicFailures=0,simulateOutage=0,failSimulation=false;
async function flush(){
  timer=null;
  while(queue.length){
    const batch=queue.splice(0,10);
    try{
      const response=await fetch(official,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(batch.map(({method,params},id)=>({jsonrpc:"2.0",method,params,id}))),
        signal:AbortSignal.timeout(15000)});
      assert(response.ok,"HTTP "+response.status);
      const rows=await response.json();
      for(const [id,item] of batch.entries()){
        const row=rows.find(x=>x.id===id);
        assert(row,"Missing RPC result");
        if(row.error&&!/revert/i.test(row.error.message))throw Error(item.method+" "+row.error.message);
        item.resolve(row);
      }
    }catch(error){batch.forEach(item=>item.reject(error))}
  }
}
function historical(method,params){
  // The only path out of this process. Wallet methods cannot be forwarded.
  assert(["eth_getBlockByNumber","eth_getBlockByHash","eth_call","eth_getCode"].includes(method),method);
  const key=createHash("sha256").update(JSON.stringify([method,params])).digest("hex");
  if(!cache.has(key))cache.set(key,new Promise((resolve,reject)=>{
    const file=process.env.REPLAY_CACHE&&process.env.REPLAY_CACHE+"/"+key;
    if(file&&existsSync(file))return resolve(JSON.parse(readFileSync(file)));
    queue.push({method,params,resolve:row=>{if(file)writeFileSync(file,JSON.stringify(row));resolve(row)},reject});
    timer??=setTimeout(flush,25);
  }));
  return cache.get(key);
}
function syntheticSend(input){
  // No private key, signature or broadcast. Only this fixture sees the
  // wallet request. Compare its bytes with the protected eth_call.
  assert.equal(input.to.toLowerCase(),direct?aggregator:helper);
  assert.equal(input.from.toLowerCase(),sender);
  const dai=tag===daiTag&&!direct;
  assert.equal(BigInt(input.value||0),dai||direct?0n:11000000n*10n**18n);
  if(direct){
    const abi=new E.Interface([
      "function swapDirect(address tokenIn,address tokenOut,(uint8 venue,uint24 fee,uint256 amountIn,uint256 minAmountOut,uint160 sqrtPriceLimitX96) route,address recipient,uint256 deadline,uint256 minAmountOut,bool nativeIn,bool nativeOut) payable returns(uint256 netAmountOut)"
    ]);
    const args=abi.decodeFunctionData("swapDirect",input.data);
    assert.equal(args.tokenIn.toLowerCase(),pcock);
    assert.equal(args.tokenOut.toLowerCase(),pnas);
    assert.equal(args.recipient.toLowerCase(),sender);
    assert.equal(args.route.venue,0n);
    assert.equal(args.route.fee,10000n);
    assert.equal(args.route.amountIn,directAmount);
    assert(args.minAmountOut>0n&&args.route.minAmountOut>0n&&args.deadline>BigInt(header.timestamp));
    assert(!args.nativeIn&&!args.nativeOut);
  }else{
    const abi=new E.Interface([
      "function swapExactIn(address tokenIn,address tokenOut,uint256 amountIn,(uint256 amountIn,(uint8 venue,address tokenOut,uint24 fee,uint256 minOut)[] hops)[] routes,uint256 minOut,uint256 deadline,bool nativeIn,bool nativeOut) payable returns(uint256 amountOut)"
    ]);
    const args=abi.decodeFunctionData("swapExactIn",input.data);
    assert.equal(args.tokenIn.toLowerCase(),dai?pdai:wpls);
    assert.equal(args.tokenOut.toLowerCase(),pnas);
    assert.equal(args.amountIn,dai?deposit:BigInt(input.value));
    assert.equal(args.nativeIn,!dai);
    assert.equal(args.nativeOut,false);
    assert(args.minOut>0n&&args.deadline>BigInt(header.timestamp));
    assert.equal(args.routes.length,1);
    const [{hops,amountIn}]=args.routes;
    assert.equal(amountIn,args.amountIn);
    assert(hops.length>=2&&hops.length<=3);
    assert(hops.every(h=>h.minOut>0n&&[0n,2n,3n].includes(h.venue)));
    assert(hops.slice(0,-1).some(h=>[2n,3n].includes(h.venue)));
    assert.equal(hops.at(-2).tokenOut.toLowerCase(),"0xc10a4ed9b4042222d69ff0b374eddd47ed90fc1f");
    assert.equal(hops.at(-1).venue,0n);
    assert.equal(hops.at(-1).fee,10000n);
    assert.equal(hops.at(-1).tokenOut.toLowerCase(),pnas);
  }
  assert.equal(BigInt(input.nonce),0n);
  const simulations=calls.filter(c=>c.data===input.data&&c.from?.toLowerCase()===sender&&BigInt(c.value||0)===BigInt(input.value||0));
  assert(simulations.length>=2,"missing matching preview and pre-sign simulation");
  reviews.push(input);
  assert.equal(reviews.length,direct?3:dai?2:1);
  const shared={from:sender,to:direct?aggregator:helper,transactionIndex:"0x0",blockHash:header.hash,blockNumber:tag,type:"0x0",gasPrice:header.baseFeePerGas};
  tx={...shared,hash:txHash,chainId:"0x171",nonce:"0x0",input:input.data,value:input.value||"0x0",gas:"0xb71b0",v:"0x1b",r:"0x1",s:"0x1"};
  receipt={...shared,transactionHash:txHash,contractAddress:null,logs:[],logsBloom:"0x"+"00".repeat(256),
    status:"0x1",gasUsed:"0x71820",cumulativeGasUsed:"0x71820",effectiveGasPrice:header.baseFeePerGas};
  return txHash;
}
async function respond({method,params=[],id}){
  const ok=result=>({id,jsonrpc:"2.0",result});
  if(method==="eth_chainId")return ok("0x171");
  if(method==="eth_blockNumber")return ok(tag);
  if(method==="eth_getTransactionCount")return ok("0x0");
  if(method==="eth_getBalance")return ok(balance);
  if(method==="eth_getTransactionByHash")return ok(tx);
  if(method==="eth_getTransactionReceipt")return ok(receipt);
  if(method==="eth_gasPrice")return ok(header.baseFeePerGas);
  if(method==="eth_maxPriorityFeePerGas")return ok("0x3b9aca00");
  if(method==="eth_estimateGas")return ok("0x71820");
  if(method==="eth_getBlockByNumber"&&["latest",tag].includes(params[0]))return ok(header);
  if(method==="eth_call"||method==="eth_getCode"){
    if(!params[1]||params[1]==="latest")params[1]=tag;
    const c=params[0];
    const token=direct?pcock:pdai,diff=direct?pcockDiff:daiDiff;
    if(c.from?.toLowerCase()===sender&&c.to?.toLowerCase()===(direct?aggregator:helper)){
      assert.equal(params[1].blockHash,header.hash);
      assert.equal(params[1].requireCanonical,true);
      calls.push(c);
      params[2]={[sender]:{balance}};
      if(tag===daiTag)params[2][token]={stateDiff:diff};
    }
    if(tag===daiTag&&c.to?.toLowerCase()===token&&/^0x(70a08231|dd62ed3e)/i.test(c.data)&&
       c.data.slice(34,74).toLowerCase()===sender.slice(2)){
      params[2]={[token]:{stateDiff:diff}};
    }
  }
  return {...await historical(method,params),id};
}
async function run(browser){
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  page.setDefaultTimeout(40000);
  await page.clock.setFixedTime(new Date(Number(header.timestamp)*1000+3000));
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",msg=>{if(msg.type()==="error"&&!msg.text().includes("Failed to load resource"))console.warn(msg.text().slice(0,180))});
  await page.exposeFunction("mockWallet",async req=>{
    if(req.method==="eth_accounts"||req.method==="eth_requestAccounts")return [sender];
    if(req.method==="eth_sendTransaction")return syntheticSend(req.params[0]);
    return (await respond(req)).result;
  });
  await page.addInitScript(()=>{
    window.walletRequests=[];
    window.ethereum={request:req=>{window.walletRequests.push(req.method);return window.mockWallet(req)},on(){},removeListener(){}};
    const info={name:"Synthetic PulseChain",uuid:"dcba1234-1111-4111-8111-aabbccddeeff",rdns:"test.finvesta",icon:""};
    window.addEventListener("eip6963:requestProvider",()=>window.dispatchEvent(
      new CustomEvent("eip6963:announceProvider",{detail:{provider:window.ethereum,info}})));
  });
  await page.route("**/*",async route=>{
    const request=route.request(),location=new URL(request.url());
    if(location.hostname==="finvesta.test"){
      const path=location.pathname==="/exchange/"?"/exchange/index.html":location.pathname;
      const file=resolve(__dirname,"../public","."+path);
      if(!file.startsWith(resolve(__dirname,"../public")+"/")||!existsSync(file))return route.abort();
      return route.fulfill({path:file});
    }
    if(location.hostname==="pulsechain-rpc.publicnode.com"){publicFailures++;return route.abort("failed")}
    if(location.origin!==official)return route.abort();
    const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*"};
    if(request.method()==="OPTIONS")return route.fulfill({headers,status:204});
    try{
      const req=request.postDataJSON();
      if(failSimulation&&req.method==="eth_call"&&req.params[0]?.to?.toLowerCase()===helper&&req.params[0]?.from?.toLowerCase()===sender){
        failSimulation=false;
        return route.fulfill({headers,status:503,body:"Temporary outage"});
      }
      if(simulateOutage&&req.method==="eth_getBlockByNumber"&&req.params[0]==="latest"){
        simulateOutage--;
        return route.fulfill({headers,status:503,body:"Temporary outage"});
      }
      const json=Array.isArray(req)?await Promise.all(req.map(respond)):await respond(req);
      return await route.fulfill({headers,json});
    }catch(error){errors.push(String(error));await route.abort().catch(()=>{})}
  });
  const el=id=>page.locator("#"+id);
  const wait=async (id,re)=>page.waitForFunction(([id,pattern])=>new RegExp(pattern).test(document.getElementById(id)?.textContent),[id,re.source]);
  async function dismissDisclosure(button){
    const dialog=el("pnasDisclosure");
    await dialog.waitFor({state:"visible"});
    assert.equal(await page.evaluate(()=>document.activeElement.id),"pnasDisclosureSummary");
    // Both replay blocks report a one-token limit, including the empty pDAI form.
    await page.locator("#pnasDisclosureContinue:enabled").waitFor({state:"visible"});
    assert.match(await el("pnasLimitDetails").innerText(),/You cannot sell or transfer more than 1\s+pNAS .*in a single transaction\. The same limit applies in every pool and on every exchange, including Finvesta\. This is an indefinite security measure with no scheduled end date\./);
    if(button==="Escape")await page.keyboard.press("Escape");
    else await el(button).click();
    await dialog.waitFor({state:"hidden"});
    assert.deepEqual(await page.evaluate(()=>window.walletRequests),[],"disclosure must not prompt a wallet");
  }
  try{
    await page.goto(url);
    await el("appPreloader").waitFor({state:"hidden"});
    await dismissDisclosure("Escape");
    assert(await el("walletList").isHidden());
    await wait("swapCtaLabel",/Connect wallet/);
    const quote=await el("amountOut").textContent();
    console.log("PLS quote",quote,await el("quoteFreshness").textContent());
    const paths=await el("routeCandidates").textContent();
    assert.match(quote,/4,116,193\.201071/);
    assert.match(paths,/4,111,297\.583225/);
    assert.doesNotMatch(paths,/Liberty|direct|62,264/i);
    await el("swapCta").click();
    await dismissDisclosure("pnasDisclosureContinue");
    await page.locator("#walletList [data-wallet-key]").first().click();
    await wait("swapCtaLabel",/Preview native PLS/);
    simulateOutage=1;
    await el("swapCta").click();
    await el("reviewConfirm").waitFor({state:"visible"});
    assert.equal(simulateOutage,0);
    const review=await el("modal").textContent();
    assert.match(review,/1 RPC · rpc.pulsechain.com/);
    assert.match(review,/pNAS transfer restriction/);
    assert.match(review,/You cannot sell or transfer more than 1 pNAS/);
    assert.doesNotMatch(review,/High price impact/);
    assert(publicFailures>0);
    failSimulation=true;
    await el("reviewConfirm").click();
    await wait("txStepChain",/Verified in block/);
    assert.equal(reviews.length,1);
    assert.equal(failSimulation,false);
    console.log("Verified one synthetic request and local receipt, public node offline, first signer head and first final simulation failed. Hash-pinned helper simulations:",calls.length);
    await page.goto("about:blank");
    tag=daiTag;
    tx=receipt=undefined;
    txHash="0x"+"bb".repeat(32);
    header=(await historical("eth_getBlockByNumber",[tag,false])).result;
    console.log("pDAI replay",header.hash);
    assert.equal(header.hash,"0xd3bba2fa10cf366518d4749e475dc4330cfeed72a8f7a303d787f4b694779d3c");
    await page.clock.setFixedTime(new Date(Number(header.timestamp)*1000+3000));
    await page.goto(url.split("?")[0]+"?from="+pdai+"&to="+pnas);
    await el("appPreloader").waitFor({state:"hidden"});
    await dismissDisclosure("pnasDisclosureContinue");
    simulateOutage=1;
    await el("amountIn").fill("22000");
    await wait("swapCtaLabel",/Connect wallet/);
    assert.equal(await el("amountIn").inputValue(),"22000");
    assert.equal(await el("fromTokenSymbol").textContent(),"pDAI");
    console.log("22,000 pDAI quote",await el("amountOut").textContent(),await el("quoteFreshness").textContent());
    assert.equal(simulateOutage,0);
    assert.doesNotMatch(await el("routeCandidates").textContent(),/direct|Liberty/i);
    assert.match(await el("amountOut").textContent(),/2,411,741\.122304/);
    await el("swapCta").click();
    await page.locator("#walletList [data-wallet-key]").first().click();
    await wait("swapCtaLabel",/Simulate protected route/);
    simulateOutage=1;
    await el("maxButton").click();
    await page.waitForFunction(amount=>document.getElementById("amountIn").value===amount,fullBalance);
    await wait("swapCtaLabel",/Simulate protected route/);
    assert.equal(simulateOutage,0);
    assert.doesNotMatch(await el("toastStack").textContent(),/Failed to fetch/i);
    const full=await el("amountOut").textContent();
    console.log("Full pDAI quote",full);
    assert.match(full,/2,442,825\.567754/);
    assert.doesNotMatch(await el("routeCandidates").textContent(),/direct|Liberty/i);
    await el("swapCta").click();
    await el("reviewConfirm").waitFor({state:"visible"});
    assert.match(await el("modal").textContent(),/pNAS transfer restriction/);
    await el("reviewConfirm").click();
    await wait("txStepChain",/Verified in block/);
    assert.equal(reviews.length,2);
    console.log("Verified pDAI MAX recovery, exact synthetic allowance, one token swap request and local receipt");
    await page.goto("about:blank");
    tx=receipt=undefined;
    txHash="0x"+"cc".repeat(32);
    direct=true;
    await page.goto(url.split("?")[0]+"?from="+pcock+"&to="+pnas+"&amount=500");
    await el("appPreloader").waitFor({state:"hidden"});
    await dismissDisclosure("pnasDisclosureContinue");
    await wait("swapCtaLabel",/Connect wallet/);
    assert.equal(await el("rfKind").textContent(),"Direct route");
    assert.match(await el("routeCandidates").textContent(),/direct/i);
    console.log("PCOCK direct",await el("amountOut").textContent());
    assert(await el("pnasImpactWarning").isHidden());
    await el("amountIn").fill("50000");
    await wait("swapCtaLabel",/Connect wallet/);
    assert.match(await el("swapPriceImpact").textContent(),/−7\.66%/);
    assert(await el("pnasImpactWarning").isHidden());
    await el("amountIn").fill("500000");
    await wait("swapCtaLabel",/Connect wallet/);
    assert(await el("pnasImpactWarning").isVisible());
    assert.match(await el("pnasImpactWarning").textContent(),/High price impact.*You can continue/);
    assert(await el("swapCta").isEnabled());
    assert(await el("quoteIssue").isHidden());
    console.log("Large direct buy",await el("amountOut").textContent(),await el("pnasImpactWarning").textContent());
    await page.setViewportSize({width:390,height:844});
    const warning=await el("pnasImpactWarning").boundingBox();
    assert(warning&&warning.x>=0&&warning.x+warning.width<=390);
    await page.setViewportSize({width:1440,height:960});
    await el("swapCta").click();
    await page.locator("#walletList [data-wallet-key]").first().click();
    await wait("swapCtaLabel",/Simulate protected route/);
    await el("swapCta").click();
    await el("reviewConfirm").waitFor({state:"visible"});
    assert.match(await el("modal").textContent(),/High price impact.*You can continue/);
    assert(await el("reviewConfirm").isEnabled());
    await el("reviewConfirm").click();
    await wait("txStepChain",/Verified in block/);
    assert.equal(reviews.length,3);
    console.log("Direct high-impact PCOCK review continued through a synthetic wallet request and local receipt");
    assert.deepEqual(errors,[]);
  }catch(error){
    console.error(errors.slice(0,5),await page.evaluate(()=>Object.fromEntries(
      ["preloaderStatus","pnasDisclosureSummary","swapCtaLabel","amountOut","quoteIssueReason","quoteFreshness","swapNotice","modalTitle","toastStack","reviewInlineStatus","txStepChain"]
      .map(id=>[id,document.getElementById(id)?.textContent.slice(0,350)]))));
    throw error;
  }
}
(async()=>{
  header=(await historical("eth_getBlockByNumber",[tag,false])).result;
  assert.equal(header.hash,"0x7c941c29965a600bec26115be2d954a90cc5e312597caaf1b5d49c3c446a59ef");
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try{await run(browser)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
