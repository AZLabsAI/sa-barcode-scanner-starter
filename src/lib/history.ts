import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ScanHistoryEntry } from "./types";

const STORAGE_KEY = "azlabs_sa_barcode_scan_history_v1";
const MAX_HISTORY_ITEMS = 20;

export async function loadScanHistory(): Promise<ScanHistoryEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ScanHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export async function saveScanHistoryEntry(entry: ScanHistoryEntry): Promise<ScanHistoryEntry[]> {
  const current = await loadScanHistory();
  const deduped = current.filter((item) => item.barcode !== entry.barcode);
  const updated = [entry, ...deduped].slice(0, MAX_HISTORY_ITEMS);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Non-fatal persistence failure
  }
  return updated;
}

export async function clearScanHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}
