import { extractQuotaHeaders, validateBarcode } from "./barcode";
import { buildDemoBarcodeResponse, buildDemoNameFallbackResponse } from "./demo";
import { shelfComparison, type AreaSlug, type BarcodeResponse, type CompareResponse, type QuotaHeaders } from "./types";

export type ApiConnectionMode = "proxy" | "demo";

export function getConnectionMode() {
  const proxyBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, "");
  return proxyBaseUrl ? { mode: "proxy" as const, proxyBaseUrl } : { mode: "demo" as const };
}

async function lookup<T extends CompareResponse>(url: string, password: string) {
  if (!url.startsWith("https://")) throw new Error("Configure an HTTPS proxy.");
  if (!password) throw new Error("Enter the starter password.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      headers: { "X-Starter-Password": password, Accept: "application/json" },
      signal: controller.signal, redirect: "error",
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error?.message ?? "Grocery lookup unavailable.");
    if (!Array.isArray(body?.matches) || !body.errors) throw new Error("Invalid grocery response.");
    const data = body as T;
    data.matches = data.matches.map((match) => shelfComparison(match, data));
    return { mode: "proxy" as const, data, quota: extractQuotaHeaders(response.headers) };
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupBarcodePrice(rawCode: string, area: AreaSlug, password = ""):
  Promise<{ mode: ApiConnectionMode; data: BarcodeResponse; quota: QuotaHeaders }> {
  const validated = validateBarcode(rawCode);
  if (!validated.ok) throw new Error(validated.reason);
  const conn = getConnectionMode();
  if (conn.mode === "demo") return { mode: conn.mode, ...buildDemoBarcodeResponse(validated.code, validated.format, area) };
  return lookup<BarcodeResponse>(conn.proxyBaseUrl + "/api/barcode?ean=" + validated.code + "&area=" + area, password);
}

export async function searchByNameFallback(query: string, area: AreaSlug, password = ""):
  Promise<{ mode: ApiConnectionMode; data: CompareResponse; quota: QuotaHeaders }> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length > 80) throw new Error("Enter a product name of 1–80 characters.");
  const conn = getConnectionMode();
  if (conn.mode === "demo") return { mode: conn.mode, ...buildDemoNameFallbackResponse(trimmed, area) };
  return lookup<CompareResponse>(conn.proxyBaseUrl + "/api/compare?q=" + encodeURIComponent(trimmed) + "&area=" + area, password);
}
