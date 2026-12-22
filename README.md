<p>
  <a href="https://azlabs.ai/products/grocery-api">
    <img src="https://azlabs.ai/brand/cobalt/symbol-round-512.png" alt="AZ Labs" width="96" height="96" />
  </a>
</p>

# SA Grocery Barcode Scanner Starter (Expo + Vercel Proxy)

A cloneable **Expo (React Native + TypeScript)** barcode scanner paired with a lightweight **Vercel Serverless API proxy** (`proxy/`) wired to the **[AZ Labs Grocery Data API](https://azlabs.ai/products/grocery-api)** — showcasing the **`GET /api/v1/grocery/barcode/{ean}`** endpoint and **`GET /api/v1/grocery/compare`** name-search fallback.

[![Deploy API Proxy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAZLabsAI%2Fsa-barcode-scanner-starter&root-directory=proxy&env=GROCERY_API_KEY%2CGROCERY_STARTER_PASSWORD&envDescription=Free+API+key+from+AZ+Labs+Dashboard+%28https%3A%2F%2Fazlabs.ai%2Fdashboard%29&envLink=https%3A%2F%2Fazlabs.ai%2Fdashboard&project-name=sa-barcode-scanner-proxy&repository-name=sa-barcode-scanner-starter)

> **Security-first mobile architecture:** Deploy `proxy/` to Vercel in 1 click so `GROCERY_API_KEY` stays strictly server-side in production. Leave the proxy URL empty for offline Demo Mode.

---

## Features

- **Live Camera Barcode Scanner (`expo-camera`)** — Scans `ean13`, `ean8`, `upc_a`, and `upc_e` with scan-lock debouncing, torch toggle, and clean permission handling.
- **GS1 Check-Digit Validation** — Client-side validation for EAN-8, UPC-A (widened to EAN-13), EAN-13, and GTIN-14, rejecting store-internal prefixes (`02`, `04`, `2`) before burning an API credit.
- **1-Tap Sample SA Barcodes** — Instant test buttons for Coca-Cola 2L (`5449000009067`), Jungle Oats 1kg (`6001275000003`), Koo Baked Beans 400g (`6009522310363`), All Gold Tomato Sauce 700ml EAN-8 (`60019578`), and Clover Milk 2L (`6001299016158`).
- **Honest `lookup.retailers` Verification Matrix** — Accurately displays every API verification state (`matched_by_barcode_search`, `matched_by_name_verified`, `unverifiable` for Makro alongside unverified name candidates in `unmatched.makro`, `not_found`, `not_in_plan`, `not_searched`, `error`) so shoppers never see false "out of stock" claims.
- **1-Tap Name Search Fallback (`/compare`)** — When `found: false` (e.g. store own-brand barcodes), users can search by product name via `GET /api/compare` in one tap.
- **Persistent Scan History** — Stores the 20 most recent scans locally with `@react-native-async-storage/async-storage`.

---

## Quick Start

### 1. Deploy the API Proxy (Recommended for Production)

Click the button above (which deploys the `proxy/` root directory with `GROCERY_API_KEY`) and copy your Vercel URL, e.g. `https://sa-barcode-scanner-proxy.vercel.app`.

Get a free API key at [https://azlabs.ai/dashboard](https://azlabs.ai/dashboard).

### 2. Run the Expo App Locally

```bash
git clone https://github.com/AZLabsAI/sa-barcode-scanner-starter.git
cd sa-barcode-scanner-starter
npm install
cp .env.example .env
```

Set `EXPO_PUBLIC_API_BASE_URL=https://<your-proxy>.vercel.app` in `.env` (or leave empty to run in **Demo Mode**).

Launch Expo Go:

```bash
npm start
```

Scan the QR code with the **Expo Go** app on iOS or Android.

### 3. Typecheck & Unit Tests

```bash
npm test
npm run typecheck
```

### 4. Production Mobile Builds (EAS)

```bash
npm install -g eas-cli
eas build:configure
eas build --platform all
```

> Make sure `EXPO_PUBLIC_API_BASE_URL` points to your deployed Vercel proxy in EAS production builds.

---

## Project Structure

```text
.
├── App.tsx                       # Camera scanner, results, lookup matrix & scan history
├── app.json                      # Expo config + expo-camera iOS/Android permissions
├── index.ts                      # Expo entry point
├── src/lib/
│   ├── api.ts                    # Proxy / Demo Mode API client
│   ├── barcode.ts                # GS1 check-digit validation & lookup.retailers formatter
│   ├── demo.ts                   # Offline SA barcode demo snapshots
│   ├── history.ts                # AsyncStorage local scan history
│   ├── types.ts                  # OpenAPI 3.1 BarcodeResponse & CompareResponse types
│   └── __tests__/barcode.test.ts # Vitest unit tests (EAN-8/UPC-A/EAN-13/GTIN-14)
└── proxy/
    ├── api/
    │   ├── barcode.ts            # GET /api/barcode?ean=...&area=...
    │   └── compare.ts            # GET /api/compare?q=...&area=...
    ├── package.json
    ├── tsconfig.json
    └── vercel.json
```

## License

MIT — see [LICENSE](./LICENSE).

## Live access

Use a server-only `GROCERY_API_KEY` and a different, random `GROCERY_STARTER_PASSWORD` of at least 16 characters. Enter only the starter password in the app over HTTPS. It stays in memory and travels in the `X-Starter-Password` header. Never place the API key in a public environment variable or share it with clients.

Each running proxy instance allows 10 live requests per minute and 40 units per UTC day. Authentication attempts are capped separately. Upstream calls time out after 8 seconds and redirects are blocked. These in-memory counters reset on restart and do not coordinate serverless workers. Before opening access to other users, add individual authentication and a shared atomic quota at the gateway. Use a dedicated, low-quota API key.

Configure both secrets in the proxy environment only. Each barcode or name lookup costs one local unit. This proxy targets native mobile clients. It does not enable cross-origin browser requests.
