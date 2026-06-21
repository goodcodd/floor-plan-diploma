"use client";

import { useEffect, useState, useTransition } from "react";
import {
  createSnapshot,
  deleteSnapshot,
  listSnapshots,
  restoreSnapshot,
} from "@/app/app/_actions/snapshots";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import type { HallTable, SchemeSnapshot } from "@/lib/types";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function defaultName(): string {
  return new Date().toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface VersionsPanelProps {
  schemeId: string;
  /** Called after a successful restore with the newly inserted tables. */
  onRestore: (tables: HallTable[]) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function VersionsPanel({ schemeId, onRestore }: VersionsPanelProps) {
  const [snapshots, setSnapshots] = useState<SchemeSnapshot[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nameInput, setNameInput] = useState("");

  // Which snapshot id has an open confirm panel ("restore" | "delete" | null)
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [createPending, startCreate] = useTransition();
  const [restorePending, startRestore] = useTransition();
  const [deletePending, startDelete] = useTransition();

  const anyPending = createPending || restorePending || deletePending;

  // ── Initial fetch ────────────────────────────────────────────────────────────
  useEffect(() => {
    listSnapshots(schemeId).then((result) => {
      if ("error" in result) {
        setLoadError(result.error);
      } else {
        setSnapshots(result.data);
      }
      setLoading(false);
    });
  }, [schemeId]);

  // ── Handlers ─────────────────────────────────────────────────────────────────

  function handleCreate() {
    setActionError(null);
    startCreate(async () => {
      const name = nameInput.trim() !== "" ? nameInput.trim() : defaultName();
      const result = await createSnapshot(schemeId, name);
      if ("error" in result) {
        setActionError(result.error);
      } else {
        setSnapshots((prev) => [result.data, ...prev]);
        setNameInput("");
      }
    });
  }

  function handleRestore(snap: SchemeSnapshot) {
    setActionError(null);
    setConfirmRestoreId(null);
    startRestore(async () => {
      const result = await restoreSnapshot(snap.id);
      if ("error" in result) {
        setActionError(result.error);
      } else {
        onRestore(result.data);
      }
    });
  }

  function handleDelete(snapId: string) {
    setActionError(null);
    setConfirmDeleteId(null);
    startDelete(async () => {
      const result = await deleteSnapshot(snapId);
      if (result && "error" in result) {
        setActionError(result.error);
      } else {
        setSnapshots((prev) => prev.filter((s) => s.id !== snapId));
      }
    });
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      {/* ── Save snapshot ── */}
      <div className="space-y-1.5">
        <span className="text-sm text-muted-foreground">
          Save current state
        </span>
        <div className="flex gap-1.5">
          <Input
            placeholder={defaultName()}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate();
            }}
            className="h-8 text-sm"
            disabled={anyPending}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={handleCreate}
            disabled={anyPending}
            className="h-8 shrink-0 px-3 text-xs"
          >
            {createPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>

      {/* ── Errors ── */}
      {actionError && (
        <p className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {actionError}
        </p>
      )}

      <Separator />

      {/* ── Snapshot list ── */}
      {loading ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          Loading…
        </p>
      ) : loadError ? (
        <p className="py-4 text-center text-xs text-destructive">{loadError}</p>
      ) : snapshots.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          No snapshots yet.
        </p>
      ) : (
        <div className="divide-y">
          {snapshots.map((snap) => (
            <div key={snap.id} className="space-y-2 py-3">
              {/* ── Name + date ── */}
              <div>
                <p className="truncate text-sm font-medium leading-snug">
                  {snap.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(snap.created_at)} · {snap.snapshot.tables.length}{" "}
                  table
                  {snap.snapshot.tables.length !== 1 ? "s" : ""}
                </p>
              </div>

              {/* ── Confirm restore ── */}
              {confirmRestoreId === snap.id ? (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="default"
                    onClick={() => handleRestore(snap)}
                    disabled={anyPending}
                    className="h-7 flex-1 text-xs"
                  >
                    {restorePending ? "Restoring…" : "Confirm restore"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmRestoreId(null)}
                    disabled={anyPending}
                    className="h-7 flex-1 text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              ) : confirmDeleteId === snap.id ? (
                /* ── Confirm delete ── */
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleDelete(snap.id)}
                    disabled={anyPending}
                    className="h-7 flex-1 text-xs"
                  >
                    {deletePending ? "…" : "Confirm delete"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmDeleteId(null)}
                    disabled={anyPending}
                    className="h-7 flex-1 text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                /* ── Default actions ── */
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setConfirmRestoreId(snap.id);
                    }}
                    disabled={anyPending}
                    className="h-7 flex-1 text-xs"
                  >
                    Restore
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setConfirmRestoreId(null);
                      setConfirmDeleteId(snap.id);
                    }}
                    disabled={anyPending}
                    className="h-7 px-2 text-xs text-muted-foreground"
                  >
                    Delete
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
