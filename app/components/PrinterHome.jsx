import { ArrowDown, ArrowRight, ArrowUpRight, Plus, RadioTower } from "lucide-react";
import HeroPress from "./HeroPress";
import PnasWalletLimit from "./PnasWalletLimit";
import burnSnapshot from "../../data/finvesta-burn-snapshot.json";
import { finvestaAddress, finvestaContractUrl } from "../../data/finvesta-contract";
import valuations from "../../public/assets/ogwebchef/bullrun-printer-valuations.json";

const tokenNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const historicalUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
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

const bullrunVolumes = [
  ["FINVESTA", "$14,749,637.55"],
  ["REMEMBER V1", "$13,217,676.17"],
  ["MISSOR", "$2,123,206.32"],
  ["World’s Greatest pDAI Printer", "$926,151.98"],
];

const bullrunDistributions = [
  ["REMEMBER V1", "79.698 billion PLS", valuations.february.estimatedUsd.PLS],
  ["World’s Greatest pDAI Printer", "26,937,526.77 pDAI", valuations.february.estimatedUsd.pDAI],
  ["MISSOR", "153,964.68153792 FINVESTA", valuations.february.estimatedUsd.FINVESTA],
];

const bullrunContracts = [
  ["FINVESTA", "Jul 2, 2023", finvestaAddress],
  ["MISSOR", "Oct 22, 2024", "0x063E79CF6A555dac9033EAa3c61A8f02F1020759"],
  ["REMEMBER V1", "Nov 3, 2024", "0xC506af3eA272dAFBE1A8E39d9C3446E03637bB12"],
  ["World’s Greatest pDAI Printer", "Nov 9, 2024", "0x770CFA2FB975E7bCAEDDe234D92c3858C517Adca"],
  ["Gas Money", "Mar 13, 2025", "0x042b48a98B37042D58Bc8defEEB7cA4eC76E6106"],
  ["REMEMBER V2", "May 12, 2025", "0x2401E09acE92C689570a802138D6213486407B24"],
];

const upkeepSteps = [
  {
    title: "Check the printer plan",
    text: "The supervisor reads the current $PNAS printer plan. Open the Bondsman console to check its status. To run upkeep, connect a PulseChain wallet with an eligible Trifecta Bond.",
  },
  {
    title: "Preview the cost",
    text: "Choose Preview upkeep to simulate the call. Compare the estimated network fee with the PLS reimbursement shown for your wallet. You pay gas in PLS, and the reimbursement can be smaller than the fee.",
  },
  {
    title: "Confirm and verify",
    text: "Confirm in your wallet when you’re ready to submit. The console follows the transaction to its receipt, where you can check the outcome, the network fee and any reimbursement.",
  },
];

export default function PrinterHome() {
  return (
    <div className="press-home">
      <section className="press-hero" aria-labelledby="press-title">
        <div className="press-shell press-hero-inner">
          <div className="press-hero-intro">
            <p className="press-network">
              <img className="press-finny" src="/assets/finvesta/finny.webp" width="960" height="877" alt="Finny, the Finvesta mascot" />
              <span><RadioTower size={16} aria-hidden="true" /> On PulseChain</span>
            </p>
            <h1 id="press-title">Meet <em>Finvesta.</em></h1>
          </div>
          <HeroPress />
          <div className="press-hero-body">
            <p className="press-lead">FINVESTA brings token burns and holder reflections to PulseChain. Explore its liquidity pools and the printer contracts that Finvesta Bondsmen help keep running.</p>
            <div className="press-actions">
              <a className="press-button" href="/exchange/">Open Exchange <ArrowRight size={17} aria-hidden="true" /></a>
              <a className="press-text-link" href="/finvesta">Read the FINVESTA guide <ArrowRight size={17} aria-hidden="true" /></a>
            </div>
          </div>
        </div>
      </section>

      <section className="press-about" id="finvesta" aria-labelledby="finvesta-title">
        <div className="press-shell press-about-layout">
          <div className="press-about-copy">
            <p className="press-label">Meet the token</p>
            <h2 id="finvesta-title">What is <em>FINVESTA?</em></h2>
            <p>FINVESTA launched on PulseChain with 21 million tokens. Taxable transfers send a share to the dead address and redistribute a share to eligible holders as FINVESTA reflections. Liquidity pools pair the token with assets such as Wrapped Pulse (WPLS).</p>
            <a className="press-text-link" href="/finvesta#lp-map">Explore the FINVESTA liquidity pools <ArrowRight size={17} aria-hidden="true" /></a>
          </div>
          <div className="press-about-tax">
            <p className="press-label">Nominal transfer tax</p>
            <div className="press-about-facts">
              <div><strong>4%</strong><span>to the dead address</span></div>
              <div><strong>1%</strong><span>in holder reflections</span></div>
            </div>
            <p>That is a 5% nominal tax on a taxable transfer. A route can involve multiple taxable transfers. Gas and pool fees are separate.</p>
            <a href={finvestaContractUrl}>View FINVESTA contract <ArrowUpRight size={15} aria-hidden="true" /></a>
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

      <section className="press-chef" id="ogwebchef" aria-labelledby="chef-title">
        <div className="press-shell press-chef-layout">
          <div className="press-chef-art">
            <h2 id="chef-title" className="press-chef-title">Who is OGWEBCHEF?</h2>
            <figure>
              <picture>
                <img
                  src="/assets/ogwebchef/ogwebchef-workbench-768.webp"
                  srcSet="/assets/ogwebchef/ogwebchef-workbench-768.webp 768w, /assets/ogwebchef/ogwebchef-workbench-1536.webp 1536w"
                  sizes="(max-width: 820px) 91vw, (max-width: 1300px) 51vw, 660px"
                  width="1536" height="1024" loading="lazy" decoding="async"
                  alt="A masked blue peacock works on the exposed circuitry of a Sony PSP under a desk lamp, beside a notebook of circuit diagrams."
                />
              </picture>
              <figcaption>
                <span>OGWEBCHEF at the workbench</span>
                <a href="/assets/ogwebchef/ogwebchef-workbench-1536.webp">View full artwork <ArrowUpRight size={15} aria-hidden="true" /></a>
              </figcaption>
            </figure>
          </div>
          <div className="press-chef-story" data-rewards-clear="">
            <p>OGWEBCHEF is a developer and security architect who has been building since 2006—from PlayStation Portable emulators and custom firmware to <a href="https://web3sec.io/">on-chain security infrastructure</a>. With more than 10,000 hours writing code before AI assistants arrived, his experience spans systems administration, teaching ethical hacking, and blockchain development.</p>
            <p>An operator during Atropa’s early IRC days and an early builder in its ecosystem, he went on to pioneer printer technology at Finvesta on PulseChain. He created Peacock Ninjas Against Society ($PNAS), which uses LibertySwap V3 liquidity to distribute $eUSDC to eligible holders. Finvesta Bondsmen run its upkeep, putting ongoing operation in the community’s hands.</p>
            <p>From unlocking handhelds to building decentralized infrastructure, his focus remains the same: give people more control over the technology they use.</p>
            <a className="press-text-link" href="#upkeep">See how upkeep works <ArrowDown size={16} aria-hidden="true" /></a>
          </div>
        </div>

        <div className="press-shell press-history" data-rewards-clear="">
          <figure className="press-history-art">
            <img
              src="/assets/ogwebchef/bullrun-vol-1-1086.webp"
              srcSet="/assets/ogwebchef/bullrun-vol-1-1086.webp 1086w, /assets/ogwebchef/bullrun-vol-1-2172.webp 2172w"
              sizes="(max-width: 1300px) 91vw, 1180px"
              width="2172" height="724" loading="lazy" decoding="async"
              alt="Peacock ninjas operate a printing press as a mechanical bull charges through the city. The illustration reads Bullrun Vol. 1."
            />
          </figure>

          <div className="press-history-head" id="first-bull-run">
            <div>
              <p className="press-label">Finvesta · February 2025</p>
              <h3>The first <em>bull run.</em></h3>
              <p>While the global crypto market cap fell 20.2% in February 2025, Finvesta’s ecosystem saw a surge of trading and printer activity. <a href="https://www.binance.com/en/blog/research/4333224542541210966">Read the market report <ArrowUpRight size={14} aria-hidden="true" /></a></p>
            </div>
            <div className="press-history-total">
              <strong>$31.02<span>m</span></strong>
              <p>Tracked PulseX swap volume across four ecosystem tokens, February 2025 (UTC). The exact total was $31,016,672.03.</p>
            </div>
          </div>

          <div className="press-history-grid">
            <div>
              <h4>Where the volume came from</h4>
              <table className="press-history-table">
                <caption className="press-visually-hidden">Tracked swap volume by token in February 2025</caption>
                <tbody>
                  {bullrunVolumes.map(([token, amount]) => <tr key={token}><th scope="row">{token}</th><td>{amount}</td></tr>)}
                </tbody>
              </table>
              <p className="press-history-note">PulseX V1 accounted for $15,955,629.30 and V2 for $15,061,042.73. Individual figures are rounded to cents.</p>
              <p className="press-history-note">Two pools each cleared $12 million. REMEMBER/WPLS recorded $13,074,909.65 on V1 and FINVESTA/WPLS recorded $12,049,321.38 on V2. Both are included in the total.</p>
            </div>
            <div>
              <h4>What the printers distributed</h4>
              <table className="press-history-table">
                <caption className="press-visually-hidden">Gross tokens distributed in February 2025 and their estimated historical USD values</caption>
                <tbody>
                  {bullrunDistributions.map(([token, amount, usd]) => (
                    <tr key={token}>
                      <th scope="row">{token}</th>
                      <td>{amount}<span className="press-history-usd">≈ {historicalUsd.format(usd)} USD</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="press-history-note">Together, these distributions were worth an estimated <strong>{historicalUsd.format(valuations.february.estimatedUsdTotal)}</strong>. We valued each day’s gross token amounts at that day’s UTC closing prices. A transfer tax can reduce the FINVESTA a recipient receives.</p>
              <p className="press-history-note">On February 28, 2025, one transaction sent 322,605.14 pDAI to 443 addresses, worth about {historicalUsd.format(valuations.pdaiTransfer.estimatedUsd)} at that block. This transfer is included in the February total. <a href="https://otter.pulsechain.com/tx/0xb75aabfc1673becd1a8d541b2154bd51d34f3c393171d7e0a9e08fb68415547f">View the transaction <ArrowUpRight size={14} aria-hidden="true" /></a></p>
            </div>
          </div>

          <div className="press-history-followup">
            <div>
              <h4>The March follow-through</h4>
              <p>Gas Money launched March 13, 2025. By March 31 its distributor had recorded 222,033,529,354.06 PLS, worth about {historicalUsd.format(valuations.gasMoney.estimatedUsd)} at the March closing price.</p>
            </div>
            <div>
              <h4>REMEMBER V2 snapshot</h4>
              <p>By December 9, 2026 (Pacific), REMEMBER V2 had recorded 2.18 trillion PLS in lifetime distributions. Valued at the PLS price at block 28,268,035, that total was about {historicalUsd.format(valuations.rememberV2.estimatedUsd)}. <a href="https://otter.pulsechain.com/address/0xe9E42f305661b22Db12Af4BA9708775dBb67d74C">View distributor <ArrowUpRight size={14} aria-hidden="true" /></a></p>
            </div>
          </div>

          <div className="press-history-details">
            <details>
              <summary>Price history and historical comparisons <Plus size={20} aria-hidden="true" /></summary>
              <div className="press-history-detail-body">
                <p>FINVESTA’s PulseX V2 daily price rose from $8.4304 on January 31 to $33.0112 on February 28, 2025, a 291.6% increase. CoinGecko lists an $89.41 high on March 5, 2025.</p>
                <p>The first indexed PulseX V2 daily price was $0.001680151752 on July 2, 2023. The February 28, 2025 mark of $33.011244 was approximately 19,648 times that price.</p>
                <p>A separate July 4, 2023 trade implied about $0.006383 per FINVESTA. Comparing that with the March 5, 2025 high gives approximately 14,008 times. These are historical price comparisons before tax and slippage. They do not measure an individual holder’s return.</p>
                <div className="press-history-links">
                  <a href="https://otter.pulsechain.com/tx/0x20db2f7ac581f8a57ac376fc752f7eef9c3a8d89d7d2ba1d74aef94253089e28">July 2023 trade <ArrowUpRight size={14} aria-hidden="true" /></a>
                  <a href="https://www.coingecko.com/en/coins/finvesta">CoinGecko price history <ArrowUpRight size={14} aria-hidden="true" /></a>
                  <a href="/assets/ogwebchef/bullrun-block-readings.json" download>Daily prices and readings <ArrowDown size={14} aria-hidden="true" /></a>
                </div>
              </div>
            </details>
            <details>
              <summary>Method and on-chain records <Plus size={20} aria-hidden="true" /></summary>
              <div className="press-history-detail-body">
                <p>February volume sums the change in tracked USD volume for each unique PulseX V1 or V2 pool between blocks 22,594,047 and 22,831,096. Of 250 pools examined, 15 recorded tracked volume. The total can include repeated trades and multihop activity.</p>
                <p>February distributions use the change in each distributor’s <code>totalDistributed()</code> counter between those same blocks. The March Gas Money reading uses block 23,095,227. The REMEMBER V2 figure is a separate lifetime snapshot.</p>
                <p>For the USD estimates, we priced PLS from the PulseX V1 WPLS pool paired with Ethereum-bridged USDC, valuing one bridged USDC at $1. We priced native pDAI and FINVESTA from their own PulseX V2 pools against WPLS. These pool prices estimate market value before fees, taxes and slippage. The download includes the 28 daily readings, contract addresses and calculations.</p>
                <div className="press-history-links">
                  <a href="/assets/ogwebchef/february-2025-pulsex-pools.csv" download>Download pool ledger <ArrowDown size={14} aria-hidden="true" /></a>
                  <a href="/assets/ogwebchef/bullrun-printer-valuations.json" download>Download historical USD calculations <ArrowDown size={14} aria-hidden="true" /></a>
                  <a href="/assets/ogwebchef/bullrun-block-readings.json" download>Download block readings <ArrowDown size={14} aria-hidden="true" /></a>
                  <a href="https://graph.pulsechain.com/subgraphs/name/pulsechain/pulsex">PulseX V1 data <ArrowUpRight size={14} aria-hidden="true" /></a>
                  <a href="https://graph.pulsechain.com/subgraphs/name/pulsechain/pulsexv2">PulseX V2 data <ArrowUpRight size={14} aria-hidden="true" /></a>
                </div>
                <h4>Contracts in the record</h4>
                <ul className="press-history-contracts">
                  {bullrunContracts.map(([token, deployed, address]) => (
                    <li key={address}>
                      <span>{token}<small>Deployed {deployed}</small></span>
                      <a href={address === finvestaAddress ? finvestaContractUrl : `https://otter.pulsechain.com/address/${address}`} aria-label={`View ${token} contract`}>View contract <ArrowUpRight size={14} aria-hidden="true" /></a>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          </div>
        </div>
      </section>

      <section className="press-upkeep" id="upkeep" aria-labelledby="upkeep-title">
        <div className="press-shell press-upkeep-layout">
          <div className="press-upkeep-intro">
            <p className="press-label">Permissionless upkeep</p>
            <h2 id="upkeep-title">How the <br />printers <em>run.</em></h2>
            <p className="press-upkeep-copy">Finvesta Bondsmen keep the $PNAS printer running. Anyone can inspect the contracts. When upkeep is due, a community member with an eligible bond can preview the work and submit it on PulseChain.</p>
            <a className="press-text-link" href="https://upkeep.finvesta.eco/">Open the Bondsman console <ArrowUpRight size={17} aria-hidden="true" /></a>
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
                  <p className="press-step-body">{step.text}</p>
                </details>
              </li>
            ))}
          </ol>
          <aside className="press-buyback" aria-labelledby="buyback-title">
            <div>
              <h3 id="buyback-title">$PNAS buyback vault</h3>
              <p>The vault checks whether a funding oracle needs an update or it can use USDC to buy $PNAS. See which action is available now.</p>
            </div>
            <a className="press-text-link" href="/exchange/#buyback">Open Buyback Upkeep <ArrowRight size={17} aria-hidden="true" /></a>
          </aside>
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
                <p>The ancestors left the recipe. <a className="press-chef-ref" href="#ogwebchef">OGWEBCHEF</a> is back in the kitchen, and the Peacock Ninjas have returned. Their Ancestral Recipe routes $PNAS through PCOCK liquidity toward $eUSDC for eligible holders.</p>
                <PnasWalletLimit />
                <a href="/pnas-warning">Full pNAS warning <ArrowRight size={15} aria-hidden="true" /></a>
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
