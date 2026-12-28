import { entitlement } from "../../../server/api";
import type { Fn } from "../../types";

// The payout lookup is public data and takes no credentials, so other sites
// (the Blend app's banner) may read it. No other route allows cross-origin reads.
export const onRequestGet: Fn<"address"> = async ({ env, params }) => {
  const res = await entitlement(env, String(params.address));
  const headers = new Headers(res.headers);
  headers.set("access-control-allow-origin", "*");
  return new Response(res.body, { status: res.status, headers });
};
