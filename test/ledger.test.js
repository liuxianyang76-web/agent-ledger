import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encodeMemo,
  parseMemo,
  checkBudget,
  spendByCategory,
  toCSV,
  DEFAULT_BUDGETS,
} from "../src/ledger.js";

test("memo round-trips category and reference", () => {
  assert.equal(encodeMemo("api", "inv-1042"), "cat:api|inv-1042");
  assert.deepEqual(parseMemo("cat:api|inv-1042"), { category: "api", reference: "inv-1042" });
});

test("memo rejects unknown categories and over-length references", () => {
  assert.throws(() => encodeMemo("luxury", "x"), /unknown category/);
  assert.throws(() => encodeMemo("compute", "a-very-long-reference-id-12345"), /28-byte/);
});

test("parseMemo ignores foreign memos", () => {
  assert.equal(parseMemo("hello world"), null);
  assert.equal(parseMemo("cat:luxury|yacht"), null);
  assert.equal(parseMemo(undefined), null);
});

const entries = [
  { category: "compute", amount: 42, status: "settled" },
  { category: "compute", amount: 21.5, status: "settled" },
  { category: "compute", amount: 25, status: "blocked" },
  { category: "api", amount: 12.5, status: "settled" },
];

test("spendByCategory counts settled only", () => {
  const totals = spendByCategory(entries);
  assert.equal(totals.compute, 63.5);
  assert.equal(totals.api, 12.5);
  assert.equal(totals.storage, 0);
});

test("budget gate blocks the purchase that busts the cap", () => {
  const gate = checkBudget(entries, DEFAULT_BUDGETS, "compute", 25);
  assert.equal(gate.ok, false);
  assert.match(gate.reason, /budget exceeded/);
});

test("budget gate allows a downsized purchase that fits", () => {
  const gate = checkBudget(entries, DEFAULT_BUDGETS, "compute", 12);
  assert.equal(gate.ok, true);
  assert.equal(gate.remainingAfter, 4.5);
});

test("budget gate refuses unbudgeted categories and bad amounts", () => {
  assert.equal(checkBudget([], {}, "api", 1).ok, false);
  assert.equal(checkBudget([], DEFAULT_BUDGETS, "api", -5).ok, false);
  assert.equal(checkBudget([], DEFAULT_BUDGETS, "api", "abc").ok, false);
  assert.equal(checkBudget([], DEFAULT_BUDGETS, "luxury", 1).ok, false);
});

test("spending exactly to the cap is allowed, one stroop over is not", () => {
  assert.equal(checkBudget(entries, DEFAULT_BUDGETS, "compute", 16.5).ok, true);
  assert.equal(checkBudget(entries, DEFAULT_BUDGETS, "compute", 16.5000001).ok, false);
});

test("CSV statement has header, rows, horizon links and footed totals", () => {
  const csv = toCSV([
    {
      date: "2026-12-21T03:00:00.000Z",
      category: "api",
      vendor: "InferenceCloud (LLM API)",
      reference: "inv-1042",
      amount: 12.5,
      status: "settled",
      txHash: "abc123",
      memo: "cat:api|inv-1042",
      note: "LLM inference",
    },
    {
      date: "2026-12-21T04:00:00.000Z",
      category: "compute",
      vendor: "GPU Burst (compute)",
      reference: "job-917",
      amount: 25,
      status: "blocked",
      txHash: null,
      memo: "cat:compute|job-917",
      note: "budget exceeded",
    },
  ]);
  const lines = csv.trim().split("\n");
  assert.match(lines[0], /^date_utc,category,vendor,reference,amount_xlm,status,tx_hash,horizon_url,memo,note$/);
  assert.match(lines[1], /12\.5000000,settled,abc123,https:\/\/horizon-testnet\.stellar\.org\/transactions\/abc123/);
  assert.match(lines[2], /25\.0000000,blocked,,/);
  assert.ok(lines.some((l) => l.startsWith("TOTAL,,,,12.5000000")));
  assert.ok(lines.some((l) => l.startsWith("GRAND TOTAL,,,,12.5000000")));
});
