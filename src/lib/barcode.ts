import {
  RETAILER_NAMES,
  type BarcodeFormat,
  type BarcodeResponse,
  type GroceryProduct,
  type QuotaHeaders,
  type RetailerBarcodeResult,
  type RetailerBarcodeStatus,
} from "./types";

export type BarcodeValidation =
  | { ok: true; code: string; format: BarcodeFormat; widenedFrom?: "UPC-A" }
  | { ok: false; reason: string };

/** Strip spaces and dashes often found on printed packaging or pasted strings. */
export function cleanBarcodeInput(value: string): string {
  return value.replace(/[\s-]/g, "").trim();
}

/** GS1 Mod-10 check-digit verification over EAN-8, UPC-A (12), EAN-13, or GTIN-14. */
export function hasValidCheckDigit(digits: string): boolean {
  if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length)) {
    return false;
  }
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const weight = (body.length - i) % 2 === 1 ? 3 : 1;
    sum += Number(body[i]) * weight;
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(digits[digits.length - 1]);
}

/**
 * GS1 reserves prefixes 02x (variable weight), 04x (company internal),
 * and 2xx (in-store) for restricted circulation; they cannot match across retailers.
 */
export function isStoreInternalBarcode(code: string): boolean {
  if (code.length === 8) {
    return code.startsWith("0") || code.startsWith("2");
  }
  const ean13 = code.length === 14 ? code.slice(1) : code;
  return ean13.startsWith("02") || ean13.startsWith("04") || ean13.startsWith("2");
}

/**
 * Validates and canonicalizes an EAN-8, UPC-A (12), EAN-13, or GTIN-14 barcode.
 * - UPC-A (12 digits) is widened to EAN-13 with a leading 0.
 * - GTIN-14 with a leading 0 indicator is normalized to its EAN-13.
 */
export function validateBarcode(input: string): BarcodeValidation {
  const raw = cleanBarcodeInput(input);
  if (!raw) {
    return { ok: false, reason: "Enter or scan a barcode (e.g. 5449000009067)." };
  }
  if (!/^\d+$/.test(raw)) {
    return { ok: false, reason: "Barcodes contain digits only (no letters or symbols)." };
  }
  if (![8, 12, 13, 14].includes(raw.length)) {
    return {
      ok: false,
      reason: `Expected 8 (EAN-8), 12 (UPC-A), 13 (EAN-13), or 14 (GTIN-14) digits; got ${raw.length}.`,
    };
  }
  if (!hasValidCheckDigit(raw)) {
    return {
      ok: false,
      reason: "GS1 check digit mismatch. Double-check for a mistyped or missing digit.",
    };
  }

  let canonical = raw;
  if (canonical.length === 12) canonical = `0${canonical}`;
  if (canonical.length === 14 && canonical.startsWith("0")) canonical = canonical.slice(1);

  if (isStoreInternalBarcode(canonical)) {
    return {
      ok: false,
      reason:
        "This barcode is in a store-internal GS1 range (02/04/2), which differs per shop and cannot match across retailers.",
    };
  }

  const format: BarcodeFormat =
    canonical.length === 8 ? "EAN-8" : canonical.length === 13 ? "EAN-13" : "GTIN-14";

  return raw.length === 12
    ? { ok: true, code: canonical, format, widenedFrom: "UPC-A" }
    : { ok: true, code: canonical, format };
}

export interface RetailerStatusDisplay {
  store: string;
  storeName: string;
  status: RetailerBarcodeStatus;
  badgeText: string;
  detail: string;
  tone: "verified" | "warning" | "neutral" | "error";
}

export function describeRetailerLookupStatus(
  store: string,
  result: RetailerBarcodeResult,
): RetailerStatusDisplay {
  const storeName = RETAILER_NAMES[store] ?? store;

  switch (result.status) {
    case "matched_by_barcode_search":
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Barcode verified",
        detail: result.note ?? "Searched directly by manufacturer EAN barcode.",
        tone: "verified",
      };
    case "matched_by_name_verified":
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Name + EAN verified",
        detail: result.note ?? "Found by product name and verified against retailer EAN.",
        tone: "verified",
      };
    case "unverifiable":
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Unverifiable (no EANs)",
        detail:
          result.note ??
          "Retailer publishes no barcodes; check unverified name candidates below instead of assuming out of stock.",
        tone: "warning",
      };
    case "not_found":
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Not listed with EAN",
        detail: result.note ?? "Searched, and no listing carried this exact barcode.",
        tone: "neutral",
      };
    case "not_in_plan":
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Plan upgrade needed",
        detail: result.note ?? "Your current AZ Labs API tier does not include this retailer.",
        tone: "neutral",
      };
    case "not_searched":
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Not searched",
        detail:
          result.note ??
          "No seed product name was found to search this retailer — try Search by Product Name.",
        tone: "neutral",
      };
    case "error":
    default:
      return {
        store,
        storeName,
        status: result.status,
        badgeText: "Temporarily unavailable",
        detail: result.note ?? "Retailer did not respond in time.",
        tone: "error",
      };
  }
}

export function formatRetailerLookupMatrix(response: BarcodeResponse): RetailerStatusDisplay[] {
  const preferredOrder = ["woolworths", "pnp", "checkers", "shoprite", "makro"];
  const entries = Object.entries(response.lookup?.retailers ?? {});
  entries.sort(([a], [b]) => {
    const ai = preferredOrder.indexOf(a);
    const bi = preferredOrder.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  return entries.map(([store, res]) => describeRetailerLookupStatus(store, res));
}

export function effectivePrice(offer: Pick<GroceryProduct, "price" | "memberPrice">): number | null {
  const shelf = typeof offer.price === "number" && Number.isFinite(offer.price) && offer.price > 0 ? offer.price : null;
  const member =
    typeof offer.memberPrice === "number" && Number.isFinite(offer.memberPrice) && offer.memberPrice > 0
      ? offer.memberPrice
      : null;
  if (shelf !== null && member !== null) return Math.min(shelf, member);
  return member ?? shelf;
}

export function formatZar(amount: number | null | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "N/A";
  return `R${amount.toFixed(2)}`;
}

export function extractUnverifiedMakroCandidates(response: BarcodeResponse): GroceryProduct[] {
  return response.unmatched?.makro ?? [];
}

function parseIntOrNull(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function extractQuotaHeaders(headers: Headers): QuotaHeaders {
  return {
    dailyLimit: parseIntOrNull(headers.get("X-AZL-RateLimit-Limit")),
    dailyRemaining: parseIntOrNull(headers.get("X-AZL-RateLimit-Remaining")),
    monthlyRemaining: parseIntOrNull(headers.get("X-AZL-Monthly-Remaining")),
    creditsRefunded: headers.get("X-AZL-Credits-Refunded") === "1",
  };
}
