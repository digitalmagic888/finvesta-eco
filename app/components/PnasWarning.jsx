import { ArrowDown, ArrowUpRight, TriangleAlert } from "lucide-react";
import PnasWalletLimit, { PnasSymbol } from "./PnasWalletLimit";
import PnasArbitrage from "./PnasArbitrage";
import "../pnas-warning.css";

const topics = [
  ["wallet-limit", "Sales and transfers"],
  ["holder-snapshot", "Holder snapshot and airdrop"],
  ["protocol-upkeep", "Protocol sales"],
  ["arbitrage", "Pool-to-pool arbitrage"],
  ["price-risk", "Price and loss risks"],
  ["responsibility", "Your responsibility"],
];

export default function PnasWarning() {
  return (
    <article className="pnas-warning">
      <header className="pw-header">
        <div className="pw-wrap pw-intro">
          <div>
            <p className="pw-label"><TriangleAlert size={20} aria-hidden="true" /> Before you buy</p>
            <h1><PnasSymbol /> <em>purchase warning</em></h1>
            <PnasWalletLimit />
            <p className="pw-upkeep">Authorized contracts can still sell the protocol’s <PnasSymbol /> to fund rewards.</p>
          </div>
          <div className="pw-limit" aria-hidden="true">
            <span>Personal wallet</span>
            <strong>1 <em>pNAS</em></strong>
            <span>Per transaction</span>
          </div>
        </div>
      </header>

      <div className="pw-wrap pw-body">
        <nav aria-label="On this page">
          <p className="pw-label">On this page</p>
          {topics.map(([id, title]) => (
            <a key={id} href={`#${id}`}>{title}<ArrowDown size={16} aria-hidden="true" /></a>
          ))}
        </nav>
        <div className="pw-copy">
          <section id="wallet-limit">
            <h2>Sales and transfers</h2>
            <p>If you buy 100 <PnasSymbol />, you cannot sell all 100 in one transaction or transfer all 100 to another wallet at once. The limit applies even when there is enough liquidity.</p>
            <p>Finvesta introduced this restriction on personal wallets, also called externally owned accounts, after a reported attack. Unrestricted selling could drain liquidity pools, reduce the resale value of <PnasSymbol /> to zero and end holder rewards.</p>
            <p>The exchange checks the current limit on the token contract before you proceed with a purchase.</p>
            <a href="https://otter.pulsechain.com/address/0x8BC4630E87284A302F9E30cBB8A976a125aA9740">View the wallet activity on PulseChain <ArrowUpRight size={16} aria-hidden="true" /></a>
          </section>
          <section id="holder-snapshot">
            <h2>Holder snapshot and airdrop</h2>
            <p>Finvesta will record <PnasSymbol /> balances at <time dateTime="2027-01-11T08:00:00Z"><strong aria-hidden="true">08:00 UTC on January 11, 2027</strong><span className="press-visually-hidden">eight in the morning, Coordinated Universal Time, on January 11, 2027</span></time>. As part of the response to the vulnerability, holders will receive one new token for each <PnasSymbol /> recorded in the snapshot.</p>
            <p><strong>You can sell the new token on the open market</strong>, subject to buyer demand and available liquidity. The <span aria-hidden="true">1:1</span><span className="press-visually-hidden">one-to-one</span> ratio applies to token quantities only. It does not guarantee equal market value.</p>
            <p><strong>The original <PnasSymbol /> keeps printing <span aria-hidden="true">eUSDC</span><span className="press-visually-hidden">E U S D C</span> rewards for eligible holders.</strong> The airdrop does not lift the sale or transfer limit on the original <PnasSymbol />.</p>
          </section>
          <section id="protocol-upkeep">
            <h2>Protocol sales</h2>
            <p>The personal wallet limit does not apply to authorized upkeep operations. The protocol can still sell its <PnasSymbol /> to fund <span aria-hidden="true">eUSDC</span><span className="press-visually-hidden">E U S D C</span> distributions to eligible holders. Community members called Bondsmen trigger these automated operations. Triggering upkeep does not sell the caller’s personal holdings.</p>
            <p>Protocol sales add <PnasSymbol /> to a liquidity pool and remove some of the paired asset. This can push the price down.</p>
            <p>Purchases by the buyback vault or other buyers add the paired asset to the pool and remove <PnasSymbol />. These purchases can offset selling pressure and push the price up.</p>
          </section>
          <section id="arbitrage">
            <h2>Pool-to-pool arbitrage</h2>
            <PnasArbitrage />
          </section>
          <section id="price-risk">
            <h2>Price and loss risks</h2>
            <p>Even a sale within the limit requires enough liquidity. The displayed price may exceed what you receive. Buybacks and rewards are not guaranteed. <strong>You could lose your entire purchase amount.</strong></p>
          </section>
          <section id="responsibility">
            <h2>Your responsibility</h2>
            <p>Dismissing the purchase notice on the exchange confirms that you understand the sale and transfer restrictions and risks. By continuing to use this site, you accept responsibility for your own decisions and actions, including any transactions you authorize.</p>
            <p>Reading this page leaves your exchange preferences unchanged. Continuing past the notice does not approve tokens or submit a transaction. You review and authorize transactions separately in your wallet.</p>
          </section>
        </div>
      </div>
    </article>
  );
}
