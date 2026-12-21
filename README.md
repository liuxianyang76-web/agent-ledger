# Agent Ledger — who keeps the books for an agent that spends?

AI agents can pay for things now: API calls, data feeds, GPU time. Stellar is
pushing agent payments hard in 2026, and the payment rails work. What does not
exist yet is the bookkeeping. When an agent spends money at 3 a.m., who
categorized it, who checked it against a budget, and who can show an auditor
the paper trail?

**Agent Ledger** is that control layer, built on Stellar:

- **Categorized on-chain memos.** Every payment carries `cat:<category>|<reference>`
  (e.g. `cat:compute|job-881`) in its Stellar memo, so the category is part of
  the permanent record — not a note in someone's database.
- **Budgets enforced before signing.** Each category (api, data, compute,
  storage, tools) has a cap. A purchase that would bust the cap is refused
  *before* the transaction is signed: it never reaches the chain and never
  costs a fee. Unbudgeted categories are refused outright.
- **An accountant-ready CSV statement.** Date, category, vendor, reference,
  amount, status, transaction hash, a Horizon link on every settled line, and
  footed category totals. Blocked attempts are kept in the statement too — an
  auditor wants to see what was refused, and why.
- **Books that rebuild themselves.** Fetch the agent account from Horizon,
  parse the memos, and the ledger reconstructs from chain data alone. The
  demo verifies this on every run and reports the hash match.

Built by an accountant who audited expenses for 400+ retail stores. Agents get
the same controls humans do: categorize it, budget it, prove it.

![Dashboard](docs/dashboard.png)

![How it works](docs/architecture.png)

## Run it (one command)

Requires Node.js ≥ 18. Testnet only — no real funds, no API keys.

```bash
npm install
npm run demo     # creates + funds testnet accounts, runs the agent's workday
npm start        # dashboard at http://localhost:8787
npm test         # unit tests for the ledger core
```

`npm run demo` creates a fresh agent account and five vendor accounts, funds
them via friendbot, then lets the agent buy its way through a simulated
workday: LLM inference, embeddings, a market-data feed, GPU jobs, vector
storage, OCR. One purchase deliberately busts the compute budget and is
refused before signing; the agent downsizes and carries on. It writes
`ledger.json`, `statement.csv`, and `docs/demo-run.json`, and finishes with
the Horizon audit rebuild.

To reuse your own testnet account instead of a fresh one:
`AGENT_SECRET=S... npm run demo` (testnet keys only — never put a mainnet
secret in an environment variable for a demo).

## Proof it really ran (Stellar testnet, 2026-12-21)

Agent account:
[`GCR6OEBRZLX7X2WNRRHY6EJOBJRI6MZQGU3YB34Y6KXADBW6HHHSTM4S`](https://stellar.expert/explorer/testnet/account/GCR6OEBRZLX7X2WNRRHY6EJOBJRI6MZQGU3YB34Y6KXADBW6HHHSTM4S)

| Category | Amount (XLM) | Memo | Transaction |
|---|---|---|---|
| api | 12.50 | `cat:api\|inv-1042` | [c963cfa0…](https://horizon-testnet.stellar.org/transactions/c963cfa0aa04f0be9cf7259379ec857217e87294f1af9e913f7bb6af5fc80958) |
| data | 18.00 | `cat:data\|sub-221` | [51194c0b…](https://horizon-testnet.stellar.org/transactions/51194c0b7b7a7415edb2f0c70b99518a135464317cdc029716e6d37f74f9a1b6) |
| api | 8.25 | `cat:api\|inv-1043` | [c173fd14…](https://horizon-testnet.stellar.org/transactions/c173fd144ffbff2b88a1ecea797154873d2f0488a1bcdaeaecf9182ef9c03e9e) |
| compute | 42.00 | `cat:compute\|job-881` | [18566e04…](https://horizon-testnet.stellar.org/transactions/18566e04264807d2e5704150443ee8218a3a818edf9a9664ee6243d0c7129c69) |
| storage | 6.75 | `cat:storage\|stor-09` | [c2d84370…](https://horizon-testnet.stellar.org/transactions/c2d843709df91a1d98856189cf812dd32b9719774814952b25c02d58720948b6) |
| data | 9.50 | `cat:data\|credits-7` | [64d058ba…](https://horizon-testnet.stellar.org/transactions/64d058ba0398a6684029134d52583b4dfa573788290ebd65b3720be1ff13cddb) |
| tools | 4.20 | `cat:tools\|ocr-331` | [bf6c1380…](https://horizon-testnet.stellar.org/transactions/bf6c138065fc04e5e01977c787250a4d58ca9a7470946d89a7aba5be02ea6487) |
| compute | 21.50 | `cat:compute\|job-902` | [4bb1b3aa…](https://horizon-testnet.stellar.org/transactions/4bb1b3aa95442f9c77fcbc36e5bdadc8ab861b3faa0e2eff4c8065bc09818bcd) |
| api | 15.75 | `cat:api\|inv-1051` | [6b5cc1b9…](https://horizon-testnet.stellar.org/transactions/6b5cc1b97d5d5aaa4d135bad2cc513f4a351d626c1abf2e2952158baccc29ba3) |
| compute | 25.00 | `cat:compute\|job-917` | **BLOCKED** — 63.50 + 25.00 > 80 cap, refused pre-signing |
| compute | 12.00 | `cat:compute\|job-918` | [bdffd384…](https://horizon-testnet.stellar.org/transactions/bdffd3842e5520768b09aae3d02ca8ba6baa2e82f8060a4679098033329c4c53) |

Totals: api 36.50/60 · data 27.50/40 · compute 75.50/80 · storage 6.75/20 ·
tools 4.20/25 · **150.45 XLM settled**. Audit rebuild from Horizon:
**10/10 hashes matched**. Full record: [`docs/demo-run.json`](docs/demo-run.json).
Demo video: [`docs/demo.mp4`](docs/demo.mp4) (44s).

## How it works

```
AI agent ──buy(vendor, category, amount, ref)──▶ budget gate ──▶ Stellar payment
                                                      │              memo cat:<cat>|<ref>
                                                      ├─ over cap → refused, logged, no fee
                                                      └─ ok → sign, submit, record tx hash
books: dashboard (budget bars, entries, Horizon links) + CSV statement
audit: rebuild entries from Horizon memos, compare hashes
```

- `src/ledger.js` — pure core: memo codec, budget gate, category totals, CSV
  export. Fully unit-tested (`test/ledger.test.js`, 9 tests).
- `src/agent.js` — the `AgentLedger` wrapper every purchase must pass through.
- `src/stellar.js` — testnet plumbing via `@stellar/stellar-sdk`: friendbot
  funding, payments with retry on transient network failure (fresh sequence
  per attempt, so a retry cannot double-pay), Horizon audit rebuild.
- `src/demo.js` — the one-command workday simulation.
- `src/server.js` — zero-dependency dashboard + CSV download + JSON API.

## Design choices, honestly

- **Memo as the category carrier.** Stellar text memos cap at 28 bytes;
  `cat:compute|job-881` fits with room to spare and makes the chain itself
  the ledger. The trade-off: categories are a fixed enum, enforced in code.
- **Pre-signing enforcement.** A blocked payment costs nothing and leaves no
  chain clutter — but it also means the gate is only as trustworthy as the
  process holding the key. A production version would move caps into a
  Soroban policy contract or a multisig signer; the memo/CSV/audit layers
  would stay exactly as they are.
- **Native XLM only, for now.** Paying vendors in USDC via trustlines is a
  small extension of `src/stellar.js`; the bookkeeping does not change.
- **Testnet, deliberately.** Friendbot funds everything; no real money moves.

## Roadmap

1. Soroban policy contract: category caps enforced on-chain, so even a
   compromised agent key cannot overspend.
2. USDC (and other asset) payments with per-asset statements.
3. x402-style HTTP 402 vendor endpoints: the agent pays per API call, the
   ledger categorizes automatically.
4. Monthly close: period locking, opening/closing balances, export to
   common accounting formats.

## License

MIT
