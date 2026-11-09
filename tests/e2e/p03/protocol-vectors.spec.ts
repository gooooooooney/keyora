import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { expectedProtocolResults } from "../../vectors/protocol-results";

test("decrypts the independent complete protocol vectors in the browser", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const bundle = await build({
    entryPoints: ["tests/vectors/protocol-results.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
  });
  const module = bundle.outputFiles[0];
  if (!module) throw new Error("Protocol vector browser bundle is missing.");
  await page.route("**/p03-vector-harness.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: module.text }),
  );
  await page.goto("/");
  const result: unknown = await page.evaluate(async () => {
    const url = new URL("/p03-vector-harness.js", location.href).href;
    const module = await import(url);
    return {
      values: await module.protocolResults(),
      rejections: await module.protocolRejections(),
    };
  });
  expect(result).toEqual({
    values: expectedProtocolResults,
    rejections: [true, true, true, true, true],
  });
});
