// A whole claim through the real route handlers (functions/ and the middleware), with
// Didit's API and Horizon answered by a stand-in for `fetch` and webhooks signed as Didit
// signs them. Nothing leaves the process: any other URL fails the test.
import { createHmac } from "node:crypto";
import { Keypair, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalJson } from "../server/webhook";
import { addPayee, cfg, makeDb } from "./helpers";

// functions/ is typed against the Workers runtime, which the test build does not load: import it untyped.
const route = (path: string): Promise<any> => import(path);
const [challengeFn, verifyFn, webhookFn, entitlementFn, middlewareFn] = await Promise.all(
  ["challenge", "verify", "didit/webhook", "entitlement/[address]", "_middleware"].map((p) => route(`../functions/api/${p}`)),
);
const challengeRoute = challengeFn.onRequestPost;
const verifyRoute = verifyFn.onRequestPost;
const webhookRoute = webhookFn.onRequestPost;
const entitlementRoute = entitlementFn.onRequestGet;
const middleware = middlewareFn.onRequest;

const SECRET = "e2e-webhook-secret";
const API_KEY = "e2e-fake-key";
const SITE = "https://remediation.blend.capital";
const HORIZON = "https://horizon.e2e.invalid";

/** Didit's session API as the site uses it: create (unfinished one returned again) and decision. */
function fakeDiditApi() {
  const sessions = new Map<string, { vendor_data: string; status: string; callback: string }>();
  const calls = { create: 0, decision: 0 };
  let n = 0;
  let down = false;
  const fetchFn = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin === HORIZON) {
      const address = url.pathname.split("/").pop();
      return Response.json({ account_id: address, thresholds: { med_threshold: 0 }, signers: [{ key: address, weight: 1, type: "ed25519_public_key" }] });
    }
    if (url.origin !== "https://verification.didit.me") throw new Error(`blocked outside call to ${url.origin}`);
    if ((init.headers as Record<string, string>)?.["x-api-key"] !== API_KEY) return new Response("", { status: 403 });
    if (down) return new Response("", { status: 503 });
    if (init.method === "POST" && url.pathname === "/v3/session/") {
      calls.create += 1;
      const body = JSON.parse(String(init.body));
      for (const [id, s] of sessions) {
        if (s.vendor_data === body.vendor_data && ["Not Started", "In Progress"].includes(s.status)) return Response.json({ session_id: id, url: `https://verify.didit.example/${id}`, status: s.status });
      }
      const id = `sess-${++n}`;
      sessions.set(id, { vendor_data: body.vendor_data, status: "Not Started", callback: body.callback });
      return Response.json({ session_id: id, url: `https://verify.didit.example/${id}`, status: "Not Started" });
    }
    const m = /^\/v3\/session\/([^/]+)\/decision\/$/.exec(url.pathname);
    if (m) {
      calls.decision += 1;
      const s = sessions.get(decodeURIComponent(m[1]));
      if (!s) return new Response("", { status: 404 });
      return Response.json({ session_id: m[1], status: s.status, vendor_data: s.vendor_data });
    }
    return new Response("", { status: 404 });
  };
  return { sessions, calls, fetchFn, setDown: (v: boolean) => (down = v) };
}

/** Python's json.dumps layout, as Didit sends it: ", " and ": " separators. */
const pyDumps = (o: Record<string, unknown>) => `{${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")}}`;
const hmac = (secret: string, s: string) => createHmac("sha256", secret).update(s, "utf8").digest("hex");

/** A webhook as Didit builds it: X-Timestamp, X-Signature-V2 over canonical JSON, X-Signature over the raw body. */
function diditWebhook(o: { session: string; status: string; address: string; at?: number; environment?: string; secret?: string }) {
  const at = o.at ?? Math.floor(Date.now() / 1000);
  const body = { session_id: o.session, status: o.status, webhook_type: "status.updated", vendor_data: o.address, timestamp: at, event_id: `evt-${Math.random()}`, environment: o.environment ?? "live" };
  const raw = pyDumps(body);
  const secret = o.secret ?? SECRET;
  return new Request(`${SITE}/api/didit/webhook`, {
    method: "POST",
    body: raw,
    headers: { "content-type": "application/json", "x-timestamp": String(at), "x-signature-v2": hmac(secret, canonicalJson(body)), "x-signature": hmac(secret, raw) },
  });
}

describe("end to end: a claim through the routes with fake Didit callbacks", () => {
  let didit: ReturnType<typeof fakeDiditApi>;
  beforeEach(() => {
    didit = fakeDiditApi();
    vi.stubGlobal("fetch", didit.fetchFn);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("challenge, verify, review, decline, retry, approve, entitlement", async () => {
    const log: string[] = [];
    const say = (s: string) => log.push(s);
    const db = makeDb();
    const env = {
      DB: db,
      DIDIT_MODE: "live",
      DIDIT_API_KEY: API_KEY,
      DIDIT_WEBHOOK_SECRET: SECRET,
      DIDIT_WORKFLOW_ID: "wf-e2e",
      CHALLENGE_SIGNING_SECRET: cfg.signingSecret,
      NETWORK_PASSPHRASE: cfg.networkPassphrase,
      HOME_DOMAIN: cfg.homeDomain,
      HORIZON_URL: HORIZON,
      CONTACT_EMAIL: "help@example.org",
      SITE_URL: SITE,
      SITE_URL_ALIASES: "https://blend-remediation.pages.dev",
      MAX_DECLINED_ATTEMPTS: "3",
    };
    const claimant = Keypair.random();
    const other = Keypair.random(); // starts a check and leaves it unfinished
    const A = claimant.publicKey();
    await addPayee(db, A, "12345678");
    await addPayee(db, other.publicKey(), "50000000");

    const call = async (route: any, request: Request, params: Record<string, string> = {}) => {
      const ctx: any = { env, request, params, waitUntil: () => {}, data: {}, functionPath: new URL(request.url).pathname };
      ctx.next = () => route(ctx);
      const res: Response = await middleware(ctx);
      return { status: res.status, body: await res.json() };
    };
    const post = (path: string, body: unknown) => new Request(`${SITE}${path}`, { method: "POST", body: JSON.stringify(body) });
    const entitlement = async () => (await call(entitlementRoute, new Request(`${SITE}/api/entitlement/${A}`), { address: A })).body;
    const signIn = async (kp: Keypair) => {
      const c = await call(challengeRoute, post("/api/challenge", { address: kp.publicKey() }));
      const tx = TransactionBuilder.fromXDR(c.body.xdr, cfg.networkPassphrase) as Transaction;
      tx.sign(kp);
      return call(verifyRoute, post("/api/verify", { xdr: tx.toXDR() }));
    };
    const claim = () => db.all("SELECT didit_session_id, state, declined_count FROM claims WHERE address = ?", A)[0];
    const history = () => db.all("SELECT session_id, status, declined_at IS NOT NULL AS declined FROM claim_sessions WHERE address = ? ORDER BY created_at, session_id", A);
    const webhook = async (o: Parameters<typeof diditWebhook>[0]) => call(webhookRoute, diditWebhook(o));

    // not started
    expect(await entitlement()).toMatchObject({ payable: true, payout_usdc: "12345678", action_needed: true });
    say(`entitlement before: action_needed ${(await entitlement()).action_needed}`);

    // sign: Didit session 1 is created with the address as vendor_data and the site's /done as callback
    const v1 = await signIn(claimant);
    expect(v1).toEqual({ status: 200, body: { address: A, state: "verification_required", didit_url: "https://verify.didit.example/sess-1", contact_email: "help@example.org" } });
    expect(didit.sessions.get("sess-1")).toEqual({ vendor_data: A, status: "Not Started", callback: `${SITE}/done` });
    say(`verify 1: ${v1.status} ${v1.body.state} ${v1.body.didit_url}`);
    expect((await signIn(other)).body.state).toBe("verification_required"); // sess-2, left unfinished

    // Didit: In Review
    didit.sessions.get("sess-1")!.status = "In Review";
    const w1 = await webhook({ session: "sess-1", status: "In Review", address: A });
    expect(w1).toEqual({ status: 200, body: { ok: true } });
    expect(claim()).toEqual({ didit_session_id: "sess-1", state: "review", declined_count: 0 });
    expect((await entitlement()).action_needed).toBe(false);
    say(`webhook In Review sess-1: ${w1.status}, claim ${claim().state}, action_needed ${(await entitlement()).action_needed}`);

    // a reviewer declines; first some callbacks that must change nothing
    didit.sessions.get("sess-1")!.status = "Declined";
    const before = { claim: claim(), history: history(), decisions: didit.calls.decision };
    const now = Math.floor(Date.now() / 1000);
    const bad = [
      ["wrong signature", await webhook({ session: "sess-1", status: "Declined", address: A, secret: "not-the-secret" })],
      ["stale timestamp", await webhook({ session: "sess-1", status: "Declined", address: A, at: now - 301 })],
      ["wrong environment", await webhook({ session: "sess-1", status: "Declined", address: A, environment: "sandbox" })],
      ["unknown session", await webhook({ session: "sess-unknown", status: "Approved", address: A })],
    ] as const;
    expect(bad.map(([, r]) => r.status)).toEqual([401, 401, 200, 200]);
    expect({ claim: claim(), history: history(), decisions: didit.calls.decision }).toEqual(before);
    for (const [name, r] of bad) say(`${name}: ${r.status} ${JSON.stringify(r.body)}, claim still ${claim().state}, Didit decision reads ${didit.calls.decision - before.decisions}`);

    // the real Declined arrives while Didit's API is down: 500, nothing stored; Didit's retry applies it
    didit.setDown(true);
    const w2a = await webhook({ session: "sess-1", status: "Declined", address: A });
    expect(w2a).toEqual({ status: 500, body: { error: "internal" } });
    expect(claim()).toEqual(before.claim);
    didit.setDown(false);
    const w2b = await webhook({ session: "sess-1", status: "Declined", address: A });
    expect(w2b).toEqual({ status: 200, body: { ok: true } });
    expect(claim()).toEqual({ didit_session_id: "sess-1", state: "declined", declined_count: 1 });
    expect((await entitlement()).action_needed).toBe(true);
    say(`webhook Declined sess-1 with Didit down: ${w2a.status} ${JSON.stringify(w2a.body)}; retry: ${w2b.status}, claim ${claim().state} (declined_count ${claim().declined_count})`);

    // sign again: a new session, the declined one kept in the history
    const v2 = await signIn(claimant);
    expect(v2.body).toMatchObject({ state: "verification_required", didit_url: "https://verify.didit.example/sess-3", previous_declined: true });
    say(`verify 2: ${v2.status} ${v2.body.state} ${v2.body.didit_url} previous_declined ${v2.body.previous_declined}`);

    // Didit: Approved
    didit.sessions.get("sess-3")!.status = "Approved";
    const w3 = await webhook({ session: "sess-3", status: "Approved", address: A });
    expect(w3.status).toBe(200);
    expect(claim()).toEqual({ didit_session_id: "sess-3", state: "cleared", declined_count: 1 });
    // a late event for the old session updates its row only
    const w4 = await webhook({ session: "sess-1", status: "Declined", address: A });
    expect(w4.status).toBe(200);
    expect(claim().state).toBe("cleared");
    expect(history()).toEqual([
      { session_id: "sess-1", status: "Declined", declined: 1 },
      { session_id: "sess-3", status: "Approved", declined: 0 },
    ]);
    const finalEntitlement = await entitlement();
    expect(finalEntitlement).toMatchObject({ payable: true, action_needed: false });
    say(`webhook Approved sess-3: ${w3.status}, claim ${claim().state}; late sess-1 event: ${w4.status}, claim still ${claim().state}`);
    say(`history: ${JSON.stringify(history())}`);
    say(`entitlement after: ${JSON.stringify(finalEntitlement)}`);

    say(`Didit API calls: ${JSON.stringify(didit.calls)}`);
    if (process.env.E2E_LOG) process.stdout.write(`\n${log.join("\n")}\n`);
  });
});
