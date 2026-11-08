import { expect, it } from "vitest";
import {
  expectedProtocolResults,
  protocolRejections,
  protocolResults,
} from "./protocol-results";

it("decrypts independently generated master, recovery, object and backup vectors", async () => {
  expect(await protocolResults()).toEqual(expectedProtocolResults);
  expect(await protocolRejections()).toEqual([true, true, true, true, true]);
}, 30_000);
