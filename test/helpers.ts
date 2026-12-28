import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import type { ChallengeConfig } from "../server/challenge";
import type { DiditClient } from "../server/didit";
import type { Db, Stmt } from "../server/env";

const MIGRATIONS = new URL("../migrations/", import.meta.url);

/** In-memory SQLite with the real migrations, behind the part of the D1 API the server uses; `all` is for tests. */
export function makeDb(): Db & { all: (sql: string, ...values: unknown[]) => any[] } {
  const sqlite = new DatabaseSync(":memory:");
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) sqlite.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
  const stmt = (sql: string, values: unknown[]): Stmt => ({
    bind: (...v) => stmt(sql, v),
    first: async <T>() => (sqlite.prepare(sql).get(...(values as any[])) as T | undefined) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(values as any[])).changes) } }),
  });
  return { prepare: (sql) => stmt(sql, []), all: (sql, ...values) => sqlite.prepare(sql).all(...(values as any[])) };
}

export async function addPayee(db: Db, address: string, usdc = "1000") {
  await db.prepare("INSERT INTO payees (address, payout_usdc) VALUES (?, ?)").bind(address, usdc).run();
}

export const serverKey = Keypair.random();
export const cfg: ChallengeConfig = {
  signingSecret: serverKey.secret(),
  networkPassphrase: Networks.PUBLIC,
  homeDomain: "remediation.blend.capital",
};

/** A Didit stand-in whose session statuses the test sets. */
export function fakeDidit() {
  const statuses = new Map<string, string>();
  let n = 0;
  const calls = { create: 0, decision: 0 };
  const client: DiditClient = {
    async createSession(address) {
      calls.create += 1;
      // like Didit: an unfinished session for the same vendor_data is returned again
      for (const [id, status] of statuses) {
        if (id.startsWith(`${address}:`) && ["Not Started", "In Progress"].includes(status)) return { session_id: id, url: `https://verify.example/${id}` };
      }
      const id = `${address}:${++n}`;
      statuses.set(id, "Not Started");
      return { session_id: id, url: `https://verify.example/${id}` };
    },
    async getDecisionStatus(sessionId) {
      calls.decision += 1;
      const s = statuses.get(sessionId);
      if (!s) throw new Error("unknown session");
      return s;
    },
  };
  return { client, statuses, calls };
}
