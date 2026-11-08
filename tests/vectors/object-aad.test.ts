import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  generationIdSchema,
  objectAad,
  objectIdSchema,
  vaultIdSchema,
} from "../../src/core/crypto/protocol";

const vectors = JSON.parse(
  readFileSync(new URL("./crypto-v1.json", import.meta.url), "utf8"),
) as {
  objectAad: {
    vaultId: string;
    generationId: string;
    objectId: string;
    kind: "record" | "folder";
    revision: number;
    utf8Hex: string;
  };
};

describe("object associated-data encoding", () => {
  it("matches the shared protocol fixture byte for byte", () => {
    const vector = vectors.objectAad;
    const aad = objectAad({
      vaultId: vaultIdSchema.parse(vector.vaultId),
      generationId: generationIdSchema.parse(vector.generationId),
      objectId: objectIdSchema.parse(vector.objectId),
      kind: vector.kind,
      revision: vector.revision,
    });
    expect(
      Array.from(aad, (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ).toBe(vector.utf8Hex);
  });
});
