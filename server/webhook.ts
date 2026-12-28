import { applyDecision, getClaimBySession, getSession } from "./claims";
import type { DiditClient } from "./didit";
import type { Db } from "./env";

export const MAX_TIMESTAMP_SKEW_SECONDS = 300;

/** Keys sorted recursively, compact separators, non-ASCII left as is, whole-valued floats as integers. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface WebhookInput {
  rawBody: string;
  timestamp: string | null;
  signatureV2: string | null;
  signature: string | null;
  secret: string | undefined;
  nowSec: number;
}

/** The parsed body when one of the two signatures matches and both the header and the signed body timestamp are fresh; otherwise null. */
export async function verifyWebhook(input: WebhookInput): Promise<Record<string, unknown> | null> {
  if (!input.secret) return null;
  if (!input.timestamp || !/^\d{1,12}$/.test(input.timestamp)) return null;
  if (Math.abs(input.nowSec - Number(input.timestamp)) > MAX_TIMESTAMP_SKEW_SECONDS) return null;

  let body: unknown = undefined;
  try {
    body = JSON.parse(input.rawBody);
  } catch {
    // only the raw-body signature can match
  }
  const isObject = body !== null && typeof body === "object" && !Array.isArray(body);

  let ok = false;
  if (input.signatureV2 && isObject) {
    ok = constantTimeEqual(await hmacSha256Hex(input.secret, canonicalJson(body)), input.signatureV2);
  }
  if (!ok && input.signature) {
    ok = constantTimeEqual(await hmacSha256Hex(input.secret, input.rawBody), input.signature.toLowerCase());
  }
  if (!ok || !isObject) return null;
  // The header is not covered by the signature, the body's own timestamp is:
  // without this an old signed body could be sent again with a new header.
  const signedAt = (body as Record<string, unknown>).timestamp;
  if (typeof signedAt !== "number" || Math.abs(input.nowSec - signedAt) > MAX_TIMESTAMP_SKEW_SECONDS) return null;
  return body as Record<string, unknown>;
}

/**
 * After a verified webhook: the body only names the session. The decision is
 * read from Didit and stored for a session this site created. Only an
 * address's current session moves its claim; an older one updates its history.
 */
export async function handleWebhookEvent(db: Db, didit: DiditClient, body: Record<string, unknown>, mode?: string): Promise<void> {
  // Didit marks each event "sandbox" or "live"; an event from the other one is not ours.
  if ((mode === "sandbox" || mode === "live") && body.environment !== undefined && body.environment !== mode) return;
  const sessionId = body.session_id;
  if (typeof sessionId !== "string" || sessionId === "") return;
  const address = (await getClaimBySession(db, sessionId))?.address ?? (await getSession(db, sessionId))?.address;
  if (!address) return;
  const status = await didit.getDecisionStatus(sessionId, address);
  await applyDecision(db, sessionId, status);
}
