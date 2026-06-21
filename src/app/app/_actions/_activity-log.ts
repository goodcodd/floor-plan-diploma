/**
 * Best-effort activity log writers.
 *
 * This module is NOT a "use server" file — it is imported by server action
 * files that already carry that directive. Errors are silently swallowed so
 * that a logging failure never blocks or rolls back the primary mutation.
 *
 * Event model
 * ───────────
 * entity_type  "hall_table"
 * action       "table_created" | "table_moved" | "table_deleted" | "table_updated"
 * payload      free-form jsonb that captures useful context:
 *
 *   table_created  { x, y, actor }
 *   table_moved    { from: {x,y}, to: {x,y}, actor }   (only logged when pos changed)
 *   table_deleted  { actor }
 *   table_updated  { changed: { status?, seats?, table_number? }, actor }
 *
 * `actor` is the display name (email prefix or last-8 of user UUID) stored at
 * write time so the UI never has to join auth.users.
 *
 * Move-event coalescing
 * ─────────────────────
 * `logTableMovedBatched` calls the `log_table_moved_batched` DB function
 * (SECURITY DEFINER, migration 005) which either:
 *   • UPDATEs the payload.to of a recent row for the same table+user, or
 *   • INSERTs a fresh row when no row exists within the 10-second window.
 * This keeps the activity feed clean when the user repositions a table
 * multiple times in quick succession.
 */

// biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
type AnySupabase = any;

export interface LogActivityOptions {
  supabase: AnySupabase;
  establishmentId: string;
  userId: string;
  entityType: string;
  entityId: string;
  action: string;
  payload?: Record<string, unknown>;
}

/**
 * Inserts one row into activity_log.
 * Never throws — call with `void` when fire-and-forget is desired.
 */
export async function logActivity({
  supabase,
  establishmentId,
  userId,
  entityType,
  entityId,
  action,
  payload = {},
}: LogActivityOptions): Promise<void> {
  try {
    await supabase.from("activity_log").insert({
      establishment_id: establishmentId,
      user_id: userId,
      entity_type: entityType,
      entity_id: entityId,
      action,
      payload,
    });
  } catch {
    // best-effort: a log failure must not surface to the user
  }
}

export interface LogTableMovedBatchedOptions {
  supabase: AnySupabase;
  establishmentId: string;
  userId: string;
  tableId: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  actor: string;
}

/**
 * Calls the `log_table_moved_batched` DB function (migration 005).
 *
 * The function atomically decides whether to UPDATE a recent row or INSERT a
 * new one — no race condition is possible because the decision happens inside
 * a single server-side call.
 *
 * Never throws — call with `void` when fire-and-forget is desired.
 */
export async function logTableMovedBatched({
  supabase,
  establishmentId,
  userId,
  tableId,
  fromX,
  fromY,
  toX,
  toY,
  actor,
}: LogTableMovedBatchedOptions): Promise<void> {
  try {
    await supabase.rpc("log_table_moved_batched", {
      p_establishment_id: establishmentId,
      p_user_id: userId,
      p_table_id: tableId,
      p_from_x: fromX,
      p_from_y: fromY,
      p_to_x: toX,
      p_to_y: toY,
      p_actor: actor,
    });
  } catch {
    // best-effort: a log failure must not surface to the user
  }
}

/** Derives a short display name from an auth user object. */
export function actorName(user: { id: string; email?: string | null }): string {
  return user.email?.split("@")[0] ?? user.id.slice(-8);
}
