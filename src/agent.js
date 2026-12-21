// The spending agent, wrapped in bookkeeping controls.
//
// Every purchase goes through the same gate an expense-audit team would
// apply to a human employee: is it categorized, is it inside the category
// budget, and does it leave a paper trail? If the answer to any of those
// is no, the payment is refused BEFORE signing — nothing hits the chain.

import { encodeMemo, checkBudget, DEFAULT_BUDGETS } from "./ledger.js";
import { pay } from "./stellar.js";

export class AgentLedger {
  constructor({ keypair, budgets = DEFAULT_BUDGETS, onEvent = () => {} }) {
    this.keypair = keypair;
    this.budgets = budgets;
    this.entries = [];
    this.onEvent = onEvent;
  }

  get publicKey() {
    return this.keypair.publicKey();
  }

  // Attempt one purchase. Returns the ledger entry either way:
  // settled entries carry a real testnet tx hash; blocked entries carry
  // the reason and cost nothing.
  async buy({ vendor, vendorAccount, category, amount, reference, note = "" }) {
    const gate = checkBudget(this.entries, this.budgets, category, amount);
    const base = {
      date: new Date().toISOString(),
      category,
      vendor,
      reference,
      amount: Number(amount),
      memo: encodeMemo(category, reference),
      note,
    };
    if (!gate.ok) {
      const entry = { ...base, status: "blocked", txHash: null, note: gate.reason };
      this.entries.push(entry);
      this.onEvent("blocked", entry);
      return entry;
    }
    const txHash = await pay({
      fromKeypair: this.keypair,
      to: vendorAccount,
      amount,
      memo: base.memo,
    });
    const entry = { ...base, status: "settled", txHash };
    this.entries.push(entry);
    this.onEvent("settled", entry);
    return entry;
  }
}
