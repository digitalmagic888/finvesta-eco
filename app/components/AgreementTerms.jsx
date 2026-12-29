import { ArrowUpRight } from "lucide-react";
import { PnasSymbol } from "./PnasWalletLimit";

function OneToOne() {
  return <><span aria-hidden="true">1:1</span><span className="press-visually-hidden">one-to-one</span></>;
}

export default function AgreementTerms() {
  return (
    <>
      <p id="agreement-risk"><strong>Participation in the FINVESTA ecosystem involves substantial financial and technical risks, including the complete and permanent loss of all assets committed.</strong></p>
      <p>The FINVESTA ecosystem is experimental. This disclosure applies to all associated tokens, printer tokens, NFTs, smart contracts, liquidity pools, staking mechanisms, decentralized exchanges, reward systems, websites and related interfaces.</p>

      <h3>Financial and Market Risks</h3>
      <p>Digital assets are highly speculative and subject to extreme volatility, liquidity depletion, market manipulation and permanent loss of value.</p>
      <ul>
        <li>Liquidity can deteriorate or disappear entirely.</li>
        <li>Displayed prices and portfolio valuations do not establish realizable market value.</li>
        <li>Transaction fees, network costs, slippage and token deductions can exceed transaction proceeds.</li>
        <li>Providing liquidity exposes participants to impermanent loss and changes in asset composition.</li>
        <li>Rewards, distributions, buybacks and other automated mechanisms can decrease, cease or become economically ineffective.</li>
        <li>Historical performance establishes no expectation of future results.</li>
      </ul>
      <p><strong>No minimum value, profitability, liquidity, return or recovery of funds is guaranteed.</strong></p>

      <h3>Technical and Security Risks</h3>
      <p>Smart contracts and blockchain infrastructure contain inherent risks, including vulnerabilities, exploits, unauthorized access, malicious activity, network failures, software defects and failures of third-party infrastructure.</p>
      <p>Security measures and protective restrictions can affect the operation, accessibility, transferability and liquidity of individual assets.</p>
      <p>Blockchain transactions are generally irreversible. Wallet permissions and token approvals can remain active after transactions are completed.</p>
      <p>Independently verify contract addresses, permissions, transaction details, applicable restrictions and associated costs before signing any transaction.</p>

      <h3><PnasSymbol /> Security Restriction and Airdrop</h3>
      <p>Within FINVESTA, <strong>only <PnasSymbol /> currently has a restrictive per-transaction selling and transfer limit for personal wallets.</strong> This restriction was introduced following a reported attack to mitigate a vulnerability and has no scheduled end date. Authorized contracts retain the ability to sell protocol-held <PnasSymbol /> to fund rewards.</p>
      <p>As part of the security response, a <strong><OneToOne /> token distribution airdrop</strong> has been announced. Holders will receive one new token for each <PnasSymbol /> recorded in the <time dateTime="2027-01-11T08:00:00Z">January 11, 2027 snapshot at <span aria-hidden="true">08:00 UTC</span><span className="press-visually-hidden">eight in the morning, Coordinated Universal Time</span></time>. The new token will be available for sale on the open market. The <OneToOne /> ratio refers exclusively to token quantity. The original <PnasSymbol /> restriction remains in effect.</p>
      <p>
        <a href="/pnas-warning" target="_blank" rel="noopener noreferrer">
          Read the full <PnasSymbol /> security warning and airdrop details <ArrowUpRight size={16} aria-hidden="true" />
          <span className="press-visually-hidden"> (opens in a new tab)</span>
        </a>
      </p>

      <h3>Decentralization and Permissionless Operation</h3>
      <p>The FINVESTA ecosystem operates through permissionless blockchain infrastructure and smart contracts. Eligible participants known as FINVESTA Bondsmen can independently initiate applicable protocol upkeep operations without direction from a central operator.</p>
      <p>Execution depends on contract conditions, network availability, economic incentives and participant activity. Automated operations can fail, become inactive or cease entirely.</p>
      <p>Individual smart contracts can contain separate administrative permissions and operational controls.</p>
      <p>Participation as a Bondsman, developer, contributor or volunteer does not, by itself, establish a personal guarantee of ecosystem performance, participant funds or reimbursement of losses.</p>

      <h3>Independent Volunteer Contributions</h3>
      <p><strong>OGWEBCHEF participates independently and voluntarily.</strong> No person or organization employs OGWEBCHEF for these contributions.</p>
      <p>OGWEBCHEF retains complete discretion over whether to continue, suspend or permanently discontinue voluntary contributions.</p>
      <p>Previous contributions do not independently establish an obligation to provide future development, maintenance, technical assistance, security improvements, support, updates or deliverables.</p>
      <p>Participants should base their decisions on presently available functionality without relying on continued volunteer participation or anticipated development.</p>

      <h3>Website Availability and Disclaimer of Warranties</h3>
      <p><strong>This website and its associated interfaces are provided "as is" and "as available," to the fullest extent permitted by applicable law.</strong></p>
      <p>The website is designed to operate without dependence on a dedicated maintainer. Continued hosting, accessibility, monitoring, maintenance, compatibility, accuracy, security, upgrades and future development are not guaranteed.</p>
      <p>The website and associated services can become outdated, interrupted, inaccessible or permanently unavailable.</p>
      <p>No express or implied warranties are provided to the extent permitted by applicable law, including warranties of merchantability, fitness for a particular purpose, accuracy or uninterrupted operation.</p>

      <h3>Regulatory and Tax Responsibilities</h3>
      <p>The FINVESTA ecosystem is an experimental decentralized finance ecosystem. Regulatory classifications and legal requirements vary between jurisdictions and can change over time.</p>
      <p>Nothing on this website constitutes personalized financial, investment, legal, accounting or tax advice.</p>
      <p>Participants are responsible for determining their eligibility to interact with the ecosystem and complying with applicable laws, regulatory requirements, reporting obligations and taxation requirements.</p>
      <p>Token transaction deductions, commonly described as token taxes, do not satisfy government tax obligations. Tax liabilities can arise independently of an asset's liquidity or subsequent loss of value.</p>

      <h3>Assumption of Risk and Limitation of Liability</h3>
      <p>Participation is voluntary and undertaken at the participant's own discretion and risk.</p>
      <p>To the fullest extent permitted by applicable law, contributors, independent developers, volunteers, Bondsmen and other participants disclaim liability for losses arising from inherent market risks, blockchain operations, third-party infrastructure failures, smart contract vulnerabilities, unauthorized third-party activity, liquidity conditions and user errors.</p>
      <p>No participant assumes personal responsibility for another participant's assets, financial decisions, conduct or obligations solely through participation in the ecosystem.</p>
      <p>Nothing in this disclosure excludes liability that cannot lawfully be excluded, extinguishes existing enforceable obligations or restricts rights protected by applicable law.</p>

      <h3>User Acknowledgment</h3>
      <p>By selecting <strong>"I Understand and Accept"</strong>, you acknowledge that you:</p>
      <ul>
        <li>Have read and understood this risk disclosure.</li>
        <li>Understand the experimental nature of the FINVESTA ecosystem.</li>
        <li>Understand and accept the risk of complete and permanent financial loss.</li>
        <li>Understand that individual assets can have specific security restrictions and operational conditions.</li>
        <li>Accept responsibility for independently reviewing contracts, permissions and transactions before interacting.</li>
        <li>Understand that continued development, volunteer participation, maintenance and ecosystem availability are not guaranteed.</li>
        <li>Accept responsibility for your own financial decisions, wallet security, legal compliance and tax obligations.</li>
        <li>Understand that participation is voluntary and undertaken at your own discretion.</li>
      </ul>
      <p><strong>If you do not understand or accept these risks, do not proceed with any transaction or interaction involving the FINVESTA ecosystem.</strong></p>
      <p>Acknowledging this disclosure does not authorize a blockchain transaction, grant wallet permissions or waive rights that cannot legally be waived.</p>
    </>
  );
}
