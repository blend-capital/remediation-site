import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import * as api from "../server/api";
import { getClaim, setSession } from "../server/claims";
import { DiditError, realDidit, returnBase } from "../server/didit";
import type { Env } from "../server/env";
import { verifyWebhook } from "../server/webhook";
import { fakeDidit, makeDb } from "./helpers";

const A = "GDY3NCCBD5RD2M3EK7HXNCT2BPACLECGFWWZPZLUTF2KDZ3S3NZ36GJL";
const B = "GDHPCIS65DNQGRRJ6FC4SGXWD5YGZWSXY76Q4HFD6724QOI2WXLUQB7J";
const base = { DB: makeDb(), DIDIT_WORKFLOW_ID: "wf", SITE_URL: "https://site.example.test" };
const answering = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

describe("Didit client", () => {
  it("refuses a decision for a session that belongs to another address", async () => {
    const didit = realDidit({ ...base, DIDIT_MODE: "sandbox", DIDIT_API_KEY: "k" }, answering({ status: "Approved", vendor_data: B }));
    await expect(didit.getDecisionStatus("s1", A)).rejects.toThrow(DiditError);
    expect(await didit.getDecisionStatus("s1", B)).toBe("Approved");
  });

  it("refuses a test key in live mode and a live key in sandbox mode", () => {
    expect(() => realDidit({ ...base, DIDIT_MODE: "live", DIDIT_API_KEY: "sk_test_x" })).toThrow(/test key/);
    expect(() => realDidit({ ...base, DIDIT_MODE: "sandbox", DIDIT_API_KEY: "sk_live_x" })).toThrow(/live key/);
  });
});

describe("return address after Didit", () => {
  const env = { ...base, SITE_URL: "https://site.example.test/", SITE_URL_ALIASES: "https://alias.example.test" };
  it("keeps the claimant on the host they came from when it is a known one", () => {
    expect(returnBase(env, "https://alias.example.test/api/verify")).toBe("https://alias.example.test");
    expect(returnBase(env, "https://site.example.test/api/verify")).toBe("https://site.example.test");
  });
  it("falls back to SITE_URL for an unknown host or no request", () => {
    expect(returnBase(env, "https://evil.example.test/api/verify")).toBe("https://site.example.test");
    expect(returnBase(env)).toBe("https://site.example.test");
    expect(returnBase({ ...base }, "https://alias.example.test/x")).toBe("https://site.example.test");
  });
  it("sends that address to Didit as the callback", async () => {
    let sent: any;
    const f = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ session_id: "s", url: "https://verify.example.test/s" }), { status: 200 });
    }) as unknown as typeof fetch;
    await realDidit({ ...env, DIDIT_MODE: "sandbox", DIDIT_API_KEY: "k" }, f, "https://alias.example.test/api/verify").createSession(A);
    expect(sent.callback).toBe("https://alias.example.test/done");
  });
});

describe("webhook replay", () => {
  it("rejects an old signed body sent again with a new timestamp header", async () => {
    const secret = "whsec";
    const raw = JSON.stringify({ session_id: "s", status: "Approved", timestamp: 1_800_000_000 });
    const signature = createHmac("sha256", secret).update(raw).digest("hex");
    const input = { rawBody: raw, signatureV2: null, signature, secret };
    expect(await verifyWebhook({ ...input, timestamp: "1800000000", nowSec: 1_800_000_010 })).not.toBeNull();
    expect(await verifyWebhook({ ...input, timestamp: "1800009000", nowSec: 1_800_009_000 })).toBeNull();
    const noStamp = JSON.stringify({ session_id: "s" });
    expect(await verifyWebhook({ rawBody: noStamp, signatureV2: null, signature: createHmac("sha256", secret).update(noStamp).digest("hex"), secret, timestamp: "1800000000", nowSec: 1_800_000_000 })).toBeNull();
  });
});

describe("webhook environment", () => {
  const SECRET = "whsec";
  const NOW = 1_800_000_000;
  async function deliver(mode: string, environment: string) {
    const env: Env = { DB: makeDb(), DIDIT_MODE: mode, DIDIT_WEBHOOK_SECRET: SECRET };
    const didit = fakeDidit();
    await setSession(env.DB, A, "sess-1", "t0");
    didit.statuses.set("sess-1", "Approved");
    const raw = JSON.stringify({ session_id: "sess-1", status: "Approved", webhook_type: "status.updated", timestamp: NOW, environment });
    const headers = { "x-timestamp": String(NOW), "x-signature": createHmac("sha256", SECRET).update(raw).digest("hex") };
    const req = new Request("https://site.example.test/api/didit/webhook", { method: "POST", body: raw, headers });
    const res = await api.webhook(env, req, { didit: didit.client, nowMs: NOW * 1000 });
    return { status: res.status, state: (await getClaim(env.DB, A))?.state, asked: didit.calls.decision };
  }

  it("applies an event from its own environment", async () => {
    expect(await deliver("sandbox", "sandbox")).toEqual({ status: 200, state: "cleared", asked: 1 });
    expect(await deliver("live", "live")).toEqual({ status: 200, state: "cleared", asked: 1 });
  });

  it("answers 200 and applies nothing for the other environment", async () => {
    expect(await deliver("live", "sandbox")).toEqual({ status: 200, state: "in_progress", asked: 0 });
    expect(await deliver("sandbox", "live")).toEqual({ status: 200, state: "in_progress", asked: 0 });
  });
});
