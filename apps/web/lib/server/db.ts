import "server-only";
import { getDb } from "@acadely/database";
import type { Db } from "mongodb";
import { serverEnv } from "./env";

export function appDb(): Promise<Db> {
  const env = serverEnv();
  return getDb(env.MONGODB_URI, env.MONGODB_DB);
}
