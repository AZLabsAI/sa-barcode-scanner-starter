import { extractQuotaHeaders, validateBarcode } from "./barcode";
import { buildDemoBarcodeResponse, buildDemoNameFallbackResponse } from "./demo";
import type { AreaSlug, BarcodeResponse, CompareResponse, QuotaHeaders } from "./types";

const DIRECT_API_BASE = "https://azlabs.ai/api/v1/grocery";

export type ApiConnectionMode = "proxy" | "direct-dev" | "demo";

export function getConnectionMode(): {
  mode: ApiConnectionMode;
  proxyBaseUrl: string | null;
  directApiKey: string | null;
} {
  const proxyBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, "") || null;
  if (proxyBaseUrl) {
    return { mode: "proxy", proxyBaseUrl, directApiKey: null };
  }
  const directApiKey = process.env.EXPO_PUBLIC_GROCERY_API_KEY?.trim() || null;
  if (directApiKey) {
    return { mode: "direct-dev", proxyBaseUrl: null, directApiKey };
  }
  return { mode: "demo", proxyBaseUrl: null, directApiKey: null };
}

export async function lookupBarcodePrice(
  rawCode: string,
  area: AreaSlug,
): Promise<{ mode: ApiConnectionMode; data: BarcodeResponse; quota: QuotaHeaders }> {
  const validated = validateBarcode(rawCode);
  if (!validated.ok) {
    throw new Error(validated.reason);
  }

  const conn = getConnectionMode();
  if (conn.mode === "demo") {
    const demo = buildDemoBarcodeResponse(validated.code, validated.format, area);
    return { mode: "demo", data: demo.data, quota: demo.quota };
  }

  const url =
    conn.mode === "proxy" && conn.proxyBaseUrl
      ? `${conn.proxyBaseUrl}/api/barcode?ean=${encodeURIComponent(validated.code)}&area=${encodeURIComponent(area)}`
      : `${DIRECT_API_BASE}/barcode/${encodeURIComponent(validated.code)}?area=${encodeURIComponent(area)}`;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (conn.mode === "direct-dev" && conn.directApiKey) {
    headers.Authorization = `Bearer ${conn.directApiKey}`;
  }

  const response = await fetch(url, { method: "GET", headers });
  const quota = extractQuotaHeaders(response.headers);
  const body = (await response.json().catch(() => null)) as
    | BarcodeResponse
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    const msg =
      body && "error" in body && body.error?.message
        ? body.error.message
        : `Barcode lookup failed with HTTP ${response.status}.`;
    throw new Error(msg);
  }

  return {
    mode: conn.mode,
    data: body as BarcodeResponse,
    quota,
  };
}

export async function searchByNameFallback(
  query: string,
  area: AreaSlug,
): Promise<{ mode: ApiConnectionMode; data: CompareResponse; quota: QuotaHeaders }> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error("Enter a product name to search.");
  }

  const conn = getConnectionMode();
  if (conn.mode === "demo") {
    const demo = buildDemoNameFallbackResponse(trimmed, area);
    return { mode: "demo", data: demo.data, quota: demo.quota };
  }

  const url =
    conn.mode === "proxy" && conn.proxyBaseUrl
      ? `${conn.proxyBaseUrl}/api/compare?q=${encodeURIComponent(trimmed)}&area=${encodeURIComponent(area)}&limit=5`
      : `${DIRECT_API_BASE}/compare?q=${encodeURIComponent(trimmed)}&area=${encodeURIComponent(area)}&limit=5`;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (conn.mode === "direct-dev" && conn.directApiKey) {
    headers.Authorization = `Bearer ${conn.directApiKey}`;
  }

  const response = await fetch(url, { method: "GET", headers });
  const quota = extractQuotaHeaders(response.headers);
  const body = (await response.json().catch(() => null)) as
    | CompareResponse
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    const msg =
      body && "error" in body && body.error?.message
        ? body.error.message
        : `Name search failed with HTTP ${response.status}.`;
    throw new Error(msg);
  }

  return {
    mode: conn.mode,
    data: body as CompareResponse,
    quota,
  };
}
