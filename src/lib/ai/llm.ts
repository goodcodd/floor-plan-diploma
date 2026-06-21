/**
 * Optional LLM enrichment layer for the ШІ-модуль (thesis §3.4).
 *
 * Routed through the **Vercel AI Gateway** via the AI SDK: passing a plain
 * `"provider/model"` string to `generateObject` makes the SDK route the call
 * through the gateway automatically (unified API, failover, observability,
 * cost tracking). Authentication is OIDC by default — `VERCEL_OIDC_TOKEN`
 * (provisioned by `vercel env pull` locally, auto-refreshed on Vercel) — with a
 * static `AI_GATEWAY_API_KEY` as a fallback for CI / non-Vercel envs.
 *
 * Deliberately degradable:
 *   • No gateway auth configured → returns `null`; caller falls back to the
 *     deterministic analysis alone (badge shows "правила").
 *   • Any network/parse/timeout error → also `null`. The AI feature must never
 *     break the editor.
 *
 * Implements the "Перша форма" of AI support (interpreting free-form user
 * requirements into constraints) and "Генерація рекомендацій" from Table 3.8,
 * returning a schema-validated structured object.
 */

import { generateObject, jsonSchema } from "ai";
import type {
  AiAnalysisResult,
  LayoutConstraints,
  QualityMetrics,
  SpatialProblem,
} from "./types";

/**
 * Model slug routed through the AI Gateway (`provider/model`). Overridable via
 * the AI_GATEWAY_MODEL env var. A small, cheap model is enough for this
 * structured-extraction task.
 */
const DEFAULT_MODEL = process.env.AI_GATEWAY_MODEL ?? "openai/gpt-5.5";

/** Compact, token-frugal context handed to the model (thesis §3.4). */
export interface LlmContext {
  scheme: { width: number; height: number };
  metrics: QualityMetrics;
  problems: SpatialProblem[];
  /** Free-form user wish, e.g. "більше місця біля входу". Optional. */
  userRequest?: string;
  /** Baseline constraints the deterministic pass already suggested. */
  baselineConstraints: LayoutConstraints;
}

export interface LlmEnrichment {
  summary: string;
  /** Extra natural-language recommendations beyond the deterministic ones. */
  extraRecommendations: string[];
  /** Constraints the model derived from the user's free-form request. */
  derivedConstraints?: Partial<LayoutConstraints>;
}

/** Shape the model must return (validated by the JSON schema below). */
interface EnrichmentShape {
  summary: string;
  extraRecommendations: string[];
  derivedConstraints: {
    minSpacing: number | null;
    padding: number | null;
    seats: number | null;
    replaceExisting: boolean | null;
  } | null;
}

/** Structured-output JSON schema (strict — every field required, nulls allowed). */
const RESPONSE_SCHEMA = jsonSchema<EnrichmentShape>({
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    extraRecommendations: { type: "array", items: { type: "string" } },
    derivedConstraints: {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        minSpacing: { type: ["number", "null"] },
        padding: { type: ["number", "null"] },
        seats: { type: ["number", "null"] },
        replaceExisting: { type: ["boolean", "null"] },
      },
      required: ["minSpacing", "padding", "seats", "replaceExisting"],
    },
  },
  required: ["summary", "extraRecommendations", "derivedConstraints"],
});

const SYSTEM_PROMPT = `Ти — асистент із проєктування схем розміщення столів у залах закладів.
Працюєш у режимі human-in-the-loop: твої поради є рекомендаціями, остаточне рішення — за користувачем.
На основі метрик схеми, виявлених просторових проблем і (за наявності) побажання користувача:
1) сформулюй стислий зрозумілий підсумок стану схеми українською;
2) дай 1–4 практичні рекомендації щодо покращення;
3) якщо користувач висловив побажання — переклади його у числові обмеження генерації.

ВАЖЛИВО щодо derivedConstraints:
- minSpacing і padding задаються В ПІКСЕЛЯХ (абсолютні значення, НЕ коефіцієнти й не відсотки);
- відштовхуйся від baselineConstraints у вхідних даних: щоб «ширше/просторіше» — збільшуй відносно baseline, щоб «щільніше» — зменшуй;
- типові діапазони: minSpacing 16–80 px, padding 24–160 px, seats — ціле число 1–12;
- кожне поле, яке НЕ випливає з побажання користувача, став null (не вигадуй).`;

/** True when some gateway auth is available (OIDC token or static key). */
function gatewayConfigured(): boolean {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN,
  );
}

/**
 * Calls an LLM through the AI Gateway to enrich the deterministic analysis.
 * Returns `null` when the gateway is not configured or on any failure.
 */
export async function enrichWithLlm(
  ctx: LlmContext,
): Promise<LlmEnrichment | null> {
  if (!gatewayConfigured()) return null;

  const userPayload = {
    scheme: ctx.scheme,
    metrics: ctx.metrics,
    problems: ctx.problems.map((p) => ({
      kind: p.kind,
      severity: p.severity,
      title: p.title,
    })),
    baselineConstraints: ctx.baselineConstraints,
    userRequest: ctx.userRequest ?? null,
  };

  try {
    const { object } = await generateObject({
      model: DEFAULT_MODEL,
      schema: RESPONSE_SCHEMA,
      system: SYSTEM_PROMPT,
      prompt: JSON.stringify(userPayload),
      // 15 s ceiling so a slow model never hangs the server action.
      abortSignal: AbortSignal.timeout(15_000),
    });

    return {
      summary: typeof object.summary === "string" ? object.summary : "",
      extraRecommendations: Array.isArray(object.extraRecommendations)
        ? object.extraRecommendations.filter(
            (x): x is string => typeof x === "string",
          )
        : [],
      derivedConstraints: sanitizeConstraints(object.derivedConstraints),
    };
  } catch {
    // Any failure → degrade to deterministic-only analysis.
    return null;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Smallest plausible pixel value for spacing/padding. Anything below this is
 * treated as a non-pixel artifact (e.g. the model returned a ratio like 1.5)
 * and ignored, so the deterministic baseline is kept instead.
 */
const MIN_PX = 4;

/** Keeps only finite, sensible constraint fields; drops nulls and non-pixel noise. */
function sanitizeConstraints(
  raw: EnrichmentShape["derivedConstraints"],
): Partial<LayoutConstraints> | undefined {
  if (!raw) return undefined;
  const out: Partial<LayoutConstraints> = {};
  if (isPixel(raw.minSpacing)) out.minSpacing = Math.round(raw.minSpacing);
  if (isPixel(raw.padding)) out.padding = Math.round(raw.padding);
  if (isPositive(raw.seats)) {
    out.seats = Math.min(99, Math.max(1, Math.round(raw.seats)));
  }
  if (typeof raw.replaceExisting === "boolean") {
    out.replaceExisting = raw.replaceExisting;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function isPositive(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

/** A value that looks like an actual pixel measurement, not a ratio/percent. */
function isPixel(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= MIN_PX;
}

/** Builds the final summary, preferring the LLM's when present. */
export function composeSummary(
  metrics: QualityMetrics,
  llm: LlmEnrichment | null,
): string {
  if (llm?.summary) return llm.summary;
  const parts: string[] = [`Схема містить ${metrics.tableCount} стіл(ів).`];
  if (metrics.overlapCount > 0) {
    parts.push(`виявлено ${metrics.overlapCount} перетин(ів)`);
  }
  if (metrics.outOfBoundsCount > 0) {
    parts.push(`${metrics.outOfBoundsCount} поза межами`);
  }
  if (metrics.overlapCount === 0 && metrics.outOfBoundsCount === 0) {
    parts.push("критичних проблем немає");
  }
  parts.push(
    `заповненість ${Math.round(metrics.occupancy * 100)} %, ` +
      `рівномірність ${Math.round(metrics.balance * 100)} %.`,
  );
  return parts.join(", ");
}

/** Re-export to keep the analysis-result shape consistent for callers. */
export type { AiAnalysisResult };
