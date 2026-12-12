export const AREAS = [
  { slug: "western-cape", label: "Cape Town (WC)" },
  { slug: "gauteng", label: "Johannesburg (GP)" },
  { slug: "kwazulu-natal", label: "Durban (KZN)" },
  { slug: "eastern-cape", label: "Gqeberha (EC)" },
  { slug: "free-state", label: "Bloemfontein (FS)" },
  { slug: "limpopo", label: "Polokwane (LP)" },
  { slug: "mpumalanga", label: "Mbombela (MP)" },
  { slug: "north-west", label: "Rustenburg (NW)" },
  { slug: "northern-cape", label: "Kimberley (NC)" },
] as const;

export type AreaSlug = (typeof AREAS)[number]["slug"];
export const DEFAULT_AREA: AreaSlug = "western-cape";

export type BarcodeFormat = "EAN-8" | "EAN-13" | "GTIN-14";

export type RetailerBarcodeStatus =
  | "matched_by_barcode_search"
  | "matched_by_name_verified"
  | "not_found"
  | "unverifiable"
  | "not_in_plan"
  | "not_searched"
  | "error";

export interface RetailerBarcodeResult {
  status: RetailerBarcodeStatus;
  productId?: string;
  note?: string;
}

export interface BarcodeSeed {
  source: "retailer_barcode_search" | "previous_lookup";
  store?: string;
  name: string;
}

export interface UnitPrice {
  value: number;
  per: "100g" | "100ml";
  label: string;
}

export interface PriceEvidence {
  sourceKind?: "catalogue" | "promotion" | "observation" | "sample" | "unknown";
  observedAt?: string | null;
  fetchedAt?: string;
  cacheStatus?: "miss" | "cached" | "stale" | "unknown";
  cacheAgeSeconds?: number | null;
  priceLocation?: string;
  locationStatus?: "exact" | "reference" | "unsupported";
  offerTerms?: {
    requiresMembership?: boolean;
    minimumQuantity?: number;
    bundlePrice?: number;
    conditions?: string[];
    validFrom?: string;
    validTo?: string;
  };
}

export function priceEvidence(o: PriceEvidence, location?: RetailerLocation) {
  const terms = o.offerTerms;
  return [o.sourceKind ?? "Source unknown", o.observedAt && "Observed " + o.observedAt,
    o.fetchedAt && "Fetched " + o.fetchedAt, o.cacheStatus && "Cache " + o.cacheStatus,
    o.cacheAgeSeconds != null && o.cacheAgeSeconds + "s",
    o.priceLocation ?? location?.label, o.locationStatus ?? (location ? location.exact ? "exact" : "reference" : "location unknown"),
    terms?.requiresMembership && "Membership required", terms?.minimumQuantity && "Minimum " + terms.minimumQuantity,
    terms?.bundlePrice != null && "Bundle R" + terms.bundlePrice,
    terms?.validFrom && "From " + terms.validFrom, terms?.validTo && "Until " + terms.validTo,
    ...(terms?.conditions ?? [])].filter(Boolean).join(" · ");
}

export interface GroceryProduct extends PriceEvidence {
  store: string;
  storeName: string;
  productId: string;
  name: string;
  price: number | null;
  priceFormatted: string;
  memberPrice?: number | null;
  oldPrice?: number | null;
  inStock: boolean;
  stockState?: "in_stock" | "out_of_stock" | "unknown";
  promotions: string[];
  imageUrl?: string | null;
  url?: string | null;
  retailerUrl?: string;
  barcodes?: string[];
  size?: string | null;
  unitPrice?: UnitPrice | null;
}

export interface CompareMatch {
  name: string;
  size: string | null;
  offers: GroceryProduct[];
  cheapestStores: string[];
  lowestPriceStores: string[];
  saving: number | null;
  matchedBy?: "barcode" | "name";
  barcodes?: string[];
}

export interface ApiNotice {
  code: string;
  message: string;
  requiredPlan?: string;
}

export interface RetailerLocation {
  label: string;
  exact: boolean;
  pricing: string;
  stock: string;
}

export interface CompareResponse {
  query: string;
  matches: CompareMatch[];
  unmatched: Record<string, GroceryProduct[]>;
  errors: Record<string, string>;
  fetchedAt?: string;
  area?: string;
  pricedAt?: Record<string, string>;
  locations?: Record<string, RetailerLocation>;
  notices?: ApiNotice[];
}

export interface BarcodeResponse extends CompareResponse {
  barcode: string;
  format: BarcodeFormat;
  found: boolean;
  lookup: {
    seed: BarcodeSeed | null;
    retailers: Record<string, RetailerBarcodeResult>;
  };
}

export interface QuotaHeaders {
  dailyLimit: number | null;
  dailyRemaining: number | null;
  monthlyRemaining: number | null;
  creditsRefunded: boolean;
}


/** Include only confirmed shelf prices in comparisons. */
export function shelfComparison(match: CompareMatch, response: Pick<CompareResponse, "locations" | "errors">) {
  const offers = match.offers.map((o) => {
    const location = response.locations?.[o.store];
    const stockState = o.stockState === "in_stock" && o.inStock && o.cacheStatus !== "stale" &&
      o.sourceKind !== "promotion" && o.sourceKind !== "observation" &&
      (o.locationStatus ? o.locationStatus === "exact" : location?.exact !== false)
      ? "in_stock" : o.stockState === "out_of_stock" ? "out_of_stock" : "unknown";
    return { ...o, stockState, inStock: stockState === "in_stock" } as GroceryProduct;
  });
  const today = new Date().toISOString().slice(0, 10);
  const priced = offers.filter((o) => typeof o.price === "number" && o.price > 0 &&
    o.stockState !== "out_of_stock" && !o.offerTerms?.requiresMembership &&
    !(o.offerTerms?.minimumQuantity && o.offerTerms.minimumQuantity > 1) &&
    o.offerTerms?.bundlePrice == null && !o.offerTerms?.conditions?.length &&
    (!o.offerTerms?.validFrom || o.offerTerms.validFrom.slice(0, 10) <= today) &&
    (!o.offerTerms?.validTo || o.offerTerms.validTo.slice(0, 10) >= today));
  const confirmed = priced.filter((o) => o.stockState === "in_stock");
  function lowest(list: GroceryProduct[]) {
    const min = Math.min(...list.map((o) => o.price!));
    return list.filter((o) => o.price === min).map((o) => o.store);
  }
  const prices = confirmed.map((o) => Math.round(o.price! * 100));
  const saving = prices.length > 1 && !Object.keys(response.errors).length
    ? (Math.max(...prices) - Math.min(...prices)) / 100 : null;
  return { ...match, offers, saving, cheapestStores: lowest(confirmed), lowestPriceStores: lowest(priced) };
}

export interface ScanHistoryEntry {
  source?: string;
  barcode: string;
  format: BarcodeFormat;
  name: string;
  found: boolean;
  cheapestPriceFormatted: string | null;
  cheapestStore: string | null;
  scannedAt: string;
}

export const SAMPLE_SA_BARCODES = [
  { code: "5449000009067", label: "Coca-Cola 2L", format: "EAN-13" },
  { code: "6001275000003", label: "Jungle Oats 1kg", format: "EAN-13" },
  { code: "6009522310363", label: "Koo Baked Beans 400g", format: "EAN-13" },
  { code: "60019578", label: "All Gold Sauce 700ml", format: "EAN-8" },
  { code: "6001299016158", label: "Clover Milk 2L", format: "EAN-13" },
] as const;

export const RETAILER_NAMES: Record<string, string> = {
  woolworths: "Woolworths",
  pnp: "Pick n Pay",
  checkers: "Checkers Sixty60",
  shoprite: "Shoprite",
  makro: "Makro",
};
