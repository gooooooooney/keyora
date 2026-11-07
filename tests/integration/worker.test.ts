import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("Worker API", () => {
  it("serves a real health response in the Workers runtime", async () => {
    const response = await exports.default.fetch(
      "https://keyora.test/api/health",
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", service: "keyora" });
  });

  it.each(["/api/missing", "/api", "/api/health/deeper"])(
    "returns JSON 404 for %s even with navigation headers",
    async (path) => {
      const response = await exports.default.fetch(
        `https://keyora.test${path}`,
        {
          headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate" },
        },
      );
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain(
        "application/json",
      );
      expect(await response.json()).toEqual({
        error: { code: "NOT_FOUND", message: "接口不存在" },
      });
    },
  );

  it("does not expose a mock authentication endpoint", async () => {
    const response = await exports.default.fetch(
      "https://keyora.test/api/v1/auth/login",
      { method: "POST" },
    );
    expect(response.status).toBe(404);
  });
});
