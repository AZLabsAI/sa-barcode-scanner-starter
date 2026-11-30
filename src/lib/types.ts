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

export interface GroceryProduct {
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
  fetchedAt?: string;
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

export interface ScanHistoryEntry {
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
