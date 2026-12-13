import {contracts, dayIndex, readBalances, series, valueAt, verifyHistory} from "./metrics.mjs";

const el = id => document.getElementById(id);
const explorer = "https://otter.pulsechain.com/";
const fmt = (n, opts = {}) => n.toLocaleString("en-US", opts);
const dollars = n => fmt(n, {style:"currency", currency:"USD"});
const amount = n => fmt(n, {minimumFractionDigits:2,maximumFractionDigits:2});
const price = p => Number(p.usdc) / Number(p.wpls) * 1e12;
const date = p => new Date(p.time * 1000);
const shortDate = p => date(p).toLocaleDateString("en-US", {month:"short",day:"numeric",timeZone:"UTC"});
const pacific = new Intl.DateTimeFormat("en-US", {
  month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short",timeZone:"America/Los_Angeles"
});
const at = p => pacific.format(date(p));
const link = (a, address) => {
  a.href = explorer + "address/" + address;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.title = address;
};
link(el("supervisor"), contracts.supervisor);
link(el("pair"), contracts.pair);

let history = [], latest, points = [], days = 30, unit = "pls", selected;
let refreshing = false, lastRefresh = 0, failed = false;
const cards = [
  makeCard("gasMoney","Gas Money","gas-money"),
  makeCard("wgpp","World’s Greatest pDAI Printer","pdai-printer")
];
function makeCard(key, name, asset) {
  const root = el("brain").content.firstElementChild.cloneNode(true);
  const get = sel => root.querySelector(sel);
  root.classList.add(key);
  root.setAttribute("aria-label", name + " brain");
  get("h2").textContent = name;
  get("img").src = "/assets/press/" + asset + ".webp";
  const address = contracts[key];
  const a = get(".explorer");
  link(a, address);
  a.textContent = address.slice(0,6) + "…" + address.slice(-6) + " ↗";
  a.setAttribute("aria-label", name + " brain contract " + address);
  const copy = get(".copy");
  copy.setAttribute("aria-label","Copy " + name + " brain address");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(address);
      get(".copied").textContent = "Copied";
      setTimeout(() => {get(".copied").textContent = ""}, 1800);
    } catch {
      a.textContent = address;
    }
  };
  const input = get("input");
  input.setAttribute("aria-label", name + " history");
  input.oninput = () => inspect(input.valueAsNumber);
  input.onpointermove = e => {
    if (e.pointerType !== "mouse" || input.disabled) return;
    const rect = input.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    inspect(Math.round(x * (points.length - 1)));
  };
  input.onpointerleave = e => {if (e.pointerType === "mouse" && !input.matches(":focus-visible")) inspect()};
  input.onkeydown = e => {if (e.key === "Escape") inspect()};
  el("cards").append(root);
  return {key, name, get, input};
}

function display(v, mode) {
  return mode === "usd" ? dollars(v.usd) : amount(v.pls) + " PLS";
}
function plot(card) {
  const {get, key, input} = card;
  const svg = get(".graph");
  const w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h) return;
  const left = w < 320 ? 49 : 60, right = w-9, top = 10, bottom = h-31;
  const values = points.map(p => valueAt(p,key)[unit]);
  const lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi-lo)*0.09 || hi*0.1 || 1;
  const min = Math.max(0,lo-pad), max = hi+pad;
  // Place each day in one slot, leaving gaps in the stroke for missing closes.
  const first = dayIndex(points[0]), last = dayIndex(points.at(-1));
  const xy = points.map((p,i) => [
    last === first ? right : left + (right-left)*(dayIndex(p)-first)/(last-first),
    top+(bottom-top)*(max-values[i])/(max-min)
  ]);
  card.xy = xy;
  const label = n => (unit === "usd" ? "$" : "") + fmt(n, {notation:"compact",maximumSignificantDigits:3});
  const lines = [];
  for (let i=0;i<4;i++) {
    const y = top+(bottom-top)*i/3;
    lines.push(`<path class="grid" d="M${left} ${y}H${right}"/><text y="${y+4}">${label(max-(max-min)*i/3)}</text>`);
  }
  const ticks = Math.min(w<365 ? 3 : 5, points.length);
  for (let i=0;i<ticks;i++) {
    const index = ticks===1 ? 0 : Math.round((points.length-1)*i/(ticks-1));
    const anchor = i===ticks-1 ? "end" : i===0 ? "start" : "middle";
    const text = index===points.length-1 && points[index]===latest ? "Latest" : shortDate(points[index]);
    lines.push(`<text x="${xy[index][0]}" y="${h-4}" text-anchor="${anchor}">${text}</text>`);
  }
  const fillId = key+"-fill";
  const strokes = [];
  let start = 0;
  for (let i=0;i<xy.length;i++) {
    if (i+1<points.length && dayIndex(points[i+1])-dayIndex(points[i])===1) continue;
    const path = "M" + xy.slice(start,i+1).map(pair => pair.join(",")).join(" L");
    strokes.push(start===i ? `<circle cx="${xy[i][0]}" cy="${xy[i][1]}" r="3" fill="currentColor"/>` :
      `<path d="${path} V${bottom} H${xy[start][0]}Z" fill="url(#${fillId})"/>
      <path d="${path}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`);
    start=i+1;
  }
  // SVG values come only from numeric observations and fixed labels.
  svg.innerHTML = `<defs><linearGradient id="${fillId}" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/>
    </linearGradient></defs>${lines.join("")}${strokes.join("")}
    <g class="cursor"><path d="M0 ${top}V${bottom}" stroke="currentColor" stroke-opacity=".6" stroke-dasharray="3 3"/>
      <circle r="9" fill="currentColor" opacity=".16"/><circle r="4.5" fill="currentColor" stroke="#091917" stroke-width="2"/>
    </g>`;
  input.style.left=left+"px";
  input.style.width=(right-left)+"px";
  input.max=points.length-1;
  input.disabled=points.length<2;
}

function inspect(index) {
  if (!points.length) return;
  selected=index;
  el("reset").hidden = index==null;
  const i = index ?? points.length-1;
  const current = points[i];
  for (const {key,get,input,xy} of cards) {
    if (!xy) continue;
    const [x,y] = xy[i];
    get(".cursor").setAttribute("transform","translate("+x+",0)");
    get(".cursor path").style.opacity = index==null ? "0" : "1";
    get(".cursor circle").setAttribute("cy",y);
    get(".cursor circle:last-child").setAttribute("cy",y);
    const v = valueAt(current,key);
    const reading = display(v,"pls")+" · ≈ "+display(v,"usd");
    input.value=i;
    input.setAttribute("aria-valuetext",at(current)+", "+reading);
    if (index!=null) {
      get(".reading span").textContent=at(current);
      get(".reading b").textContent=reading;
    } else {
      const change = v[unit]-valueAt(points[0],key)[unit];
      get(".reading span").textContent=points.length>1 ? "Net change since "+shortDate(points[0]) : "Balance history";
      get(".reading b").textContent=points.length>1 ? (change>0?"+":change<0?"−":"")+
        display({[unit]:Math.abs(change)},unit) : "Unavailable";
    }
  }
}
function render() {
  const activeBlock = points[selected]?.block;
  points=series(history,latest,days);
  const end=points.at(-1), live=end && end===latest;
  const warnings=[];
  if (failed) warnings.push(end ? "Live checks are unavailable. Showing the last successful reading." : "Balances unavailable. Please retry the on-chain check.");
  if (!history.length && !refreshing && end) warnings.push("Daily history is unavailable.");
  if (history.length && live && dayIndex(end)>dayIndex(history.at(-1))+1) warnings.push("Some daily readings are missing. The charts leave a gap for those dates.");
  el("notice").textContent=warnings.join(" ");
  el("notice").hidden=!warnings.length;
  if (!end) {
    if(!refreshing){
      el("block").textContent="No reading";
      cards.forEach(c => {c.get(".secondary span").textContent="No reading"});
    }
    return;
  }
  el("block").textContent=(live?"Finalized":"Daily close")+" · Block "+fmt(end.block)+" ↗";
  el("block").href=explorer+"block/"+end.block;
  el("time").textContent=at(end);
  el("time").dateTime=date(end).toISOString();
  el("upkeeps").textContent=live ? fmt(end.upkeeps) : "Unavailable";
  el("rate").textContent="$"+fmt(price(end),{maximumSignificantDigits:6});
  cards.forEach(card => {
    const {key,get}=card;
    const v = valueAt(end,key);
    get(".balance strong").textContent=unit==="pls"?amount(v.pls):"≈ "+dollars(v.usd);
    get(".balance span").textContent=unit.toUpperCase();
    get(".secondary span").textContent=unit==="pls"?"≈ "+dollars(v.usd):display(v,"pls");
    const first=valueAt(points[0],key)[unit], delta=first>0?(v[unit]/first-1)*100:null;
    const badge=get(".change");
    badge.toggleAttribute("data-rising",delta>0);
    badge.textContent=delta!=null && points.length>1 ?
      days+"D · "+fmt(delta,{maximumFractionDigits:2,signDisplay:"exceptZero"})+"%" : "";
    plot(card);
  });
  const retained = points.findIndex(p=>p.block===activeBlock);
  inspect(retained<0 ? undefined : retained);
  el("count").textContent=points.length+" readings";
  el("download").disabled=false;
  if (el("ledger").open) ledger();
}

function ledger() {
  const rows = [...points].reverse().map(p=>{
    const row=document.createElement("tr"), header=document.createElement("th");
    header.scope="row";
    header.textContent=at(p);
    const a=document.createElement("a");
    a.href=explorer+"block/"+p.block;
    a.textContent="Block "+fmt(p.block)+" ↗";
    header.append(a);
    row.append(header);
    for(const card of cards){
      const cell=row.insertCell(), v=valueAt(p,card.key);
      cell.textContent=display(v,"pls");
      const usd=document.createElement("span");
      usd.textContent="≈ "+dollars(v.usd);
      cell.append(usd);
    }
    return row;
  });
  el("rows").replaceChildren(...rows);
}
el("ledger").ontoggle=()=>{if(el("ledger").open)ledger()};
el("download").onclick=()=>{
  const csv=["time_utc,block,block_hash,gas_money_pls,gas_money_est_usd,wgpp_pls,wgpp_est_usd,pls_est_usd,block_url"];
  const decimal=raw=>raw.padStart(19,"0").replace(/(\d{18})$/, ".$1");
  for(const p of points)csv.push([date(p).toISOString(),p.block,p.hash,
    decimal(p.gasMoney),valueAt(p,"gasMoney").usd,decimal(p.wgpp),valueAt(p,"wgpp").usd,
    price(p).toFixed(14),explorer+"block/"+p.block].join(","));
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([csv.join("\r\n")],{type:"text/csv"}));
  a.download="finvesta-brains-"+days+"d.csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
};

async function liveRead() {
  try {return await readBalances("https://rpc.pulsechain.com")}
  catch {return readBalances("https://pulsechain-rpc.publicnode.com")}
}
async function loadHistory() {
  const res=await fetch("./history.json",{cache:"no-cache",signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error("Missing archive");
  history=verifyHistory(await res.json());
}
async function refresh(force=false) {
  if (refreshing || document.hidden) return;
  refreshing=true;
  lastRefresh=Date.now();
  el("refresh").disabled=true;
  const jobs=[liveRead().then(p=>{
    if(latest && p.block<latest.block)throw Error("Older block");
    latest=p;
    failed=false;
  }).catch(()=>{failed=true})];
  if (force || !history.length || dayIndex(history.at(-1)) < Math.floor(Date.now()/86400000)-1) {
    jobs.push(loadHistory().then(render));
  }
  await Promise.allSettled(jobs);
  refreshing=false;
  el("refresh").disabled=false;
  render();
}
document.querySelectorAll(".group button").forEach(btn=>btn.onclick=()=>{
  if(btn.dataset.days)days=Number(btn.dataset.days);
  else unit=btn.dataset.unit;
  for(const sibling of btn.parentNode.children)sibling.setAttribute("aria-pressed",String(btn===sibling));
  selected=undefined;
  render();
});
el("reset").onclick=()=>inspect();
el("refresh").onclick=()=>refresh(true);
const resize = new ResizeObserver(()=>{if(points.length){cards.forEach(plot);inspect(selected)}});
cards.forEach(c=>resize.observe(c.get(".plot")));
document.addEventListener("visibilitychange",()=>{if(Date.now()-lastRefresh>=60000)refresh()});
setInterval(()=>refresh(),60000);
refresh();
