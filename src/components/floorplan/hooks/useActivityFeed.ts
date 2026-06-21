"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ActivityLog } from "@/lib/types";

/** Keep at most this many entries in memory; show the first 20 in the UI. */
const MAX_ENTRIES = 50;

/**
 * Fetches the initial activity log for an establishment and subscribes to live
 * INSERT and UPDATE events via Supabase Realtime postgres_changes.
 *
 * Subscription filter: `establishment_id=eq.<id>`
 *   → only rows for this tenant are delivered over the wire.
 *   → RLS (is_member_of) blocks any cross-tenant rows at the DB layer too.
 *   → UPDATE filtering requires REPLICA IDENTITY FULL on activity_log
 *     (set in migration 005).
 *
 * INSERT reducer: idempotent — duplicate ids (e.g. from reconnect) are dropped.
 * UPDATE reducer: merges by id — replaces the entry in-place so coalesced move
 *   events (payload.to updated by log_table_moved_batched) are reflected
 *   immediately without creating a new list item.
 *
 * unseenCount is incremented on INSERT only.  An UPDATE to an existing entry
 * (e.g. the `to` position of a batched move) is visible in-place and does not
 * count as a new unseen event.
 */
export function useActivityFeed({
  establishmentId,
}: {
  establishmentId: string;
}) {
  const [entries, setEntries] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  // Counts INSERTs that arrived while the Activity tab was not active.
  const [unseenCount, setUnseenCount] = useState(0);

  useEffect(() => {
    const supabase = createClient();

    // ── Initial fetch ────────────────────────────────────────────────────────
    supabase
      .from("activity_log")
      .select("*")
      .eq("establishment_id", establishmentId)
      .order("created_at", { ascending: false })
      .limit(MAX_ENTRIES)
      .then(({ data }) => {
        setEntries((data as ActivityLog[]) ?? []);
        setLoading(false);
      });

    // ── Realtime subscription ────────────────────────────────────────────────
    // One channel per establishment per session.  Cleaned up on unmount.
    const channel = supabase
      .channel(`activity_log:${establishmentId}`)
      // INSERT — new event (created / deleted / updated / first move in a window)
      .on<ActivityLog>(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "activity_log",
          filter: `establishment_id=eq.${establishmentId}`,
        },
        (payload) => {
          const incoming = payload.new;
          setEntries((prev) => {
            // Idempotent: skip if already present (e.g. reconnect replay).
            if (prev.some((e) => e.id === incoming.id)) return prev;
            return [incoming, ...prev].slice(0, MAX_ENTRIES);
          });
          setUnseenCount((n) => n + 1);
        },
      )
      // UPDATE — coalesced move event: payload.to was updated in-place by
      // log_table_moved_batched.  Merge into local state so the feed reflects
      // the latest destination without adding a duplicate entry.
      .on<ActivityLog>(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "activity_log",
          filter: `establishment_id=eq.${establishmentId}`,
        },
        (payload) => {
          const updated = payload.new;
          setEntries((prev) =>
            prev.map((e) => (e.id === updated.id ? updated : e)),
          );
          // No unseenCount bump — the entry already exists in the list;
          // updating its position in-place is not a new event.
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [establishmentId]);

  /** Call when the user views the Activity tab to clear the badge. */
  const markSeen = useCallback(() => setUnseenCount(0), []);

  return { entries, loading, unseenCount, markSeen };
}
