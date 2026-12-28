#!/usr/bin/env node
// Local development only: adds a payee whose secret key you hold, so you can sign challenges.
//   node scripts/seed-test-payee.mjs [--secret S...] [--usdc STROOPS]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { executeFile, parseArgs, ROOT } from "./lib/d1.mjs";

if (process.argv.includes("--remote")) {
  console.error("seed-test-payee is for the local database only; it does not take --remote");
  process.exit(1);
}
const args = parseArgs(process.argv.slice(2), { "--local": "flag", "--secret": "value", "--usdc": "value" });
const usdc = args.usdc ?? "12345678";
if (!/^\d+$/.test(usdc)) throw new Error("amounts are integer stroops");

const kp = args.secret ? Keypair.fromSecret(args.secret) : Keypair.random();
const dir = join(ROOT, ".wrangler", "tmp");
mkdirSync(dir, { recursive: true });
const file = join(dir, "seed-test-payee.sql");
writeFileSync(
  file,
  `INSERT INTO payees (address, payout_usdc) VALUES ('${kp.publicKey()}', '${usdc}') ` +
    `ON CONFLICT (address) DO UPDATE SET payout_usdc = excluded.payout_usdc;\n`,
);
executeFile(file, { remote: false });
console.log(`test payee in the local D1 (payout ${usdc} USDC stroops)`);
console.log(`address ${kp.publicKey()}`);
console.log(`secret  ${kp.secret()}`);
