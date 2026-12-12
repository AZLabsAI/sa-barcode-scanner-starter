import { expect, it, vi } from "vitest";
import { authorize, budget } from "./guard";

it("fails closed when unconfigured, rejects wrong credentials and caps usage", () => {
  try {
    vi.stubEnv("GROCERY_STARTER_PASSWORD", "");
    expect(authorize(null)).toBe(503);
    vi.stubEnv("GROCERY_STARTER_PASSWORD", "local-test-only-password");
    expect(authorize("wrong")).toBe(401);
    expect(authorize("local-test-only-password")).toBe(200);
    const consume = budget(1, 3);
    expect(consume(2, 0)).toBe(true);
    expect(consume(1, 1)).toBe(false);
    expect(consume(2, 60000)).toBe(false);
    expect(consume(1, 60000)).toBe(true);
    expect(consume(1, 86400000)).toBe(true);
  } finally {
    vi.unstubAllEnvs();
  }
});
