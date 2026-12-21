// Core ledger logic: categories, memo codec, budget enforcement, CSV export.
// Pure functions, no network — fully unit-tested in test/ledger.test.js.
//
// Memo convention (Stellar text memos are capped at 28 bytes):
//   "cat:<category>|<reference>"     e.g. "cat:api|inv-1042"
// The category rides on-chain in the memo, so the ledger can be rebuilt
// from Horizon alone — no off-chain database to trust.

export const CATEGORIES = ["api", "data", "compute", "storage", "tools"];

// Default monthly budgets in XLM. Deliberately small: this is testnet,
// and a budget you can actually hit is a budget you can demo.
export const DEFAULT_BUDGETS = {
  api: 60,
  data: 40,
  compute: 80,
  storage: 20,
  tools: 25,
};

export function encodeMemo(category, reference) {
  if (!CATEGORIES.includes(category)) {
    throw new Error(`unknown category: ${category} (known: ${CATEGORIES.join(", ")})`);
  }
  const memo = `cat:${category}|${reference}`;
  if (Buffer.byteLength(memo, "utf8") > 28) {
    throw new Error(`memo exceeds Stellar's 28-byte limit: "${memo}"`);
  }
  return memo;
}

export function parseMemo(memo) {
  if (typeof memo !== "string") return null;
  const m = memo.match(/^cat:([a-z]+)\|(.+)$/);
  if (!m || !CATEGORIES.includes(m[1])) return null;
  return { category: m[1], reference: m[2] };
}

// Sum settled spend per category from ledger entries.
export function spendByCategory(entries) {
  const totals = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const e of entries) {
    if (e.status === "settled" && totals[e.category] !== undefined) {
      totals[e.category] = round7(totals[e.category] + Number(e.amount));
    }
  }
  return totals;
}

// The gate every payment must pass BEFORE it is signed and submitted.
// Returns { ok: true } or { ok: false, reason } — a blocked payment
// never reaches the network, so it never costs a fee either.
export function checkBudget(entries, budgets, category, amount) {
  if (!CATEGORIES.includes(category)) {
    return { ok: false, reason: `unknown category "${category}"` };
  }
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false, reason: `invalid amount "${amount}"` };
  }
  const cap = budgets[category];
  if (cap === undefined) {
    return { ok: false, reason: `no budget configured for "${category}" — refusing to spend unbudgeted` };
  }
  const spent = spendByCategory(entries)[category];
  if (round7(spent + amt) > cap) {
    return {
      ok: false,
      reason: `budget exceeded for "${category}": spent ${spent} + ${amt} > cap ${cap} XLM`,
      spent,
      cap,
    };
  }
  return { ok: true, spent, cap, remainingAfter: round7(cap - spent - amt) };
}

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Accountant-ready statement: one row per payment attempt, settled and
// blocked alike (an auditor wants to see what was refused, and why).
export function toCSV(entries) {
  const header = [
    "date_utc",
    "category",
    "vendor",
    "reference",
    "amount_xlm",
    "status",
    "tx_hash",
    "horizon_url",
    "memo",
    "note",
  ];
  const rows = entries.map((e) =>
    [
      e.date,
      e.category,
      e.vendor,
      e.reference,
      Number(e.amount).toFixed(7),
      e.status,
      e.txHash || "",
      e.txHash ? `https://horizon-testnet.stellar.org/transactions/${e.txHash}` : "",
      e.memo || "",
      e.note || "",
    ]
      .map(csvCell)
      .join(","),
  );
  // Totals block, the way a bookkeeper would foot the page.
  const totals = spendByCategory(entries);
  const totalRows = CATEGORIES.map((c) => `TOTAL,,,,${totals[c].toFixed(7)},settled,,,,"category: ${c}"`);
  const grand = round7(Object.values(totals).reduce((a, b) => a + b, 0));
  totalRows.push(`GRAND TOTAL,,,,${grand.toFixed(7)},settled,,,,"all categories"`);
  return [header.join(","), ...rows, ...totalRows].join("\n") + "\n";
}

export function round7(n) {
  return Math.round(n * 1e7) / 1e7;
}
