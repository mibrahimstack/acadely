/* eslint-disable no-console -- CLI script: console output is its interface. */
import { parseServerEnv } from "@acadely/validation";
import { closeMongo, getDb } from "../client";
import { ensureDatabase } from "../setup";

const env = parseServerEnv(process.env);
const db = await getDb(env.MONGODB_URI, env.MONGODB_DB);
const result = await ensureDatabase(db);
console.log(
  `Database "${env.MONGODB_DB}": created ${result.created.length}, updated ${result.updated.length} collections.`,
);
await closeMongo();
