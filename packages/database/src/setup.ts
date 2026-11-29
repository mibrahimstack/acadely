import type { Db, Document } from "mongodb";
import { collectionSpecs, type CollectionSpec } from "./collections";

/** Baseline $jsonSchema validator: required fields, and userId must be an ObjectId. */
export function buildValidator(spec: CollectionSpec): Document {
  const properties: Document = {};
  if (spec.userScoped) properties.userId = { bsonType: "objectId" };
  return { $jsonSchema: { bsonType: "object", required: [...spec.required], properties } };
}

/**
 * Idempotent. Creates missing collections, re-applies validators to existing
 * ones (collMod) and creates indexes (a no-op for identical existing indexes).
 */
export async function ensureDatabase(db: Db): Promise<{ created: string[]; updated: string[] }> {
  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name),
  );
  const created: string[] = [];
  const updated: string[] = [];

  for (const spec of collectionSpecs) {
    const options = {
      validator: buildValidator(spec),
      validationLevel: "strict",
      validationAction: "error",
    } as const;
    if (existing.has(spec.name)) {
      await db.command({ collMod: spec.name, ...options });
      updated.push(spec.name);
    } else {
      await db.createCollection(spec.name, options);
      created.push(spec.name);
    }
    if (spec.indexes.length > 0) await db.collection(spec.name).createIndexes([...spec.indexes]);
  }
  return { created, updated };
}
