import { applyDecision, getClaimBySession } from "../server/claims";
import { isMockMode } from "../server/env";
import { error } from "../server/http";
import type { Fn } from "./types";

// Local stand-in for Didit's hosted flow. Refuses to run unless DIDIT_MODE=mock on a loopback address or a host in MOCK_ALLOWED_HOSTS.

const RESULTS: Record<string, string> = { approve: "Approved", decline: "Declined", review: "In Review" };

const page = (session: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mock identity check</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem; }
button { font: inherit; padding: .5rem 1rem; margin-right: .5rem; }
code { word-break: break-all; }
</style>
</head>
<body>
<h1>Mock identity check</h1>
<p>Local development only. No identity provider is contacted.</p>
<p>Session <code>${session}</code></p>
<form method="post" action="/mock-didit">
<input type="hidden" name="session" value="${session}">
<button name="result" value="approve">Approve</button>
<button name="result" value="decline">Decline</button>
<button name="result" value="review">Review</button>
</form>
</body>
</html>`;

const SESSION = /^mock-[0-9a-f-]{36}$/;

export const onRequestGet: Fn = async ({ env, request }) => {
  if (!isMockMode(env, request.url)) return error("not_found", 404);
  const session = new URL(request.url).searchParams.get("session") ?? "";
  if (!SESSION.test(session) || !(await getClaimBySession(env.DB, session))) return error("unknown_session", 404);
  return new Response(page(session), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};

export const onRequestPost: Fn = async ({ env, request }) => {
  if (!isMockMode(env, request.url)) return error("not_found", 404);
  const form = await request.formData();
  const session = String(form.get("session") ?? "");
  const result = String(form.get("result") ?? "");
  const status = Object.hasOwn(RESULTS, result) ? RESULTS[result] : undefined;
  if (!SESSION.test(session) || !status) return error("bad_request", 400);
  if (!(await applyDecision(env.DB, session, status))) return error("unknown_session", 404);
  // Same shape as Didit's return: the status is one of the three fixed values above, never user text.
  const query = new URLSearchParams({ verificationSessionId: session, status });
  return new Response(null, { status: 303, headers: { location: `/done?${query}` } });
};
