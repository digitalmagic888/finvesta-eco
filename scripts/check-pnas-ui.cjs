// Optional offline browser regression: node scripts/check-pnas-ui.cjs
// Requires Playwright with Chromium. Set CHROMIUM_PATH to use a system browser.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {resolve}=require("node:path");
const {chromium}=require("playwright");
const read=file=>readFileSync(resolve(__dirname,"../public/exchange",file),"utf8");
const html=read("index.html"),app=read("app.js");
const ethers=read(html.match(/src="\/exchange\/(vendor\/ethers-[^"]+\.js)"/)[1]);
// Replace only startup. Exercise the page's controls, event handlers, picker,
// invalidation and rendering with a synthetic token registry and no wallet.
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
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("pNAS route preferences passed at "+viewport.width+"×"+viewport.height);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try{
    await check(browser,{width:1440,height:960});
    await check(browser,{width:390,height:844});
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
