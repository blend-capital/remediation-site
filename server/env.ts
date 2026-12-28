/** Minimal structural view of D1, so the modules run against D1 and against the test fake. */
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Db {
  prepare(sql: string): Stmt;
}

export interface Env {
  DB: Db;
  DIDIT_MODE?: string;
  DIDIT_API_KEY?: string;
  DIDIT_WEBHOOK_SECRET?: string;
  DIDIT_WORKFLOW_ID?: string;
  CHALLENGE_SIGNING_SECRET?: string;
  NETWORK_PASSPHRASE?: string;
  HOME_DOMAIN?: string;
  HORIZON_URL?: string;
  CONTACT_EMAIL?: string;
  MAX_DECLINED_ATTEMPTS?: string;
  SITE_URL?: string;
  /** Comma-separated other origins this same site answers on (for example its pages.dev address). */
  SITE_URL_ALIASES?: string;
  /** Comma-separated extra hostnames mock mode may answer on, for testing through a tunnel. Never set in production. */
  MOCK_ALLOWED_HOSTS?: string;
}

export function need(env: Env, key: Exclude<keyof Env, "DB">): string {
  const v = env[key];
  if (typeof v !== "string" || v === "") throw new Error(`missing config ${key}`);
  return v;
}

export function maxDeclinedAttempts(env: Env): number {
  const n = Number(env.MAX_DECLINED_ATTEMPTS ?? "3");
  if (!Number.isInteger(n) || n < 1) throw new Error("bad MAX_DECLINED_ATTEMPTS");
  return n;
}

/**
 * Mock mode is for local development: it must be asked for and the request must be to a local host,
 * or to a host named in MOCK_ALLOWED_HOSTS.
 */
export function isMockMode(env: Env, requestUrl: string): boolean {
  if (env.DIDIT_MODE !== "mock") return false;
  const host = new URL(requestUrl).hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return true;
  const extra = (env.MOCK_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return extra.includes(host);
}
