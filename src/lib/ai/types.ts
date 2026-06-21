/**
 * Shared types for the ШІ-модуль (AI intelligent-analysis & support module),
 * described in the thesis §2.4 (concept) and §3.4 / Table 3.8 (functions).
 *
 * The module turns a scheme configuration (snapshot) plus a slice of the
 * activity log into:
 *   • a set of detected spatial problems,
 *   • human-readable recommendations,
 *   • a machine-readable `LayoutConstraints` JSON the auto-generator can re-run
 *     with (Table 3.8: "Генерація constraints JSON").
 *
 * Everything here is plain JSON so it can cross the server-action boundary and,
 * when configured, be exchanged with the OpenAI Responses API as a structured
 * output.
 */

/** Severity buckets used to colour-code problems and order recommendations. */
export type Severity = "info" | "warning" | "critical";

/** A single spatial problem detected in the configuration. */
export interface SpatialProblem {
  /** Stable kind so the UI can group / icon them. */
  kind:
    | "overlap" // two tables (with their seats) physically intersect
    | "out_of_bounds" // a table sits partly/fully outside the scheme
    | "dense_zone" // a region is packed beyond a comfortable density
    | "narrow_aisle" // gap between neighbours is below the walkway minimum
    | "edit_hotspot"; // a zone the user re-edited repeatedly after generation
  severity: Severity;
  /** Short title, ready to render. */
  title: string;
  /** One-sentence explanation of why this is a problem. */
  detail: string;
  /** Ids of the tables this problem concerns (may be empty for zone problems). */
  tableIds: string[];
}

/** A suggestion the user can accept, reject, or partially apply (human-in-the-loop). */
export interface Recommendation {
  id: string;
  severity: Severity;
  /** Plain-language recommendation text. */
  text: string;
  /**
   * Optional constraint delta that, when applied, lets the generator rebuild a
   * better layout. Absent for purely advisory recommendations.
   */
  constraints?: Partial<LayoutConstraints>;
}

/**
 * Machine-readable constraints for the auto-generator (Table 3.8). These mirror
 * the inputs of `generateGridLayout` so a recommendation can be applied by
 * re-running generation with stricter spacing / padding, etc.
 */
export interface LayoutConstraints {
  /** Minimum spacing between table envelopes (px). */
  minSpacing: number;
  /** Padding kept clear at the scheme edges (px). */
  padding: number;
  /** Seats assigned to each generated table. */
  seats: number;
  /** Whether existing tables should be replaced when regenerating. */
  replaceExisting: boolean;
}

/** Quality metrics summarising the configuration (thesis §2.1 criteria). */
export interface QualityMetrics {
  tableCount: number;
  /** Fraction of the scheme area covered by table envelopes (0..1). */
  occupancy: number;
  /** Number of pairwise envelope overlaps. */
  overlapCount: number;
  /** Number of tables breaching the scheme bounds. */
  outOfBoundsCount: number;
  /**
   * Spread balance in [0..1]; 1 means tables are evenly distributed across the
   * scheme, lower means clustered. Derived from quadrant occupancy variance.
   */
  balance: number;
}

/** The full result returned by the AI module. */
export interface AiAnalysisResult {
  metrics: QualityMetrics;
  problems: SpatialProblem[];
  recommendations: Recommendation[];
  /** Suggested constraints for a single "apply all" regeneration. */
  suggestedConstraints: LayoutConstraints;
  /** Natural-language summary. Comes from the LLM when configured, else local. */
  summary: string;
  /** True when an LLM enriched the summary/recommendations; false for local-only. */
  llmUsed: boolean;
}
