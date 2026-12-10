import { ArrowUpRight } from "lucide-react";
import { finvestaContractUrl } from "../../data/finvesta-contract";
import "./FinvestaPoolMap.css";

const explorer = "https://otter.pulsechain.com";
const block = 28274000;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// PulseX subgraphs at the same finalized block. Each selected contract was
// checked with token0, token1, factory.getPair, and getReserves at that block.
const assets = [
  { name: "WPLS", description: "Wrapped PLS", pools: [
    { version: "V2", reserve: 13677.58921583, address: "0x615cfd552e98eb97e5557b03aa41d0e85e98167b" },
    { version: "V1", reserve: 3653.09799747, address: "0x3474c4e0447e72bef593f7a409e5ae67a6cec9ad" },
  ] },
  { name: "BFF", pools: [
    { version: "V2", reserve: 5676.85165344, address: "0xb3b1c207cf5afa0069fdabb2ec6df6513f0140fe" },
  ] },
  { name: "FINVESTIBLE ㉾", pools: [
    { version: "V2", reserve: 5242.36711750, address: "0xdd0d66dff1e8231dbc7e8d4f46014a82d6c56af2" },
  ] },
  { name: "PLSPUP", pools: [
    { version: "V2", reserve: 5016.52979199, address: "0xd1c4228868711f82a93250725e04de8deeea2d31" },
    { version: "V1", reserve: 1720.49810060, address: "0xa4fd7b45a1b211a43f130fe57abb7f43fb88fd97" },
  ] },
  { name: "Gas Money", pools: [
    { version: "V2", reserve: 2496.37555515, address: "0x3c861c22f5b9311e935fdea8bd296bd667657f65" },
  ] },
  { name: "MISSOR", pools: [
    { version: "V2", reserve: 1639.82667466, address: "0xf7919cd1131d43ed4ff70eb621a386d46b8dc5b5" },
  ] },
];

function PoolBranch({ members, side }) {
  return (
    <ul className={`fv-poolmap-branch fv-poolmap-${side}`}>
      {members.map(({ name, description, pools }) => (
        <li className="fv-poolmap-node" key={name}>
          <strong className="fv-poolmap-name">{name}{description && <small>{description}</small>}</strong>
          <div className="fv-poolmap-pairs">
            {pools.map(({ version, reserve, address }) => (
              <a key={address} href={`${explorer}/address/${address}`}
                 aria-label={`Inspect the FINVESTA and ${name} pool on PulseX ${version}, with ${number.format(reserve)} FINVESTA in reserve`}>
                <span>{version}</span> {number.format(reserve)}
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function FinvestaPoolMap() {
  return (
    <section className="fg-wrap fv-poolmap" id="lp-map" aria-labelledby="fv-poolmap-title">
      <header className="fv-poolmap-heading">
        <h2 id="fv-poolmap-title">Liquidity pool map</h2>
        <p>Liquidity providers (LPs) deposit tokens into a shared pool. Its reserves are the balances traders swap against. Each branch shows a direct FINVESTA trading pair.</p>
      </header>
      <figure className="fv-poolmap-figure" aria-labelledby="fv-poolmap-title" data-rewards-clear="">
        <div className="fv-poolmap-key">
          <span>PulseX on PulseChain</span>
          <span>FINVESTA in each pool</span>
        </div>
        <div className="fv-poolmap-network">
          <a className="fv-poolmap-hub" href={finvestaContractUrl} aria-label="Inspect the FINVESTA token contract">
            <img src="/assets/press/finvesta-mark.webp" width="48" height="48" alt="" loading="lazy" />
            <span><strong>FINVESTA</strong><small>Token contract <ArrowUpRight size={12} aria-hidden="true" /></small></span>
          </a>
          <PoolBranch side="left" members={assets.slice(0, 3)} />
          <PoolBranch side="right" members={assets.slice(3)} />
        </div>
        <figcaption className="fv-poolmap-caption">
          <p>These eight PulseX V1 and V2 pools each held at least 1,500 FINVESTA and a positive balance of the paired token. Amounts are rounded to the nearest FINVESTA. An exchange may route a swap through more than one pool.</p>
          <p><time dateTime="2026-12-10T18:24:05Z">December 10, 2026</time>
            <a href={`${explorer}/block/${block}`}>Block {number.format(block)} <ArrowUpRight size={12} aria-hidden="true" /></a>
          </p>
        </figcaption>
      </figure>
      <div className="fv-poolmap-sources">
        <span>Sources</span>
        <a href="https://graph.pulsechain.com/subgraphs/name/pulsechain/pulsex">PulseX V1 index</a>
        <a href="https://graph.pulsechain.com/subgraphs/name/pulsechain/pulsexv2">PulseX V2 index</a>
        <a href="/assets/ogwebchef/february-2025-pulsex-pools.csv" download>February 2025 pool ledger (CSV)</a>
      </div>
    </section>
  );
}
