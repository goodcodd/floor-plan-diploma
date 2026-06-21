"use server";

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type { HallTable } from "@/lib/types";
import { actorName, logActivity, logTableMovedBatched } from "./_activity-log";
import {
  assertMember,
  getEstablishmentForScheme,
  getMembership,
  logUnauthorized,
} from "./_auth";

/** Coerce numeric DB columns to JS number (incl. migration-007 shape/size fields). */
function normalize(row: Record<string, unknown>): HallTable {
  return {
    ...(row as HallTable),
    x: Number(row.x),
    y: Number(row.y),
    rotation: row.rotation != null ? Number(row.rotation) : 0,
    width: row.width != null ? Number(row.width) : null,
    height: row.height != null ? Number(row.height) : null,
  };
}

// ─── Shared auth guard ────────────────────────────────────────────────────────
//
// All mutations verify:
//   1. The caller is authenticated.
//   2. They are a member (owner or manager) of the establishment that owns the scheme.
//
// RLS provides the same check at the DB layer; the explicit check here:
//   - gives a deterministic error rather than a silent 0-row result,
//   - prevents IDOR (caller cannot probe foreign scheme IDs without membership),
//   - logs unauthorized attempts in dev.
//
// For UPDATE/DELETE we additionally add `.select("id")` so a silent RLS block
// (0 rows affected, no error) is surfaced as an explicit error rather than a
// false success.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Verifies the caller can mutate tables within a scheme.
 * Returns resolved auth context on success so callers can use it for logging
 * without a redundant round-trip.
 */
async function assertSchemeAccess(
  // biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
  supabase: any,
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
    logUnauthorized("hall-tables access", { schemeId, userId: user.id });
    return { error: "Not authorized." };
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("hall-tables access", {
      schemeId,
      establishmentId,
      userId: user.id,
    });
    return authError;
  }

  return { userId: user.id, userEmail: user.email ?? null, establishmentId };
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export async function createHallTable(
  schemeId: string,
  x: number,
  y: number,
  opts?: {
    seats?: number;
    status?: "free" | "reserved";
    shape?: HallTable["shape"];
    rotation?: number;
    width?: number | null;
    height?: number | null;
  },
): Promise<{ data: HallTable } | { error: string }> {
  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  // Auto-increment table_number within the scheme
  const { data: existing } = await supabase
    .from("hall_tables")
    .select("table_number")
    .eq("scheme_id", schemeId)
    .order("table_number", { ascending: false })
    .limit(1);

  const nextNumber =
    existing?.[0]?.table_number != null ? existing[0].table_number + 1 : 1;

  const seats = Math.max(1, Math.min(99, Math.round(opts?.seats ?? 2)));
  const status = opts?.status === "reserved" ? "reserved" : "free";

  const { data, error } = await supabase
    .from("hall_tables")
    .insert({
      scheme_id: schemeId,
      table_number: nextNumber,
      seats,
      x,
      y,
      status,
      shape: opts?.shape ?? "rect",
      rotation: opts?.rotation ?? 0,
      width: opts?.width ?? null,
      height: opts?.height ?? null,
    })
    .select()
    .single();

  if (error) return { error: error.message };

  // Best-effort audit log (non-blocking)
  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "hall_table",
    entityId: data.id,
    action: "table_created",
    payload: {
      x,
      y,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: normalize(data) };
}

export async function updateHallTablePosition(
  id: string,
  x: number,
  y: number,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  // Pre-fetch current position + establishment context (runs before the UPDATE
  // so we can record the "from" coordinates in the audit log).
  // The SELECT is RLS-protected — unauthorized callers get null back, and the
  // subsequent UPDATE will also return 0 rows, so we still surface the error.
  const [
    {
      data: { user },
    },
    { data: pre },
  ] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from("hall_tables")
      .select("x, y, schemes(halls(establishment_id))")
      .eq("id", id)
      .single(),
  ]);

  // Use .select("id") so a silent RLS block (0 rows, no error) is detectable.
  const { data: updated, error } = await supabase
    .from("hall_tables")
    .update({ x, y })
    .eq("id", id)
    .select("id");

  if (error) return { error: error.message };
  if (!updated?.length) {
    logUnauthorized("updateHallTablePosition", { id });
    return { error: "Not authorized." };
  }

  // Best-effort audit log — only if the position actually changed.
  if (user && pre) {
    const fromX = Number((pre as Record<string, unknown>).x);
    const fromY = Number((pre as Record<string, unknown>).y);
    if (fromX !== x || fromY !== y) {
      // biome-ignore lint/suspicious/noExplicitAny: dynamic nested join shape
      const establishmentId = (pre as any)?.schemes?.halls?.establishment_id as
        | string
        | undefined;
      if (establishmentId) {
        void logTableMovedBatched({
          supabase,
          establishmentId,
          userId: user.id,
          tableId: id,
          fromX,
          fromY,
          toX: x,
          toY: y,
          actor: actorName({ id: user.id, email: user.email }),
        });
      }
    }
  }
}

export async function updateHallTable(
  id: string,
  updates: Partial<
    Pick<
      HallTable,
      | "status"
      | "seats"
      | "table_number"
      | "shape"
      | "rotation"
      | "width"
      | "height"
    >
  >,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  // Include scheme_id in the select so we can resolve the establishment for logging.
  const { data: updated, error } = await supabase
    .from("hall_tables")
    .update(updates)
    .eq("id", id)
    .select("id, scheme_id");

  if (error) return { error: error.message };
  if (!updated?.length) {
    logUnauthorized("updateHallTable", { id });
    return { error: "Not authorized." };
  }

  // Best-effort audit log
  void (async () => {
    const schemeId = (updated[0] as { scheme_id: string }).scheme_id;
    const [
      {
        data: { user },
      },
      establishmentId,
    ] = await Promise.all([
      supabase.auth.getUser(),
      getEstablishmentForScheme(supabase, schemeId),
    ]);
    if (!user || !establishmentId) return;
    await logActivity({
      supabase,
      establishmentId,
      userId: user.id,
      entityType: "hall_table",
      entityId: id,
      action: "table_updated",
      payload: {
        changed: updates,
        actor: actorName({ id: user.id, email: user.email }),
      },
    });
  })();
}

export async function deleteHallTable(
  id: string,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  // DELETE + .select("id, scheme_id") returns the deleted rows; 0 rows = RLS block or missing id.
  // scheme_id is needed to resolve establishment_id for the audit log.
  const { data: deleted, error } = await supabase
    .from("hall_tables")
    .delete()
    .eq("id", id)
    .select("id, scheme_id");

  if (error) return { error: error.message };
  if (!deleted?.length) {
    logUnauthorized("deleteHallTable", { id });
    return { error: "Not authorized." };
  }

  // Best-effort audit log
  void (async () => {
    const schemeId = (deleted[0] as { scheme_id: string }).scheme_id;
    const [
      {
        data: { user },
      },
      establishmentId,
    ] = await Promise.all([
      supabase.auth.getUser(),
      getEstablishmentForScheme(supabase, schemeId),
    ]);
    if (!user || !establishmentId) return;
    await logActivity({
      supabase,
      establishmentId,
      userId: user.id,
      entityType: "hall_table",
      entityId: id,
      action: "table_deleted",
      payload: { actor: actorName({ id: user.id, email: user.email }) },
    });
  })();
}

/**
 * Deletes every table in a scheme ("Clear all"). Returns the number removed so
 * the editor can confirm the bulk operation. RLS still applies per row.
 */
export async function deleteAllTables(
  schemeId: string,
): Promise<{ data: { deleted: number } } | { error: string }> {
  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  const { data: deleted, error } = await supabase
    .from("hall_tables")
    .delete()
    .eq("scheme_id", schemeId)
    .select("id");

  if (error) return { error: error.message };

  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "scheme",
    entityId: schemeId,
    action: "tables_cleared",
    payload: {
      count: deleted?.length ?? 0,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: { deleted: deleted?.length ?? 0 } };
}
