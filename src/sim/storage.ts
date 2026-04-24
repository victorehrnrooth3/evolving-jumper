/**
 * Persistence for the browser port. The Python version writes
 * best_genome.npy and history.pkl. Here we store:
 *
 *   - best_genome: the most recent best-ever genome, needed for warm-starts.
 *     Serialised as base64 in localStorage.
 *   - history:     per-generation fitness summary (best/mean/median) only,
 *     WITHOUT genome payloads, so the whole series fits well under the
 *     localStorage quota even for long runs. Restored only for chart display.
 *
 * Storing genomes for every generation (like history.pkl does on disk)
 * would blow past the 5-10 MB localStorage limit on long runs. Dropping
 * the per-generation genomes is safe because the GA's bestGenome property
 * walks the in-memory history; the persisted history is purely cosmetic.
 */

import type { GenerationStats } from "./types";

const BEST_GENOME_KEY = "evolving-jumper.best_genome.v1";
const HISTORY_KEY = "evolving-jumper.history.v2";
const MAX_HISTORY_PERSISTED = 2000;

function float64ArrayToBase64(arr: Float64Array): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const end = Math.min(bytes.length, i + chunk);
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, end)),
    );
  }
  return btoa(binary);
}

function base64ToFloat64Array(b64: string): Float64Array {
  const binary = atob(b64);
  const byteLen = binary.length;
  // Copy into a fresh, 8-byte-aligned ArrayBuffer so Float64Array is happy.
  const buffer = new ArrayBuffer(byteLen);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < byteLen; i++) bytes[i] = binary.charCodeAt(i);
  return new Float64Array(buffer);
}

interface StoredStatsSummary {
  generation: number;
  best_fitness: number;
  mean_fitness: number;
  median_fitness: number;
}

export function saveBestGenome(genome: Float64Array): void {
  try {
    localStorage.setItem(BEST_GENOME_KEY, float64ArrayToBase64(genome));
  } catch (e) {
    console.warn("Failed to persist best_genome:", e);
  }
}

export function loadBestGenome(): Float64Array | null {
  try {
    const b64 = localStorage.getItem(BEST_GENOME_KEY);
    if (!b64) return null;
    return base64ToFloat64Array(b64);
  } catch (e) {
    console.warn("Failed to load best_genome:", e);
    return null;
  }
}

/** Serialise only the numeric summary; genomes are omitted. */
export function saveHistory(history: GenerationStats[]): void {
  const slice =
    history.length > MAX_HISTORY_PERSISTED
      ? history.slice(history.length - MAX_HISTORY_PERSISTED)
      : history;
  const stored: StoredStatsSummary[] = slice.map((h) => ({
    generation: h.generation,
    best_fitness: h.best_fitness,
    mean_fitness: h.mean_fitness,
    median_fitness: h.median_fitness,
  }));
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(stored));
  } catch (e) {
    console.warn("Failed to persist history summary:", e);
  }
}

/** Load history for read-only display. Stored entries have no genome;
 *  callers needing one should fall back to loadBestGenome(). */
export function loadHistorySummary(): GenerationStats[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: StoredStatsSummary[] = JSON.parse(raw);
    const empty = new Float64Array(0);
    return parsed.map((s) => ({
      generation: s.generation,
      best_fitness: s.best_fitness,
      mean_fitness: s.mean_fitness,
      median_fitness: s.median_fitness,
      best_genome: empty,
    }));
  } catch (e) {
    console.warn("Failed to load history summary:", e);
    return [];
  }
}

export function hasBestGenome(): boolean {
  try {
    return localStorage.getItem(BEST_GENOME_KEY) !== null;
  } catch {
    return false;
  }
}

export function clearSavedState(): void {
  try {
    localStorage.removeItem(BEST_GENOME_KEY);
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* ignore */
  }
}
