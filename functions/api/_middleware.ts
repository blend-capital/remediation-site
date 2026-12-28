import { error } from "../../server/http";
import type { Fn } from "../types";

/** Unexpected failures become a JSON 500. Only the error message is logged, never the request. */
export const onRequest: Fn = async (context) => {
  try {
    return await context.next();
  } catch (e) {
    console.error("unhandled:", e instanceof Error ? e.message : "unknown error");
    return error("internal", 500);
  }
};
