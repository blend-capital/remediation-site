import { getClaim, getClaimBySession, type State } from "./claims";
import { isMockMode, type Db, type Env } from "./env";

export interface DiditSession {
  session_id: string;
  url: string;
}

export interface DiditClient {
  /** Creates a session for the address, or gets its unfinished one again. */
  createSession(address: string): Promise<DiditSession>;
  /**
   * The session's current decision status, one of Didit's exact status strings.
   * Fails when Didit says the session belongs to another address.
   */
  getDecisionStatus(sessionId: string, address: string): Promise<string>;
}

export class DiditError extends Error {}

const BASE = "https://verification.didit.me";

/**
 * Where Didit sends the claimant back: the host the claimant is on when it is
 * SITE_URL or one of SITE_URL_ALIASES, otherwise SITE_URL. The wallet session
 * lives in the browser per host, so the return has to land on the same one.
 */
export function returnBase(env: Env, requestUrl?: string): string {
  const site = (env.SITE_URL ?? "").replace(/\/+$/, "");
  if (!requestUrl) return site;
  const allowed = [site, ...(env.SITE_URL_ALIASES ?? "").split(",").map((u) => u.trim().replace(/\/+$/, ""))].filter(Boolean);
  let origin: string;
  try {
    origin = new URL(requestUrl).origin;
  } catch {
    return site;
  }
  return allowed.includes(origin) ? origin : site;
}

export function realDidit(env: Env, fetchFn: typeof fetch = fetch, requestUrl?: string, timeoutMs = 10000): DiditClient {
  const apiKey = env.DIDIT_API_KEY;
  const workflowId = env.DIDIT_WORKFLOW_ID;
  const siteUrl = env.SITE_URL;
  if (!apiKey || !workflowId || !siteUrl) throw new DiditError("Didit is not configured");
  // A test key behind the live site would let anyone pick "approve" in Didit's sandbox.
  if (env.DIDIT_MODE === "live" && apiKey.startsWith("sk_test_")) throw new DiditError("live mode with a test key");
  if (env.DIDIT_MODE === "sandbox" && apiKey.startsWith("sk_live_")) throw new DiditError("sandbox mode with a live key");

  const call = async (path: string, init: RequestInit): Promise<any> => {
    let res: Response;
    try {
      res = await fetchFn(`${BASE}${path}`, {
        ...init,
        headers: { "x-api-key": apiKey, accept: "application/json", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new DiditError("Didit unreachable");
    }
    if (!res.ok) throw new DiditError(`Didit status ${res.status}`);
    try {
      return await res.json();
    } catch {
      throw new DiditError("Didit answer is not JSON");
    }
  };

  return {
    async createSession(address) {
      const body = await call("/v3/session/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workflow_id: workflowId, vendor_data: address, callback: `${returnBase(env, requestUrl)}/done` }),
      });
      if (typeof body?.session_id !== "string" || typeof body?.url !== "string") throw new DiditError("Didit session has no id or url");
      return { session_id: body.session_id, url: body.url };
    },
    async getDecisionStatus(sessionId, address) {
      const body = await call(`/v3/session/${encodeURIComponent(sessionId)}/decision/`, { method: "GET" });
      if (typeof body?.status !== "string") throw new DiditError("Didit decision has no status");
      if (body.vendor_data !== address) throw new DiditError("Didit session belongs to another address");
      return body.status;
    },
  };
}

const MOCK_STATUS: Record<State, string> = { in_progress: "In Progress", cleared: "Approved", review: "In Review", declined: "Declined" };

/** Local stand-in: sessions are local ids kept only in the site's own tables. */
export function mockDidit(db: Db): DiditClient {
  return {
    async createSession(address) {
      const claim = await getClaim(db, address);
      const id = claim?.state === "in_progress" && claim.didit_session_id ? claim.didit_session_id : `mock-${crypto.randomUUID()}`;
      return { session_id: id, url: `/mock-didit?session=${id}` };
    },
    async getDecisionStatus(sessionId) {
      const claim = await getClaimBySession(db, sessionId);
      return claim ? MOCK_STATUS[claim.state] : "Not Started";
    },
  };
}

export function getDidit(env: Env, requestUrl: string, timeoutMs?: number): DiditClient {
  if (env.DIDIT_MODE === "mock") {
    if (!isMockMode(env, requestUrl)) throw new DiditError("mock mode is local only");
    return mockDidit(env.DB);
  }
  if (env.DIDIT_MODE === "sandbox" || env.DIDIT_MODE === "live") return realDidit(env, fetch, requestUrl, timeoutMs);
  throw new DiditError(`unknown DIDIT_MODE`);
}

