import { challenge } from "../../server/api";
import type { Fn } from "../types";

export const onRequestPost: Fn = ({ env, request }) => challenge(env, request);
