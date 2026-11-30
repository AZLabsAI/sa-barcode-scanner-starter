import type { VercelRequest, VercelResponse } from "@vercel/node";

const DEFAULT_API_BASE = "https://azlabs.ai/api/v1/grocery";
const ALLOWED_AREAS = new Set([
  "western-cape",
  "gauteng",
  "kwazulu-natal",
  "eastern-cape",
  "free-state",
  "limpopo",
  "mpumalanga",
  "north-west",
  "northern-cape",
]);

const FORWARDED_HEADERS = [
  "X-AZL-RateLimit-Limit",
  "X-AZL-RateLimit-Remaining",
  "X-AZL-Monthly-Remaining",
  "X-AZL-Credits-Refunded",
  "Retry-After",
] as const;

function applyCors(res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Expose-Headers", FORWARDED_HEADERS.join(", "));
}

function firstQueryValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: { code: "method_not_allowed", message: "Use GET /api/compare?q=..." } });
  }

  const query = firstQueryValue(req.query.q).trim();
  if (!query || query.length > 80) {
    return res.status(400).json({
      error: { code: "invalid_query", message: "Provide a product search query between 1 and 80 characters in ?q=..." },
    });
  }

  const rawArea = firstQueryValue(req.query.area).trim().toLowerCase();
  const area = ALLOWED_AREAS.has(rawArea) ? rawArea : "western-cape";
  const rawLimit = Number.parseInt(firstQueryValue(req.query.limit), 10);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(20, rawLimit)) : 5;

  const apiKey = process.env.GROCERY_API_KEY?.trim();
  if (!apiKey) {
    return res.status(503).json({
      error: {
        code: "missing_api_key",
        message: "GROCERY_API_KEY is not configured on the proxy server. Set it in Vercel Environment Variables.",
      },
    });
  }

  const baseUrl = (process.env.GROCERY_API_BASE_URL?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
  const upstreamUrl = new URL(`${baseUrl}/compare`);
  upstreamUrl.searchParams.set("q", query);
  upstreamUrl.searchParams.set("area", area);
  upstreamUrl.searchParams.set("limit", String(limit));

  try {
    const upstream = await fetch(upstreamUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    });

    for (const headerName of FORWARDED_HEADERS) {
      const value = upstream.headers.get(headerName);
      if (value !== null) {
        res.setHeader(headerName, value);
      }
    }

    const body = await upstream.json().catch(() => ({
      error: { code: "invalid_upstream_json", message: "Unexpected non-JSON response from Grocery API." },
    }));

    return res.status(upstream.status).json(body);
  } catch {
    return res.status(502).json({
      error: { code: "upstream_unreachable", message: "Could not reach https://azlabs.ai/api/v1/grocery." },
    });
  }
}
