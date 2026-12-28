import { Keypair, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import * as api from "../server/api";
import { answerFor, applyDecision, getClaim, mapStatus, setSession, transition, type Claim } from "../server/claims";
import { DiditError, getDidit, mockDidit } from "../server/didit";
import { isMockMode, type Env } from "../server/env";
import { resolveClaim } from "../server/verify";
import { addPayee, cfg, fakeDidit, makeDb } from "./helpers";

const A = "GBV526WWNVQEP4E2P574OKPPS3UEXAWBE6DZOT27VQNR4KO45LKV7JXZ";
const MAX = 3;

describe("status mapping", () => {
  it.each([
    ["Approved", "cleared"],
    ["In Review", "review"],
    ["Kyc Expired", "in_progress"],
    ["Declined", "declined"],
    ["Not Started", "in_progress"],
    ["In Progress", "in_progress"],
    ["Awaiting User", "in_progress"],
    ["Resubmitted", "in_progress"],
    ["Expired", "in_progress"],
    ["Abandoned", "in_progress"],
    ["approved", "in_progress"],
    ["something new", "in_progress"],
  ])("Didit %s is %s", (status, state) => {
    expect(mapStatus(status)).toBe(state);
  });

  const claim = (over: Partial<Claim>): Claim => ({ address: A, didit_session_id: "s", state: "in_progress", declined_count: 0, cleared_at: null, updated_at: "t0", ...over });

  it.each<[Claim | null, string]>([
    [null, "verification_required"],
    [claim({ state: "in_progress" }), "verification_required"],
    [claim({ state: "declined", declined_count: 1 }), "verification_required"],
    [claim({ state: "declined", declined_count: 2 }), "verification_required"],
    [claim({ state: "declined", declined_count: 3 }), "needs_review"],
    [claim({ state: "declined", declined_count: 4 }), "needs_review"],
    [claim({ state: "review" }), "under_review"],
    [claim({ state: "cleared" }), "cleared"],
  ])("answer for %j is %s", (c, answer) => {
    expect(answerFor(c, MAX)).toBe(answer);
  });

  it("transition does not count a session's second decline", () => {
    const resubmitted = transition(transition(claim({}), "Declined", "t1"), "Resubmitted", "t2");
    expect(resubmitted).toMatchObject({ state: "in_progress", declined_count: 1 });
    expect(transition(resubmitted, "Declined", "t3", true)).toMatchObject({ state: "declined", declined_count: 1 });
  });

  it("transition sets and clears cleared_at and counts a first decline", () => {
    const cleared = transition(claim({}), "Approved", "t1");
    expect(cleared).toMatchObject({ state: "cleared", cleared_at: "t1", declined_count: 0, updated_at: "t1" });
    expect(transition(cleared, "Approved", "t2")).toBe(cleared);
    const declined = transition(claim({}), "Declined", "t1");
    expect(declined).toMatchObject({ state: "declined", declined_count: 1 });
    expect(transition(declined, "Declined", "t2")).toBe(declined);
  });
});

describe("stored decisions", () => {
  it("monitoring downgrades a cleared claim", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await applyDecision(db, "s1", "Approved", "t1");
    expect(await getClaim(db, A)).toMatchObject({ state: "cleared", cleared_at: "t1" });
    await applyDecision(db, "s1", "In Review", "t2");
    expect(await getClaim(db, A)).toMatchObject({ state: "review", cleared_at: null, declined_count: 0, updated_at: "t2" });
    await applyDecision(db, "s1", "Approved", "t3");
    await applyDecision(db, "s1", "Declined", "t4");
    expect(await getClaim(db, A)).toMatchObject({ state: "declined", cleared_at: null, declined_count: 1 });
  });

  it("a session that is not the current one is ignored", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await setSession(db, A, "s2", "t1");
    expect(await applyDecision(db, "s1", "Approved", "t2")).toBeNull();
    expect(await applyDecision(db, "nope", "Approved", "t2")).toBeNull();
    expect(await getClaim(db, A)).toMatchObject({ didit_session_id: "s2", state: "in_progress" });
  });

  it("Declined, Resubmitted, Declined on the same session counts one decline", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await applyDecision(db, "s1", "Declined", "t1");
    await applyDecision(db, "s1", "Resubmitted", "t2");
    expect(await getClaim(db, A)).toMatchObject({ state: "in_progress", declined_count: 1 });
    await applyDecision(db, "s1", "Declined", "t3");
    expect(await getClaim(db, A)).toMatchObject({ state: "declined", declined_count: 1 });
    // a new session's decline still counts
    await setSession(db, A, "s2", "t4");
    await applyDecision(db, "s2", "Declined", "t5");
    expect(await getClaim(db, A)).toMatchObject({ state: "declined", declined_count: 2 });
  });

  it("the same decline twice counts once", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await applyDecision(db, "s1", "Declined", "t1");
    await applyDecision(db, "s1", "Declined", "t2");
    expect(await getClaim(db, A)).toMatchObject({ declined_count: 1, updated_at: "t1" });
  });
});

describe("history of checks", () => {
  const rows = (db: ReturnType<typeof makeDb>) => db.all("SELECT session_id, status, declined_at, created_at, updated_at FROM claim_sessions ORDER BY created_at");

  it("keeps a row per session across decline, retry and approval", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await applyDecision(db, "s1", "In Review", "t1");
    await applyDecision(db, "s1", "Declined", "t2");
    await setSession(db, A, "s2", "t3"); // the retry adds a row and overwrites nothing
    await applyDecision(db, "s2", "Approved", "t4");
    expect(rows(db)).toEqual([
      { session_id: "s1", status: "Declined", declined_at: "t2", created_at: "t0", updated_at: "t2" },
      { session_id: "s2", status: "Approved", declined_at: null, created_at: "t3", updated_at: "t4" },
    ]);
    expect(await getClaim(db, A)).toMatchObject({ didit_session_id: "s2", state: "cleared", declined_count: 1 });
  });

  it("an older session's decision updates its row only", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await applyDecision(db, "s1", "Declined", "t1");
    await setSession(db, A, "s2", "t2");
    expect(await applyDecision(db, "s1", "Approved", "t3")).toBeNull();
    expect(await getClaim(db, A)).toMatchObject({ didit_session_id: "s2", state: "in_progress", declined_count: 1 });
    expect(rows(db)[0]).toMatchObject({ session_id: "s1", status: "Approved", declined_at: "t1", updated_at: "t3" });
  });

  it("a repeated status leaves the row as it is", async () => {
    const db = makeDb();
    await setSession(db, A, "s1", "t0");
    await applyDecision(db, "s1", "In Review", "t1");
    await applyDecision(db, "s1", "In Review", "t2");
    expect(rows(db)[0]).toMatchObject({ status: "In Review", updated_at: "t1" });
  });

  it("a claim from before the history table gets a row on its next decision", async () => {
    const db = makeDb();
    await db.prepare("INSERT INTO claims (address, didit_session_id, state, declined_count, updated_at) VALUES (?, 's0', 'declined', 1, 't0')").bind(A).run();
    await applyDecision(db, "s0", "Resubmitted", "t1");
    await applyDecision(db, "s0", "Declined", "t2");
    // the decline it held is taken as this session's: not counted again
    expect(await getClaim(db, A)).toMatchObject({ state: "declined", declined_count: 1 });
    expect(rows(db)).toEqual([{ session_id: "s0", status: "Declined", declined_at: "t1", created_at: "t1", updated_at: "t2" }]);
  });
});

describe("answer after a valid proof", () => {
  it("walks not started, unfinished, review, cleared", async () => {
    const db = makeDb();
    const didit = fakeDidit();
    const first = await resolveClaim(db, didit.client, A, MAX);
    expect(first).toEqual({ state: "verification_required", didit_url: `https://verify.example/${A}:1` });
    expect(await getClaim(db, A)).toMatchObject({ didit_session_id: `${A}:1`, state: "in_progress", declined_count: 0 });

    // unfinished: the same session again
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual(first);

    // finished at Didit but the webhook never came: signing again picks it up
    didit.statuses.set(`${A}:1`, "In Review");
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "under_review" });
    await applyDecision(db, `${A}:1`, "Approved");
    const calls = { ...didit.calls };
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "cleared" });
    expect(didit.calls).toEqual(calls); // no Didit call for a settled claim
  });

  it("a review claim approved in the Didit console is picked up as cleared on re-sign", async () => {
    const db = makeDb();
    const didit = fakeDidit();
    await resolveClaim(db, didit.client, A, MAX);
    await applyDecision(db, `${A}:1`, "In Review");
    didit.statuses.set(`${A}:1`, "In Review");
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "under_review" });
    // a reviewer approves; the webhook is lost
    didit.statuses.set(`${A}:1`, "Approved");
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "cleared" });
    expect(await getClaim(db, A)).toMatchObject({ state: "cleared", didit_session_id: `${A}:1` });
  });

  it("an expired session gets a new one without counting a decline", async () => {
    const db = makeDb();
    const didit = fakeDidit();
    await resolveClaim(db, didit.client, A, MAX);
    didit.statuses.set(`${A}:1`, "Expired");
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "verification_required", didit_url: `https://verify.example/${A}:2` });
    expect(await getClaim(db, A)).toMatchObject({ didit_session_id: `${A}:2`, state: "in_progress", declined_count: 0 });
  });

  it("an expired check (Kyc Expired) gets a new link on the next sign-in, not counted as a decline", async () => {
    const db = makeDb();
    const didit = fakeDidit();
    await resolveClaim(db, didit.client, A, MAX);
    didit.statuses.set(`${A}:1`, "Approved");
    await applyDecision(db, `${A}:1`, "Approved");
    didit.statuses.set(`${A}:1`, "Kyc Expired");
    await applyDecision(db, `${A}:1`, "Kyc Expired");
    expect(await getClaim(db, A)).toMatchObject({ state: "in_progress", cleared_at: null, declined_count: 0 });
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "verification_required", didit_url: `https://verify.example/${A}:2` });
    expect(await getClaim(db, A)).toMatchObject({ didit_session_id: `${A}:2`, state: "in_progress", declined_count: 0 });
  });

  it("declined: a new session while attempts are left, then needs_review", async () => {
    const db = makeDb();
    const didit = fakeDidit();
    for (let n = 1; n <= MAX; n++) {
      const r = await resolveClaim(db, didit.client, A, MAX);
      // from the second attempt on, the answer says an earlier check was declined
      expect(r).toEqual({ state: "verification_required", didit_url: `https://verify.example/${A}:${n}`, ...(n > 1 ? { previous_declined: true } : {}) });
      expect(await getClaim(db, A)).toMatchObject({ didit_session_id: `${A}:${n}`, state: "in_progress", declined_count: n - 1 });
      didit.statuses.set(`${A}:${n}`, "Declined");
      await applyDecision(db, `${A}:${n}`, "Declined");
      await applyDecision(db, `${A}:${n}`, "Declined"); // delivered twice
      expect(await getClaim(db, A)).toMatchObject({ state: "declined", declined_count: n });
    }
    const created = didit.calls.create;
    expect(await resolveClaim(db, didit.client, A, MAX)).toEqual({ state: "needs_review" });
    expect(didit.calls.create).toBe(created);
    // a late decline for an old session changes nothing
    expect(await applyDecision(db, `${A}:1`, "Declined")).toBeNull();
    expect(await getClaim(db, A)).toMatchObject({ declined_count: MAX });
  });
});

describe("endpoints", () => {
  const claimant = Keypair.random();
  const base = { ...cfgEnv(), DIDIT_MODE: "live" };
  function cfgEnv() {
    return {
      CHALLENGE_SIGNING_SECRET: cfg.signingSecret,
      NETWORK_PASSPHRASE: cfg.networkPassphrase,
      HOME_DOMAIN: cfg.homeDomain,
      HORIZON_URL: "https://horizon.example",
      CONTACT_EMAIL: "help@example.org",
      SITE_URL: "http://127.0.0.1:8788",
    };
  }
  const post = (path: string, body: unknown) => new Request(`http://127.0.0.1:8788${path}`, { method: "POST", body: JSON.stringify(body) });
  const read = async (r: Response) => [r.status, await r.json()];

  async function setup() {
    const env: Env = { ...base, DB: makeDb() };
    await addPayee(env.DB, claimant.publicKey(), "12345678");
    return env;
  }
  async function signedChallenge(env: Env, kp: Keypair, address = kp.publicKey()) {
    const r = await api.challenge(env, post("/api/challenge", { address }));
    const { xdr } = (await r.json()) as { xdr: string };
    const tx = TransactionBuilder.fromXDR(xdr, cfg.networkPassphrase) as Transaction;
    tx.sign(kp);
    return tx.toXDR();
  }

  it("entitlement", async () => {
    const env = await setup();
    expect(await read(await api.entitlement(env, claimant.publicKey()))).toEqual([
      200,
      { address: claimant.publicKey(), payable: true, payout_usdc: "12345678", action_needed: true, contact_email: "help@example.org" },
    ]);
    // nothing left to do once the claim is cleared, under review, or declined for the last time
    const flag = async () => ((await (await api.entitlement(env, claimant.publicKey())).json()) as { action_needed: boolean }).action_needed;
    await setSession(env.DB, claimant.publicKey(), "s-flag");
    expect(await flag()).toBe(true);
    await applyDecision(env.DB, "s-flag", "In Review");
    expect(await flag()).toBe(false);
    await applyDecision(env.DB, "s-flag", "Approved");
    expect(await flag()).toBe(false);
    const other = Keypair.random().publicKey();
    expect(await read(await api.entitlement(env, other))).toEqual([200, { address: other, payable: false, contact_email: "help@example.org" }]);
    const contract = "CA4DRXJSNICCAFVEN2LP3TO5FX7QL4ZYQ3YUTSCLXCUVUXLTQ4VPZBIS";
    expect(await read(await api.entitlement(env, contract))).toEqual([200, { address: contract, payable: false, contact_email: "help@example.org" }]);
    expect(await read(await api.entitlement(env, "GABC"))).toEqual([400, { error: "invalid_address" }]);
  });

  it("challenge", async () => {
    const env = await setup();
    const [status, body] = (await read(await api.challenge(env, post("/api/challenge", { address: claimant.publicKey() })))) as [number, any];
    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["expires_at", "network_passphrase", "xdr"]);
    expect(new Date(body.expires_at).toISOString()).toBe(body.expires_at);
    expect(await read(await api.challenge(env, post("/api/challenge", { address: "nope" })))).toEqual([400, { error: "invalid_address" }]);
    expect(await read(await api.challenge(env, post("/api/challenge", {})))).toEqual([400, { error: "invalid_address" }]);
    expect(await read(await api.challenge(env, post("/api/challenge", { address: Keypair.random().publicKey() })))).toEqual([404, { error: "not_payable" }]);
  });

  it("verify: an address that is not a payee is refused", async () => {
    const env = await setup();
    const stranger = Keypair.random();
    // a challenge only exists for a payee, so take one issued while the stranger was loaded
    await addPayee(env.DB, stranger.publicKey());
    const xdr = await signedChallenge(env, stranger);
    await env.DB.prepare("DELETE FROM payees WHERE address = ?").bind(stranger.publicKey()).run();
    const didit = fakeDidit();
    expect(await read(await api.verify(env, post("/api/verify", { xdr }), { loadAccount: async () => null, didit: didit.client }))).toEqual([404, { error: "not_payable" }]);
    expect(didit.calls.create).toBe(0);
  });

  it("verify: answers and error codes", async () => {
    const env = await setup();
    const didit = fakeDidit();
    const deps = { loadAccount: async () => null, didit: didit.client };
    const xdr = await signedChallenge(env, claimant);
    const a = claimant.publicKey();
    expect(await read(await api.verify(env, post("/api/verify", { xdr }), deps))).toEqual([
      200,
      { address: a, state: "verification_required", didit_url: `https://verify.example/${a}:1`, contact_email: "help@example.org" },
    ]);
    await applyDecision(env.DB, `${a}:1`, "Approved");
    expect(await read(await api.verify(env, post("/api/verify", { xdr }), deps))).toEqual([200, { address: a, state: "cleared", contact_email: "help@example.org" }]);

    expect(await read(await api.verify(env, post("/api/verify", { xdr: "AAAA" }), deps))).toEqual([400, { error: "invalid_challenge" }]);
    expect(await read(await api.verify(env, post("/api/verify", {}), deps))).toEqual([400, { error: "invalid_challenge" }]);
    expect(await read(await api.verify(env, post("/api/verify", { xdr }), { ...deps, nowMs: Date.now() + 16 * 60_000 }))).toEqual([400, { error: "expired" }]);
    const wrong = await signedChallenge(env, Keypair.random(), a);
    expect(await read(await api.verify(env, post("/api/verify", { xdr: wrong }), deps))).toEqual([400, { error: "bad_signature" }]);
  });

  it("verify: Didit failing is 502 didit_unavailable", async () => {
    const env = await setup();
    const xdr = await signedChallenge(env, claimant);
    const failing = { createSession: async () => { throw new DiditError("down"); }, getDecisionStatus: async () => { throw new DiditError("down"); } };
    expect(await read(await api.verify(env, post("/api/verify", { xdr }), { loadAccount: async () => null, didit: failing }))).toEqual([502, { error: "didit_unavailable" }]);
    // live mode without keys is the same answer, not a mock
    expect(await read(await api.verify(env, post("/api/verify", { xdr }), { loadAccount: async () => null }))).toEqual([502, { error: "didit_unavailable" }]);
    expect(await getClaim(env.DB, claimant.publicKey())).toBeNull();
  });
});

describe("mock mode", () => {
  it("is only on for DIDIT_MODE=mock on a local host", () => {
    const env = (mode?: string) => ({ DB: makeDb(), DIDIT_MODE: mode });
    expect(isMockMode(env("mock"), "http://127.0.0.1:8788/mock-didit")).toBe(true);
    expect(isMockMode(env("mock"), "http://localhost:5173/mock-didit")).toBe(true);
    expect(isMockMode(env("mock"), "https://remediation.blend.capital/mock-didit")).toBe(false);
    expect(isMockMode(env("live"), "http://127.0.0.1:8788/mock-didit")).toBe(false);
    expect(isMockMode(env(undefined), "http://127.0.0.1:8788/mock-didit")).toBe(false);
    expect(() => getDidit(env("mock"), "https://remediation.blend.capital/api/verify")).toThrow(DiditError);
    expect(() => getDidit(env("other"), "http://127.0.0.1:8788/api/verify")).toThrow(DiditError);
  });

  it("issues local sessions and reuses an unfinished one", async () => {
    const db = makeDb();
    const didit = mockDidit(db);
    const first = await resolveClaim(db, didit, A, MAX);
    expect(first.didit_url).toMatch(/^\/mock-didit\?session=mock-[0-9a-f-]{36}$/);
    expect(await resolveClaim(db, didit, A, MAX)).toEqual(first);
    const session = first.didit_url!.split("=")[1];
    await applyDecision(db, session, "Declined");
    const second = await resolveClaim(db, didit, A, MAX);
    expect(second.state).toBe("verification_required");
    expect(second.didit_url).not.toBe(first.didit_url);
  });
});
