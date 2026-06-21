"use client";

import { deleteEstablishment } from "@/app/app/_actions/establishments";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState, useTransition } from "react";

interface Props {
  establishmentId: string;
  establishmentName: string;
}

export function DeleteEstablishmentDialog({
  establishmentId,
  establishmentName,
}: Props) {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setConfirmText("");
      setError(null);
    }
  }

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteEstablishment(establishmentId);
      if (result?.error) {
        setError(result.error);
      }
      // On success the server action calls redirect() — no further action needed.
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm">
          Delete establishment
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete establishment</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes{" "}
            <strong className="text-foreground">{establishmentName}</strong> and
            all its data — halls, floor plan schemes, tables, and memberships.
            This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-2 py-2">
          <p className="text-sm text-muted-foreground">
            Type{" "}
            <span className="font-mono font-semibold text-foreground">
              {establishmentName}
            </span>{" "}
            to confirm:
          </p>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={establishmentName}
            disabled={isPending}
            autoComplete="off"
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={confirmText !== establishmentName || isPending}
            onClick={handleDelete}
          >
            {isPending ? "Deleting…" : "Delete permanently"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
