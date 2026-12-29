import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ArrowUpRight } from "lucide-react";
import scrape from "../../scraped/pages.json" assert { type: "json" };
import MobileMenu from "../components/MobileMenu";
import TrackerPrinter from "../components/TrackerPrinter";
import PrinterHome from "../components/PrinterHome";
import FinvestaGuide from "../components/FinvestaGuide";
import PnasWarning from "../components/PnasWarning";
import PnasArbitrage from "../components/PnasArbitrage";
import PnasWalletLimit from "../components/PnasWalletLimit";
import AgreementDisclaimer from "../components/AgreementDisclaimer";
import ExitIntentPopup from "../components/ExitIntentPopup";
import "../home.css";

const byRoute = new Map(scrape.pages.map((page) => [page.route, page]));
const routes = new Set([...byRoute.keys(), "/finvesta", "/pnas-warning"]);

const embeddedPages = {
  "/ecointent": {
    title: "ECO INTENTIONS",
    file: "ecointent-declaration.html",
  },
  "/braindsandbonds": {
    title: "BRAINS AND BONDS",
    file: "braindsandbonds.html",
  },
  "/systemloops": {
    title: "SYSTEM LOOPS",
    file: "systemloops.html",
  },
};

const assets = {
  logo: "/assets/press/finvesta-mark.webp",
  favicon: "/favicon.png",
  og: "/assets/8c21679f7d5e.png",
};

const nav = [
  { label: "Reward Tracker", compactLabel: "Tracker", href: "https://ogprinters-tracker.pages.dev/", featured: true },
  { label: "Token guide", href: "/finvesta" },
  { label: "Printers", href: "/#printers" },
  { label: "Printer upkeep", href: "/#upkeep" },
  { label: "Whitepaper", href: "/whitepaper" },
];

const resourceGroups = [
  { title: "Ecosystem", links: [
    ["FINVESTA token guide", "/finvesta"], ["About Finvesta", "/company"], ["Printer resources", "/product"],
    ["Exchange", "/exchange/"], ["Governance DApp", "https://dao.finvesta.eco"],
  ] },
  { title: "Documentation", links: [
    ["Whitepaper", "/whitepaper"], ["Flash lending docs", "/flash-lending-docs/"],
    ["pNAS purchase warning", "/pnas-warning"], ["Developer disclosure", "/legal"],
  ] },
  { title: "On-chain tools", links: [
    ["Bondsman console", "https://upkeep.finvesta.eco/"], ["Buyback Upkeep", "/exchange/#buyback"],
    ["FINVESTA burn stats", "https://bonfire.page/"],
    ["Reward Tracker", "https://ogprinters-tracker.pages.dev/"], ["Pulsewatch", "https://pulsewatch.app/"],
    ["Finvesta chart", "https://dexscreener.com/pulsechain/0x615cfd552e98eb97e5557b03aa41d0e85e98167b"],
  ] },
];

const resourceMetadata = {
  "/": {
    title: "Finvesta | Token, exchange and printers on PulseChain",
    description: "Explore FINVESTA burns, holder reflections and liquidity pools. Open Finvesta Exchange and see how Bondsmen run printer upkeep on PulseChain.",
  },
  "/finvesta": {
    title: "What is FINVESTA? | Token guide and liquidity pool map",
    description: "Follow a taxable FINVESTA transfer, explore its PulseX liquidity pools, and learn how printers and Bondsmen operate on PulseChain.",
  },
  "/pnas-warning": {
    title: "pNAS purchase warning | Finvesta",
    description: "Personal wallets cannot sell or transfer more than 1 pNAS per transaction. This security measure is indefinite. pNAS upkeep remains fully operational.",
  },
  "/company": {
    title: "About Finvesta | Finvesta Ecosystem",
    description: "Meet the PulseChain ecosystem connecting printer tokens, TrifectaBonds and community-run contract upkeep.",
  },
  "/product": {
    title: "Printer resources | Finvesta Ecosystem",
    description: "Find the Finvesta Reward Tracker, Pulsewatch, exchange and protocol documentation.",
  },
  "/whitepaper": {
    title: "Protocol whitepaper | Finvesta Ecosystem",
    description: "Read about Finvesta’s design, printer tokens, arbitrage, contract upkeep and contributor disclosures.",
  },
};

const disclaimer =
  "Everything on this website is provided for informational purposes only. All tokens and interfaces described here are experimental. Nothing on this website is a promise, guarantee, or expectation of value, performance, or distributions. Users are solely responsible for their own decisions and should independently review all contracts, permissions, and risks before interacting.";

const simplePageCopy = {
  "/arbitrage": {
    title: "Arbitrage on PulseChain",
    sections: [
      {
        paragraphs: [
          "Arbitrage activity may affect token prices across PulseChain whenever a token trades across two or more liquidity pools with different relative pricing.",
          "Example: REMEMBER/PLS v2 and REMEMBER/pDAI v2",
          "In general, arbitrage activity observes price differences between pools and may execute transactions that bring pricing closer together across available routes. These transactions may occur when price differences, fees, and available liquidity make the route executable.",
          "For example, assume three stable assets are each intended to track the same reference value. Example liquidity pools: 1 USDT / 1 USDC (1:1) 1 USDT / 0.5 eDAI (2:1)",
          "If one pool reflects a materially different price than another, arbitrage activity may interact with both pools in sequence. This can affect balances, ratios, and execution prices across the connected pools.",
        ],
      },
      {
        heading: "How this relates to printer tokens",
        paragraphs: [
          "Printer token contracts may hold token balances and execute contract-defined actions under specified conditions. When these contracts interact with liquidity pools, arbitrage activity may influence pricing, pool ratios, and transaction outcomes across connected markets.",
        ],
      },
    ],
  },
  "/legal": {
    title: "Developer and contributor disclosure",
    sections: [
      {
        paragraphs: [
          "Certain contributors or related wallets may interact with the protocol, public smart contracts, or interfaces in disclosed ways. Any such activity should be evaluated based on on-chain records, current contract permissions, and publicly available documentation.",
          "Contributor-held assets, if any, may be used only in disclosed ways permitted by the deployed contracts and related interfaces. Users should rely on on-chain records and current contract permissions when evaluating any such activity. Any contributor activity intended to interact with the protocol should be publicly observable through on-chain records where applicable.",
        ],
      },
      {
        heading: "Automated Bot Functionality",
        paragraphs: [
          "Public smart contracts may be callable by network participants; no promise is made that any person will continue operating auxiliary tools or interfaces.",
        ],
      },
      {
        heading: "Protocol Automation",
        paragraphs: [
          "These contracts are intended to operate according to their deployed code and publicly observable transactions. Automated contract interactions may include liquidity-related actions or other contract-defined functions. Such interactions may affect price, liquidity, and execution outcomes.",
          "The protocol includes public smart-contract functions that may be accessible to eligible participants under the contract rules. Refer to the DApp and contract documentation for details.",
        ],
      },
      {
        heading: "Developer and Associate Roles",
        paragraphs: [
          "Contributors or related wallets may receive or hold tokens through ordinary contract interactions, disclosed allocations, or other contract-permitted activity. Contributor-held assets, if any, should be disclosed transparently. No statement on this site should be understood as a promise of market support, value support, maintained outcomes, or similar effects.",
          "Contributors or service providers may receive token distributions in connection with disclosed development, operational, or ecosystem-related work, where applicable. Any such distributions should be disclosed transparently and evaluated based on their stated purpose, on-chain record, and current contract structure.",
          "Tokens held by any wallet may be subject to the same contract-defined mechanics that apply generally, depending on the deployed code and token design. Any contract-defined outputs, if present, depend on the deployed code, network activity, and protocol mechanics. No outcome is guaranteed. Contract behavior and any outputs depend on deployed code, network activity, market conditions, and user interaction.",
        ],
      },
    ],
  },
};

export function generateStaticParams() {
  return Array.from(routes, route => ({ slug: route === "/" ? [] : [route.slice(1)] }));
}

async function routeFromParams(params) {
  const resolved = await params;
  return resolved?.slug?.length ? `/${resolved.slug[0]}` : "/";
}

async function getEmbedHtml(file) {
  return readFile(path.join(process.cwd(), "public", "embeds", file), "utf8");
}

export async function generateMetadata({ params }) {
  const route = await routeFromParams(params);
  const page = byRoute.get(route);
  const resource = resourceMetadata[route];
  if (!page && !resource) return {};
  return {
    title: resource?.title || page.meta.title,
    description: resource?.description || page.meta.description,
    alternates: { canonical: route === "/" ? "/" : route },
    openGraph: {
      title: resource?.title || page.meta.ogTitle || page.meta.title,
      description: resource?.description || page.meta.ogDescription || page.meta.description,
      url: route,
      siteName: "Finvesta Ecosystem",
      type: "website",
      images: [route === "/"
        ? { url: "/assets/press/reward-press-960.webp", width: 960, height: 640, alt: "The Finvesta reward printer dispensing eUSDC, pDAI and PLS coins" }
        : { url: assets.og, width: 1643, height: 890 }],
    },
    icons: {
      icon: assets.favicon,
      apple: assets.favicon,
    },
  };
}

function Wordmark() {
  return (
    <Link className="shell-wordmark" href="/" aria-label="Finvesta.eco home">
      <Image src={assets.logo} width={38} height={38} alt="" />
      <span>Finvesta<span className="shell-domain">.eco</span></span>
    </Link>
  );
}

function Header() {
  return (
    <header className="shell-masthead">
      <a className="shell-skip" href="#main-content">Skip to content</a>
      <div className="shell-masthead-inner">
        <Wordmark />
        <div className="shell-header-controls">
          <nav className="shell-desktop-nav" aria-label="Main navigation">
            {nav.map(({ label, compactLabel, href, featured }) => (
              <a key={href} href={href} className={featured ? "shell-tracker" : undefined} aria-label={compactLabel ? label : undefined}>
                {featured && <TrackerPrinter />}
                {compactLabel ? <><span className="shell-label-full">{label}</span><span className="shell-label-compact">{compactLabel}</span></> : label}
              </a>
            ))}
          </nav>
          <div className="shell-masthead-actions">
            <a className="shell-exchange" href="/exchange/">Exchange <ArrowUpRight size={16} aria-hidden="true" /></a>
            <MobileMenu nav={nav} />
          </div>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="shell-footer">
      <div className="shell-footer-inner">
        <div className="shell-footer-links">
          <Wordmark />
          {resourceGroups.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h2>{title}</h2>
              <ul>{links.map(([label, href]) => (
                <li key={href}><a href={href}>{label}{href.startsWith("https://") && <ArrowUpRight size={13} aria-hidden="true" />}</a></li>
              ))}</ul>
            </nav>
          ))}
        </div>
        <div className="shell-disclaimer">
          <strong>Disclaimer</strong>
          <p>{disclaimer}</p>
        </div>
      </div>
    </footer>
  );
}

function Shell({ children, disclosureOnly = false }) {
  return (
    <>
      <Header />
      {!disclosureOnly && <finvesta-rewards><a href="https://ogprinters-tracker.pages.dev/">Reward Tracker</a></finvesta-rewards>}
      <main id="main-content" tabIndex={-1}>{children}</main>
      <Footer />
      {!disclosureOnly && <AgreementDisclaimer><ExitIntentPopup /></AgreementDisclaimer>}
    </>
  );
}

function HomePage() {
  return (
    <Shell>
      <PrinterHome />
    </Shell>
  );
}

function ResourceIndex({ title, lead, entries }) {
  return (
    <Shell>
      <div className="reader-surface">
        <div className="reader-frame">
          <header className="reader-intro">
            <h1>{title}</h1>
            <p>{lead}</p>
          </header>
          <ul className="reader-directory">
            {entries.map(([name, description, href]) => (
              <li key={href}>
                <a href={href}>
                  <h2>{name}</h2>
                  <p>{description}</p>
                  <ArrowUpRight size={22} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Shell>
  );
}

function WhitepaperPage() {
  return (
    <ResourceIndex
      title="Protocol whitepaper"
      lead="Follow a printer interaction from the access credential that permits a call to the transactions it leaves on PulseChain."
      entries={[
        ["FINVESTA token mechanics", "Follow a taxable transfer through its burn and holder reflections before exploring the printer contracts.", "/finvesta#token-mechanics"],
        ["Ecosystem intent", "Read the project’s declaration of intent and the design principles behind its public contracts.", "/ecointent"],
        ["Brains and bonds", "See how TrifectaBond credentials, brain contracts and public function calls fit together.", "/braindsandbonds"],
        ["System loops", "Trace the recurring interactions between REMEMBER, GAS MONEY and the liquidity contracts.", "/systemloops"],
        ["Arbitrage", "Work through a pricing example across liquidity pools and its implications for printer tokens.", "/arbitrage"],
        ["Developer disclosure", "Review contributor roles, related wallets, automation and operational disclosures.", "/legal"],
      ]}
    />
  );
}

function SimplePage({ route }) {
  const page = simplePageCopy[route];
  return (
    <Shell>
      <article className="reader-surface">
        <div className="reader-frame reader-article">
          <a className="reader-back" href="/whitepaper">← Whitepaper</a>
          <h1>{page.title}</h1>
          {page.sections.map(({ heading, paragraphs }) => (
            <div key={heading || "introduction"}>
              {heading && <h2>{heading}</h2>}
              {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            </div>
          ))}
          {route === "/arbitrage" && (
            <section id="pnas-arbitrage">
              <h2>pNAS and Finvesta V3 pools</h2>
              <PnasWalletLimit />
              <PnasArbitrage />
              <p><a className="reader-back" href="/pnas-warning#arbitrage">Read the full pNAS purchase warning</a></p>
            </section>
          )}
        </div>
      </article>
    </Shell>
  );
}

async function EmbeddedWhitepaperPage({ route }) {
  const page = embeddedPages[route];
  const html = await getEmbedHtml(page.file);
  return (
    <Shell>
      <div className="reader-embed-heading">
        <a className="reader-back" href="/whitepaper">← Whitepaper</a>
        <h1>{page.title}</h1>
      </div>
      <section className="embedded-paper" dangerouslySetInnerHTML={{ __html: html }} />
    </Shell>
  );
}

function CompanyPage() {
  return (
    <ResourceIndex
      title="About Finvesta"
      lead="Finvesta brings the FINVESTA reflection token, liquidity pools and community-run printers together on PulseChain. Bondsmen use eligible Trifecta Bonds to call upkeep contracts."
      entries={[
        ["Meet FINVESTA", "Read how the initial supply, transfer tax and liquidity pools fit into the ecosystem.", "/finvesta"],
        ["Protocol intent", "Read the declaration that sets out the ecosystem’s purpose.", "/ecointent"],
        ["Bondsman console", "Check the current $PNAS printer plan and buyback vault on PulseChain.", "https://upkeep.finvesta.eco/"],
        ["TrifectaBond access", "Learn what a TrifectaBond records and how contract access works.", "/braindsandbonds"],
        ["Reward Tracker", "Follow rewards from Finvesta’s printer tokens.", "https://ogprinters-tracker.pages.dev/"],
        ["Contributor disclosures", "Review contributors’ roles, related wallets and contract permissions.", "/legal"],
      ]}
    />
  );
}

function ProductPage() {
  return (
    <ResourceIndex
      title="Printer resources"
      lead="Use the public tools to follow printer activity, inspect market conditions and explore exchange routes on PulseChain."
      entries={[
        ["Finvesta Exchange", "Inspect available swap routes and quotes in the exchange.", "/exchange/"],
        ["pNAS purchase warning", "Review personal wallet limits, the holder snapshot and protocol sales.", "/pnas-warning"],
        ["FINVESTA liquidity pool map", "Find FINVESTA trading pairs and the pool contracts behind them on PulseX.", "/finvesta#lp-map"],
        ["Reward Tracker", "Follow rewards from Finvesta’s printer tokens.", "https://ogprinters-tracker.pages.dev/"],
        ["Bondsman console", "Preview supervisor upkeep and see which action the buyback vault can take.", "https://upkeep.finvesta.eco/"],
        ["Pulsewatch", "Open the PulseChain monitoring dashboard.", "https://pulsewatch.app/"],
        ["Protocol whitepaper", "Read about access conditions, contract interactions and liquidity pools.", "/whitepaper"],
        ["Flash lending docs", "Explore the USDC vault, same-transaction repayment and satellite vault mechanics.", "/flash-lending-docs/"],
      ]}
    />
  );
}

export default async function Page({ params }) {
  const route = await routeFromParams(params);
  if (!routes.has(route)) notFound();
  if (route === "/") return <HomePage />;
  if (route === "/finvesta") return <Shell><FinvestaGuide /></Shell>;
  // Readers must be able to read the full warning before acknowledging anything.
  if (route === "/pnas-warning") return <Shell disclosureOnly><PnasWarning /></Shell>;
  if (route === "/whitepaper") return <WhitepaperPage />;
  if (embeddedPages[route]) return <EmbeddedWhitepaperPage route={route} />;
  if (route === "/company") return <CompanyPage />;
  if (route === "/product") return <ProductPage />;
  return <SimplePage route={route} />;
}
