#!/usr/bin/env node
// Loads the payout file (stellar_address,usdc) into the payees table of D1, as it is.
//   node scripts/import-payees.mjs [--local|--remote] [--file FILE] [--prune] [--dry-run]
// --prune removes payees that are not in the file and have no claim yet.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { executeFile, parseArgs, query, ROOT } from "./lib/d1.mjs";
import { formatStroops, parsePayouts, PAYOUTS_FILE } from "./lib/payouts.mjs";

const args = parseArgs(process.argv.slice(2), { "--local": "flag", "--remote": "flag", "--dry-run": "flag", "--prune": "flag", "--file": "value" });
if (args.local && args.remote) throw new Error("--local and --remote together");
const remote = Boolean(args.remote);
const path = args.file ?? join(ROOT, PAYOUTS_FILE);

const { payees, total, sha } = parsePayouts(readFileSync(path, "utf8"));
console.log(`payouts ${path}`);
console.log(`  sha256 ${sha}`);
console.log(`  ${payees.length} addresses, ${formatStroops(total)} USDC to pay`);

const statements = payees.map(
  (p) => `INSERT INTO payees (address, payout_usdc) VALUES ('${p.address}', '${p.payout_usdc}') ON CONFLICT (address) DO UPDATE SET payout_usdc = excluded.payout_usdc;`,
);
if (args.prune) {
  const list = payees.map((p) => `'${p.address}'`).join(",");
  statements.push(`DELETE FROM payees WHERE address NOT IN (${list}) AND address NOT IN (SELECT address FROM claims);`);
}
const dir = join(ROOT, ".wrangler", "tmp");
mkdirSync(dir, { recursive: true });
const file = join(dir, "import-payees.sql");
writeFileSync(file, `${statements.join("\n")}\n`);
console.log(`wrote ${file}`);
if (args["dry-run"]) process.exit(0);

executeFile(file, { remote });

// read back
const stored = new Map(query("SELECT address, payout_usdc FROM payees", { remote }).map((r) => [r.address, r]));
const wrong = payees.filter((p) => String(stored.get(p.address)?.payout_usdc) !== p.payout_usdc);
if (wrong.length > 0) {
  console.error(`${wrong.length} payees are missing or different in D1 after the import`);
  process.exit(1);
}
console.log(`D1 (${remote ? "remote" : "local"}): ${payees.length} payees stored and read back`);
const extra = [...stored.keys()].filter((a) => !payees.some((p) => p.address === a));
if (extra.length > 0) console.log(`note: D1 holds ${extra.length} more payee row(s) that are not in the file${args.prune ? " (they have a claim, so --prune kept them)" : "; --prune removes those without a claim"}`);
