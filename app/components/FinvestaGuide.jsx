import { ArrowRight, ArrowUpRight } from "lucide-react";
import burnSnapshot from "../../data/finvesta-burn-snapshot.json";
import { finvestaAddress, finvestaContractUrl } from "../../data/finvesta-contract";
import FinvestaPoolMap from "./FinvestaPoolMap";
import PnasWalletLimit from "./PnasWalletLimit";
import "../finvesta-guide.css";

const chapters = [
  ["Token mechanics", "token-mechanics"],
  ["Liquidity pool map", "lp-map"],
  ["Printers and upkeep", "printers"],
  ["Before you swap", "getting-started"],
];

const snapshotDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "America/Los_Angeles",
}).format(new Date(burnSnapshot.block.timestamp));

export default function FinvestaGuide() {
  return (
    <article className="fin-guide">
      <header className="fg-cover">
        <div className="fg-wrap fg-cover-grid">
          <div>
            <p className="fg-kicker">PulseChain token guide</p>
            <h1>What is <em>FINVESTA?</em></h1>
            <p className="fg-intro">FINVESTA is a reflection token on PulseChain. Each taxable transfer sends part of the tokens to a burn address and shares another part among eligible holders. Follow a transfer, explore the pools where FINVESTA trades, and see how it fits into the printer ecosystem.</p>
          </div>
          <figure className="fg-finny">
            <img src="/assets/finvesta/finny.webp" width="960" height="877" alt="A smiling orange mascot with pointed ears and a fan-shaped tail" />
            <figcaption>Finny, the Finvesta mascot</figcaption>
          </figure>
        </div>
      </header>
      <nav className="fg-contents" aria-label="FINVESTA guide sections">
        <div className="fg-wrap">{chapters.map(([label, id]) => <a key={id} href={`#${id}`}>{label}<span aria-hidden="true">↓</span></a>)}</div>
      </nav>

      <section id="token-mechanics" className="fg-wrap fg-section">
        <p className="fg-kicker">Token mechanics</p>
        <h2>Where does a transfer <em>go?</em></h2>
        <p className="fg-lead">Take a taxable transfer of 100 FINVESTA. The nominal tax is 5%, split between the burn address and holder reflections.</p>
        <dl className="fg-split">
          <div><dt>To the recipient</dt><dd><strong>95</strong><p>The amount delivered after the token deducts its transfer tax.</p></dd></div>
          <div><dt>To the burn address</dt><dd><strong>4</strong><p>FINVESTA goes to the dead address, taking those tokens out of circulation.</p></dd></div>
          <div><dt>To eligible holders</dt><dd><strong>1</strong><p>Reflections are shared in proportion to eligible holdings and accrue in FINVESTA.</p></dd></div>
        </dl>
        <p className="fg-reading">The tax can apply to buys, sells and wallet transfers. A route that moves FINVESTA more than once can encounter the tax more than once. Liquidity pool fees, price impact and PLS gas also affect the cost of a swap.</p>
        <aside className="fg-burn">
          <h3>Reading the burn figures</h3>
          <div>
            <p>FINVESTA began with 21 million tokens. On {snapshotDate} (Pacific time), the dead address held <strong>{Number(burnSnapshot.canonicalDeadPercent).toFixed(2)}%</strong> of that initial supply at block {burnSnapshot.block.number.toLocaleString("en-US")}. Bonfire’s broader tally reached <strong>{Number(burnSnapshot.trackedPercent).toFixed(2)}%</strong> because it includes additional designated addresses, including the token contract.</p>
            <p>On December 10, 2026, stat.cash ranked FINVESTA first by percentage burned among the tokens it tracked. You can check the current ranking on its leaderboard.</p>
            <div className="fg-links"><a href="/#burns">Daily burn snapshot <ArrowRight /></a><a href="https://bonfire.page/">Bonfire burn stats <ArrowUpRight /></a><a href="https://stat.cash/leaderboard">stat.cash leaderboard <ArrowUpRight /></a></div>
          </div>
        </aside>
      </section>

      <FinvestaPoolMap />

      <section id="printers" className="fg-wrap fg-section fg-printers">
        <div className="fg-section-title">
          <p className="fg-kicker">Printers and upkeep</p>
          <h2>Who runs the <em>printers?</em></h2>
          <p className="fg-lead">Printer contracts have their own reward assets and eligibility rules. Community members called Bondsmen help operate them by submitting transactions on PulseChain.</p>
        </div>
        <div className="fg-topics">
          <div>
            <h3>Printer distributions</h3>
            <p>Peacock Ninjas Against Society (pNAS) uses PCOCK liquidity in its reward route and distributes eUSDC to eligible pNAS holders. Gas Money distributes PLS, and the World’s Greatest pDAI Printer distributes pDAI. These distributions follow each printer’s contract rules. FINVESTA holder reflections accrue separately through taxable FINVESTA transfers.</p>
            <PnasWalletLimit />
            <div className="fg-links">
              <a href="/pnas-warning">Full pNAS warning <ArrowRight /></a>
              <a href="https://pnas.finvesta.eco/docs/">Read the pNAS field guide <ArrowUpRight /></a>
            </div>
          </div>
          <div>
            <h3>Permissionless upkeep</h3>
            <p>Upkeep starts when someone submits a call that the contract accepts. The Bondsman console lets participants preview available calls and check wallet eligibility, including any TrifectaBond requirement. The caller pays gas in PLS. Any reimbursement depends on the specific function and can differ from the gas spent.</p>
            <div className="fg-links"><a href="https://upkeep.finvesta.eco/">Open the Bondsman console <ArrowUpRight /></a><a href="/exchange/#buyback">View Buyback Upkeep <ArrowRight /></a></div>
          </div>
          <div>
            <h3>Checking what a printer paid</h3>
            <p>The Reward Tracker follows on-chain payouts and distributor accounting. Check the printer, reward asset and time period when reading a total. It records what the contract has distributed.</p>
            <a href="https://ogprinters-tracker.pages.dev/">Open the Reward Tracker <ArrowUpRight /></a>
          </div>
        </div>
      </section>

      <section id="getting-started" className="fg-start">
        <div className="fg-wrap fg-section">
          <p className="fg-kicker">Before you swap</p>
          <h2>Check the <em>details.</em></h2>
          <p className="fg-lead">You can explore this guide and the pool map without a wallet. When you’re ready to inspect a quote, start with the network and token address.</p>
          <div className="fg-start-grid" data-rewards-clear="">
            <ol className="fg-steps">
              <li><strong>Choose PulseChain.</strong> Use network ID 369 and keep native PLS available for transaction gas. Pools can hold WPLS, the wrapped form of PLS.</li>
              <li><strong>Inspect a PLS → FINVESTA quote.</strong> In Finvesta Exchange or PulseX, match the output token to the contract address. Check the pool route, expected output, minimum received and your slippage setting.</li>
              <li><strong>Review the wallet request.</strong> Check the spender and amount for any token approval, the transfer tax, pool fees, price impact and estimated gas. Prices can move and smart contracts can fail. Keep your recovery phrase private.</li>
            </ol>
            <aside className="fg-contract">
              <p className="fg-kicker">FINVESTA on PulseChain</p>
              <h3>Token contract</h3>
              <code>{finvestaAddress}</code>
              <a href={finvestaContractUrl}>View FINVESTA contract <ArrowUpRight /></a>
            </aside>
          </div>
          <div className="fg-links fg-actions"><a className="fg-button" href="/exchange/">Open Finvesta Exchange <ArrowRight /></a><a href="https://app.pulsex.com/">Open PulseX <ArrowUpRight /></a></div>
        </div>
      </section>
    </article>
  );
}
