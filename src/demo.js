// One-command demo: `npm run demo`
//
// Creates a fresh agent account and five vendor accounts on Stellar
// testnet, funds them with friendbot, then lets the agent work a
// simulated day of buying API calls, data, compute, storage and tools.
// One purchase deliberately busts the compute budget and is refused
// before signing; the agent downsizes and carries on.
//
// Outputs: ledger.json (machine-readable), statement.csv (for the
// accountant), docs/demo-run.json (committed evidence with tx hashes).

import { writeFileSync, mkdirSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { AgentLedger } from "./agent.js";
import { newKeypair, fundWithFriendbot, balance, fetchOnChainEntries } from "./stellar.js";
import { toCSV, spendByCategory, parseMemo, DEFAULT_BUDGETS } from "./ledger.js";

const VENDORS = {
  "InferenceCloud (LLM API)": "api",
  "DataFeed Co (market data)": "data",
  "GPU Burst (compute)": "compute",
  "VectorVault (storage)": "storage",
  "DocTools (OCR/parsing)": "tools",
};

// A day in the life of a research agent. Amounts in testnet XLM.
const PLAN = [
  { vendor: "InferenceCloud (LLM API)", category: "api", amount: 12.5, reference: "inv-1042", note: "LLM inference, morning research batch" },
  { vendor: "DataFeed Co (market data)", category: "data", amount: 18.0, reference: "sub-221", note: "market data feed, daily pass" },
  { vendor: "InferenceCloud (LLM API)", category: "api", amount: 8.25, reference: "inv-1043", note: "embeddings for document index" },
  { vendor: "GPU Burst (compute)", category: "compute", amount: 42.0, reference: "job-881", note: "fine-tune evaluation run" },
  { vendor: "VectorVault (storage)", category: "storage", amount: 6.75, reference: "stor-09", note: "vector DB, monthly" },
  { vendor: "DataFeed Co (market data)", category: "data", amount: 9.5, reference: "credits-7", note: "web search credits" },
  { vendor: "DocTools (OCR/parsing)", category: "tools", amount: 4.2, reference: "ocr-331", note: "PDF parsing, 400 pages" },
  { vendor: "GPU Burst (compute)", category: "compute", amount: 21.5, reference: "job-902", note: "sandbox batch runs" },
  { vendor: "InferenceCloud (LLM API)", category: "api", amount: 15.75, reference: "inv-1051", note: "LLM inference, afternoon batch" },
  // The interesting one: 63.50 already spent of the 80 XLM compute cap.
  { vendor: "GPU Burst (compute)", category: "compute", amount: 25.0, reference: "job-917", note: "second fine-tune — should be refused" },
  // Agent adapts: a smaller job that fits the remaining budget.
  { vendor: "GPU Burst (compute)", category: "compute", amount: 12.0, reference: "job-918", note: "downsized eval run that fits the cap" },
];

async function main() {
  console.log("Agent Ledger — Stellar testnet demo\n");

  const agentKeypair = process.env.AGENT_SECRET
    ? Keypair.fromSecret(process.env.AGENT_SECRET)
    : newKeypair();
  console.log(`Agent account:  ${agentKeypair.publicKey()}`);
  await fundWithFriendbot(agentKeypair.publicKey()).catch((e) => {
    if (!process.env.AGENT_SECRET) throw e;
    console.log("(agent account already funded, continuing)");
  });

  const vendorAccounts = {};
  for (const name of Object.keys(VENDORS)) {
    const kp = newKeypair();
    vendorAccounts[name] = kp.publicKey();
    await fundWithFriendbot(kp.publicKey());
    console.log(`Vendor account: ${name} -> ${kp.publicKey()}`);
  }

  const ledger = new AgentLedger({
    keypair: agentKeypair,
    onEvent: (kind, e) => {
      if (kind === "settled") {
        console.log(`  SETTLED  ${e.category.padEnd(7)} ${String(e.amount).padStart(7)} XLM  ${e.vendor}  tx ${e.txHash.slice(0, 12)}…`);
      } else {
        console.log(`  BLOCKED  ${e.category.padEnd(7)} ${String(e.amount).padStart(7)} XLM  ${e.vendor}  — ${e.note}`);
      }
    },
  });

  console.log("\nAgent starts its workday:");
  for (const step of PLAN) {
    await ledger.buy({ ...step, vendorAccount: vendorAccounts[step.vendor] });
  }

  const totals = spendByCategory(ledger.entries);
  console.log("\nCategory totals vs budget:");
  for (const [cat, cap] of Object.entries(DEFAULT_BUDGETS)) {
    console.log(`  ${cat.padEnd(7)} ${totals[cat].toFixed(2).padStart(7)} / ${cap} XLM`);
  }
  console.log(`Agent balance after: ${await balance(agentKeypair.publicKey())} XLM`);

  // Audit path: rebuild the books from Horizon alone and compare.
  console.log("\nRebuilding ledger from Horizon (audit check)…");
  const onChain = await fetchOnChainEntries(agentKeypair.publicKey(), parseMemo);
  const settledLocal = ledger.entries.filter((e) => e.status === "settled");
  console.log(`  local settled entries: ${settledLocal.length}, on-chain entries found: ${onChain.length}`);
  const localHashes = new Set(settledLocal.map((e) => e.txHash));
  const matched = onChain.filter((e) => localHashes.has(e.txHash)).length;
  console.log(`  hash match: ${matched}/${settledLocal.length}`);

  const record = {
    network: "stellar-testnet",
    agentAccount: agentKeypair.publicKey(),
    vendorAccounts,
    budgets: DEFAULT_BUDGETS,
    entries: ledger.entries,
    audit: { onChainEntries: onChain.length, hashMatch: `${matched}/${settledLocal.length}` },
    generatedAt: new Date().toISOString(),
  };
  writeFileSync("ledger.json", JSON.stringify(record, null, 2));
  writeFileSync("statement.csv", toCSV(ledger.entries));
  mkdirSync("docs", { recursive: true });
  writeFileSync("docs/demo-run.json", JSON.stringify(record, null, 2));
  console.log("\nWrote ledger.json, statement.csv, docs/demo-run.json");
  console.log("Run `npm start` for the dashboard, or open statement.csv in any spreadsheet.");
}

main().catch((err) => {
  console.error("Demo failed:", err.message);
  process.exit(1);
});
