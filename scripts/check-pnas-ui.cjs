// Optional offline browser regression: node scripts/check-pnas-ui.cjs
// Requires Playwright with Chromium. Set CHROMIUM_PATH to use a system browser.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {resolve}=require("node:path");
const {chromium}=require("playwright");
const read=file=>readFileSync(resolve(__dirname,"../public/exchange",file),"utf8");
const html=read("index.html"),app=read("app.js");
const ethers=read(html.match(/src="\/exchange\/(vendor\/ethers-[^"]+\.js)"/)[1]);
// Replace startup and external reads. All wallet requests stay in this page.
const startup=app.indexOf("  init().catch(");
assert(startup>0);
const offline=app.slice(0,startup)+`
  requestDisplayUsd=checkTransfersOnSelect=function(){};
  for(var symbol of ["WPLS","eUSDC","PCOCK","pNAS","pDAI"]){
    var address=PX_ASSETS[symbol];
    state.tokens.set(address.toLowerCase(),{address,symbol,name:symbol,decimals:symbol==="eUSDC"?6:18});
  }
  state.from=state.tokens.get(ADDR.wpls.toLowerCase());
  state.to=state.tokens.get(PX_ASSETS.pDAI.toLowerCase());
  state.swapNativePls=true;
  $("appPreloader").hidden=true;
  document.body.classList.remove("app-loading");
  document.body.removeAttribute("aria-busy");
  setAppInteractive(true);
  bindUi();
  renderTokenSides();
  discoverBestPool();
  window.connectTestWallet=function(){
    const unit=10n**18n,account="0x0000000000000000000000000000000000facade";
    const block={blockHash:E.id("preview"),blockNumber:100,blockTimestamp:Math.floor(Date.now()/1000),verification:{}};
    const final={...block,blockHash:E.id("final"),blockNumber:101};
    const test=window.swapTest={creditBps:9200n,requests:[],calls:[]};
    Object.assign(state,{account,walletChain:CHAIN.id,nativeBalance:10000n*unit,rpcOk:true});
    state.from.balance=2000n*unit;
    state.rawWallet={request:async({method})=>{
      if(method==="eth_chainId")return "0x171";
      if(method==="eth_accounts")return [account];
      throw Error("Unexpected wallet request "+method);
    }};
    criticalAllowance=async()=>({value:state.from.balance});
    criticalSnapshotBalance=async()=>state.nativeBalance;
    criticalSnapshotEthCall=async(snapshot,label,token,data)=>{
      if(same(token,PX_ASSETS.pNAS)&&data==="0x8c0b5e22")return E.toBeHex(unit,32);
      if(same(token,PX_ASSETS.PCOCK)&&/^0x(70a08231|dd62ed3e)/.test(data))return E.toBeHex(state.from.balance,32);
      throw Error("Unexpected read "+label);
    };
    activeSwapRpcSnapshot=async()=>final;
    conservativeFeeData=async()=>({maxFeePerGas:1n});
    criticalNextNonce=async()=>3;
    planDualV3Swap=async(tokenIn,tokenOut,amountIn,callback,options)=>{
      const snapshot=options.snapshot||block;
      const leg={venue:0,fee:10000,pool:PNAS_MAIN_BUY_POOL,amountIn,amountOut:amountIn};
      const row={kind:"single",routes:[leg],amountIn,totalOut:amountIn,mid:{num:amountIn,den:1n}};
      const [plan]=rankPnasRoutes([row],snapshot.blockHash,tokenIn,{num:unit,den:10000n},false);
      return {...plan,tokenIn,tokenOut,snapshot,candidates:[],alternatives:[],venueMode:"finvesta",
        aggregatorCodeHash:HOP_AGGREGATOR_HASH,pnasTransferCap:unit};
    };
    callSwapAt=async(snapshot,execution)=>{
      const {mode,data,minAmountOut,plan}=execution;
      if(mode==="protected")test.calls.push(data);
      const out=plan.totalOut*test.creditBps/10000n;
      return {netAmountOut:snapshot===final&&test.belowMinimum?minAmountOut-1n:out};
    };
    getSigner=async()=>({
      getAddress:async()=>account,
      estimateGas:async()=>test.gas||300000n,
      sendTransaction:async tx=>{
        test.requests.push(tx.data);
        return {...tx,from:account,hash:E.id("local receipt")};
      }
    });
    confirmExactTransaction=async tx=>({hash:tx.hash,blockNumber:102});
    refreshBalances=async()=>{};
  };
})();`;
async function check(browser,viewport){
  const mobile=viewport.width<600;
  const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,reducedMotion:"reduce"});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const url="https://finvesta.test/exchange/";
  await page.route("**/*",route=>route.request().url()===url?
    route.fulfill({contentType:"text/html",body:html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")}):route.abort());
  await page.goto(url);
  await page.addScriptTag({content:ethers});
  await page.addScriptTag({content:offline});
  assert.deepEqual(errors,[]);
  const el=id=>page.locator("#"+id);
  const click=node=>mobile?node.tap():node.click();
  async function choose(side,symbol){
    await click(el(side+"TokenButton"));
    await click(page.locator("#tokenList button").filter({has:page.getByText(symbol,{exact:true})}));
    assert.equal(await el(side+"TokenSymbol").textContent(),symbol);
  }
  const fin=el("finvestaOnlyRoutes"),px=el("pulseXRoutes");
  await click(px);
  await click(fin);
  assert(await fin.isChecked()&&!await px.isChecked());
  await choose("to","pNAS");
  for(const input of ["PLS","WPLS","PCOCK","eUSDC"]){
    if(input!=="PLS")await choose("from",input);
    const direct=input==="PCOCK";
    assert(await fin.isHidden()&&await fin.isDisabled());
    assert(await px.isHidden()&&await px.isDisabled());
    assert.equal(await fin.isChecked(),direct);
    assert.equal(await px.isChecked(),!direct);
    assert.equal(await el("fvRouteHint").textContent(),direct?"Finvesta V3 · PCOCK/pNAS 1%":"PulseX V1/V2 + Finvesta V3");
    assert(await el("pnasRouteMode").isVisible()&&await el("pnasPolicyNotice").isVisible());
    const box=await el("pnasRouteMode").boundingBox();
    assert(box.x>=0&&box.x+box.width<=viewport.width);
  }
  await choose("to","pDAI");
  assert(await fin.isVisible()&&await fin.isEnabled()&&await fin.isChecked());
  assert(await px.isVisible()&&await px.isDisabled()&&!await px.isChecked());
  assert(await el("pnasRouteMode").isHidden()&&await el("pnasPolicyNotice").isHidden());

  await choose("from","PCOCK");
  await choose("to","pNAS");
  await page.evaluate(()=>window.connectTestWallet());
  const cta=el(mobile?"swapCtaFloat":"swapCta"),warning=el("pnasQuoteWarning");
  const confirm=el("reviewConfirm"),cancel=page.locator(".review-actions [data-close]");
  async function preview(amount){
    await el("amountIn").fill(amount);
    if(mobile){
      // The floating action hides while it would cover the route diagram.
      await page.waitForFunction(()=>!document.getElementById("mobileSwapDock").hidden);
      await el("swapPriceImpact").evaluate(node=>node.scrollIntoView({block:"center"}));
    }
    await click(cta);
    await confirm.waitFor();
    assert(await el("quoteIssue").isHidden());
    assert(await confirm.isEnabled());
  }
  // The wallet measures 920 pNAS against a 1,000 pNAS quote.
  await preview("1000");
  assert(await el("reviewWarning").isVisible());
  assert.match(await el("reviewWarning").textContent(),/more than 5% below.*You can continue/);
  assert.equal(await confirm.getAttribute("aria-describedby"),"reviewWarning");
  assert.match(await confirm.textContent(),/Swap anyway/);
  await click(cancel);
  assert(await warning.isVisible());
  assert.equal(await el("amountIn").inputValue(),"1000");
  assert.equal(await page.evaluate(()=>swapTest.requests.length),0);

  // Editing clears the warning. Even a healthy quote still enforces slippage.
  await page.evaluate(()=>{swapTest.creditBps=10000n;swapTest.belowMinimum=true});
  await preview("900");
  assert(await warning.isHidden());
  assert.doesNotMatch(await el("modal").textContent(),/more than 5% below|Swap anyway/);
  await click(confirm);
  await el("reviewInlineStatus").waitFor();
  assert.match(await el("reviewInlineStatus").textContent(),/below your protected minimum/);
  assert.equal(await page.evaluate(()=>swapTest.requests.length),0);
  await click(cancel);

  // A higher gas estimate alone can warrant a warning. Exercise both wallet
  // preview and a change first seen in the last check before signing.
  await page.evaluate(late=>{
    swapTest.calls=[];
    swapTest.belowMinimum=false;
    if(!late)swapTest.gas=1000000n;
  },mobile);
  await preview("1000");
  assert.equal(await warning.isVisible(),!mobile);
  assert.equal(await el("reviewWarning").isVisible(),!mobile);
  if(mobile)await page.evaluate(()=>{swapTest.gas=1000000n});
  else assert.match(await confirm.textContent(),/Swap anyway/);
  await click(confirm);
  await page.waitForFunction(()=>document.getElementById("txStepChain")?.textContent.includes("Verified in block"));
  assert.match(await el("reviewWarning").textContent(),/more than 5% below/);
  if(mobile)assert.match(await el("toastStack").textContent(),/more than 5% below/);
  const {calls,requests}=await page.evaluate(()=>swapTest);
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
  assert.deepEqual(requests,[calls[0]]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("pNAS preferences, warnings, cancel, edit, slippage and synthetic swap passed at "+viewport.width+"×"+viewport.height);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try{
    await check(browser,{width:1440,height:960});
    await check(browser,{width:390,height:844});
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
