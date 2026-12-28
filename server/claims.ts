import type { Db } from "./env";

export type State = "in_progress" | "cleared" | "review" | "declined";
export type Answer = "verification_required" | "under_review" | "cleared" | "needs_review";

export interface Claim {
  address: string;
  didit_session_id: string | null;
  state: State;
  declined_count: number;
  cleared_at: string | null;
  updated_at: string;
}

/** One row of claim_sessions: a Didit session of an address and the last status heard for it. */
export interface Session {
  session_id: string;
  address: string;
  status: string;
  declined_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Didit status to site state. `Kyc Expired` (an approved check that has
 * expired) is unfinished like `Expired`: signing again offers a new check,
 * and it is not a decline.
 */
export function mapStatus(status: string): State {
  switch (status) {
    case "Approved":
      return "cleared";
    case "In Review":
      return "review";
    case "Declined":
      return "declined";
    default:
      return "in_progress";
  }
}

/**
 * The claim after its current session reports `status`. `declinedBefore` says
 * the session was declined before (and resubmitted since): its decline is
 * already counted.
 */
export function transition(claim: Claim, status: string, now: string, declinedBefore = false): Claim {
  const state = mapStatus(status);
  if (state === claim.state) return claim;
  return {
    ...claim,
    state,
    declined_count: claim.declined_count + (state === "declined" && !declinedBefore ? 1 : 0),
    cleared_at: state === "cleared" ? now : null,
    updated_at: now,
  };
}

/** What the claimant is told. `verification_required` means a Didit link is needed. */
export function answerFor(claim: Claim | null, maxDeclined: number): Answer {
  if (!claim) return "verification_required";
  switch (claim.state) {
    case "cleared":
      return "cleared";
    case "review":
      return "under_review";
    case "declined":
      return claim.declined_count >= maxDeclined ? "needs_review" : "verification_required";
    default:
      return "verification_required";
  }
}

const COLUMNS = "address, didit_session_id, state, declined_count, cleared_at, updated_at";

export const getClaim = (db: Db, address: string) =>
  db.prepare(`SELECT ${COLUMNS} FROM claims WHERE address = ?`).bind(address).first<Claim>();

export const getClaimBySession = (db: Db, sessionId: string) =>
  db.prepare(`SELECT ${COLUMNS} FROM claims WHERE didit_session_id = ?`).bind(sessionId).first<Claim>();

export const getSession = (db: Db, sessionId: string) =>
  db
    .prepare("SELECT session_id, address, status, declined_at, created_at, updated_at FROM claim_sessions WHERE session_id = ?")
    .bind(sessionId)
    .first<Session>();

/** The session's history row gets `status`; the row is created for a session from before the table. */
async function recordStatus(db: Db, address: string, sessionId: string, status: string, declined: boolean, now: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO claim_sessions (session_id, address, status, declined_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (session_id) DO UPDATE SET
         status = excluded.status, updated_at = excluded.updated_at,
         declined_at = COALESCE(claim_sessions.declined_at, excluded.declined_at)
       WHERE claim_sessions.status IS NOT excluded.status
          OR (claim_sessions.declined_at IS NULL AND excluded.declined_at IS NOT NULL)`,
    )
    .bind(sessionId, address, status, declined ? now : null, now, now)
    .run();
}

/**
 * Stores what Didit says about a session. Used by the webhook, the status
 * lookup and the mock page. Every known session's history row is updated; the
 * claim only follows the address's current session (null otherwise). The
 * claim write is conditional on the row read, so the same event delivered
 * twice, or two at once, counts once.
 */
export async function applyDecision(db: Db, sessionId: string, status: string, now = new Date().toISOString()): Promise<Claim | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const session = await getSession(db, sessionId);
    const claim = await getClaimBySession(db, sessionId);
    if (!claim) {
      // an older session of an address: its history only
      if (session) await recordStatus(db, session.address, sessionId, status, status === "Declined", now);
      return null;
    }
    // A claim from before the history table has no row: a decline it holds is this session's.
    const declinedBefore = session ? session.declined_at !== null : claim.state === "declined";
    const next = transition(claim, status, now, declinedBefore);
    if (next !== claim) {
      const res = await db
        .prepare(
          `UPDATE claims SET state = ?, declined_count = ?, cleared_at = ?, updated_at = ?
           WHERE address = ? AND didit_session_id = ? AND state = ? AND declined_count = ?`,
        )
        .bind(next.state, next.declined_count, next.cleared_at, next.updated_at, claim.address, sessionId, claim.state, claim.declined_count)
        .run();
      if (res.meta.changes !== 1) continue;
    }
    await recordStatus(db, claim.address, sessionId, status, declinedBefore || status === "Declined", now);
    return next;
  }
  throw new Error("claim update kept conflicting");
}

/**
 * Points the address at a (new or re-obtained) session that is not finished,
 * and adds the session to the address's history. Earlier sessions keep their rows.
 */
export async function setSession(db: Db, address: string, sessionId: string, now = new Date().toISOString()): Promise<void> {
  await db
    .prepare(
      `INSERT INTO claims (address, didit_session_id, state, declined_count, cleared_at, updated_at)
       VALUES (?, ?, 'in_progress', 0, NULL, ?)
       ON CONFLICT (address) DO UPDATE SET
         didit_session_id = excluded.didit_session_id, state = 'in_progress', cleared_at = NULL, updated_at = excluded.updated_at`,
    )
    .bind(address, sessionId, now)
    .run();
  await db
    .prepare(
      `INSERT INTO claim_sessions (session_id, address, status, declined_at, created_at, updated_at)
       VALUES (?, ?, 'Not Started', NULL, ?, ?) ON CONFLICT (session_id) DO NOTHING`,
    )
    .bind(sessionId, address, now, now)
    .run();
}
