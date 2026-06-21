"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import type { HallTable } from "@/lib/types";

interface EditorSidebarProps {
  selectedTable: HallTable | null;
  addPending: boolean;
  deletePending: boolean;
  savePending: boolean;
  confirmDelete: boolean;
  sideError: string | null;
  seatsInput: string;
  onAddTable: () => void;
  onFitView: () => void;
  onStatusToggle: () => void;
  onSeatsSave: () => void;
  onSeatsChange: (value: string) => void;
  onDelete: () => void;
  onConfirmDeleteChange: (value: boolean) => void;
}

export function EditorSidebar({
  selectedTable,
  addPending,
  deletePending,
  savePending,
  confirmDelete,
  sideError,
  seatsInput,
  onAddTable,
  onFitView,
  onStatusToggle,
  onSeatsSave,
  onSeatsChange,
  onDelete,
  onConfirmDeleteChange,
}: EditorSidebarProps) {
  return (
    <div className="flex w-52 shrink-0 flex-col gap-2">
      <Button onClick={onAddTable} disabled={addPending} className="w-full">
        {addPending ? "Adding…" : "+ Add table"}
      </Button>
      <Button variant="outline" onClick={onFitView} className="w-full">
        Fit view
      </Button>

      {sideError && (
        <p className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {sideError}
        </p>
      )}

      {selectedTable ? (
        <Card className="text-sm">
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm">
              Table {selectedTable.table_number ?? selectedTable.id.slice(-4)}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pb-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Status</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onStatusToggle}
                  disabled={savePending}
                  className="h-6 px-2 text-xs"
                >
                  {selectedTable.status === "free" ? "🟢 Free" : "🟡 Reserved"}
                </Button>
              </div>

              <div className="space-y-1">
                <span className="text-muted-foreground">Seats</span>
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
                    className="h-7 w-full text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onSeatsSave}
                    disabled={savePending}
                    className="h-7 px-2 text-xs"
                  >
                    OK
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Pos</span>
                <span className="font-mono text-xs">
                  {selectedTable.x},{selectedTable.y}
                </span>
              </div>
            </div>

            <Separator />

            {confirmDelete ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Delete this table?
                </p>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={onDelete}
                    disabled={deletePending}
                    className="h-7 flex-1 text-xs"
                  >
                    {deletePending ? "…" : "Confirm"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onConfirmDeleteChange(false)}
                    disabled={deletePending}
                    className="h-7 flex-1 text-xs"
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
                className="h-7 w-full text-xs"
              >
                Delete table
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <p className="px-1 text-xs text-muted-foreground">
          Click a table to select it.
        </p>
      )}

      <div className="mt-auto space-y-1 text-xs text-muted-foreground">
        <p>Scroll — zoom</p>
        <p>Drag canvas — pan</p>
        <p>Esc — deselect</p>
        <p>Del / ⌫ — delete selected</p>
      </div>
    </div>
  );
}
