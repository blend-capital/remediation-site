import { webhook } from "../../../server/api";
import type { Fn } from "../../types";

export const onRequestPost: Fn = ({ env, request }) => webhook(env, request);
