import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as api from "../server/api";
import { getClaim, setSession } from "../server/claims";
import type { Env } from "../server/env";
import { canonicalJson, constantTimeEqual, hmacSha256Hex, verifyWebhook } from "../server/webhook";
import { fakeDidit, makeDb } from "./helpers";

const SECRET = "test-webhook-secret";
const NOW = 1_797_000_000;
const A = "GBV526WWNVQEP4E2P574OKPPS3UEXAWBE6DZOT27VQNR4KO45LKV7JXZ";
const hmac = (s: string) => createHmac("sha256", SECRET).update(s, "utf8").digest("hex");

// as Didit sends it: not in key order, with spaces, a whole-valued float and non-ASCII text
const RAW = `{"webhook_type": "status.updated", "session_id": "sess-1", "status": "Approved", "vendor_data": "${A}", "timestamp": ${NOW}, "event_id": "evt-1", "score": 1.0, "note": "é ü 名", "nested": {"b": [2.0, {"z": 1, "a": null}], "a": true}}`;
const CANONICAL = `{"event_id":"evt-1","nested":{"a":true,"b":[2,{"a":null,"z":1}]},"note":"é ü 名","score":1,"session_id":"sess-1","status":"Approved","timestamp":${NOW},"vendor_data":"${A}","webhook_type":"status.updated"}`;

describe("webhook signature", () => {
  const input = (over: Record<string, unknown> = {}) => ({ rawBody: RAW, timestamp: String(NOW), signatureV2: null, signature: null, secret: SECRET, nowSec: NOW + 10, ...over });

  it("canonical JSON: sorted keys, compact, non-ASCII kept, whole floats as integers", () => {
    expect(canonicalJson(JSON.parse(RAW))).toBe(CANONICAL);
  });

  it("HMAC matches node's", async () => {
    expect(await hmacSha256Hex(SECRET, "é abc")).toBe(hmac("é abc"));
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });

  it("accepts X-Signature-V2 over the canonical JSON", async () => {
    expect(await verifyWebhook(input({ signatureV2: hmac(CANONICAL) }))).toMatchObject({ session_id: "sess-1" });
  });

  it("accepts X-Signature over the raw body", async () => {
    expect(await verifyWebhook(input({ signature: hmac(RAW) }))).toMatchObject({ session_id: "sess-1" });
  });

  it("accepts when V2 is wrong and X-Signature is right", async () => {
    expect(await verifyWebhook(input({ signatureV2: "00".repeat(32), signature: hmac(RAW) }))).not.toBeNull();
  });

  it("rejects wrong, swapped and missing signatures", async () => {
    expect(await verifyWebhook(input({}))).toBeNull();
    expect(await verifyWebhook(input({ signatureV2: hmac(RAW) }))).toBeNull();
    expect(await verifyWebhook(input({ signature: hmac(CANONICAL) }))).toBeNull();
    expect(await verifyWebhook(input({ signature: createHmac("sha256", "other").update(RAW).digest("hex") }))).toBeNull();
    expect(await verifyWebhook(input({ signature: hmac(RAW), rawBody: RAW.replace("Approved", "Declined") }))).toBeNull();
    expect(await verifyWebhook(input({ signature: hmac(RAW), secret: undefined }))).toBeNull();
    expect(await verifyWebhook(input({ signature: hmac(""), secret: "" }))).toBeNull();
  });

  it("rejects a stale or missing timestamp", async () => {
    const signature = hmac(RAW);
    expect(await verifyWebhook(input({ signature, nowSec: NOW + 300 }))).not.toBeNull();
    expect(await verifyWebhook(input({ signature, nowSec: NOW + 301 }))).toBeNull();
    expect(await verifyWebhook(input({ signature, nowSec: NOW - 301 }))).toBeNull();
    expect(await verifyWebhook(input({ signature, timestamp: null }))).toBeNull();
    expect(await verifyWebhook(input({ signature, timestamp: "soon" }))).toBeNull();
  });
});

describe("webhook endpoint", () => {
  function request(raw: string, headers: Record<string, string>) {
    return new Request("https://remediation.blend.capital/api/didit/webhook", { method: "POST", body: raw, headers });
  }
  async function deliver(env: Env, didit: ReturnType<typeof fakeDidit>, raw: string, headers: Record<string, string>) {
    const res = await api.webhook(env, request(raw, headers), { didit: didit.client, nowMs: NOW * 1000 });
    return [res.status, await res.json()];
  }
  const event = (session: string, status: string) => JSON.stringify({ session_id: session, status, vendor_data: A, webhook_type: "status.updated", timestamp: NOW, event_id: "evt-9" });

  async function setup() {
    const env = { DB: makeDb(), DIDIT_MODE: "live", DIDIT_WEBHOOK_SECRET: SECRET };
    const didit = fakeDidit();
    await setSession(env.DB, A, "sess-1", "t0");
    didit.statuses.set("sess-1", "In Progress");
    return { env, didit };
  }

  it("401 on a bad signature, and nothing is read or stored", async () => {
    const { env, didit } = await setup();
    didit.statuses.set("sess-1", "Approved");
    const raw = event("sess-1", "Approved");
    expect(await deliver(env, didit, raw, { "x-timestamp": String(NOW), "x-signature": "00".repeat(32) })).toEqual([401, { error: "bad_signature" }]);
    expect(await deliver(env, didit, raw, { "x-timestamp": String(NOW - 301), "x-signature": hmac(raw) })).toEqual([401, { error: "bad_signature" }]);
    expect(didit.calls.decision).toBe(0);
    expect(await getClaim(env.DB, A)).toMatchObject({ state: "in_progress" });
  });

  it("stores what Didit's decision says, not what the body says", async () => {
    const { env, didit } = await setup();
    didit.statuses.set("sess-1", "In Review");
    const raw = event("sess-1", "Approved");
    expect(await deliver(env, didit, raw, { "x-timestamp": String(NOW), "x-signature-v2": hmac(canonicalJson(JSON.parse(raw))) })).toEqual([200, { ok: true }]);
    expect(await getClaim(env.DB, A)).toMatchObject({ state: "review" });
  });

  it("the same event twice counts one decline", async () => {
    const { env, didit } = await setup();
    didit.statuses.set("sess-1", "Declined");
    const raw = event("sess-1", "Declined");
    const headers = { "x-timestamp": String(NOW), "x-signature": hmac(raw) };
    expect(await deliver(env, didit, raw, headers)).toEqual([200, { ok: true }]);
    expect(await deliver(env, didit, raw, headers)).toEqual([200, { ok: true }]);
    expect(await getClaim(env.DB, A)).toMatchObject({ state: "declined", declined_count: 1 });
  });

  it("an older session of the address updates its history row, not the claim", async () => {
    const { env, didit } = await setup();
    await setSession(env.DB, A, "sess-2", "t1");
    didit.statuses.set("sess-1", "Approved");
    const raw = event("sess-1", "Approved");
    expect(await deliver(env, didit, raw, { "x-timestamp": String(NOW), "x-signature": hmac(raw) })).toEqual([200, { ok: true }]);
    expect(didit.calls.decision).toBe(1);
    expect(await getClaim(env.DB, A)).toMatchObject({ didit_session_id: "sess-2", state: "in_progress" });
    expect(env.DB.all("SELECT session_id, status FROM claim_sessions ORDER BY session_id")).toEqual([
      { session_id: "sess-1", status: "Approved" },
      { session_id: "sess-2", status: "Not Started" },
    ]);
  });

  it("ignores a session this site never created", async () => {
    const { env, didit } = await setup();
    didit.statuses.set("sess-x", "Approved");
    const raw = event("sess-x", "Approved");
    expect(await deliver(env, didit, raw, { "x-timestamp": String(NOW), "x-signature": hmac(raw) })).toEqual([200, { ok: true }]);
    expect(didit.calls.decision).toBe(0);
    expect(env.DB.all("SELECT session_id FROM claim_sessions")).toEqual([{ session_id: "sess-1" }]);
  });

  it("answers 500 without detail when the decision cannot be read, and the retry applies it", async () => {
    const { env, didit } = await setup();
    didit.statuses.delete("sess-1");
    const raw = event("sess-1", "Approved");
    const headers = { "x-timestamp": String(NOW), "x-signature": hmac(raw) };
    expect(await deliver(env, didit, raw, headers)).toEqual([500, { error: "internal" }]);
    expect(await getClaim(env.DB, A)).toMatchObject({ state: "in_progress" });
    // Didit sends the same event again once the decision can be read
    didit.statuses.set("sess-1", "Approved");
    expect(await deliver(env, didit, raw, headers)).toEqual([200, { ok: true }]);
    expect(await getClaim(env.DB, A)).toMatchObject({ state: "cleared" });
  });
});
