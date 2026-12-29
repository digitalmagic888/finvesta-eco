import { PnasSymbol } from "./PnasWalletLimit";

export default function PnasArbitrage() {
  return (
    <>
      <p><strong>Switching pools or exchanges does not raise your personal wallet limit.</strong></p>
      <p>Only atomic arbitrage can rebalance prices across the web of Finvesta V3 liquidity pools linked to <PnasSymbol />. A sale between pools is permitted only when an arbitrage controller pairs it with a purchase in the same transaction. Both trades must succeed or neither takes effect.</p>
      <p>Specialized controllers compete to buy in the lower-priced pool and sell in the higher-priced pool. They must compare prices, pool fees and gas costs in real time before the price gap closes.</p>
    </>
  );
}
