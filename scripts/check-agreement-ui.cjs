// Run after pnpm build with Playwright installed. Set CHROMIUM_PATH for a system browser.
// Intercept requests in the entire context so the warning tab also stays offline.
const assert = require("node:assert/strict");
const { statSync } = require("node:fs");
const { resolve, sep } = require("node:path");
const { chromium } = require("playwright");

const root = resolve(__dirname, "../out");
const origin = "https://finvesta.eco";
const key = "finvesta-ecosystem-agreement-v2";

async function serveExport(route) {
  const url = new URL(route.request().url());
  if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
  const pathname = url.pathname === "/pnas-warning" ? "/pnas-warning.html" : url.pathname;
  let path = resolve(root, "." + decodeURIComponent(pathname));
  if (path !== root && !path.startsWith(root + sep)) return route.abort();
  if (pathname.endsWith("/")) path = resolve(path, "index.html");
  return statSync(path, { throwIfNoEntry: false })?.isFile()
    ? route.fulfill({ path })
    : route.fulfill({ status: 404 });
}

// Inspect the browser's accessibility tree before the client bundle has run.
async function checkStartup(browser, javaScriptEnabled) {
  const page = await browser.newPage({ javaScriptEnabled, serviceWorkers: "block" });
  await page.route("**/*", route => route.request().resourceType() === "script"
    ? route.abort()
    : serveExport(route));
  await page.goto(origin);
  const client = await page.context().newCDPSession(page);
  const { nodes } = await client.send("Accessibility.getFullAXTree");
  const links = nodes.filter(node => !node.ignored && node.role?.value === "link");
  if (javaScriptEnabled) assert.equal(links.length, 0, "Background links exposed during startup");
  else assert(links.length > 0, "Static links unavailable with scripting disabled");
  await page.close();
}

async function check(browser, viewport) {
  const mobile = Math.min(viewport.width, viewport.height) < 600;
  const context = await browser.newContext({
    viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce", serviceWorkers: "block",
    storageState: { cookies: [], origins: [{ origin, localStorage: [
      { name: "finvesta-ecosystem-agreement-v1", value: "accepted" },
    ] }] },
  });
  const errors = [];
  context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
  context.setDefaultTimeout(10000);
  await context.route("**/*", serveExport);
  const page = await context.newPage();
  const sheet = page.getByRole("dialog", { name: /Risk Disclosure and User Acknowledgment/ });
  const checkbox = sheet.getByRole("checkbox", { name: /I have read, understood and accept the risks described above/ });
  const accept = sheet.getByRole("button", { name: "I Understand and Accept", exact: true });
  const activate = locator => mobile ? locator.tap() : locator.click();
  const saved = () => page.evaluate(key => localStorage.getItem(key), key);

  await page.goto(origin + "/exchange/");
  assert.equal(await page.locator("#pnasDisclosure").count(), 1);
  assert.equal(await page.locator(".terms-sheet, .terms-pending").count(), 0);
  assert.equal(await saved(), null);

  await page.goto(origin);
  await sheet.waitFor();
  assert.equal(await sheet.evaluate(el => el.scrollTop), 0);
  const readingArea = sheet.getByRole("region", { name: /Risk Disclosure and User Acknowledgment/ });
  assert(await readingArea.evaluate(el => el === document.activeElement));
  // Orca skips headings used directly as control labels in continuous reading.
  const heading = sheet.getByRole("heading", { level: 2 });
  assert(await heading.evaluate(el => !el.id || !document.querySelector(`[aria-labelledby~="${el.id}"]`)),
    "The opening heading must remain independent of the dialog and region labels");
  const riskStatement = await readingArea.locator("p").first().innerText();
  assert.match(riskStatement, /complete and permanent loss of all assets committed/);
  const client = await context.newCDPSession(page);
  const { nodes } = await client.send("Accessibility.getFullAXTree");
  const focusedRegion = nodes.find(node => node.role?.value === "region"
    && node.properties?.some(prop => prop.name === "focused" && prop.value.value));
  assert.equal(focusedRegion?.description?.value, riskStatement);
  await client.detach();
  assert.equal(await sheet.locator("time").getAttribute("datetime"), "2027-01-11T08:00:00Z");
  assert.equal(await sheet.getByRole("heading", { level: 3 }).count(), 9);
  assert.equal(await sheet.getByRole("listitem").count(), 14);
  assert(await sheet.evaluate(el => [el, ...el.querySelectorAll(".terms-copy, .terms-actions")]
    .every(node => node.scrollWidth <= node.clientWidth + 1)));
  assert(!await checkbox.isChecked() && await accept.isDisabled());
  assert.equal(await checkbox.getAttribute("aria-required"), "true");
  await page.keyboard.press("Escape");
  await page.mouse.click(1, 1);
  assert(await sheet.isVisible());
  assert.equal(await saved(), null);

  const tab = context.waitForEvent("page");
  await activate(sheet.getByRole("link", { name: /security warning and airdrop details/i }));
  const warning = await tab;
  await warning.waitForURL(origin + "/pnas-warning", { waitUntil: "networkidle" });
  assert.equal(await warning.locator("dialog[open]").count(), 0);
  assert.match(await warning.locator("main").ariaSnapshot(), /cannot sell or transfer more than 1 P N A S/);
  await warning.close();
  assert(await sheet.isVisible() && await accept.isDisabled());
  assert.equal(await saved(), null);

  // Ticking the box alone is not consent. Exit must work even after ticking it.
  await activate(checkbox);
  assert(await accept.isEnabled());
  await activate(checkbox);
  assert(await accept.isDisabled());
  await activate(checkbox);
  assert.equal(await saved(), null);
  await activate(sheet.getByText("Decline and Exit", { exact: true }));
  await page.waitForURL("about:blank");
  await page.goto(origin);
  await sheet.waitFor();
  assert.equal(await saved(), null);
  assert(!await checkbox.isChecked() && await accept.isDisabled());
  if (mobile) await activate(checkbox);
  else await checkbox.press("Space");
  await activate(accept);
  await sheet.waitFor({ state: "hidden" });
  assert.equal(await saved(), "accepted");
  await page.reload({ waitUntil: "networkidle" });
  assert(await sheet.isHidden());
  assert.equal(await page.locator(".terms-pending").count(), 0);
  await page.keyboard.press("Tab");
  assert(await page.locator("a:focus").count(), "Page links must be usable after acceptance");

  // A blocked storage API permits the current visit but cannot persist acceptance.
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", {
    get() { throw new DOMException("Storage blocked", "SecurityError"); },
  }));
  await page.reload();
  await sheet.waitFor();
  await activate(checkbox);
  await activate(accept);
  await sheet.waitFor({ state: "hidden" });
  await page.reload();
  await sheet.waitFor();
  assert(!await checkbox.isChecked() && await accept.isDisabled());
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`Agreement checks passed at ${viewport.width}×${viewport.height}`);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await checkStartup(browser, true);
    await checkStartup(browser, false);
    await check(browser, { width: 1440, height: 960 });
    await check(browser, { width: 390, height: 844 });
    await check(browser, { width: 844, height: 390 });
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
