import type { Env as ServerEnv } from "../server/env";

export type Env = Omit<ServerEnv, "DB"> & { DB: D1Database };
export type Fn<P extends string = never> = PagesFunction<Env, P>;
