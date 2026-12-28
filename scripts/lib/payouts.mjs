// The payout file: one line per address with the USDC it is paid once verified.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const { StrKey } = createRequire(import.meta.url)("@stellar/stellar-sdk");
export const PAYOUTS_FILE = "payouts/payouts.csv";
const HEADER = "stellar_address,usdc";

/** "12.5" (at most 7 decimals, above zero) to stroops as a BigInt. */
export function usdcToStroops(text, where) {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text);
  if (!m) throw new Error(`${where}: not a USDC amount with at most 7 decimals: ${text}`);
  const v = BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0"));
  if (v <= 0n) throw new Error(`${where}: amount is zero`);
  return v;
}

/** The file's text to `{ payees: [{address, payout_usdc}], total, sha }`. Throws on any line it does not understand. */
export function parsePayouts(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines[0] !== HEADER) throw new Error(`payouts: first line must be ${HEADER}`);
  const seen = new Set();
  const payees = [];
  let total = 0n;
  for (const [i, line] of lines.slice(1).entries()) {
    const where = `payouts line ${i + 2}`;
    const parts = line.split(",");
    if (parts.length !== 2) throw new Error(`${where}: ${parts.length} columns, expected 2`);
    const [address, amount] = parts;
    if (!StrKey.isValidEd25519PublicKey(address)) throw new Error(`${where}: not a Stellar account address: ${address.slice(0, 60)}`);
    if (seen.has(address)) throw new Error(`${where}: ${address} listed twice`);
    seen.add(address);
    const v = usdcToStroops(amount, where);
    total += v;
    payees.push({ address, payout_usdc: v.toString() });
  }
  if (payees.length === 0) throw new Error("payouts: no rows");
  payees.sort((a, b) => (a.address < b.address ? -1 : 1));
  return { payees, total, sha: createHash("sha256").update(text).digest("hex") };
}

/** Stroops to a 7-decimal USDC string. */
export function formatStroops(v) {
  const s = BigInt(v).toString().padStart(8, "0");
  return `${s.slice(0, -7)}.${s.slice(-7)}`;
}
