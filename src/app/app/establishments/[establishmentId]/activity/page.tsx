import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ActivityLog } from "@/lib/types";

// ─── Helpers ──────────────────────────────────────────────────────────────────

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
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

/** Returns a short readable description of the payload for a given action. */
function payloadSummary(entry: ActivityLog): string | null {
  const p = entry.payload;
  switch (entry.action) {
    case "table_moved": {
      const from = p.from as { x: number; y: number } | undefined;
      const to = p.to as { x: number; y: number } | undefined;
      if (from && to) return `(${from.x}, ${from.y}) → (${to.x}, ${to.y})`;
      return null;
    }
    case "table_updated": {
      const changed = p.changed as Record<string, unknown> | undefined;
      if (!changed) return null;
      return Object.entries(changed)
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ");
    }
    case "table_created": {
      const x = p.x as number | undefined;
      const y = p.y as number | undefined;
      if (x !== undefined && y !== undefined) return `at (${x}, ${y})`;
      return null;
    }
    default:
      return null;
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface Props {
  params: Promise<{ establishmentId: string }>;
}

export default async function ActivityPage({ params }: Props) {
  const { establishmentId } = await params;
  const supabase = createClient(await cookies());

  // RLS ensures this returns null for non-members.
  const { data: establishment } = await supabase
    .from("establishments")
    .select("id, name")
    .eq("id", establishmentId)
    .single();

  if (!establishment) notFound();

  const { data: entries } = await supabase
    .from("activity_log")
    .select("*")
    .eq("establishment_id", establishmentId)
    .order("created_at", { ascending: false })
    .limit(100);

  const log = (entries ?? []) as ActivityLog[];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/app/establishments" className="hover:text-foreground">
          Establishments
        </Link>
        <span>/</span>
        <Link
          href={`/app/establishments/${establishmentId}`}
          className="hover:text-foreground"
        >
          {establishment.name}
        </Link>
        <span>/</span>
        <span className="font-medium text-foreground">Activity</span>
      </div>

      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Activity Log</h1>
        <span className="text-sm text-muted-foreground">
          Last {log.length} event{log.length !== 1 ? "s" : ""}
        </span>
      </div>

      {log.length > 0 ? (
        <div className="divide-y rounded-lg border">
          {log.map((entry) => {
            const actor = (entry.payload.actor as string | undefined) ?? "unknown";
            const summary = payloadSummary(entry);

            return (
              <div
                key={entry.id}
                className="flex items-start justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium">
                    {ACTION_LABELS[entry.action] ?? entry.action}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {actor}
                    {summary ? (
                      <>
                        <span className="mx-1 select-none">·</span>
                        <span>{summary}</span>
                      </>
                    ) : null}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatRelativeTime(entry.created_at)}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No activity yet. Actions on tables will appear here.
        </p>
      )}
    </div>
  );
}
