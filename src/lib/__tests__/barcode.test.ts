import { describe, expect, it } from "vitest";
import {
  cleanBarcodeInput,
  describeRetailerLookupStatus,
  effectivePrice,
  extractQuotaHeaders,
  extractUnverifiedMakroCandidates,
  formatRetailerLookupMatrix,
  formatZar,
  hasValidCheckDigit,
  validateBarcode,
} from "../barcode";
import { buildDemoNameFallbackResponse, buildDemoBarcodeResponse } from "../demo";

describe("GS1 Barcode Validation (EAN-8, UPC-A, EAN-13, GTIN-14)", () => {
  it("accepts valid South African EAN-13 and EAN-8 barcodes", () => {
    expect(validateBarcode("5449000009067")).toEqual({
      ok: true,
      code: "5449000009067",
      format: "EAN-13",
    });
    expect(validateBarcode("6001-9578")).toEqual({
      ok: true,
      code: "60019578",
      format: "EAN-8",
    });
  });

  it("widens valid 12-digit UPC-A codes to EAN-13", () => {
    // Valid UPC-A: 036000291452 -> widened to 0036000291452
    expect(validateBarcode("036000291452")).toEqual({
      ok: true,
      code: "0036000291452",
      format: "EAN-13",
      widenedFrom: "UPC-A",
    });
  });

  it("normalizes zero-indicator GTIN-14 to EAN-13 and preserves non-zero GTIN-14", () => {
    expect(validateBarcode("05449000009067")).toEqual({
      ok: true,
      code: "5449000009067",
      format: "EAN-13",
    });
    // Non-zero indicator GTIN-14: compute check digit for 1544900000906? -> sum check
    // Body: 1 5 4 4 9 0 0 0 0 0 9 0 6 (13 digits; weights from right: 3,1,3,1...)
    // Valid GTIN-14: 15449000009064
    expect(hasValidCheckDigit("15449000009064")).toBe(true);
    expect(validateBarcode("15449000009064")).toEqual({
      ok: true,
      code: "15449000009064",
      format: "GTIN-14",
    });
  });

  it("rejects bad check digits, non-digits, wrong lengths, and store-internal prefixes", () => {
    expect(validateBarcode("5449000009068").ok).toBe(false);
    expect(validateBarcode("ABC12345").ok).toBe(false);
    expect(validateBarcode("123456").ok).toBe(false);
    // Prefix 2xx in-store variable weight code with valid check digit: 2001234567893
    expect(hasValidCheckDigit("2001234567893")).toBe(true);
    const internal = validateBarcode("2001234567893");
    expect(internal.ok).toBe(false);
    if (!internal.ok) {
      expect(internal.reason).toContain("store-internal");
    }
  });

  it("cleans whitespace and hyphens before validation", () => {
    expect(cleanBarcodeInput(" 6001 2750-00003 ")).toBe("6001275000003");
  });
});

describe("Barcode Response & Retailer Lookup Formatting", () => {
  it("renders honest retailer verification badges including Makro unverifiable candidates", () => {
    const { data } = buildDemoBarcodeResponse("5449000009067", "EAN-13", "western-cape");
    const matrix = formatRetailerLookupMatrix(data);

    expect(matrix.find((item) => item.store === "woolworths")?.badgeText).toBe("Barcode verified");
    expect(matrix.find((item) => item.store === "pnp")?.badgeText).toBe("Name + EAN verified");
    expect(matrix.find((item) => item.store === "makro")?.badgeText).toBe("Unverifiable (no EANs)");
    expect(matrix.find((item) => item.store === "makro")?.tone).toBe("warning");

    const makroCandidates = extractUnverifiedMakroCandidates(data);
    expect(makroCandidates).toHaveLength(1);
    expect(makroCandidates[0]?.priceFormatted).toBe("R24.75");
  });

  it("handles not_in_plan and not_searched statuses without claiming out of stock", () => {
    const notInPlan = describeRetailerLookupStatus("makro", { status: "not_in_plan" });
    const notSearched = describeRetailerLookupStatus("checkers", { status: "not_searched" });

    expect(notInPlan.badgeText).toBe("Plan upgrade needed");
    expect(notSearched.badgeText).toBe("Not searched");
    expect(notSearched.detail.toLowerCase()).not.toContain("out of stock");
  });

  it("returns found: false with clean not_searched retailer statuses for unknown valid barcodes", () => {
    const { data } = buildDemoBarcodeResponse("0036000291452", "EAN-13", "gauteng");
    expect(data.found).toBe(false);
    expect(data.lookup.retailers.checkers?.status).toBe("not_searched");
    expect(data.notices?.[0]?.code).toBe("barcode_not_found");
  });

  it("never substitutes a different product or assumes membership", () => {
    expect(buildDemoNameFallbackResponse("unknown product", "gauteng").data.matches).toEqual([]);
    const demo = buildDemoBarcodeResponse("5449000009067", "EAN-13", "western-cape");
    expect(demo.data.matches[0].saving).toBe(0);
    expect(demo.data.matches[0].offers[0].sourceKind).toBe("sample");
  });

  it("computes effective prices and extracts AZ Labs quota headers", () => {
    expect(effectivePrice({ price: 28.99, memberPrice: 25.99 })).toBe(28.99);
    expect(formatZar(25.99)).toBe("R25.99");

    const quota = extractQuotaHeaders(
      new Headers({
        "X-AZL-RateLimit-Limit": "50",
        "X-AZL-RateLimit-Remaining": "49",
        "X-AZL-Monthly-Remaining": "999",
        "X-AZL-Credits-Refunded": "1",
      }),
    );
    expect(quota).toEqual({
      dailyLimit: 50,
      dailyRemaining: 49,
      monthlyRemaining: 999,
      creditsRefunded: true,
    });
  });
});
