import type { VercelRequest, VercelResponse } from "@vercel/node";
import { authorize, denied } from "./guard";

const areas = new Set(["western-cape", "gauteng", "kwazulu-natal", "eastern-cape", "free-state",
  "limpopo", "mpumalanga", "north-west", "northern-cape"]);

function canonicalBarcode(raw: string) {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^(?:\d{8}|\d{12,14})$/.test(digits)) return null;
  const sum = [...digits].reverse().reduce((n, x, i) => n + Number(x) * (i % 2 ? 3 : 1), 0);
  if (sum % 10) return null;
  const code = digits.length === 12 ? "0" + digits : digits.replace(/^0(?=\d{13}$)/, "");
  const prefix = code.length === 14 ? code.slice(1) : code;
  if (code.length === 8 ? /^[02]/.test(code) : /^(02|04|2)/.test(prefix)) return null;
  return code;
}

export function proxy(route: "barcode" | "compare") {
  return async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") return res.status(405).end();
    const { area = "western-cape", q, ean } = req.query;
    if (typeof area !== "string" || !areas.has(area)) return res.status(400).json({ error: { message: "Invalid area." } });
    const code = typeof ean === "string" && ean.length <= 30 ? canonicalBarcode(ean) : null;
    const query = typeof q === "string" ? q.trim() : "";
    if (route === "barcode" ? !code : !query || query.length > 80) {
      return res.status(400).json({ error: { message: "Invalid barcode or search query." } });
    }
    const key = process.env.GROCERY_API_KEY?.trim();
    const password = req.headers["x-starter-password"];
    const status = key ? authorize(typeof password === "string" ? password : null) : 503;
    if (status !== 200) return res.status(status).json(denied(status));
    try {
      const base = process.env.GROCERY_API_BASE_URL?.trim() || "https://azlabs.ai/api/v1/grocery";
      const url = new URL(base.replace(/\/+$/, "") + (route === "barcode" ? "/barcode/" + code : "/compare"));
      if (url.protocol !== "https:") throw new Error("HTTPS required");
      url.searchParams.set("area", area);
      if (route === "compare") {
        url.searchParams.set("q", query);
        url.searchParams.set("limit", "5");
      }
      const response = await fetch(url, {
        headers: { Authorization: "Bearer " + key, Accept: "application/json" },
        signal: AbortSignal.timeout(8000), redirect: "error",
      });
      for (const name of ["X-AZL-RateLimit-Limit", "X-AZL-RateLimit-Remaining", "X-AZL-Monthly-Remaining",
        "X-AZL-Credits-Refunded", "Retry-After"]) {
        const value = response.headers.get(name);
        if (value !== null) res.setHeader(name, value);
      }
      if (!response.ok) return res.status(response.status).json({ error: { message: "Grocery lookup unavailable." } });
      const data = await response.json();
      if (!Array.isArray(data?.matches) || !data.errors || (route === "barcode" && typeof data.found !== "boolean")) {
        throw new Error("Invalid response");
      }
      return res.status(200).json(data);
    } catch {
      return res.status(502).json({ error: { message: "Grocery lookup unavailable." } });
    }
  };
}
