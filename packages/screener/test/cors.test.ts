import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// The allowlist is read when the app module loads, so each test imports a fresh copy.
async function allowedOriginFor(origin: string) {
  const { app } = await import("@/app.js");
  const response = await app.request("http://test/api/", { headers: { Origin: origin } });

  return response.headers.get("Access-Control-Allow-Origin");
}

it("does not let other origins read the unauthenticated API by default", async () => {
  vi.stubEnv("CORS_ALLOWED_ORIGINS", "");

  expect(await allowedOriginFor("https://elsewhere.example")).toBeNull();
});

it("allows exactly the origins listed in CORS_ALLOWED_ORIGINS", async () => {
  vi.stubEnv("CORS_ALLOWED_ORIGINS", "https://app.example, https://admin.example,");

  expect(await allowedOriginFor("https://app.example")).toBe("https://app.example");
  expect(await allowedOriginFor("https://admin.example")).toBe("https://admin.example");
  expect(await allowedOriginFor("https://elsewhere.example")).toBeNull();
});
