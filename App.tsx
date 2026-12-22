import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatusBar } from "expo-status-bar";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from "expo-camera";
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  getConnectionMode,
  lookupBarcodePrice,
  searchByNameFallback,
  type ApiConnectionMode,
} from "./src/lib/api";
import {
  cleanBarcodeInput,
  effectivePrice,
  extractUnverifiedMakroCandidates,
  formatRetailerLookupMatrix,
  formatZar,
  validateBarcode,
} from "./src/lib/barcode";
import {
  clearScanHistory,
  loadScanHistory,
  saveScanHistoryEntry,
} from "./src/lib/history";
import {
  priceEvidence,
  AREAS,
  DEFAULT_AREA,
  SAMPLE_SA_BARCODES,
  type AreaSlug,
  type BarcodeResponse,
  type CompareResponse,
  type QuotaHeaders,
  type ScanHistoryEntry,
} from "./src/lib/types";

export default function App() {
  const [permission, requestPermission] = useCameraPermissions();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const scanLockRef = useRef(false);

  const [password, setPassword] = useState("");
  const [area, setArea] = useState<AreaSlug>(DEFAULT_AREA);
  const [manualInput, setManualInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<ApiConnectionMode>(() => getConnectionMode().mode);
  const [result, setResult] = useState<BarcodeResponse | null>(null);
  const [quota, setQuota] = useState<QuotaHeaders | null>(null);

  // Fallback name search (/compare) when found === false
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackQuery, setFallbackQuery] = useState("");
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const [fallbackResult, setFallbackResult] = useState<CompareResponse | null>(null);

  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);

  useEffect(() => {
    void loadScanHistory().then(setHistory);
  }, []);

  const performLookup = useCallback(
    async (rawCode: string, targetArea: AreaSlug = area) => {
      const cleaned = cleanBarcodeInput(rawCode);
      setResult(null);
      setQuota(null);
      setManualInput(cleaned);
      setError(null);
      setFallbackResult(null);
      setFallbackOpen(false);

      const check = validateBarcode(cleaned);
      if (!check.ok) {
        setError(check.reason);
        return;
      }

      setLoading(true);
      try {
        const res = await lookupBarcodePrice(check.code, targetArea, password);
        setMode(res.mode);
        setResult(res.data);
        setQuota(res.quota);

        const primaryMatch = res.data.matches[0];
        const sortedOffers = [...(primaryMatch?.offers ?? [])].sort(
          (a, b) =>
            (effectivePrice(a) ?? Number.POSITIVE_INFINITY) -
            (effectivePrice(b) ?? Number.POSITIVE_INFINITY),
        );
        const bestOffer = sortedOffers.find((offer) => primaryMatch?.cheapestStores.includes(offer.store) &&
          offer.stockState === "in_stock" && effectivePrice(offer) !== null);

        const updatedHistory = await saveScanHistoryEntry({
          barcode: res.data.barcode,
          format: res.data.format,
          name: primaryMatch?.name ?? `Barcode ${res.data.barcode} (Not found)`,
          found: res.data.found,
          cheapestPriceFormatted: bestOffer ? formatZar(effectivePrice(bestOffer)) : null,
          cheapestStore: bestOffer?.storeName ?? null,
          source: [res.mode, res.data.area, res.data.fetchedAt, bestOffer && priceEvidence(bestOffer, res.data.locations?.[bestOffer.store]),
            Object.keys(res.data.errors).length ? "partial" : ""].filter(Boolean).join(" · "),
          scannedAt: new Date().toISOString(),
        });
        setHistory(updatedHistory);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Lookup failed.");
      } finally {
        setLoading(false);
      }
    },
    [area, password],
  );

  const handleCameraScanned = useCallback(
    (event: BarcodeScanningResult) => {
      if (scanLockRef.current) return;
      const raw = event.data?.trim();
      if (!raw) return;

      scanLockRef.current = true;
      setScannerOpen(false);
      void performLookup(raw).finally(() => {
        setTimeout(() => {
          scanLockRef.current = false;
        }, 1200);
      });
    },
    [performLookup],
  );

  const handleOpenCamera = useCallback(async () => {
    setError(null);
    if (!permission?.granted) {
      const next = await requestPermission();
      if (!next.granted) {
        setError(
          "Camera permission is required to scan barcodes. You can still type an EAN below or tap a sample barcode.",
        );
        return;
      }
    }
    scanLockRef.current = false;
    setScannerOpen(true);
  }, [permission?.granted, requestPermission]);

  const handleFallbackNameSearch = useCallback(async () => {
    if (!fallbackQuery.trim()) return;
    setFallbackResult(null);
    setFallbackLoading(true);
    setError(null);
    try {
      const res = await searchByNameFallback(fallbackQuery, area, password);
      setFallbackResult(res.data);
      setQuota(res.quota);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fallback name search failed.");
    } finally {
      setFallbackLoading(false);
    }
  }, [fallbackQuery, area, password]);

  const lookupMatrix = useMemo(
    () => (result ? formatRetailerLookupMatrix(result) : []),
    [result],
  );
  const makroCandidates = useMemo(
    () => (result ? extractUnverifiedMakroCandidates(result) : []),
    [result],
  );

  const primaryMatch = result?.matches[0] ?? null;
  const sortedOffers = useMemo(() => {
    if (!primaryMatch) return [];
    return [...primaryMatch.offers].sort(
      (a, b) =>
        (effectivePrice(a) ?? Number.POSITIVE_INFINITY) -
        (effectivePrice(b) ?? Number.POSITIVE_INFINITY),
    );
  }, [primaryMatch]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Connection / Demo Mode Banner */}
        {mode === "demo" && (
          <View style={styles.demoBanner}>
            <Text style={styles.demoTitle}>Demo Mode Active</Text>
            <Text style={styles.demoBody}>
              These scans use saved examples. Configure EXPO_PUBLIC_API_BASE_URL for API lookups.
            </Text>
          </View>
        )}

        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <Image
              source={require("./assets/azlabs-logo.png")}
              style={styles.brandLogo}
              accessibilityLabel="AZ Labs"
            />
            <Text style={styles.eyebrow}>AZ LABS GROCERY BARCODE API</Text>
          </View>
          <Text style={styles.title}>SA Barcode Scanner</Text>
          <Text style={styles.subtitle}>
            Scan EAN-13, EAN-8, or UPC-A codes to compare listings across Pick n Pay, Checkers,
            Woolworths, Shoprite &amp; Makro.
          </Text>
          {quota && (
            <View style={styles.quotaPill}>
              <Text style={styles.quotaText}>
                {mode === "demo"
                  ? "Demo quota · GET /api/v1/grocery/barcode/{ean}"
                  : quota.dailyRemaining !== null
                    ? `${quota.dailyRemaining}${quota.dailyLimit ? `/${quota.dailyLimit}` : ""} daily requests left`
                    : `Connected (${mode})`}
                {quota.creditsRefunded ? " · Credit refunded" : ""}
              </Text>
            </View>
          )}
        </View>

        {mode === "proxy" && <TextInput style={styles.input} secureTextEntry autoCapitalize="none"
          placeholder="Starter password" value={password} onChangeText={setPassword} />}
        {/* Province Picker */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.areaRow}>
          {AREAS.map((entry) => {
            const active = area === entry.slug;
            return (
              <Pressable
                disabled={loading || fallbackLoading}
                key={entry.slug}
                onPress={() => {
                  setArea(entry.slug);
                  if (result?.barcode) {
                    void performLookup(result.barcode, entry.slug);
                  }
                }}
                style={[styles.areaChip, active && styles.areaChipActive]}
              >
                <Text style={[styles.areaChipText, active && styles.areaChipTextActive]}>
                  {entry.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Camera Scanner Box */}
        {scannerOpen ? (
          <View style={styles.cameraCard}>
            <CameraView
              style={styles.camera}
              facing="back"
              enableTorch={torchOn}
              barcodeScannerSettings={{
                barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"],
              }}
              onBarcodeScanned={handleCameraScanned}
            />
            <View style={styles.cameraOverlay}>
              <View style={styles.scanFrame} />
              <Text style={styles.scanHint}>Align EAN-13, EAN-8, or UPC-A barcode inside frame</Text>
            </View>
            <View style={styles.cameraActions}>
              <Pressable
                onPress={() => setTorchOn((prev) => !prev)}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>
                  {torchOn ? "Torch Off" : "Torch On"}
                </Text>
              </Pressable>
              <Pressable onPress={() => setScannerOpen(false)} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Close Camera</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable onPress={() => void handleOpenCamera()} style={styles.scanCta}>
            <Text style={styles.scanCtaTitle}>Open Live Camera Scanner</Text>
            <Text style={styles.scanCtaSubtitle}>Supports EAN-13, EAN-8, UPC-A &amp; UPC-E</Text>
          </Pressable>
        )}

        {/* Manual EAN Input */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>Manual EAN / GTIN Lookup</Text>
          <View style={styles.inputRow}>
            <TextInput
              value={manualInput}
              onChangeText={setManualInput}
              placeholder="e.g. 5449000009067 or 60019578"
              keyboardType="number-pad"
              returnKeyType="search"
              onSubmitEditing={() => void performLookup(manualInput)}
              style={styles.input}
            />
            <Pressable
              onPress={() => void performLookup(manualInput)}
              disabled={loading}
              style={styles.lookupButton}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.lookupButtonText}>Check</Text>
              )}
            </Pressable>
          </View>

          <Text style={styles.samplesTitle}>1-Tap Sample SA Barcodes</Text>
          <View style={styles.samplesWrap}>
            {SAMPLE_SA_BARCODES.map((sample) => (
              <Pressable
                key={sample.code}
                onPress={() => void performLookup(sample.code)}
                style={styles.samplePill}
              >
                <Text style={styles.samplePillLabel}>{sample.label}</Text>
                <Text style={styles.samplePillCode}>
                  {sample.code} · {sample.format}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {/* Barcode Result */}
        {result && (
          <View style={styles.resultsStack}>
            <View style={styles.card}>
              <View style={styles.resultHeader}>
                <View style={styles.resultHeaderText}>
                  <Text style={styles.formatBadge}>
                    {result.format} · {result.barcode}
                  </Text>
                  <Text style={styles.productTitle}>
                    {primaryMatch?.name ?? "No verified barcode listing found"}
                  </Text>
                </View>
                {typeof primaryMatch?.saving === "number" && primaryMatch.saving > 0 && (
                  <View style={styles.savingBadge}>
                    <Text style={styles.savingLabel}>SAVE</Text>
                    <Text style={styles.savingAmount}>{formatZar(primaryMatch.saving)}</Text>
                  </View>
                )}
              </View>

              <Text style={styles.offerMeta}>{mode === "demo" ? "Sample" : "API response"} · {result.area ?? "Area unknown"} · {result.fetchedAt ?? "Time unknown"}</Text>
              {Object.keys(result.errors).length > 0 && <Text style={styles.promoText}>Partial results. Unavailable retailers {Object.keys(result.errors).join(", ")}</Text>}
              {/* Verified Offers */}
              {result.found && sortedOffers.length > 0 ? (
                <View style={styles.offersList}>
                  {sortedOffers.map((offer) => {
                    const effective = effectivePrice(offer);
                    const hasMember =
                      typeof offer.memberPrice === "number" &&
                      typeof offer.price === "number" &&
                      offer.memberPrice < offer.price;
                    const isCheapest = primaryMatch?.cheapestStores.includes(offer.store);
                    return (
                      <View
                        key={`${offer.store}-${offer.productId}`}
                        style={[styles.offerRow, isCheapest && styles.offerRowCheapest]}
                      >
                        <View style={styles.offerLeft}>
                          <Text style={styles.offerStore}>
                            {offer.storeName}
                            {isCheapest ? " · CHEAPEST" : ""}
                          </Text>
                          <Text style={styles.offerMeta}>
                            {offer.stockState === "in_stock"
                              ? "In stock"
                              : offer.stockState === "out_of_stock"
                                ? "Out of stock"
                                : "Stock unconfirmed"}
                            {offer.unitPrice?.label ? ` · ${offer.unitPrice.label}` : ""}
                          </Text>
                          <Text style={styles.offerMeta}>{priceEvidence(offer, result.locations?.[offer.store])}</Text>
                          {offer.promotions[0] && (
                            <Text style={styles.promoText}>{offer.promotions[0]}</Text>
                          )}
                        </View>

                        <View style={styles.offerRight}>
                          <Text style={styles.offerPrice}>{formatZar(effective)}</Text>
                          {hasMember && (
                            <Text style={styles.promoText}>Member {formatZar(offer.memberPrice)}</Text>
                          )}
                          {offer.url?.startsWith("https://") && (
                            <Pressable onPress={() => void Linking.openURL(offer.url!)}>
                              <Text style={styles.buyLink}>Open store →</Text>
                            </Pressable>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.notFoundBox}>
                  <Text style={styles.notFoundTitle}>
                    Barcode not matched across retailers yet
                  </Text>
                  <Text style={styles.notFoundBody}>
                    Own-brand items and retailers that cannot be searched directly by digits may
                    return found: false. Search by product name via /compare instead.
                  </Text>
                  <Pressable
                    onPress={() => setFallbackOpen(true)}
                    style={styles.fallbackCtaButton}
                  >
                    <Text style={styles.fallbackCtaText}>Search by Product Name Instead</Text>
                  </Pressable>
                </View>
              )}

              {/* 1-tap Fallback Name Search Box */}
              {(fallbackOpen || !result.found) && (
                <View style={styles.fallbackCard}>
                  <Text style={styles.sectionLabel}>Fallback Name Search (/compare)</Text>
                  <View style={styles.inputRow}>
                    <TextInput
                      value={fallbackQuery}
                      onChangeText={setFallbackQuery}
                      placeholder="Type product name, e.g. Clover Milk 2L"
                      returnKeyType="search"
                      onSubmitEditing={() => void handleFallbackNameSearch()}
                      style={styles.input}
                    />
                    <Pressable
                      onPress={() => void handleFallbackNameSearch()}
                      disabled={fallbackLoading}
                      style={styles.lookupButton}
                    >
                      {fallbackLoading ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Text style={styles.lookupButtonText}>Search</Text>
                      )}
                    </Pressable>
                  </View>

                  {fallbackResult && <Text style={styles.offerMeta}>
                    Name search only · {fallbackResult.area} · {fallbackResult.fetchedAt}
                    {Object.keys(fallbackResult.errors).length > 0 ? " · Partial, unavailable " + Object.keys(fallbackResult.errors).join(", ") : ""}
                    {!fallbackResult.matches.length ? " · No verified matches" : ""}
                  </Text>}
                  {fallbackResult?.matches[0] && (
                    <View style={styles.fallbackResults}>
                      <Text style={styles.fallbackMatchTitle}>
                        {fallbackResult.matches[0].name}
                      </Text>
                      {fallbackResult.matches[0].offers.map((offer) => (
                        <View key={`${offer.store}-${offer.productId}`} style={styles.fallbackRow}>
                          <Text style={styles.offerStore}>{offer.storeName} · {offer.stockState ?? "unknown"} · {priceEvidence(offer, fallbackResult.locations?.[offer.store])}</Text>
                          <Text style={styles.offerPrice}>
                            {formatZar(effectivePrice(offer))}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* Honest Retailer Verification Matrix (lookup.retailers) */}
            <View style={styles.card}>
              <Text style={styles.sectionLabel}>How Each Retailer Was Checked</Text>
              <Text style={styles.matrixSubtitle}>
                Never confuse &ldquo;unverifiable&rdquo; or &ldquo;not searched&rdquo; with out of
                stock.
              </Text>

              {result.lookup.seed && (
                <View style={styles.seedPill}>
                  <Text style={styles.seedText}>
                    Seed name ({result.lookup.seed.source}): {result.lookup.seed.name}
                  </Text>
                </View>
              )}

              {lookupMatrix.map((entry) => (
                <View key={entry.store} style={styles.matrixRow}>
                  <View style={styles.matrixTop}>
                    <Text style={styles.matrixStore}>{entry.storeName}</Text>
                    <View
                      style={[
                        styles.statusPill,
                        entry.tone === "verified" && styles.statusVerified,
                        entry.tone === "warning" && styles.statusWarning,
                        entry.tone === "error" && styles.statusError,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          entry.tone === "verified" && styles.statusVerifiedText,
                          entry.tone === "warning" && styles.statusWarningText,
                          entry.tone === "error" && styles.statusErrorText,
                        ]}
                      >
                        {entry.badgeText}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.matrixDetail}>{entry.detail}</Text>
                </View>
              ))}
            </View>

            {/* Unverified Makro Name Candidates */}
            {makroCandidates.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.sectionLabel}>Makro Unverified Name Candidates</Text>
                <Text style={styles.matrixSubtitle}>
                  Makro publishes no EAN barcodes. Confirm pack size visually before buying.
                </Text>
                {makroCandidates.map((candidate) => (
                  <View key={candidate.productId} style={styles.makroRow}>
                    <View style={styles.offerLeft}>
                      <Text style={styles.offerStore}>{candidate.name}</Text>
                      <Text style={styles.offerMeta}>
                        Unverified candidate
                        {candidate.unitPrice?.label ? ` · ${candidate.unitPrice.label}` : ""}
                      </Text>
                    </View>
                    <Text style={styles.offerPrice}>{candidate.priceFormatted}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Recent Scan History */}
        <View style={styles.card}>
          <View style={styles.historyHeader}>
            <Text style={styles.sectionLabel}>Recent Scans ({history.length})</Text>
            {history.length > 0 && (
              <Pressable
                onPress={() => {
                  void clearScanHistory().then(() => setHistory([]));
                }}
              >
                <Text style={styles.clearLink}>Clear</Text>
              </Pressable>
            )}
          </View>
          {history.length === 0 ? (
            <Text style={styles.emptyHistory}>
              Your recent scans are stored locally on this device. Tap any sample barcode above to
              try one.
            </Text>
          ) : (
            history.map((item) => (
              <Pressable
                key={item.barcode}
                onPress={() => void performLookup(item.barcode)}
                style={styles.historyRow}
              >
                <View style={styles.offerLeft}>
                  <Text style={styles.historyName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.historyMeta}>
                    {item.barcode} · {item.format} · {item.source ?? "Source unknown"} · Scanned {item.scannedAt}
                    {item.source && item.cheapestStore ? ` · Best at ${item.cheapestStore}` : ""}
                  </Text>
                </View>
                <Text style={styles.historyPrice}>
                  {item.source ? item.cheapestPriceFormatted ?? (item.found ? "Matched" : "No match") : "Recheck"}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F8FAFC" },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  demoBanner: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FCD34D",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  demoTitle: { fontSize: 13, fontWeight: "700", color: "#92400E" },
  demoBody: { fontSize: 12, color: "#78350F", marginTop: 2 },
  header: { gap: 4 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandLogo: { width: 32, height: 32, borderRadius: 16 },
  eyebrow: { fontSize: 11, fontWeight: "700", letterSpacing: 1, color: "#059669" },
  title: { fontSize: 28, fontWeight: "800", color: "#0F172A" },
  subtitle: { fontSize: 13, color: "#475569", lineHeight: 19 },
  quotaPill: {
    alignSelf: "flex-start",
    marginTop: 6,
    backgroundColor: "#FFFFFF",
    borderColor: "#E2E8F0",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  quotaText: { fontSize: 11, fontWeight: "600", color: "#334155" },
  areaRow: { flexGrow: 0 },
  areaChip: {
    backgroundColor: "#FFFFFF",
    borderColor: "#CBD5E1",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
  },
  areaChipActive: { backgroundColor: "#0F172A", borderColor: "#0F172A" },
  areaChipText: { fontSize: 12, fontWeight: "600", color: "#334155" },
  areaChipTextActive: { color: "#FFFFFF" },
  scanCta: {
    backgroundColor: "#059669",
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 18,
    alignItems: "center",
  },
  scanCtaTitle: { fontSize: 16, fontWeight: "700", color: "#FFFFFF" },
  scanCtaSubtitle: { fontSize: 12, color: "#D1FAE5", marginTop: 2 },
  cameraCard: {
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#0F172A",
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  camera: { width: "100%", height: 260 },
  cameraOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 260,
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "none",
  },
  scanFrame: {
    width: 220,
    height: 110,
    borderWidth: 2,
    borderColor: "#34D399",
    borderRadius: 12,
    backgroundColor: "rgba(52, 211, 153, 0.08)",
  },
  scanHint: {
    marginTop: 10,
    fontSize: 11,
    fontWeight: "600",
    color: "#FFFFFF",
    backgroundColor: "rgba(15, 23, 42, 0.7)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  cameraActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 12,
    gap: 10,
  },
  primaryButton: {
    flex: 1,
    backgroundColor: "#059669",
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  primaryButtonText: { color: "#FFFFFF", fontWeight: "700", fontSize: 13 },
  secondaryButton: {
    flex: 1,
    backgroundColor: "#334155",
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryButtonText: { color: "#F8FAFC", fontWeight: "600", fontSize: 13 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    borderColor: "#E2E8F0",
    borderWidth: 1,
    gap: 10,
  },
  sectionLabel: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  inputRow: { flexDirection: "row", gap: 8 },
  input: {
    flex: 1,
    borderColor: "#CBD5E1",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    backgroundColor: "#F8FAFC",
    color: "#0F172A",
  },
  lookupButton: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  lookupButtonText: { color: "#FFFFFF", fontWeight: "700", fontSize: 13 },
  samplesTitle: { fontSize: 12, fontWeight: "600", color: "#64748B", marginTop: 2 },
  samplesWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  samplePill: {
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderColor: "#E2E8F0",
    borderWidth: 1,
  },
  samplePillLabel: { fontSize: 12, fontWeight: "700", color: "#0F172A" },
  samplePillCode: { fontSize: 10, color: "#64748B", marginTop: 1 },
  errorBox: {
    backgroundColor: "#FFF1F2",
    borderColor: "#FECDD3",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  errorText: { fontSize: 13, color: "#9F1239", fontWeight: "500" },
  resultsStack: { gap: 14 },
  resultHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  resultHeaderText: { flex: 1, gap: 4 },
  formatBadge: { fontSize: 11, fontWeight: "700", color: "#059669" },
  productTitle: { fontSize: 18, fontWeight: "800", color: "#0F172A" },
  savingBadge: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: "flex-end",
  },
  savingLabel: { fontSize: 9, fontWeight: "800", color: "#047857" },
  savingAmount: { fontSize: 14, fontWeight: "800", color: "#065F46" },
  offersList: { gap: 8 },
  offerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    gap: 10,
  },
  offerRowCheapest: { borderColor: "#6EE7B7", backgroundColor: "#ECFDF5" },
  offerLeft: { flex: 1, gap: 2 },
  offerStore: { fontSize: 13, fontWeight: "700", color: "#0F172A" },
  offerMeta: { fontSize: 11, color: "#64748B" },
  promoText: { fontSize: 11, fontWeight: "600", color: "#B45309", marginTop: 2 },
  offerRight: { alignItems: "flex-end", gap: 2 },
  offerPrice: { fontSize: 16, fontWeight: "800", color: "#0F172A" },
  shelfStrike: { fontSize: 11, color: "#64748B", textDecorationLine: "line-through" },
  buyLink: { fontSize: 11, fontWeight: "700", color: "#059669", marginTop: 2 },
  notFoundBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 8,
  },
  notFoundTitle: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  notFoundBody: { fontSize: 12, color: "#475569", lineHeight: 18 },
  fallbackCtaButton: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  fallbackCtaText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  fallbackCard: {
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 12,
    gap: 8,
  },
  fallbackResults: { gap: 6, marginTop: 4 },
  fallbackMatchTitle: { fontSize: 13, fontWeight: "700", color: "#0F172A" },
  fallbackRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  matrixSubtitle: { fontSize: 12, color: "#64748B" },
  seedPill: {
    backgroundColor: "#F1F5F9",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  seedText: { fontSize: 11, fontWeight: "600", color: "#334155" },
  matrixRow: {
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 8,
    gap: 3,
  },
  matrixTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  matrixStore: { fontSize: 13, fontWeight: "700", color: "#0F172A" },
  matrixDetail: { fontSize: 11, color: "#64748B", lineHeight: 16 },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: "#F1F5F9",
  },
  statusPillText: { fontSize: 10, fontWeight: "700", color: "#475569" },
  statusVerified: { backgroundColor: "#DCFCE7" },
  statusVerifiedText: { color: "#166534" },
  statusWarning: { backgroundColor: "#FEF3C7" },
  statusWarningText: { color: "#92400E" },
  statusError: { backgroundColor: "#FFE4E6" },
  statusErrorText: { color: "#9F1239" },
  makroRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  historyHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  clearLink: { fontSize: 12, fontWeight: "600", color: "#DC2626" },
  emptyHistory: { fontSize: 12, color: "#64748B" },
  historyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 9,
    gap: 10,
  },
  historyName: { fontSize: 13, fontWeight: "600", color: "#0F172A" },
  historyMeta: { fontSize: 11, color: "#64748B", marginTop: 1 },
  historyPrice: { fontSize: 13, fontWeight: "700", color: "#059669" },
});
