"use client";

import { XIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LayoutConstraints } from "@/lib/ai/types";
import type { HallTable, TableShapeKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityFeed } from "./ActivityFeed";
import { AiAssistantPanel } from "./AiAssistantPanel";
import { useActivityFeed } from "./hooks/useActivityFeed";
import { tableRotation, tableShape } from "./utils/editorUtils";
import { VersionsPanel } from "./VersionsPanel";

// ─── Types ────────────────────────────────────────────────────────────────────

export type SheetTab = "properties" | "activity" | "versions" | "assistant";

interface EditorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  schemeId: string;
  establishmentId: string;
  selectedTable: HallTable | null;
  sideError: string | null;
  seatsInput: string;
  savePending: boolean;
  deletePending: boolean;
  confirmDelete: boolean;
  onStatusToggle: () => void;
  onSeatsSave: () => void;
  onSeatsChange: (value: string) => void;
  onSetShape: (shape: TableShapeKind) => void;
  onRotate: (delta: number) => void;
  onDelete: () => void;
  onConfirmDeleteChange: (value: boolean) => void;
  onRestore: (tables: HallTable[]) => void;
  /** Regenerates the layout from AI-suggested constraints (human-in-the-loop). */
  onApplyConstraints: (constraints: LayoutConstraints) => void;
  /** True while an AI-triggered regeneration is in flight. */
  applyPending: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function EditorSheet({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  schemeId,
  establishmentId,
  selectedTable,
  sideError,
  seatsInput,
  savePending,
  deletePending,
  confirmDelete,
  onStatusToggle,
  onSeatsSave,
  onSeatsChange,
  onSetShape,
  onRotate,
  onDelete,
  onConfirmDeleteChange,
  onRestore,
  onApplyConstraints,
  applyPending,
}: EditorSheetProps) {
  const { entries, loading, unseenCount, markSeen } = useActivityFeed({
    establishmentId,
  });

  // Clear the unseen badge whenever the user switches to the Activity tab.
  useEffect(() => {
    if (activeTab === "activity") markSeen();
  }, [activeTab, markSeen]);

  return (
    /*
     * modal={false} — no focus trap, canvas stays interactive.
     * showOverlay={false} — no backdrop blocking the canvas.
     * showCloseButton={false} — we render our own close button below.
     * onInteractOutside — prevent canvas clicks from closing the panel.
     */
    <Sheet modal={false} open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showOverlay={false}
        showCloseButton={false}
        className="flex w-80 flex-col gap-0 p-0"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* Required for a11y (visually hidden) */}
        <SheetTitle className="sr-only">Editor Panel</SheetTitle>

        {/* ── Header ── */}
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
          <span className="text-sm font-semibold">Panel</span>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" className="size-7">
              <XIcon className="size-4" />
              <span className="sr-only">Close panel</span>
            </Button>
          </SheetClose>
        </div>

        {/* ── Tabs ── */}
        <Tabs
          value={activeTab}
          onValueChange={(v) => onTabChange(v as SheetTab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="w-full shrink-0 rounded-none border-b bg-transparent px-2">
            <TabsTrigger value="properties" className="flex-1 text-xs">
              Properties
            </TabsTrigger>
            <TabsTrigger value="activity" className="relative flex-1 text-xs">
              Activity
              {unseenCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                  {unseenCount > 9 ? "9+" : unseenCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="versions" className="flex-1 text-xs">
              Versions
            </TabsTrigger>
            <TabsTrigger value="assistant" className="flex-1 text-xs">
              AI
            </TabsTrigger>
          </TabsList>

          {/* ── Properties tab ── */}
          <TabsContent
            value="properties"
            className="flex-1 overflow-y-auto px-4 py-4"
          >
            {sideError && (
              <p className="mb-4 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
                {sideError}
              </p>
            )}

            {selectedTable ? (
              <div className="space-y-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Table{" "}
                  {selectedTable.table_number ?? selectedTable.id.slice(-4)}
                </p>

                <div className="space-y-4">
                  {/* Status */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      Status
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={onStatusToggle}
                      disabled={savePending}
                      className="h-7 px-2 text-xs"
                    >
                      {selectedTable.status === "free"
                        ? "🟢 Free"
                        : "🟡 Reserved"}
                    </Button>
                  </div>

                  {/* Seats */}
                  <div className="space-y-1.5">
                    <span className="text-sm text-muted-foreground">Seats</span>
                    <div className="flex gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={99}
                        value={seatsInput}
                        onChange={(e) => onSeatsChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") onSeatsSave();
                        }}
                        className="h-8 text-sm"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={onSeatsSave}
                        disabled={savePending}
                        className="h-8 px-3 text-xs"
                      >
                        Save
                      </Button>
                    </div>
                  </div>

                  {/* Shape */}
                  <div className="space-y-1.5">
                    <span className="text-sm text-muted-foreground">Форма</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ["rect", "Прямок."],
                          ["round", "Круглий"],
                          ["square", "Квадрат"],
                        ] as [TableShapeKind, string][]
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => onSetShape(value)}
                          disabled={savePending}
                          className={cn(
                            "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
                            tableShape(selectedTable) === value
                              ? "border-primary bg-primary/10 text-foreground"
                              : "text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Rotation */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      Поворот
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onRotate(-15)}
                        disabled={savePending}
                        className="h-7 w-7 p-0 text-xs"
                        title="Повернути проти годинникової"
                      >
                        ↺
                      </Button>
                      <span className="min-w-[3ch] text-center font-mono text-xs tabular-nums">
                        {tableRotation(selectedTable)}°
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onRotate(15)}
                        disabled={savePending}
                        className="h-7 w-7 p-0 text-xs"
                        title="Повернути за годинниковою"
                      >
                        ↻
                      </Button>
                    </div>
                  </div>

                  {/* Position */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      Position
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      ({selectedTable.x}, {selectedTable.y})
                    </span>
                  </div>
                </div>

                <Separator />

                {/* Delete */}
                {confirmDelete ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">
                      Delete this table?
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={onDelete}
                        disabled={deletePending}
                        className="flex-1"
                      >
                        {deletePending ? "…" : "Confirm"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onConfirmDeleteChange(false)}
                        disabled={deletePending}
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => onConfirmDeleteChange(true)}
                    className="w-full"
                  >
                    Delete table
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex h-40 items-center justify-center">
                <p className="text-center text-sm text-muted-foreground">
                  Select a table to edit its properties.
                </p>
              </div>
            )}
          </TabsContent>

          {/* ── Activity tab ── */}
          <TabsContent
            value="activity"
            className="flex-1 overflow-y-auto px-4 py-4"
          >
            <ActivityFeed entries={entries} loading={loading} />
          </TabsContent>

          {/* ── Versions tab ── */}
          <TabsContent
            value="versions"
            className="flex-1 overflow-y-auto px-4 py-4"
          >
            <VersionsPanel schemeId={schemeId} onRestore={onRestore} />
          </TabsContent>

          {/* ── AI assistant tab (ШІ-модуль, thesis §3.4) ── */}
          <TabsContent
            value="assistant"
            className="flex-1 overflow-y-auto px-4 py-4"
          >
            <AiAssistantPanel
              schemeId={schemeId}
              active={activeTab === "assistant"}
              onApplyConstraints={onApplyConstraints}
              applyPending={applyPending}
            />
          </TabsContent>
        </Tabs>

        {/* ── Footer hints ── */}
        <div className="shrink-0 space-y-0.5 border-t px-4 py-2.5 text-xs text-muted-foreground">
          <p>Scroll — zoom · Drag — pan</p>
          <p>Esc — deselect · Del — delete</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
