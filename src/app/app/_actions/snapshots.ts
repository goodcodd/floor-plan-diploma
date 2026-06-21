"use server";

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type {
  HallTable,
  SchemeSnapshot,
  SnapshotTableEntry,
} from "@/lib/types";
import { actorName, logActivity } from "./_activity-log";
import {
  assertMember,
  getEstablishmentForScheme,
  getMembership,
  logUnauthorized,
} from "./_auth";

// biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
type AnySupabase = any;

// ─── Auth guard ───────────────────────────────────────────────────────────────
//
// Same pattern as assertSchemeAccess in hall-tables.ts.
// Kept local to avoid a premature shared abstraction until there are ≥3 callers.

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
    logUnauthorized("snapshots access", { schemeId, userId: user.id });
    return { error: "Not authorized." };
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("snapshots access", {
      schemeId,
      establishmentId,
      userId: user.id,
    });
    return authError;
  }

  return { userId: user.id, userEmail: user.email ?? null, establishmentId };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Coerce numeric DB columns to JS number. */
function normalizeTable(row: Record<string, unknown>): HallTable {
  return { ...(row as HallTable), x: Number(row.x), y: Number(row.y) };
}

// ─── Actions ──────────────────────────────────────────────────────────────────

/**
 * Captures the current state of a scheme (meta + all tables) as a named
 * snapshot and inserts it into scheme_snapshots.
 */
export async function createSnapshot(
  schemeId: string,
  name: string,
): Promise<{ data: SchemeSnapshot } | { error: string }> {
  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  // Fetch scheme details and current tables in parallel.
  const [
    { data: scheme, error: schemeErr },
    { data: tables, error: tablesErr },
  ] = await Promise.all([
    supabase
      .from("schemes")
      .select("id, name, width, height")
      .eq("id", schemeId)
      .single(),
    supabase
      .from("hall_tables")
      .select("table_number, seats, x, y, status")
      .eq("scheme_id", schemeId),
  ]);

  if (schemeErr || !scheme) return { error: "Scheme not found." };
  if (tablesErr) return { error: "Failed to load tables." };

  const snapshotPayload = {
    scheme: {
      id: scheme.id as string,
      name: scheme.name as string,
      width: scheme.width as number,
      height: scheme.height as number,
    },
    tables: ((tables ?? []) as Record<string, unknown>[]).map(
      (t): SnapshotTableEntry => ({
        table_number: t.table_number as number | null,
        seats: t.seats as number,
        x: Number(t.x),
        y: Number(t.y),
        status: t.status as "free" | "reserved",
      }),
    ),
  };

  const snapshotName =
    name.trim() !== "" ? name.trim() : new Date().toLocaleString();

  const { data: created, error } = await supabase
    .from("scheme_snapshots")
    .insert({
      scheme_id: schemeId,
      establishment_id: auth.establishmentId,
      created_by: auth.userId,
      name: snapshotName,
      snapshot: snapshotPayload,
    })
    .select()
    .single();

  if (error) return { error: error.message };

  // Best-effort audit log
  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "scheme",
    entityId: schemeId,
    action: "snapshot_created",
    payload: {
      snapshotId: (created as SchemeSnapshot).id,
      name: snapshotName,
      tableCount: snapshotPayload.tables.length,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: created as SchemeSnapshot };
}

/**
 * Returns all snapshots for a scheme, newest first.
 * Includes full snapshot jsonb — individual snapshots are small enough to
 * transfer in the list response (avoids a separate fetch on restore).
 */
export async function listSnapshots(
  schemeId: string,
): Promise<{ data: SchemeSnapshot[] } | { error: string }> {
  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  const { data, error } = await supabase
    .from("scheme_snapshots")
    .select("*")
    .eq("scheme_id", schemeId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return { error: error.message };
  return { data: (data ?? []) as SchemeSnapshot[] };
}

/**
 * Restores a snapshot by replacing all current hall_tables for the scheme
 * with the tables stored in the snapshot.
 *
 * New UUIDs are generated for the inserted rows — the existing realtime
 * subscription in useFloorPlanTables will deliver DELETE and INSERT events
 * automatically so other open editors update without a page reload.
 *
 * Returns the newly inserted tables so the calling editor can update local
 * state immediately (before realtime events arrive) to avoid a blank-canvas
 * flash.
 */
export async function restoreSnapshot(
  snapshotId: string,
): Promise<{ data: HallTable[] } | { error: string }> {
  const supabase = createClient(await cookies());

  // Fetch the snapshot row.  RLS blocks cross-tenant access at the DB layer,
  // so an unauthorized caller gets a "not found" rather than a 403.
  const { data: snap, error: snapErr } = await supabase
    .from("scheme_snapshots")
    .select("*")
    .eq("id", snapshotId)
    .single();

  if (snapErr || !snap) return { error: "Snapshot not found." };

  const schemeId: string = (snap as SchemeSnapshot).scheme_id;
  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  // Replace current tables: delete all, then bulk-insert from snapshot.
  // Both operations are covered by existing hall_tables RLS policies.
  const { error: delErr } = await supabase
    .from("hall_tables")
    .delete()
    .eq("scheme_id", schemeId);

  if (delErr) return { error: delErr.message };

  const snapshotData = (snap as SchemeSnapshot).snapshot;
  const rows = snapshotData.tables.map((t) => ({
    scheme_id: schemeId,
    table_number: t.table_number,
    seats: t.seats,
    x: t.x,
    y: t.y,
    status: t.status,
  }));

  let newTables: HallTable[] = [];
  if (rows.length > 0) {
    const { data: inserted, error: insErr } = await supabase
      .from("hall_tables")
      .insert(rows)
      .select();

    if (insErr) return { error: insErr.message };
    newTables = ((inserted ?? []) as Record<string, unknown>[]).map(
      normalizeTable,
    );
  }

  // Best-effort audit log
  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "scheme",
    entityId: schemeId,
    action: "snapshot_restored",
    payload: {
      snapshotId,
      name: (snap as SchemeSnapshot).name,
      restoredTableCount: newTables.length,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: newTables };
}

/**
 * Deletes a snapshot by id.
 * Requires manager or owner role (enforced by RLS policy on scheme_snapshots).
 */
export async function deleteSnapshot(
  snapshotId: string,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  // Fetch scheme_id for the auth check (RLS also validates membership).
  const { data: snap, error: snapErr } = await supabase
    .from("scheme_snapshots")
    .select("scheme_id")
    .eq("id", snapshotId)
    .single();

  if (snapErr || !snap) return { error: "Snapshot not found." };

  const auth = await assertSchemeAccess(
    supabase,
    (snap as { scheme_id: string }).scheme_id,
  );
  if ("error" in auth) return auth;

  const { error } = await supabase
    .from("scheme_snapshots")
    .delete()
    .eq("id", snapshotId);

  if (error) return { error: error.message };
}
