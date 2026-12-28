// API client for the three calls the page makes.

export type EntitlementResponse =
  | {
      address: string;
      payable: true;
      payout_usdc: string;
      contact_email: string;
    }
  | { address: string; payable: false; contact_email: string };

export interface ChallengeResponse {
  xdr: string;
  network_passphrase: string;
  expires_at: string;
}

export type VerifyState =
  "verification_required" | "under_review" | "cleared" | "needs_review";

export interface VerifyResponse {
  address: string;
  state: VerifyState;
  didit_url?: string;
  previous_declined?: boolean;
  contact_email: string;
}

const KNOWN_CODES = [
  "invalid_address",
  "not_payable",
  "invalid_challenge",
  "expired",
  "bad_signature",
  "didit_unavailable",
  "horizon_unavailable",
] as const;

/** Error codes of the contract, plus two the client produces itself. */
export type ApiErrorCode = (typeof KNOWN_CODES)[number] | "network" | "unknown";

export class ApiError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
    this.name = "ApiError";
  }
}

export interface Api {
  entitlement(address: string): Promise<EntitlementResponse>;
  challenge(address: string): Promise<ChallengeResponse>;
  verify(xdr: string): Promise<VerifyResponse>;
}

const REQUEST_TIMEOUT_MS = 20_000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "omit",
      cache: "no-store",
      // A stalled connection must end in an error the user can retry, not an endless spinner.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError("network");
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiError("unknown");
  }
  if (!res.ok) {
    const code = (body as { error?: unknown } | null)?.error;
    throw new ApiError(KNOWN_CODES.find((c) => c === code) ?? "unknown");
  }
  return body as T;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const realApi: Api = {
  entitlement: (address) =>
    request(`/api/entitlement/${encodeURIComponent(address)}`),
  challenge: (address) => post("/api/challenge", { address }),
  verify: (xdr) => post("/api/verify", { xdr }),
};

// Dev-only mock. The condition is replaced at build time, so without
// VITE_API_MOCK=1 the import below is dead code and no mock chunk is emitted.
let mockApi: Promise<Api> | undefined;
function getApi(): Promise<Api> {
  if (import.meta.env.VITE_API_MOCK === "1") {
    mockApi ??= import("./mock/mockApi").then((m) => m.mockApi);
    return mockApi;
  }
  return Promise.resolve(realApi);
}

export const api: Api = {
  entitlement: async (address) => (await getApi()).entitlement(address),
  challenge: async (address) => (await getApi()).challenge(address),
  verify: async (xdr) => (await getApi()).verify(xdr),
};
