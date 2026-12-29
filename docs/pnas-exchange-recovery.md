# pNAS exchange recovery and release review

The deployed `/exchange/app.js?v=69b7a1ba434e` matched the file on `main` at `d1ceadf392ca703d303742712ff2efed2d140e0d`. This change covers the static exchange client, its matching HTML, tests and evidence. No contract, token permission, cap, buyback, oracle or upkeep change is required. No production deployment was performed.

## What failed

* **Execution quality.** The previous V3-only search could reach the correct final pool through a WPLS/PCOCK 0.01% pool holding just 57.618581 PCOCK at block 28,425,569. Both candidate transactions simulated successfully. The V3-only trade lost 98.50% against its fee-adjusted spot reference. The client now excludes it because a non-PCOCK input must include a PulseX leg. This rule also excludes the same path at smaller sizes.
* **Quotation.** The green RPC chip measured connectivity to the selected reader. `discoverBestPool` made a separate attempt to acquire a two-operator snapshot and complete discovery. An exception cleared the plan and the UI could report NO ROUTE even with liquidity available. Replaying 28,425,615 confirmed a viable path. No browser trace survives to identify the precise triggering exception.
* **Wallet.** The reported signer error came from the separate fresh head check in `getSigner`. Fewer than two preset operators passed that check. That error alone establishes neither a hash dispute nor provider overload.
* **Balance shortcuts.** MAX and percentage buttons read from the selected provider, so one network failure could leave the input empty. Repeat taps could produce repeated errors. They now share a fresh verified balance read, retry transient failures and discard obsolete results.
* **Provider evidence.** PublicNode returned JSON-RPC error -32602 requiring a personal token on some older archive calls during later replays. This establishes a historical state availability limit. It does not establish throttling during the reported purchases.

## Historical results

For 11,000,000 native PLS, the table shows pNAS credited by read-only wallet simulations. Amounts here follow the UI’s six-decimal truncation. [Full precision, hashes, pools and provider provenance](pnas-replay.json) are included.

| PulseChain block | Previous V3-only path, now blocked | Eligible PulseX V2 → Finvesta | Mixed impact vs spot / time average |
| --- | ---: | ---: | ---: |
| 28,425,569 | 62,264.742078 | 4,111,297.583225 | −0.78% / −2.26% |
| 28,425,615 | 62,264.742078 | 4,127,338.644094 | −0.79% / −0.72% |
| 28,425,634 | 62,238.309299 | 4,133,049.983999 | −0.79% / −0.65% |
| 28,425,689 | 61,975.095197 | 4,118,177.534025 | −0.79% / −1.41% |

The full browser planner at 28,425,569 also found a higher net three-hop path via pDAI and PCOCK, quoting **4,116,193.201071**. The two-hop comparison remained available. Anvil forks at 28,425,569 and 28,425,615 used the official PulseChain upstream. They provide a separate EVM check of those trades while sharing the upstream state source. The replay records which providers supplied headers and state for each block.

## Route and wallet policy

* **Purchase disclosure.** Entering a pNAS buy focuses the resale warning before wallet connection, allowance selection or swap review. The exchange also checks for a pNAS purchase in the Claim & compound balancing step. **Exit Page** asks the browser to close the current tab. If the browser refuses, the warning stays open with instructions and a link back to Finvesta. Escape dismisses the warning and stops the pending action. The notice explains that dismissal confirms understanding of the risks and that continuing to use the site means accepting responsibility for your own actions. Wallet authorization remains separate.
* **Full warning.** The popup and inline notice link to `/pnas-warning` in a separate tab. Reading the page does not grant consent or change the pending swap. Keep its text in sync with the purchase disclosure.
* **Repeat visits.** “Do not show this again” is optional. Only Continue saves the preference in this browser. The stored value contains the acknowledged limit in base units. Bump the version of `PNAS_DISCLOSURE_KEY` whenever the disclosure changes. A different live limit or version requires a fresh acknowledgement. Use **Review pNAS risks** on the swap form to read the disclosure again or change the preference.
* Only the PCOCK contract at `0xc10a4ed9b4042222d69ff0b374eddd47ed90fc1f` gets a direct pNAS route. Other inputs require PulseX V1 or V2 upstream and two or three total hops. All candidates, including alternatives, end in Finvesta V3 1% at `0xd454f13cba3f07eb8c546a33ee02d34967849468`. LibertySwap and alternate final pools are excluded. Imported symbols cannot change address-based rules. Existing transfer-tax and special-token restrictions still apply.
* The UI locks the venue controls on pNAS buys and restores the prior preferences on leaving the pair. The live transfer and sale restriction stays visible and is rechecked before execution. Personal wallets cannot sell or transfer more than **1 pNAS in a single transaction**. This is an indefinite security measure with no scheduled end date. pNAS upkeep remains fully operational. Authorized contracts can still sell protocol holdings to fund rewards. The exchange displays the verified contract amount. If the contract changes, update the published figure in `app/components/PnasWalletLimit.jsx`, the `/pnas-warning` page and its metadata.
* **Price impact is advisory.** The final policy supersedes the earlier hard cap. Direct PCOCK → pNAS buys show a warning at 12% or greater adverse impact against the fee-adjusted pool price. The quote and review remain actionable. The client compares raw amounts before rounding. Regression tests cover exactly 12% and one raw unit on either side. The Route Helper displays impact without this warning. No pNAS path is rejected solely for its impact.
* A high-impact order can therefore execute at a poor rate. Slippage protects against deterioration from the reviewed quote. It does not recover the cost of moving the pool price. The separate route comparison below still applies.
* **The 5% comparison is advisory.** Candidates are ranked by expected receipts after estimated gas. The best eligible route stays first. If a fallback route, a lower simulated receipt or a higher gas estimate puts the net receipt more than 5% below the best eligible net quote, the quote and review show a warning. The buyer can choose **Swap anyway** or cancel to edit the amount. Exactly 5% below does not trigger the warning. A shortfall first detected at the final check appears in the review and a notification before the wallet request.
* The planning budget uses route and hop costs, twice the block base fee and time-weighted WPLS/PCOCK and PCOCK/pNAS rates. Gas conversion uses a 300-second Finvesta observation and PulseX cumulative prices over the last 30 blocks, with a 180–900 second window. The comparison uses the higher of planned and wallet gas units. Actual gas charges can differ. The estimated net receipt must remain positive. The buyer’s slippage tolerance sets the minimum for each measured hop and the final receipt.
* Preview and final confirmation rebuild the plan and check the route, account, network, spend, funding, allowance, deadline, restriction, minima and wallet simulation. The final protected calldata must match review. If market movement requires stronger terms, a new review is required. Only read operations retry automatically.

## Availability policy

The later request to permit one healthy RPC supersedes the original two-provider requirement for the main swap flow. Both presets are preferred. The client checks chain 369, a fresh numbered canonical header and hash-pinned state. A provider without hash selectors must pass canonical hash checks around a height-based call. Swap pricing rejects heads older than 75 seconds.

| Condition | Client behavior |
| --- | --- |
| Timeout, rate limit, stale or unavailable peer | Allow one fresh preset, including rpc.pulsechain.com. Bind reads within that snapshot to the same surviving operator. Show verification status. |
| Different hashes or results, wrong chain, malformed response | Reject the affected check. The single-provider exception cannot resolve a conflict. An entirely new comparison can recover when results agree. |
| Unavailable required data | Discard the plan. Retry a fresh display quote after 600 ms and 1,200 ms. Balance and signer acquisition have their own 400 ms and 800 ms delays. Offer manual recovery after the retry budget. |
| Failed optional candidate | Drop that candidate and retain independently verified eligible paths. A contract revert cannot become a transport success. |
| No viable liquidity, no positive receipt after estimated gas or no route that passes simulation | Show the reason and, where appropriate, an edit-amount or change-token action. No wallet execution. |
| Changed token, amount, settlement, RPC or wallet | Invalidate obsolete work. Cancel pending retry delays, ignore late replies and prevent earlier reviews from sending. In-flight network requests may still finish. |

**Tradeoff.** A single provider cannot give independent confirmation of its own data. The same trust reduction applies to swap approval and receipt checks that use the fallback. Unrelated administrative, position and upkeep operations retain their existing quorum. Wallet connectivity, usable price history and sufficient funds are still required.

## Verification

The 176 Node tests passed, including RPC failures, conflicting results, stale work, duplicate requests, optional candidates, route constraints, economic boundaries and unrelated swap regressions. Offline browser checks passed on desktop 1440×960 and touch 390×844. They cover a simulated receipt of 920 pNAS against a 1,000 pNAS quote, cancellation, clearing the warning after an edit, a final output below the reviewed minimum and a gas increase during preview or final confirmation. Synthetic route tests include native PLS, wrapped WPLS, eUSDC, eDAI, imported tokens and PCOCK across sizes.

The Chromium flow used the shipped app, historical reads through rpc.pulsechain.com, a synthetic wallet, temporary eth_call state overrides, and local mock receipts. PublicNode was held offline. The browser clock was fixed to each historical block. The harness decodes the protected wallet request and checks it against the simulations. The pDAI and PCOCK cases used pre-existing exact allowances modeled in the simulation. No real approval, signature, submitted transaction or on-chain receipt was involved.

| Test | Observed result |
| --- | --- |
| 11M PLS at 28,425,569, first signer head and first final simulation return HTTP 503 | Automatic recovery and one synthetic swap request through receipt verification |
| 22,000 pDAI at 28,425,719, transient quote failure | 2,411,741.122304 pNAS without retyping |
| MAX of 22,285.12063627226224682 pDAI at 28,425,719, transient balance failure | 2,442,825.567754 pNAS, matching the screenshot. With exactly that allowance already present, one synthetic swap request through receipt verification |
| 500 PCOCK at 28,425,719 | Direct quote of 551,449.394863 pNAS |
| 50,000 PCOCK at 28,425,719 | −7.66% impact, no warning |
| 500,000 PCOCK at 28,425,719 | −45.33% impact, 301,739,837.571004 pNAS quoted. The warning stayed visible at mobile width and in review. The protected transaction reached one synthetic wallet request and a local receipt |

### Reproduce

Use Node 24 and pnpm 10.11.1. The optional browser checks require a resolvable Playwright installation and Chromium. Set `CHROMIUM_PATH` if using a system browser. The network tests require historical RPC access and support for eth_call overrides. For proxy-based environments set `NODE_USE_ENV_PROXY=1`.

```sh
pnpm install --frozen-lockfile
node --test scripts/test-*.mjs
node scripts/check-local-runtime-assets.mjs
node scripts/check-pnas-ui.cjs
node scripts/check-pnas-swap.cjs
node scripts/replay-pnas.mjs 28425569 --archive
node scripts/replay-pnas.mjs 28425615 --archive
node scripts/replay-pnas.mjs 28425634 --archive
```

Omit `--archive` to require both providers for state. With that option the replay compares both headers and uses official RPC state. For local fork verification start Anvil as described in `scripts/replay-pnas.mjs` at the matching block and add `--fork` to the replay command.

### Release after review

1. Review the one-provider tradeoff and the advisory impact policy. Run the checks above. After any exchange JavaScript edit, run `node scripts/sync-exchange-integrity.mjs` and review the updated script URL and integrity attribute.
2. Run `pnpm build`. Compare `public/exchange/app.js` and `public/exchange/index.html` byte for byte to the matching files under `out/exchange/`. The production build and both comparisons passed here.
3. Publish the reviewed static export through the existing site deployment process, keeping the existing functions. Release HTML and JavaScript together. Refresh cached exchange HTML and verify that the script loads with matching integrity.
4. Smoke-test PLS, pDAI, PCOCK and an unrelated pair without signing. Check the restriction notice, direct-buy warning, allowed routes and retry behavior. Roll back the complete previous release together if needed.
