import { ArrowUpRight } from "lucide-react";
import snapshot from "../../data/finvesta-lp-snapshot.json";
import { finvestaContractUrl } from "../../data/finvesta-contract";
import "./FinvestaPoolMap.css";

const explorer = "https://otter.pulsechain.com";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const cutoff = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 }).format(snapshot.minimumReserve);
const asOf = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  timeZone: "America/Los_Angeles", timeZoneName: "short",
}).format(new Date(snapshot.block.timestamp));

const assets = snapshot.assets.filter(({ pools }) => pools.length > 0);
const poolCount = assets.reduce((total, { pools }) => total + pools.length, 0);
const split = assets.length > 1 ? Math.ceil(assets.length / 2) : 0;

function PoolBranch({ members, side }) {
  return (
    <ul className={`fv-poolmap-branch fv-poolmap-${side}`}>
      {members.map(({ address, name, description, pools }) => (
        <li className="fv-poolmap-node" key={address}>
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
          <span>PulseX on PulseChain · {number.format(poolCount)} {poolCount === 1 ? "pool" : "pools"} · {number.format(assets.length)} paired {assets.length === 1 ? "asset" : "assets"}</span>
          <span>FINVESTA in each pool</span>
        </div>
        <div className="fv-poolmap-network" data-asset-count={assets.length}>
          <a className="fv-poolmap-hub" href={finvestaContractUrl} aria-label="Inspect the FINVESTA token contract">
            <img src="/assets/press/finvesta-mark.webp" width="48" height="48" alt="" loading="lazy" />
            <span><strong>FINVESTA</strong><small>Token contract <ArrowUpRight size={12} aria-hidden="true" /></small></span>
          </a>
          {split > 0 && <PoolBranch side="left" members={assets.slice(0, split)} />}
          {assets.length > 0
            ? <PoolBranch side="right" members={assets.slice(split)} />
            : <p className="fv-poolmap-empty">No pools met the reserve criteria at this block.</p>}
        </div>
        <figcaption className="fv-poolmap-caption">
          <p>The map includes PulseX V1 and V2 pools holding at least {cutoff} FINVESTA and a positive balance of the paired token. Reserves are rounded to the nearest FINVESTA. An exchange may route a swap through more than one pool.</p>
          <p><span>Weekly refresh</span>
            <time dateTime={snapshot.block.timestamp}>As of {asOf}</time>
            <a href={`${explorer}/block/${snapshot.block.number}`}>Block {number.format(snapshot.block.number)} <ArrowUpRight size={12} aria-hidden="true" /></a>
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
