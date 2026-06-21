"use client";

import type { ActivityLog } from "@/lib/types";

const ACTION_LABELS: Record<string, string> = {
  table_created: "Created table",
  table_moved: "Moved table",
  table_deleted: "Deleted table",
  table_updated: "Updated table",
};

function formatRelativeTime(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const s = Math.floor(diffMs / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

interface ActivityFeedProps {
  entries: ActivityLog[];
  loading: boolean;
}

export function ActivityFeed({ entries, loading }: ActivityFeedProps) {
  if (loading) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">Loading…</p>
    );
  }

  if (entries.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">
        No activity yet.
      </p>
    );
  }

  return (
    <div className="divide-y">
      {entries.slice(0, 20).map((entry) => {
        const actor =
          (entry.payload.actor as string | undefined) ??
          entry.user_id?.slice(-8) ??
          "unknown";
        return (
          <div
            key={entry.id}
            className="flex items-start justify-between gap-3 py-2.5"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium leading-tight">
                {ACTION_LABELS[entry.action] ?? entry.action}
              </p>
              <p className="text-xs text-muted-foreground">{actor}</p>
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatRelativeTime(entry.created_at)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
