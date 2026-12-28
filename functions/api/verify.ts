import { verify } from "../../server/api";
import type { Fn } from "../types";

export const onRequestPost: Fn = ({ env, request }) => verify(env, request);
