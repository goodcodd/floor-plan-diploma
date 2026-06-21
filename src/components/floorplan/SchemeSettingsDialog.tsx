"use client";

import { useEffect, useState, useTransition } from "react";
import { updateSchemeDimensions } from "@/app/app/_actions/schemes";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Scheme } from "@/lib/types";

const MIN_DIM = 200;
const MAX_DIM = 6000;

interface SchemeSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scheme: Scheme;
  /** Number of tables currently placed — used to warn about shrinking. */
  tableCount: number;
  /** Called with the persisted (clamped) dimensions on success. */
  onApply: (dims: { width: number; height: number }) => void;
}

export function SchemeSettingsDialog({
  open,
  onOpenChange,
  scheme,
  tableCount,
  onApply,
}: SchemeSettingsDialogProps) {
  const [width, setWidth] = useState(scheme.width);
  const [height, setHeight] = useState(scheme.height);
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Re-sync inputs whenever the dialog opens or the scheme changes externally.
  useEffect(() => {
    if (open) {
      setWidth(scheme.width);
      setHeight(scheme.height);
      setServerError(null);
    }
  }, [open, scheme.width, scheme.height]);

  const w = Math.round(width);
  const h = Math.round(height);
  const valid =
    Number.isFinite(w) &&
    Number.isFinite(h) &&
    w >= MIN_DIM &&
    w <= MAX_DIM &&
    h >= MIN_DIM &&
    h <= MAX_DIM;
  const changed = w !== scheme.width || h !== scheme.height;
  const shrinking = w < scheme.width || h < scheme.height;

  function handleOpenChange(next: boolean) {
    if (pending) return;
    onOpenChange(next);
  }

  function handleApply() {
    if (!valid || !changed) return;
    setServerError(null);
    startTransition(async () => {
      const result = await updateSchemeDimensions(scheme.id, w, h);
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      onApply(result.data);
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Розмір схеми</DialogTitle>
          <DialogDescription>
            Робоча область залу в пікселях. Поточний: {scheme.width} ×{" "}
            {scheme.height}.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="scheme-w">Ширина (px)</Label>
            <Input
              id="scheme-w"
              type="number"
              min={MIN_DIM}
              max={MAX_DIM}
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="scheme-h">Висота (px)</Label>
            <Input
              id="scheme-h"
              type="number"
              min={MIN_DIM}
              max={MAX_DIM}
              value={height}
              onChange={(e) => setHeight(Number(e.target.value))}
              disabled={pending}
            />
          </div>
        </div>

        {!valid && (
          <p className="text-xs text-destructive">
            Розміри мають бути в межах {MIN_DIM}–{MAX_DIM} px.
          </p>
        )}
        {valid && shrinking && tableCount > 0 && (
          <p className="text-xs text-amber-600">
            Зменшення області може лишити частину столів за межами — перевірте
            схему або запустіть Auto Layout після зміни.
          </p>
        )}
        {serverError && (
          <p className="text-xs text-destructive">{serverError}</p>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={pending}
          >
            Скасувати
          </Button>
          <Button
            onClick={handleApply}
            disabled={!valid || !changed || pending}
          >
            {pending ? "Збереження…" : "Застосувати"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
