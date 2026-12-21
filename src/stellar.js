// Stellar testnet plumbing: account creation, friendbot funding, payments.
// Testnet only. Keys are generated per run and never persisted to the repo;
// set AGENT_SECRET in the environment to reuse your own testnet account.

import { Keypair, Horizon, TransactionBuilder, Networks, Operation, Asset, Memo } from "@stellar/stellar-sdk";

export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const server = new Horizon.Server(HORIZON_URL);

export function newKeypair() {
  return Keypair.random();
}

export async function fundWithFriendbot(publicKey) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`friendbot funding failed (${res.status}): ${body.slice(0, 200)}`);
  }
  return res.json();
}

export async function balance(publicKey) {
  const acct = await server.loadAccount(publicKey);
  const native = acct.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

// One payment, one memo, settled on testnet. Returns the tx hash.
// Retries transient network failures with a freshly built transaction
// (fresh sequence number each attempt, so a retry can never double-pay
// a transaction that actually landed — Horizon rejects the stale seq).
export async function pay({ fromKeypair, to, amount, memo }, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const account = await server.loadAccount(fromKeypair.publicKey());
      const tx = new TransactionBuilder(account, {
        fee: "100",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          Operation.payment({
            destination: to,
            asset: Asset.native(),
            amount: Number(amount).toFixed(7),
          }),
        )
        .addMemo(Memo.text(memo))
        .setTimeout(60)
        .build();
      tx.sign(fromKeypair);
      const result = await server.submitTransaction(tx);
      return result.hash;
    } catch (err) {
      lastErr = err;
      const status = err?.response?.status;
      // A definitive Horizon rejection (bad seq, insufficient funds…)
      // is not retryable; network errors and 5xx are.
      if (status && status >= 400 && status < 500) throw err;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw lastErr;
}

// Rebuild ledger entries straight from Horizon: every payment the agent
// made, categorized by its on-chain memo. This is the audit path —
// the books do not depend on our local file.
export async function fetchOnChainEntries(publicKey, parseMemo) {
  const page = await server
    .transactions()
    .forAccount(publicKey)
    .order("asc")
    .limit(200)
    .call();
  const entries = [];
  for (const tx of page.records) {
    if (tx.source_account !== publicKey) continue;
    const parsed = parseMemo(tx.memo);
    if (!parsed) continue;
    const ops = await tx.operations();
    for (const op of ops.records) {
      if (op.type !== "payment" || op.asset_type !== "native") continue;
      entries.push({
        date: tx.created_at,
        category: parsed.category,
        reference: parsed.reference,
        amount: op.amount,
        status: tx.successful ? "settled" : "failed",
        txHash: tx.hash,
        memo: tx.memo,
        vendor: "",
        note: "rebuilt from Horizon",
      });
    }
  }
  return entries;
}
