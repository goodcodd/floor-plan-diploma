"use client";

import dynamic from "next/dynamic";
import type { Hall, HallTable, Scheme } from "@/lib/types";

const FloorPlanEditor = dynamic(
  () =>
    import("./FloorPlanEditor").then((m) => ({
      default: m.FloorPlanEditor,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Loading editor…
      </div>
    ),
  },
);

interface Props {
  hall: Hall;
  scheme: Scheme;
  initialTables: HallTable[];
}

/** Thin client wrapper that owns the `ssr: false` dynamic import. */
export function EditorLoader(props: Props) {
  return <FloorPlanEditor {...props} />;
}
