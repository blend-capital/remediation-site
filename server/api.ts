// The four endpoints. The files under functions/ only pass the request in.
import { buildChallenge, ChallengeError, readChallenge, verifyClaimant, type ChallengeConfig, type LoadAccount } from "./challenge";
import { DiditError, getDidit, type DiditClient } from "./didit";
import { maxDeclinedAttempts, need, type Env } from "./env";
import { HorizonError, horizonLoader } from "./horizon";
import { error, json, readJsonObject } from "./http";
import { getPayee, isAccountAddress, isContractAddress } from "./payees";
import { answerFor, getClaim } from "./claims";
import { resolveClaim } from "./verify";
import { handleWebhookEvent, verifyWebhook } from "./webhook";

/** Replaceable in tests. */
export interface Deps {
  loadAccount?: LoadAccount;
  didit?: DiditClient;
  nowMs?: number;
}

const challengeConfig = (env: Env): ChallengeConfig => ({
  signingSecret: need(env, "CHALLENGE_SIGNING_SECRET"),
  networkPassphrase: need(env, "NETWORK_PASSPHRASE"),
  homeDomain: need(env, "HOME_DOMAIN"),
});

export async function entitlement(env: Env, address: string): Promise<Response> {
  const contact_email = need(env, "CONTACT_EMAIL");
  if (isContractAddress(address)) return json({ address, payable: false, contact_email });
  if (!isAccountAddress(address)) return error("invalid_address", 400);
  const payee = await getPayee(env.DB, address);
  if (!payee) return json({ address, payable: false, contact_email });
  // One coarse flag for the Blend app's banner: is there still something for this
  // wallet to do here? False covers cleared, under review and a final decline alike,
  // so this public answer does not tell them apart.
  const action_needed = answerFor(await getClaim(env.DB, address), maxDeclinedAttempts(env)) === "verification_required";
  return json({ address, payable: true, payout_usdc: payee.payout_usdc, action_needed, contact_email });
}

export async function challenge(env: Env, request: Request, deps: Deps = {}): Promise<Response> {
  const address = (await readJsonObject(request))?.address;
  if (isContractAddress(address)) return error("not_payable", 404);
  if (!isAccountAddress(address)) return error("invalid_address", 400);
  if (!(await getPayee(env.DB, address))) return error("not_payable", 404);
  return json(buildChallenge(challengeConfig(env), address, deps.nowMs));
}

export async function verify(env: Env, request: Request, deps: Deps = {}): Promise<Response> {
  const body = await readJsonObject(request);
  try {
    const proof = readChallenge(challengeConfig(env), body?.xdr, deps.nowMs);
    if (!(await getPayee(env.DB, proof.claimant))) return error("not_payable", 404);
    await verifyClaimant(proof, deps.loadAccount ?? horizonLoader(need(env, "HORIZON_URL")));

    const didit = deps.didit ?? getDidit(env, request.url);
    const answer = await resolveClaim(env.DB, didit, proof.claimant, maxDeclinedAttempts(env));
    return json({ address: proof.claimant, ...answer, contact_email: need(env, "CONTACT_EMAIL") });
  } catch (e) {
    if (e instanceof ChallengeError) return error(e.code, 400);
    if (e instanceof HorizonError) return error("horizon_unavailable", 502);
    if (e instanceof DiditError) return error("didit_unavailable", 502);
    throw e;
  }
}

// Didit waits 5 seconds for the answer, so the decision read gets less than that.
const WEBHOOK_DIDIT_TIMEOUT_MS = 4000;

/**
 * Reads the decision before answering: when that read or the write fails the
 * answer is a 500 without detail, and Didit sends the event again.
 */
export async function webhook(env: Env, request: Request, deps: Deps = {}): Promise<Response> {
  const rawBody = await request.text();
  const body = await verifyWebhook({
    rawBody,
    timestamp: request.headers.get("x-timestamp"),
    signatureV2: request.headers.get("x-signature-v2"),
    signature: request.headers.get("x-signature"),
    secret: env.DIDIT_WEBHOOK_SECRET,
    nowSec: Math.floor((deps.nowMs ?? Date.now()) / 1000),
  });
  if (!body) return error("bad_signature", 401);
  try {
    await handleWebhookEvent(env.DB, deps.didit ?? getDidit(env, request.url, WEBHOOK_DIDIT_TIMEOUT_MS), body, env.DIDIT_MODE);
  } catch (e) {
    console.error("webhook follow-up failed:", e instanceof DiditError ? e.message : "error");
    return error("internal", 500);
  }
  return json({ ok: true });
}
