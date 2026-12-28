import { error } from "../../server/http";
import type { Fn } from "../types";

export const onRequest: Fn = () => error("not_found", 404);
