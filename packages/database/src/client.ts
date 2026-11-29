import { MongoClient, type Db } from "mongodb";

/**
 * One MongoClient per process. In Next.js dev mode modules are re-evaluated on
 * hot reload, so the client is cached on globalThis to avoid leaking pools.
 */
const globalForMongo = globalThis as unknown as { __acadelyMongo?: Promise<MongoClient> };

export function getMongoClient(uri: string): Promise<MongoClient> {
  globalForMongo.__acadelyMongo ??= new MongoClient(uri, {
    appName: "acadely",
    serverSelectionTimeoutMS: 5_000,
  }).connect();
  return globalForMongo.__acadelyMongo;
}

export async function getDb(uri: string, dbName: string): Promise<Db> {
  return (await getMongoClient(uri)).db(dbName);
}

/** Returns true when the server answers a ping. Never throws. */
export async function pingMongo(uri: string, dbName: string): Promise<boolean> {
  try {
    const db = await getDb(uri, dbName);
    await db.command({ ping: 1 });
    return true;
  } catch {
    // Reset so the next call retries the connection instead of reusing a rejected promise.
    globalForMongo.__acadelyMongo = undefined;
    return false;
  }
}

export async function closeMongo(): Promise<void> {
  const pending = globalForMongo.__acadelyMongo;
  globalForMongo.__acadelyMongo = undefined;
  if (pending) await (await pending).close();
}
