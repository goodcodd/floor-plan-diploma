"use server";

/**
 * Server action for the ШІ-модуль (AI intelligent-analysis & support module),
 * thesis §3.4 / Table 3.8.
 *
 * Flow (mirrors the UML sequence in thesis Fig. 2.9):
 *   1. Authenticate + authorise the caller (same guard as auto-layout.ts).
 *   2. Load the current configuration (scheme + tables) — the "snapshot".
 *   3. Load a recent slice of the activity log for behavioural analysis.
 *   4. Run the deterministic spatial analysis (always available).
 *   5. Optionally enrich with the OpenAI Responses API (graceful: no key → skip).
 *   6. Best-effort activity-log entry recording that an analysis was run.
 *   7. Return a structured `AiAnalysisResult` for the editor (human-in-the-loop).
 *
 * No DB writes other than the best-effort log — analysis is read-only. Applying
 * a recommendation is a separate, explicit user action handled by the existing
 * auto-layout / optimize flows.
 */

import { cookies } from "next/headers";
import { composeSummary, enrichWithLlm, type LlmContext } from "@/lib/ai/llm";
import { analyzeLayout } from "@/lib/ai/spatialAnalysis";
import type { AiAnalysisResult, Recommendation } from "@/lib/ai/types";
import { createClient } from "@/lib/supabase/server";
import type { ActivityLog, HallTable, Scheme } from "@/lib/types";
import { actorName, logActivity } from "./_activity-log";
import {
  assertMember,
  getEstablishmentForScheme,
  getMembership,
  logUnauthorized,
} from "./_auth";

// biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
type AnySupabase = any;

/** Max activity-log rows pulled for edit-pattern analysis. */
const ACTIVITY_WINDOW = 200;

async function assertSchemeAccess(
  supabase: AnySupabase,
  schemeId: string,
): Promise<
  | { error: string }
  | { userId: string; userEmail: string | null; establishmentId: string }
> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const establishmentId = await getEstablishmentForScheme(supabase, schemeId);
  if (!establishmentId) {
    logUnauthorized("ai-analysis access", { schemeId, userId: user.id });
    return { error: "Not authorized." };
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("ai-analysis access", {
      schemeId,
      establishmentId,
      userId: user.id,
    });
    return authError;
  }

  return { userId: user.id, userEmail: user.email ?? null, establishmentId };
}

/** Coerce numeric DB columns to JS number (mirrors hall-tables.ts). */
function normalize(row: Record<string, unknown>): HallTable {
  return { ...(row as HallTable), x: Number(row.x), y: Number(row.y) };
}

export interface AnalyzeSchemeOptions {
  /** Optional free-form requirement, interpreted into constraints by the LLM. */
  userRequest?: string;
}

/**
 * Analyses a scheme and returns structured recommendations.
 *
 * Read-only with respect to the configuration; safe to call repeatedly.
 */
export async function analyzeScheme(
  schemeId: string,
  options: AnalyzeSchemeOptions = {},
): Promise<{ data: AiAnalysisResult } | { error: string }> {
  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  // ── Load scheme ──────────────────────────────────────────────────────────
  const { data: schemeRow, error: schemeErr } = await supabase
    .from("schemes")
    .select("id, name, width, height")
    .eq("id", schemeId)
    .single();

  if (schemeErr || !schemeRow) {
    return { error: schemeErr?.message ?? "Scheme not found." };
  }
  const scheme: Scheme = {
    id: schemeRow.id,
    name: schemeRow.name,
    width: Number(schemeRow.width),
    height: Number(schemeRow.height),
  };

  // ── Load tables (the configuration / snapshot) ────────────────────────────
  const { data: tableRows, error: tablesErr } = await supabase
    .from("hall_tables")
    .select("*")
    .eq("scheme_id", schemeId);

  if (tablesErr) return { error: tablesErr.message };
  const tables = ((tableRows ?? []) as Record<string, unknown>[]).map(
    normalize,
  );

  // ── Load a recent slice of the activity log ───────────────────────────────
  const { data: activityRows } = await supabase
    .from("activity_log")
    .select("*")
    .eq("establishment_id", auth.establishmentId)
    .order("created_at", { ascending: false })
    .limit(ACTIVITY_WINDOW);

  const activity = (activityRows ?? []) as ActivityLog[];

  // ── Deterministic analysis (always runs) ──────────────────────────────────
  const local = analyzeLayout({ scheme, tables, activity });

  // ── Optional LLM enrichment ───────────────────────────────────────────────
  const llmContext: LlmContext = {
    scheme: { width: scheme.width, height: scheme.height },
    metrics: local.metrics,
    problems: local.problems,
    userRequest: options.userRequest,
    baselineConstraints: local.suggestedConstraints,
  };
  const llm = await enrichWithLlm(llmContext);

  // Merge LLM-derived constraints into the suggested set (model wins per-field).
  const suggestedConstraints = {
    ...local.suggestedConstraints,
    ...(llm?.derivedConstraints ?? {}),
  };

  // Append the LLM's extra natural-language recommendations.
  const recommendations: Recommendation[] = [...local.recommendations];
  if (llm) {
    llm.extraRecommendations.forEach((text, i) => {
      recommendations.push({
        id: `llm-${i}`,
        severity: "info",
        text,
        constraints: i === 0 ? llm.derivedConstraints : undefined,
      });
    });
  }

  const result: AiAnalysisResult = {
    metrics: local.metrics,
    problems: local.problems,
    recommendations,
    suggestedConstraints,
    summary: composeSummary(local.metrics, llm),
    llmUsed: llm !== null,
  };

  // ── Best-effort activity log ──────────────────────────────────────────────
  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "scheme",
    entityId: schemeId,
    action: "ai_analysis_run",
    payload: {
      tableCount: result.metrics.tableCount,
      problemCount: result.problems.length,
      llmUsed: result.llmUsed,
      hasUserRequest: Boolean(options.userRequest),
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: result };
}
