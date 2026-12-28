import { answerFor, applyDecision, getClaim, setSession, type Answer } from "./claims";
import type { DiditClient } from "./didit";
import type { Db } from "./env";

export interface ClaimAnswer {
  state: Answer;
  didit_url?: string;
  /** Set when an earlier check for this address was declined and a new one is offered. */
  previous_declined?: true;
}

/**
 * The answer for an address whose ownership was just proven. An unfinished or
 * in-review claim is first brought up to date from Didit, so a lost webhook or
 * a manual decision in the Didit console is picked up by signing again. A Didit
 * link is issued when verification is still needed.
 */
export async function resolveClaim(db: Db, didit: DiditClient, address: string, maxDeclined: number): Promise<ClaimAnswer> {
  let claim = await getClaim(db, address);
  if ((claim?.state === "in_progress" || claim?.state === "review") && claim.didit_session_id) {
    const status = await didit.getDecisionStatus(claim.didit_session_id, address);
    claim = (await applyDecision(db, claim.didit_session_id, status)) ?? (await getClaim(db, address));
  }
  const state = answerFor(claim, maxDeclined);
  if (state !== "verification_required") return { state };

  const session = await didit.createSession(address);
  if (!claim || claim.state !== "in_progress" || claim.didit_session_id !== session.session_id) {
    await setSession(db, address, session.session_id);
  }
  return (claim?.declined_count ?? 0) > 0
    ? { state, didit_url: session.url, previous_declined: true }
    : { state, didit_url: session.url };
}
