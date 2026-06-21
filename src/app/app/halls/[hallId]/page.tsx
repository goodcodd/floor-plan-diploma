import { createClient } from "@/lib/supabase/server";
import type { Hall, HallTable, Scheme } from "@/lib/types";
import { EditorLoader } from "@/components/floorplan/EditorLoader";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

interface Props {
  params: Promise<{ hallId: string }>;
}

export default async function HallPage({ params }: Props) {
  const { hallId } = await params;
  const supabase = createClient(await cookies());

  const { data: rawHall } = await supabase
    .from("halls")
    .select("id, name, establishment_id")
    .eq("id", hallId)
    .single();

  if (!rawHall) notFound();
  const hall: Hall = rawHall;

  const { data: establishment } = await supabase
    .from("establishments")
    .select("id, name")
    .eq("id", hall.establishment_id)
    .single();

  const { data: rawScheme } = await supabase
    .from("schemes")
    .select("id, name, width, height")
    .eq("hall_id", hallId)
    .eq("is_active", true)
    .maybeSingle();

  // No active scheme — show a simple message instead of the editor
  if (!rawScheme) {
    return (
      <div className="mx-auto max-w-md pt-20 text-center">
        <p className="text-muted-foreground">
          No active scheme found for this hall.
        </p>
        <Link
          href={`/app/establishments/${hall.establishment_id}`}
          className="mt-4 inline-block text-sm underline"
        >
          ← Back to establishment
        </Link>
      </div>
    );
  }

  const scheme: Scheme = {
    ...rawScheme,
    width: Number(rawScheme.width),
    height: Number(rawScheme.height),
  };

  // select("*") so the query is resilient whether or not migration 007
  // (shape/rotation/width/height) has been applied yet.
  const { data: rawTables } = await supabase
    .from("hall_tables")
    .select("*")
    .eq("scheme_id", scheme.id)
    .order("table_number", { ascending: true });

  const initialTables: HallTable[] = (rawTables ?? []).map((t) => ({
    ...t,
    x: Number(t.x),
    y: Number(t.y),
    status: t.status as "free" | "reserved",
    rotation: t.rotation != null ? Number(t.rotation) : 0,
    width: t.width != null ? Number(t.width) : null,
    height: t.height != null ? Number(t.height) : null,
  }));

  // Full-height layout: subtract header (h-14 = 3.5rem) + main padding (p-6 = 1.5rem × 2)
  return (
    <div className="flex h-[calc(100vh-6.5rem)] flex-col gap-3">
      {/* ── Top bar ── */}
      <div className="flex shrink-0 items-center justify-between">
        <nav className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link href="/app/establishments" className="hover:text-foreground">
            Establishments
          </Link>
          <span>/</span>
          {establishment && (
            <>
              <Link
                href={`/app/establishments/${establishment.id}`}
                className="hover:text-foreground"
              >
                {establishment.name}
              </Link>
              <span>/</span>
            </>
          )}
          <span className="font-medium text-foreground">{hall.name}</span>
        </nav>

        <span className="text-xs text-muted-foreground">
          {scheme.name} · {scheme.width}×{scheme.height}
        </span>
      </div>

      {/* ── Editor (fills remaining height) ── */}
      <div className="min-h-0 flex-1">
        <EditorLoader
          hall={hall}
          scheme={scheme}
          initialTables={initialTables}
        />
      </div>
    </div>
  );
}
