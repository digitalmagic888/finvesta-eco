import { ArrowDown, ArrowRight, ArrowUpRight, Plus, RadioTower } from "lucide-react";
import burnSnapshot from "../../data/finvesta-burn-snapshot.json";

const tokenNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percentNumber = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const blockDate = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  hour12: true, timeZone: "America/Los_Angeles", timeZoneName: "short",
});

function formatTokens(raw) {
  const { decimals } = burnSnapshot;
  const digits = raw.padStart(decimals + 1, "0");
  const decimal = decimals ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : digits;
  return tokenNumber.format(decimal);
}

const chart = "https://dexscreener.com/pulsechain/0xb709276c0e8d3a5372a13d4fea886496f396fea1";
const otherPrinters = [
  { name: "Gas Money", asset: "gas-money", description: "Native gas token printer" },
  { name: "World’s Greatest pDAI Printer", asset: "pdai-printer", description: "pDAI printer" },
  { name: "Remember", asset: "remember", description: "Native gas token printer" },
];

const upkeepSteps = [
  {
    title: "Someone sends a transaction",
    text: <>Finvesta Bondsmen run upkeep alongside other eligible participants. A wallet can send a call when it meets the function’s rules. For example, <code>randomizeAll()</code> requires eligibility through a TrifectaBond.</>,
    href: "/braindsandbonds",
    link: "Read the bond access rules",
  },
  {
    title: "The contract checks its rules",
    text: <>Each printer has its own triggers. For $PNAS, eligible buys, sells or transfers can start a check. Balances, settings and available liquidity determine whether a print can go ahead. A call can finish without moving funds.</>,
    href: "https://pnas.finvesta.eco/docs/#architecture",
    link: "Follow the $PNAS print route",
  },
  {
    title: "Anyone can verify the result",
    text: <>The transaction receipt shows which transfers took place. For $PNAS, the distributor tracks each eligible holder’s share of $eUSDC. An accrued balance and a payment to a wallet are recorded separately.</>,
    href: "https://pnas.finvesta.eco/rewards-tracker/",
    link: "Look up wallet payouts",
  },
];

export default function PrinterHome() {
  return (
    <div className="press-home">
      <section className="press-hero" aria-labelledby="press-title">
        <picture className="press-hero-image">
          <source media="(max-width: 720px)" srcSet="/assets/press/finvesta-press-720.webp" />
          <img src="/assets/press/finvesta-press-1344.webp" width="1344" height="896" fetchPriority="high" alt="An engraving press printing peacock plumes in jade and gold ink." />
        </picture>
        <div className="press-shell press-hero-inner">
          <div className="press-hero-copy">
            <p className="press-network"><RadioTower size={16} aria-hidden="true" /> On PulseChain</p>
            <h1 id="press-title">The printer <em>protocol.</em></h1>
            <p className="press-lead">Community members keep Finvesta’s printers running on PulseChain. Open Buyback Upkeep to see whether the vault is ready to update an oracle or buy back $PNAS.</p>
            <div className="press-actions">
              <a className="press-button" href="/exchange/#buyback">Open Buyback Upkeep <ArrowRight size={17} aria-hidden="true" /></a>
              <a className="press-text-link" href="#burns">Explore FINVESTA burns <ArrowDown size={17} aria-hidden="true" /></a>
            </div>
          </div>
        </div>
      </section>

      <section className="press-burns" id="burns" aria-labelledby="burns-title">
        <div className="press-shell press-burn-layout">
          <div className="press-burn-reading">
            <p className="press-label">Daily burn snapshot</p>
            <p className="press-burn-number">{percentNumber.format(burnSnapshot.trackedPercent)}<span>%</span></p>
            <p className="press-burn-caption">{formatTokens(burnSnapshot.trackedBalanceRaw)} of the initial {formatTokens(burnSnapshot.initialSupplyRaw)} FINVESTA in Bonfire’s burn tally.</p>
            <time dateTime={burnSnapshot.block.timestamp}>As of {blockDate.format(new Date(burnSnapshot.block.timestamp))} · Block {burnSnapshot.block.number.toLocaleString("en-US")}</time>
          </div>
          <div className="press-burn-story">
            <h2 id="burns-title">How FINVESTA <em>burns.</em></h2>
            <p>Minting discounted BOHM with FINVESTA sends FINVESTA to the dead address on PulseChain, taking those tokens out of circulation. At this block, the dead address held {formatTokens(burnSnapshot.canonicalDeadBalanceRaw)} FINVESTA, or {percentNumber.format(burnSnapshot.canonicalDeadPercent)}% of the initial supply.</p>
            <p>Bonfire’s tally includes other designated addresses, among them the token contract. The contract reported a total supply of {formatTokens(burnSnapshot.totalSupplyRaw)} FINVESTA at the same block.</p>
            <a className="press-text-link" href="https://bonfire.page/">View live burn stats on Bonfire <ArrowUpRight size={17} aria-hidden="true" /></a>
          </div>
        </div>
      </section>

      <section className="press-upkeep" id="upkeep" aria-labelledby="upkeep-title">
        <div className="press-shell press-upkeep-layout">
          <div className="press-upkeep-intro">
            <p className="press-label">Permissionless upkeep</p>
            <h2 id="upkeep-title">How the <br />printers <em>run.</em></h2>
            <p>Upkeep is the work of calling a contract so it can check whether an action is due. Finvesta’s community shares that work. Each contract sets its own conditions for who can call and what can happen next.</p>
          </div>
          <ol className="press-steps">
            {upkeepSteps.map((step, i) => (
              <li key={step.title}>
                <details name="upkeep-cycle" open={i === 0}>
                  <summary>
                    <span className="press-step-number" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                    <span>{step.title}</span>
                    <Plus className="press-step-toggle" size={21} aria-hidden="true" />
                  </summary>
                  <div className="press-step-body">
                    <p>{step.text}</p>
                    <a href={step.href}>{step.link} <ArrowRight size={15} aria-hidden="true" /></a>
                  </div>
                </details>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="printers" className="press-catalog" aria-labelledby="printer-title">
        <div className="press-shell">
          <header className="press-catalog-heading">
            <h2 id="printer-title">Explore the <em>printers.</em></h2>
            <a className="press-text-link" href="https://ogprinters-tracker.pages.dev/">Open Reward Tracker <ArrowUpRight size={17} aria-hidden="true" /></a>
          </header>
          <article className="press-feature" aria-labelledby="pnas-feature-title">
            <div className="press-feature-heading">
              <div>
                <p className="press-label">$PNAS · V3 printer</p>
                <h3 id="pnas-feature-title">Peacock Ninjas Against Society</h3>
              </div>
              <div className="press-feature-copy">
                <p>The ancestors left the recipe. OGwebchef is back in the kitchen, and the Peacock Ninjas have returned. Their Ancestral Recipe routes $PNAS through PCOCK liquidity toward $eUSDC for eligible holders.</p>
                <a href="https://pnas.finvesta.eco/">Read the comic <ArrowUpRight size={15} aria-hidden="true" /></a>
                <a href="https://pnas.finvesta.eco/docs/">Printer field guide <ArrowUpRight size={15} aria-hidden="true" /></a>
              </div>
            </div>
            <a className="press-banner" href={chart} target="_blank" rel="noopener noreferrer">
              <picture>
                <source media="(max-width: 600px) and (prefers-reduced-motion: reduce)" srcSet="/assets/pnas/pnas-print-300x250.webp" width="300" height="250" />
                <source media="(max-width: 600px)" srcSet="/assets/pnas/pnas-print-300x250.gif" width="300" height="250" />
                <source media="(prefers-reduced-motion: reduce)" srcSet="/assets/pnas/pnas-recipe-970x250.webp" />
                <img src="/assets/pnas/pnas-recipe-970x250.gif" width="970" height="250" alt="View the $PNAS chart on DEX Screener (opens in a new tab)" loading="lazy" decoding="async" />
              </picture>
            </a>
          </article>
          <ul className="press-token-list" aria-label="Other Finvesta printers">
            {otherPrinters.map((printer) => (
              <li key={printer.name}>
                <img src={`/assets/press/${printer.asset}.webp`} alt="" width="60" height="60" loading="lazy" />
                <div><span>{printer.description}</span><h3>{printer.name}</h3></div>
              </li>
            ))}
          </ul>
          <p className="press-risk">Printer rules can mint tokens, move liquidity or sell balances. These actions carry risk, including loss of funds. <a href="/whitepaper">Review the protocol mechanics <ArrowRight size={14} aria-hidden="true" /></a></p>
        </div>
      </section>
    </div>
  );
}
