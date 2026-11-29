import { describe, expect, it } from "vitest";
import { collections, collectionSpecs } from "./collections";
import { buildValidator } from "./setup";

describe("collection catalogue", () => {
  it("requires userId on every user-scoped collection", () => {
    for (const spec of collectionSpecs.filter((s) => s.userScoped)) {
      expect(spec.required, spec.name).toContain("userId");
    }
  });

  it("uses unique collection and index names", () => {
    expect(new Set(collectionSpecs.map((s) => s.name)).size).toBe(collectionSpecs.length);
    for (const spec of collectionSpecs) {
      const names = spec.indexes.map((i) => i.name);
      expect(new Set(names).size, spec.name).toBe(names.length);
    }
  });

  it("dedupes notifications per user with a unique idempotency index", () => {
    const idx = collections.notifications.indexes.find((i) => i.name === "user_idempotency_unique");
    expect(idx?.unique).toBe(true);
  });

  it("dedupes assignments per provider record", () => {
    const idx = collections.assignments.indexes.find(
      (i) => i.name === "user_provider_assignment_unique",
    );
    expect(idx?.unique).toBe(true);
  });

  it("builds a validator that types userId as ObjectId", () => {
    const v = buildValidator(collections.assignments);
    expect(v.$jsonSchema.properties.userId).toEqual({ bsonType: "objectId" });
  });
});
