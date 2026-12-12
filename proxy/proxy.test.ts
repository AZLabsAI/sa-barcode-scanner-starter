import type { VercelRequest, VercelResponse } from "@vercel/node";
import { afterEach, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("checks credentials and GS1 digits before spending, then forwards area without exposing the API key", async () => {
  const password = "fixture-starter-password";
  vi.stubEnv("GROCERY_API_KEY", "server-key");
  vi.stubEnv("GROCERY_STARTER_PASSWORD", password);
  vi.stubEnv("GROCERY_API_BASE_URL", "");
  const fetch = vi.fn(async () => Response.json({ found: false, matches: [], errors: {} }));
  vi.stubGlobal("fetch", fetch);
  const status = vi.fn().mockReturnThis();
  const json = vi.fn();
  const res = { status, json, setHeader: vi.fn() } as unknown as VercelResponse;
  const req = { method: "GET", query: { area: "gauteng", ean: "5449000009067" }, headers: {} } as VercelRequest;
  await proxy("barcode")(req, res);
  expect(status).toHaveBeenLastCalledWith(401);
  req.headers["x-starter-password"] = password;
  req.query.ean = "5449000009068";
  await proxy("barcode")(req, res);
  expect(status).toHaveBeenLastCalledWith(400);
  expect(fetch).not.toHaveBeenCalled();
  req.query.ean = "5449000009067";
  await proxy("barcode")(req, res);
  expect(status).toHaveBeenLastCalledWith(200);
  expect(fetch).toHaveBeenCalledWith(new URL("https://azlabs.ai/api/v1/grocery/barcode/5449000009067?area=gauteng"),
    expect.objectContaining({ redirect: "error", signal: expect.any(AbortSignal) }));
  expect(JSON.stringify(json.mock.calls)).not.toContain("server-key");
});
