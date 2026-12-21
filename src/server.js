// Dashboard: `npm start` -> http://localhost:8787
// Reads ledger.json (written by `npm run demo`) and renders the books:
// budget bars per category, every entry with its Horizon link, and a
// one-click CSV statement download. Zero dependencies beyond the SDK.

import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { toCSV, spendByCategory, CATEGORIES } from "./ledger.js";

const PORT = process.env.PORT || 8787;

function loadLedger() {
  for (const path of ["ledger.json", "docs/demo-run.json"]) {
    if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8"));
  }
  return null;
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function render(data) {
  if (!data) {
    return `<main><h1>Agent Ledger</h1><p>No ledger yet. Run <code>npm run demo</code> first.</p></main>`;
  }
  const totals = spendByCategory(data.entries);
  const bars = CATEGORIES.map((cat) => {
    const cap = data.budgets[cat];
    const spent = totals[cat];
    const pct = Math.min(100, (spent / cap) * 100);
    const hot = pct >= 90 ? " hot" : "";
    return `<div class="bar-row">
      <span class="bar-label">${cat}</span>
      <div class="bar-track"><div class="bar-fill${hot}" style="width:${pct.toFixed(1)}%"></div></div>
      <span class="bar-num">${spent.toFixed(2)} / ${cap} XLM</span>
    </div>`;
  }).join("");

  const rows = data.entries
    .map((e) => {
      const hash = e.txHash
        ? `<a href="https://stellar.expert/explorer/testnet/tx/${e.txHash}" target="_blank" rel="noopener">${e.txHash.slice(0, 10)}…</a>`
        : "—";
      return `<tr class="${e.status}">
        <td>${esc(e.date.slice(0, 19).replace("T", " "))}</td>
        <td><span class="chip">${esc(e.category)}</span></td>
        <td>${esc(e.vendor)}</td>
        <td>${esc(e.reference)}</td>
        <td class="num">${Number(e.amount).toFixed(2)}</td>
        <td><span class="status ${e.status}">${e.status}</span></td>
        <td>${hash}</td>
        <td class="note">${esc(e.note)}</td>
      </tr>`;
    })
    .join("");

  const settled = data.entries.filter((e) => e.status === "settled").length;
  const blocked = data.entries.filter((e) => e.status === "blocked").length;
  const grand = Object.values(totals).reduce((a, b) => a + b, 0);

  return `<main>
    <header>
      <h1>Agent Ledger</h1>
      <p class="sub">Who keeps the books for an agent that spends? This does — on Stellar testnet.</p>
      <p class="meta">Agent account
        <a href="https://stellar.expert/explorer/testnet/account/${data.agentAccount}" target="_blank" rel="noopener">${data.agentAccount.slice(0, 8)}…${data.agentAccount.slice(-6)}</a>
        · ${settled} settled · ${blocked} blocked · ${grand.toFixed(2)} XLM total
        · audit rebuild from Horizon: ${esc(data.audit?.hashMatch ?? "n/a")} hashes matched
      </p>
      <a class="btn" href="/statement.csv">Download CSV statement</a>
    </header>
    <section><h2>Category budgets</h2>${bars}</section>
    <section><h2>Entries</h2>
      <table>
        <thead><tr><th>Date (UTC)</th><th>Category</th><th>Vendor</th><th>Ref</th><th class="num">XLM</th><th>Status</th><th>Tx</th><th>Note</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
    <footer>Blocked payments are refused before signing — they never reach the chain and never cost a fee.
    Every settled line can be verified on Horizon from its memo alone.</footer>
  </main>`;
}

const CSS = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background:#0b0f17; color:#e6ebf2; }
  main { max-width: 1080px; margin: 0 auto; padding: 40px 24px 64px; }
  h1 { font-size: 34px; margin: 0 0 6px; letter-spacing: -0.5px; }
  h2 { font-size: 16px; text-transform: uppercase; letter-spacing: 1.5px; color:#8fa3bf; margin: 36px 0 14px; }
  .sub { color:#aebdd2; margin: 0 0 10px; font-size: 16px; }
  .meta { color:#7d8ea8; font-size: 13px; margin: 0 0 16px; }
  a { color:#5cc8ff; text-decoration: none; } a:hover { text-decoration: underline; }
  .btn { display:inline-block; background:#1668dc; color:#fff; padding:9px 16px; border-radius:8px; font-weight:600; font-size:14px; }
  .btn:hover { background:#1b78f0; text-decoration:none; }
  .bar-row { display:flex; align-items:center; gap:14px; margin: 8px 0; }
  .bar-label { width:72px; text-transform:capitalize; color:#c7d3e6; font-size:14px; }
  .bar-track { flex:1; height:14px; background:#1a2334; border-radius:7px; overflow:hidden; }
  .bar-fill { height:100%; background:linear-gradient(90deg,#1668dc,#5cc8ff); border-radius:7px; }
  .bar-fill.hot { background:linear-gradient(90deg,#d97706,#f59e0b); }
  .bar-num { width:150px; text-align:right; font-variant-numeric: tabular-nums; color:#aebdd2; font-size:13px; }
  table { width:100%; border-collapse: collapse; font-size: 13.5px; }
  th { text-align:left; color:#8fa3bf; font-weight:600; padding:8px 10px; border-bottom:1px solid #22304a; }
  td { padding:8px 10px; border-bottom:1px solid #16203a; vertical-align: top; }
  .num { text-align:right; font-variant-numeric: tabular-nums; }
  .chip { background:#1a2a44; color:#9fd3ff; padding:2px 8px; border-radius:99px; font-size:12px; }
  .status { font-weight:700; font-size:12px; text-transform:uppercase; letter-spacing:.5px; }
  .status.settled { color:#34d399; } .status.blocked { color:#f87171; }
  tr.blocked td { color:#93a5bf; }
  .note { color:#7d8ea8; max-width: 280px; }
  footer { margin-top: 40px; color:#63738d; font-size:13px; line-height:1.6; }
  code { background:#1a2334; padding:2px 6px; border-radius:5px; }
`;

createServer((req, res) => {
  const data = loadLedger();
  if (req.url === "/statement.csv") {
    if (!data) { res.writeHead(404); return res.end("no ledger yet"); }
    res.writeHead(200, { "content-type": "text/csv", "content-disposition": "attachment; filename=statement.csv" });
    return res.end(toCSV(data.entries));
  }
  if (req.url === "/api/ledger") {
    res.writeHead(data ? 200 : 404, { "content-type": "application/json" });
    return res.end(JSON.stringify(data ?? { error: "no ledger yet" }));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Agent Ledger — Stellar testnet</title><style>${CSS}</style></head>
    <body>${render(data)}</body></html>`);
}).listen(PORT, () => console.log(`Agent Ledger dashboard: http://localhost:${PORT}`));
