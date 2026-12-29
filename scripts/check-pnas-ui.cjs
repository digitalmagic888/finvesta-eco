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
  const unit=10n**18n;
  const block={blockHash:E.id("preview"),blockNumber:100,blockTimestamp:Math.floor(Date.now()/1000),verification:{}};
  const final={...block,blockHash:E.id("final"),blockNumber:101};
  const test=window.swapTest={cap:unit,creditBps:9200n,requests:[],calls:[]};
  activeSwapRpcSnapshot=async()=>final;
  criticalSnapshotEthCall=async(snapshot,label,token,data)=>{
    if(same(token,PX_ASSETS.pNAS)&&data==="0x8c0b5e22")return test.cap==null?"0x":E.toBeHex(test.cap,32);
    if(same(token,PX_ASSETS.PCOCK)&&/^0x(70a08231|dd62ed3e)/.test(data))return E.toBeHex(state.from.balance,32);
    throw Error("Unexpected read "+label);
  };
  $("appPreloader").hidden=true;
  document.body.classList.remove("app-loading");
  document.body.removeAttribute("aria-busy");
  setAppInteractive(true);
  bindUi();
  renderTokenSides();
  discoverBestPool();
  window.beginCompound=function(outputSymbol,approved){
    const token0=state.tokens.get(PX_ASSETS.PCOCK.toLowerCase());
    const token1=state.tokens.get(PX_ASSETS[outputSymbol].toLowerCase());
    const position={token0,token1,fee:10000,poolAddress:PNAS_MAIN_BUY_POOL,tokenId:1n};
    buildCompoundRebalancePlan=async()=>({
      required:true,inputSide:0,amountIn:unit,estimatedOut:unit,range:{mode:"both"},
      snapshot:{block:100,rpcSnapshot:block,inputToken:token0,outputToken:token1,
        caps:[2n*unit,0n],allowance:approved?unit:0n}
    });
    quoteCompoundRebalance=async()=>({out:unit,minimum:unit,impactBps:0});
    openCompoundBalanceModal(position,{});
  };
  window.connectTestWallet=function(){
    const account="0x0000000000000000000000000000000000facade";
    Object.assign(state,{account,walletChain:CHAIN.id,nativeBalance:10000n*unit,rpcOk:true});
    state.from.balance=2000n*unit;
    state.rawWallet={request:async({method})=>{
      if(method==="eth_chainId")return "0x171";
      if(method==="eth_accounts")return [account];
      throw Error("Unexpected wallet request "+method);
    }};
    criticalAllowance=async()=>({value:state.from.balance});
    criticalSnapshotBalance=async()=>state.nativeBalance;
    conservativeFeeData=async()=>({maxFeePerGas:1n});
    criticalNextNonce=async()=>3;
    planDualV3Swap=async(tokenIn,tokenOut,amountIn,callback,options)=>{
      const snapshot=options.snapshot||block;
      const leg={venue:0,fee:10000,pool:PNAS_MAIN_BUY_POOL,amountIn,amountOut:amountIn};
      const row={kind:"single",routes:[leg],amountIn,totalOut:amountIn,mid:{num:amountIn,den:1n}};
      const [plan]=rankPnasRoutes([row],snapshot.blockHash,tokenIn,{num:unit,den:10000n},false);
      return {...plan,tokenIn,tokenOut,snapshot,candidates:[],alternatives:[],venueMode:"finvesta",
        aggregatorCodeHash:HOP_AGGREGATOR_HASH,pnasTransferCap:test.cap};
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
  await page.context().route("**/*",route=>route.request().url()===url?
    route.fulfill({contentType:"text/html",body:html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")}):route.abort());
  async function load(source=offline){
    await page.goto(url);
    await page.addScriptTag({content:ethers});
    await page.addScriptTag({content:source});
  }
  await load();
  assert.deepEqual(errors,[]);
  const el=id=>page.locator("#"+id);
  const click=node=>mobile?node.tap():node.click();
  const dialog=el("pnasDisclosure"),proceed=el("pnasDisclosureContinue");
  const remember=dialog.getByRole("checkbox",{name:"Do not show this again"});
  const focus=()=>page.evaluate(()=>document.activeElement.id);
  const limitText=amount=>"You cannot sell or transfer more than "+amount+" pNAS from a personal wallet in a single transaction. The same limit applies in every pool and on every exchange, including Finvesta. This is an indefinite security measure with no scheduled end date.";
  async function disclosure(){
    await dialog.waitFor();
    assert.equal(await focus(),"pnasDisclosureSummary");
    assert.equal(await dialog.evaluate(node=>node.scrollTop),0);
    assert.equal(await el("pnasDisclosureContent").evaluate(node=>node.scrollTop),0);
    assert(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth));
    const tree=await dialog.ariaSnapshot();
    assert.match(tree,/dialog "P N A S purchase warning"/);
    assert.match(tree,/P N A S upkeep remains fully operational.*Authorized contracts can still sell protocol holdings/);
    assert.match(tree,/Protocol sales add P N A S to a liquidity pool.*can push the price down/);
    assert.match(tree,/Purchases by the buyback vault or other buyers.*remove P N A S.*can offset selling pressure and push the price up/);
    assert.match(tree,/Switching pools or exchanges does not raise your personal wallet limit/);
    assert.match(tree,/Only atomic arbitrage can rebalance prices across the web of Finvesta V3 liquidity pools linked to P N A S/);
    assert.match(tree,/Both trades must succeed or neither takes effect/);
    assert.match(tree,/Specialized controllers compete/);
    assert.doesNotMatch(tree,/traders/i);
    const cap=await page.evaluate(()=>swapTest.cap);
    if(cap){
      const limit=limitText(Number(cap/10n**18n)),spoken=limit.replace("pNAS","P N A S");
      assert.equal((await el("pnasLimitDetails").innerText()).replace(/\s+/g," "),limit);
      assert(tree.includes(spoken)&&tree.indexOf(spoken)<tree.indexOf("holder snapshot"));
      assert(tree.indexOf(spoken)<tree.indexOf("Exit Page"));
    }else{
      assert.doesNotMatch(tree,/You cannot sell or transfer more than|indefinite security measure/);
    }
    assert.match(tree,/Finvesta introduced this limit/);
    const cutoff=dialog.locator("time");
    assert.equal(await cutoff.getAttribute("datetime"),"2027-01-11T08:00:00Z");
    assert.equal(await cutoff.locator("strong").innerText(),"08:00 UTC on January 11, 2027");
    assert.match(tree,/eight in the morning, Coordinated Universal Time, on January 11, 2027/);
    assert.match(tree,/one new token for each P N A S recorded in the snapshot/);
    assert.match(tree,/You can sell the new token on the open market\./);
    assert.doesNotMatch(tree,/subject to buyer demand and available liquidity/i);
    assert.match(tree,/one-to-one ratio applies to token quantities only. It does not guarantee equal market value/);
    assert.match(tree,/The original P N A S keeps printing E U S D C rewards for eligible holders/);
    assert.match(tree,/The airdrop does not lift the sale or transfer limit on the original P N A S/);
    assert.match(tree,/Bondsmen.*E U S D C/);
    assert.equal(await el("pnasRememberHint").textContent(),"Applies in this browser until any disclosure changes occur");
    assert(!await remember.isChecked());
    const fullWarning=dialog.getByRole("link",{name:"Read the full warning in a new tab"});
    assert.equal(await fullWarning.getAttribute("href"),"/pnas-warning");
    assert.equal(await fullWarning.getAttribute("target"),"_blank");
    assert.match(tree,/button "Exit Page"/);
    assert.match(tree,/Dismissing this notice confirms that you understand the sale and transfer restrictions and risks/);
    assert.match(tree,/By continuing to use this site, you accept responsibility for your own decisions and actions/);
    assert.equal(await proceed.getAttribute("aria-describedby"),"pnasDisclosureAck");
    assert(await el("pnasExitHelp").isHidden());
    assert(await el("reviewConfirm").isHidden()&&await el("approvalMode").isHidden());
    assert.equal(await page.evaluate(()=>swapTest.requests.length),0);
  }
  async function choose(side,symbol){
    await click(el(side+"TokenButton"));
    await click(page.locator("#tokenList button").filter({has:page.getByText(symbol,{exact:true})}));
    assert.equal(await el(side+"TokenSymbol").textContent(),symbol);
  }
  const fin=el("finvestaOnlyRoutes"),px=el("pulseXRoutes");
  await click(px);
  await click(fin);
  assert(await fin.isChecked()&&!await px.isChecked());
  assert(await dialog.isHidden());
  await choose("to","pNAS");
  await disclosure();
  if(!mobile){
    await page.keyboard.press("Shift+Tab");
    assert.equal(await focus(),"pnasDisclosureContinue");
    await page.keyboard.press("Tab");
    assert.equal(await dialog.locator("a:focus").getAttribute("href"),"/pnas-warning");
    await page.keyboard.press("Tab");
    assert.match(await dialog.locator("a:focus").getAttribute("href"),/^https:\/\/otter\.pulsechain\.com\//);
    await page.keyboard.press("Tab");
    assert.equal(await focus(),"pnasDisclosureRemember");
    await page.keyboard.press("Tab");
    assert.equal(await focus(),"pnasDisclosureExit");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
  }else await click(proceed);
  await page.waitForFunction(()=>document.activeElement.id==="toTokenButton");
  // The browser restores focus before the dialog close handler updates the form.
  await el("pnasPolicyText").filter({hasText:limitText(1)}).waitFor();
  assert.equal(await el("pnasPolicyText").textContent(),limitText(1)+" pNAS upkeep remains fully operational.");
  for(const input of ["PLS","WPLS","PCOCK","eUSDC"]){
    if(input!=="PLS")await choose("from",input);
    assert(await dialog.isHidden());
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
  await page.evaluate(()=>{swapTest.cap=null});
  await choose("to","pNAS");
  await disclosure();
  assert(await proceed.isDisabled()&&await el("pnasDisclosureRetry").isVisible());
  assert.match(await el("pnasLimitStatus").textContent(),/Retry limit check or Exit Page/);
  await page.evaluate(()=>{swapTest.cap=0n});
  await click(el("pnasDisclosureRetry"));
  assert.match(await el("pnasLimitDetails").innerText(),/no sale or transfer limit for personal wallets/);
  assert.doesNotMatch(await dialog.ariaSnapshot(),/You cannot sell or transfer more than|indefinite security measure/);
  await click(proceed);
  await click(el("flipButton"));
  assert(await dialog.isHidden(),"Selling pNAS should not trigger a purchase warning");
  await page.evaluate(()=>{swapTest.cap=10n**18n});
  await click(el("flipButton"));
  await disclosure();
  await click(remember);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  await page.evaluate(()=>window.connectTestWallet());
  const cta=el(mobile?"swapCtaFloat":"swapCta"),warning=el("pnasQuoteWarning");
  const confirm=el("reviewConfirm"),cancel=page.locator(".review-actions [data-close]");
  async function start(amount){
    await el("amountIn").fill(amount);
    if(mobile){
      // The floating action hides while it would cover the route diagram.
      await page.waitForFunction(()=>!document.getElementById("mobileSwapDock").hidden);
      await el("swapPriceImpact").evaluate(node=>node.scrollIntoView({block:"center"}));
    }
    await click(cta);
  }
  async function preview(amount){
    await start(amount);
    await confirm.waitFor();
    assert(await el("quoteIssue").isHidden());
    assert(await confirm.isEnabled());
  }
  // Cancellation must also cover the separate manual allowance path.
  await start("1000");
  await disclosure();
  // Browsers refuse script closure in an ordinary tab with navigation history.
  await page.evaluate(()=>history.pushState(null,"","#swap"));
  await click(remember);
  await click(dialog.getByRole("button",{name:"Exit Page"}));
  await el("pnasExitHelp").waitFor();
  assert.equal(await focus(),"pnasExitReturn");
  assert.equal(await el("pnasExitReturn").getAttribute("aria-describedby"),"pnasExitMessage");
  assert.match(await el("pnasExitHelp").innerText(),/tab controls/);
  assert.equal(await el("pnasExitHelp").locator("a").getAttribute("href"),"/");
  assert(await dialog.isVisible()&&await el("modalLayer").isHidden());
  assert.equal(await page.evaluate(()=>swapTest.requests.length),0);
  await page.keyboard.press("Escape");
  await click(el("swapApprovalSettings"));
  await disclosure();
  await page.keyboard.press("Escape");
  assert.equal(await el("amountIn").inputValue(),"1000");
  // Acknowledging only continues to review. The wallet measures 920 pNAS
  // against a 1,000 pNAS quote.
  await start("1000");
  await disclosure();
  await click(remember);
  await click(proceed);
  await page.waitForFunction(()=>document.activeElement.id==="modalTitle");
  assert(await el("reviewWarning").isVisible());
  assert.match(await el("reviewWarning").textContent(),/more than 5% below.*You can continue/);
  assert((await el("modal").textContent()).includes(limitText(1)));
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

  // A changed contract limit requires a new disclosure before review.
  await page.evaluate(()=>{swapTest.cap=2n*10n**18n});
  await start("950");
  await disclosure();
  await click(proceed);
  await confirm.waitFor();
  assert((await el("modal").textContent()).includes(limitText(2)));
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

  // Full page visits share a preference only after explicit acknowledgement.
  const buy=offline.replace("state.to=state.tokens.get(PX_ASSETS.pDAI","state.to=state.tokens.get(PX_ASSETS.pNAS")
    .replace("state.from=state.tokens.get(ADDR.wpls","state.from=state.tokens.get(PX_ASSETS.PCOCK");
  // Exercise the browser's real close behavior in a separate exchange tab.
  const opened=page.context().waitForEvent("page",{timeout:4000});
  await page.evaluate(url=>{window.open(url,"_blank","noopener")},url);
  const tab=await opened;
  await tab.waitForLoadState();
  await tab.addScriptTag({content:ethers});
  await tab.addScriptTag({content:buy});
  const exit=tab.getByRole("button",{name:"Exit Page"});
  await exit.waitFor();
  await click(tab.getByRole("checkbox",{name:"Do not show this again"}));
  assert.equal(await tab.evaluate(()=>swapTest.requests.length),0);
  await Promise.all([tab.waitForEvent("close",{timeout:4000}),click(exit)]);
  assert(tab.isClosed()&&!page.isClosed());

  // Opting out of the previous wording cannot suppress the revised disclosure.
  await page.evaluate(()=>localStorage.setItem("finvesta.pnas-disclosure.v7","1000000000000000000"));
  await load(buy);
  await disclosure();
  await click(remember);
  await click(proceed);
  await page.waitForFunction(()=>document.activeElement.id==="toTokenButton");
  await load(buy);
  assert(await dialog.isHidden());
  await page.evaluate(()=>window.connectTestWallet());
  await preview("800");
  await click(cancel);
  assert.equal(await page.evaluate(()=>swapTest.requests.length),0);
  await click(el("pnasDisclosureOpen"));
  assert(await remember.isChecked());
  await click(remember);
  await click(proceed);
  await dialog.waitFor({state:"hidden"});
  await load(buy);
  await disclosure();
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});

  // Balancing one-sided fees is also a purchase when the wallet receives pNAS.
  // Exercise it independently of the selected swap and its allowance.
  await load();
  await page.evaluate(()=>window.connectTestWallet());
  const balance=el("compoundBalanceContinue");
  for(const approved of [false,true]){
    await page.evaluate(ok=>window.beginCompound("pNAS",ok),approved);
    await disclosure();
    assert(await balance.isHidden());
    if(!approved){
      await page.keyboard.press("Escape");
      await el("modalLayer").waitFor({state:"hidden"});
      await page.evaluate(()=>window.beginCompound("pNAS",false));
      await disclosure();
    }
    await click(proceed);
    await click(balance);
    if(approved){
      await confirm.waitFor();
      assert((await el("reviewWarning").textContent()).includes(limitText(1)));
      await click(cancel);
    }else{
      await el("approvalMode").waitFor();
      assert((await el("modal").textContent()).includes(limitText(1)));
      await page.keyboard.press("Escape");
    }
  }
  await page.evaluate(()=>window.beginCompound("pDAI",false));
  await balance.waitFor();
  assert(await dialog.isHidden());
  assert.equal(await page.evaluate(()=>swapTest.requests.length),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("pNAS disclosure, tab exit, blocked close, live cap, focus, preferences, warnings, cancel, edit, slippage and synthetic swap passed at "+viewport.width+"×"+viewport.height);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try{
    await check(browser,{width:1440,height:960});
    await check(browser,{width:390,height:844});
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
