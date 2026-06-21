"use server";

/**
 * Server action for the Auto Layout feature.
 *
 * Responsibilities
 * ────────────────
 * 1. Authenticate + authorise the caller (same pattern as hall-tables.ts).
 * 2. Optionally bulk-delete the scheme's current tables.
 * 3. Bulk-insert the generated positions as new hall_table rows.
 * 4. Best-effort activity log (never blocks or rolls back the mutation).
 *
 * The caller (AutoLayoutDialog) runs generateGridLayout() entirely on the
 * client and passes only the resulting positions array, so this action does
 * no algorithmic work — just DB writes.  No DB writes happen until the final
 * list is ready (Part 4, §9 of spec).
 */

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type { HallTable } from "@/lib/types";
import { actorName, logActivity } from "./_activity-log";
import {
  assertMember,
  getEstablishmentForScheme,
  getMembership,
  logUnauthorized,
} from "./_auth";

// biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
type AnySupabase = any;

/** Coerce numeric DB columns to JS number (mirrors hall-tables.ts). */
function normalize(row: Record<string, unknown>): HallTable {
  return { ...(row as HallTable), x: Number(row.x), y: Number(row.y) };
}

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
    logUnauthorized("auto-layout access", { schemeId, userId: user.id });
    return { error: "Not authorized." };
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("auto-layout access", {
      schemeId,
      establishmentId,
      userId: user.id,
    });
    return authError;
  }

  return { userId: user.id, userEmail: user.email ?? null, establishmentId };
}

export interface AutoLayoutActionOptions {
  /** Pre-computed table positions from generateGridLayout(). */
  positions: Array<{ x: number; y: number }>;
  /** Seats to assign to every generated table. */
  seats: number;
  /** When true, all existing tables for the scheme are deleted first. */
  replaceExisting: boolean;
  // ── Fields kept only for the activity log payload ──
  tableWidth: number;
  tableHeight: number;
  minSpacing: number;
  padding: number;
}

/**
 * Applies an auto-generated layout to a scheme.
 *
 * Returns the newly inserted HallTable rows so the calling editor can update
 * its local state immediately (before realtime events arrive), avoiding a
 * blank-canvas flash — same technique used by restoreSnapshot().
 */
export async function applyAutoLayout(
  schemeId: string,
  options: AutoLayoutActionOptions,
): Promise<{ data: HallTable[] } | { error: string }> {
  const {
    positions,
    seats,
    replaceExisting,
    tableWidth,
    tableHeight,
    minSpacing,
    padding,
  } = options;

  // Nothing to insert → return early without touching the DB.
  if (positions.length === 0) return { data: [] };

  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  // ── Step 1: optionally replace existing tables ──────────────────────────────
  if (replaceExisting) {
    const { error: delErr } = await supabase
      .from("hall_tables")
      .delete()
      .eq("scheme_id", schemeId);

    if (delErr) return { error: delErr.message };
  }

  // ── Step 2: determine starting table_number ─────────────────────────────────
  // When not replacing, continue from the highest existing number.
  let startNumber = 1;
  if (!replaceExisting) {
    const { data: existing } = await supabase
      .from("hall_tables")
      .select("table_number")
      .eq("scheme_id", schemeId)
      .order("table_number", { ascending: false })
      .limit(1);

    if (existing?.[0]?.table_number != null) {
      startNumber = existing[0].table_number + 1;
    }
  }

  // ── Step 3: bulk insert ─────────────────────────────────────────────────────
  const rows = positions.map((pos, i) => ({
    scheme_id: schemeId,
    table_number: startNumber + i,
    seats,
    x: pos.x,
    y: pos.y,
    status: "free" as const,
  }));

  const { data: inserted, error: insErr } = await supabase
    .from("hall_tables")
    .insert(rows)
    .select();

  if (insErr) return { error: insErr.message };

  const newTables = ((inserted ?? []) as Record<string, unknown>[]).map(
    normalize,
  );

  // ── Step 4: best-effort activity log ───────────────────────────────────────
  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "scheme",
    entityId: schemeId,
    action: "auto_layout_generated",
    payload: {
      numberOfTables: newTables.length,
      spacing: minSpacing,
      padding,
      dimensions: { tableWidth, tableHeight },
      seats,
      replaceExisting,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: newTables };
}
