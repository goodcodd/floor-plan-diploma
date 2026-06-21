/**
 * Deterministic spatial-analysis core of the ШІ-модуль (thesis §3.4, Table 3.8:
 * "Аналіз snapshot", "Аналіз activity log", "Виявлення просторових проблем").
 *
 * This is a pure, dependency-free function: given the scheme, its tables and a
 * slice of the activity log it returns problems, quality metrics, a baseline
 * set of recommendations and a suggested `LayoutConstraints` for regeneration.
 *
 * It runs entirely without any external service, so the AI module is always
 * useful even when no LLM key is configured — the LLM layer (openai.ts) only
 * *enriches* this result with natural-language phrasing and looser-requirement
 * interpretation.
 */

import {
  GRID,
  SEAT_DOT_R,
  SEAT_GAP,
  TABLE_H,
  TABLE_W,
} from "@/components/floorplan/utils/constants";
import type { ActivityLog, HallTable, Scheme } from "@/lib/types";
import type {
  LayoutConstraints,
  QualityMetrics,
  Recommendation,
  SpatialProblem,
} from "./types";

// Per-side padding of the seat ring around a table body — same value the
// CP-SAT solver uses for its envelope rectangles (see optimizeLayout.ts).
const TABLE_SEAT_PAD = 2 * SEAT_DOT_R + SEAT_GAP; // 12 px

/** Comfortable minimum clear gap between two table envelopes (px). */
const COMFORT_AISLE = GRID; // 20 px

/**
 * Cap on how many problems of each kind are surfaced. The pairwise passes are
 * O(n²) and a badly packed layout could otherwise emit thousands of near-
 * identical entries — bloating the server-action payload and the UI list. The
 * true totals are always preserved in the quality metrics (overlapCount, etc.),
 * so capping only trims the per-item detail, never the headline numbers.
 */
const MAX_PROBLEMS_PER_KIND = 8;

/** Envelope rectangle wrapping a table body plus its seat ring. */
interface Envelope {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function envelopeOf(t: HallTable): Envelope {
  return {
    id: t.id,
    x: t.x - TABLE_SEAT_PAD,
    y: t.y - TABLE_SEAT_PAD,
    w: TABLE_W + 2 * TABLE_SEAT_PAD,
    h: TABLE_H + 2 * TABLE_SEAT_PAD,
  };
}

/** Axis-aligned gap between two rectangles; negative means they overlap. */
function rectGap(a: Envelope, b: Envelope): number {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  // If they overlap on both axes, gap is negative (deepest penetration).
  if (dx < 0 && dy < 0) return Math.max(dx, dy);
  // Otherwise the separation is the larger positive axis distance.
  return Math.max(dx, dy);
}

export interface AnalysisInput {
  scheme: Scheme;
  tables: HallTable[];
  /** Recent activity-log entries (newest first is fine; order-agnostic). */
  activity: ActivityLog[];
}

export interface LocalAnalysis {
  metrics: QualityMetrics;
  problems: SpatialProblem[];
  recommendations: Recommendation[];
  suggestedConstraints: LayoutConstraints;
}

/**
 * Runs the full deterministic analysis.
 *
 * Detection passes:
 *   1. Pairwise envelope overlaps  → "overlap" (critical)
 *   2. Out-of-bounds envelopes     → "out_of_bounds" (critical)
 *   3. Narrow aisles               → "narrow_aisle" (warning)
 *   4. Dense zones (grid buckets)  → "dense_zone" (warning)
 *   5. Edit hotspots (activity log)→ "edit_hotspot" (info)
 */
export function analyzeLayout(input: AnalysisInput): LocalAnalysis {
  const { scheme, tables, activity } = input;
  const envelopes = tables.map(envelopeOf);

  const problems: SpatialProblem[] = [];

  // Per-kind cap: keeps `problems` bounded regardless of table count. Returns
  // false once a kind is full so callers can `break`/`continue` out of hot loops.
  const perKind: Partial<Record<SpatialProblem["kind"], number>> = {};
  function addProblem(p: SpatialProblem): boolean {
    const n = perKind[p.kind] ?? 0;
    if (n >= MAX_PROBLEMS_PER_KIND) return false;
    perKind[p.kind] = n + 1;
    problems.push(p);
    return true;
  }

  // ── 1. Overlaps + 3. Narrow aisles (single pairwise pass) ────────────────
  let overlapCount = 0;
  let narrowCount = 0;
  for (let i = 0; i < envelopes.length; i++) {
    for (let j = i + 1; j < envelopes.length; j++) {
      const gap = rectGap(envelopes[i], envelopes[j]);
      if (gap < 0) {
        overlapCount++;
        addProblem({
          kind: "overlap",
          severity: "critical",
          title: `Столи ${labelOf(tables[i])} і ${labelOf(tables[j])} перетинаються`,
          detail:
            "Зони столів накладаються — гості та персонал не зможуть вільно пройти. Рознесіть столи або запустіть оптимізацію.",
          tableIds: [tables[i].id, tables[j].id],
        });
      } else if (gap < COMFORT_AISLE) {
        narrowCount++;
        addProblem({
          kind: "narrow_aisle",
          severity: "warning",
          title: `Завузький прохід між столами ${labelOf(tables[i])} і ${labelOf(tables[j])}`,
          detail: `Відстань ${Math.round(gap)} px менша за рекомендовані ${COMFORT_AISLE} px для проходу.`,
          tableIds: [tables[i].id, tables[j].id],
        });
      }
    }
  }

  // ── 2. Out-of-bounds ──────────────────────────────────────────────────────
  let outOfBoundsCount = 0;
  for (let i = 0; i < envelopes.length; i++) {
    const e = envelopes[i];
    if (
      e.x < 0 ||
      e.y < 0 ||
      e.x + e.w > scheme.width ||
      e.y + e.h > scheme.height
    ) {
      outOfBoundsCount++;
      addProblem({
        kind: "out_of_bounds",
        severity: "critical",
        title: `Стіл ${labelOf(tables[i])} виходить за межі схеми`,
        detail:
          "Частина столу або його місць розташована поза робочою областю. Перемістіть його всередину схеми.",
        tableIds: [tables[i].id],
      });
    }
  }

  // ── 4. Dense zones (3×3 grid buckets) ────────────────────────────────────
  const COLS = 3;
  const ROWS = 3;
  const cellW = scheme.width / COLS;
  const cellH = scheme.height / ROWS;
  const buckets: number[] = new Array(COLS * ROWS).fill(0);
  for (const t of tables) {
    const cx = t.x + TABLE_W / 2;
    const cy = t.y + TABLE_H / 2;
    const col = clampIndex(Math.floor(cx / cellW), COLS);
    const row = clampIndex(Math.floor(cy / cellH), ROWS);
    buckets[row * COLS + col]++;
  }
  const cellArea = cellW * cellH;
  const envArea =
    (TABLE_W + 2 * TABLE_SEAT_PAD) * (TABLE_H + 2 * TABLE_SEAT_PAD);
  // A cell is "dense" when its envelopes would cover > 55 % of its area.
  buckets.forEach((count, idx) => {
    const coverage = (count * envArea) / cellArea;
    if (coverage > 0.55 && count >= 3) {
      const row = Math.floor(idx / COLS);
      const col = idx % COLS;
      addProblem({
        kind: "dense_zone",
        severity: "warning",
        title: `Перевантажена зона (${zoneName(row, col)})`,
        detail: `У цій частині схеми згруповано ${count} столів — щільність близько ${Math.round(
          coverage * 100,
        )} %. Розподіліть столи рівномірніше.`,
        tableIds: [],
      });
    }
  });

  // ── 5. Edit hotspots from the activity log ───────────────────────────────
  // Tables that were moved/updated many times after generation likely indicate
  // the initial auto-layout did not match practical needs (thesis §3.4).
  const moveCounts = new Map<string, number>();
  for (const a of activity) {
    if (
      a.entity_type === "hall_table" &&
      (a.action === "table_moved" || a.action === "table_updated")
    ) {
      moveCounts.set(a.entity_id, (moveCounts.get(a.entity_id) ?? 0) + 1);
    }
  }
  for (const [tableId, count] of moveCounts) {
    const t = tables.find((x) => x.id === tableId);
    if (count >= 3 && t) {
      addProblem({
        kind: "edit_hotspot",
        severity: "info",
        title: `Стіл ${labelOf(t)} коригувався ${count} разів`,
        detail:
          "Багаторазове ручне коригування цього столу може означати, що початкове розміщення не відповідало вимогам. Розгляньте повторну генерацію зони.",
        tableIds: [tableId],
      });
    }
  }

  // ── Quality metrics ───────────────────────────────────────────────────────
  const occupancy = clamp01(
    (tables.length * envArea) / Math.max(1, scheme.width * scheme.height),
  );
  const balance = computeBalance(buckets, tables.length);

  const metrics: QualityMetrics = {
    tableCount: tables.length,
    occupancy,
    overlapCount,
    outOfBoundsCount,
    balance,
  };

  // ── Baseline recommendations + suggested constraints ─────────────────────
  const { recommendations, suggestedConstraints } = buildRecommendations({
    metrics,
    narrowCount,
    tables,
  });

  return { metrics, problems, recommendations, suggestedConstraints };
}

// ── Recommendation builder ─────────────────────────────────────────────────

function buildRecommendations({
  metrics,
  narrowCount,
  tables,
}: {
  metrics: QualityMetrics;
  narrowCount: number;
  tables: HallTable[];
}): {
  recommendations: Recommendation[];
  suggestedConstraints: LayoutConstraints;
} {
  const recommendations: Recommendation[] = [];

  // Pick a representative seat count (mode) for regeneration defaults.
  const seats = modeSeats(tables) ?? 2;

  // Start from the current generator defaults and tighten where needed.
  let minSpacing = GRID;
  let padding = TABLE_SEAT_PAD * 2;

  if (metrics.overlapCount > 0) {
    minSpacing = GRID * 2;
    recommendations.push({
      id: "fix-overlaps",
      severity: "critical",
      text: `Виявлено ${metrics.overlapCount} перетин(ів) столів. Збільшіть мінімальну відстань і перегенеруйте схему, або скористайтесь «Optimize layout» для усунення накладань.`,
      constraints: { minSpacing: GRID * 2 },
    });
  }

  if (metrics.outOfBoundsCount > 0) {
    padding = TABLE_SEAT_PAD * 3;
    recommendations.push({
      id: "fix-bounds",
      severity: "critical",
      text: `${metrics.outOfBoundsCount} стіл(ів) виходять за межі схеми. Збільшіть відступ від країв при повторній генерації.`,
      constraints: { padding: TABLE_SEAT_PAD * 3 },
    });
  }

  if (narrowCount > 0) {
    minSpacing = Math.max(minSpacing, Math.round(GRID * 1.5));
    recommendations.push({
      id: "widen-aisles",
      severity: "warning",
      text: `Є ${narrowCount} завузьк(их) прохід(ів). Рекомендуємо збільшити мінімальну відстань між столами для зручнішого пересування.`,
      constraints: { minSpacing },
    });
  }

  if (metrics.balance < 0.5 && metrics.tableCount >= 4) {
    recommendations.push({
      id: "rebalance",
      severity: "warning",
      text: "Столи розподілені нерівномірно по залу. Перегенерація з рівномірною сіткою дасть збалансованіше компонування.",
      constraints: { replaceExisting: true },
    });
  }

  if (metrics.occupancy > 0.7) {
    recommendations.push({
      id: "reduce-density",
      severity: "warning",
      text: `Зал заповнений на ${Math.round(
        metrics.occupancy * 100,
      )} %. Висока щільність ускладнює обслуговування — розгляньте зменшення кількості столів або збільшення площі.`,
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: "ok",
      severity: "info",
      text: "Серйозних просторових проблем не виявлено. Схема має коректну структуру та достатні проходи.",
    });
  }

  return {
    recommendations,
    suggestedConstraints: { minSpacing, padding, seats, replaceExisting: true },
  };
}

// ── Small helpers ───────────────────────────────────────────────────────────

function labelOf(t: HallTable): string {
  return t.table_number != null ? `№${t.table_number}` : t.id.slice(-4);
}

function clampIndex(i: number, n: number): number {
  return Math.max(0, Math.min(n - 1, i));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function zoneName(row: number, col: number): string {
  const v = ["верх", "центр", "низ"][row] ?? "центр";
  const h = ["ліворуч", "по центру", "праворуч"][col] ?? "по центру";
  return `${v}, ${h}`;
}

/**
 * Balance in [0..1] from quadrant-occupancy variance. With `n` tables spread
 * over `k` buckets, perfectly even is n/k per bucket; we map the normalised
 * variance to a 1→0 score.
 */
function computeBalance(buckets: number[], n: number): number {
  if (n === 0) return 1;
  const k = buckets.length;
  const mean = n / k;
  if (mean === 0) return 1;
  const variance = buckets.reduce((acc, c) => acc + (c - mean) ** 2, 0) / k;
  // Normalise by mean² (coefficient-of-variation²) and squash into [0,1].
  const cv2 = variance / (mean * mean);
  return clamp01(1 / (1 + cv2));
}

function modeSeats(tables: HallTable[]): number | null {
  if (tables.length === 0) return null;
  const counts = new Map<number, number>();
  for (const t of tables) counts.set(t.seats, (counts.get(t.seats) ?? 0) + 1);
  let best = tables[0].seats;
  let bestN = 0;
  for (const [seats, n] of counts) {
    if (n > bestN) {
      best = seats;
      bestN = n;
    }
  }
  return best;
}
