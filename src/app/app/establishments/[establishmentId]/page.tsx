import { createHall } from "@/app/app/_actions/halls";
import { DeleteEstablishmentDialog } from "./_components/DeleteEstablishmentDialog";
import { DeleteHallDialog } from "./_components/DeleteHallDialog";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

interface Props {
  params: Promise<{ establishmentId: string }>;
  searchParams: Promise<{ error?: string }>;
}

export default async function EstablishmentDetailPage({
  params,
  searchParams,
}: Props) {
  const { establishmentId } = await params;
  const { error } = await searchParams;
  const supabase = createClient(await cookies());

  // RLS ensures this returns null if the user has no membership
  const { data: establishment } = await supabase
    .from("establishments")
    .select("id, name, slug")
    .eq("id", establishmentId)
    .single();

  if (!establishment) notFound();

  // Check if the current user is an owner (for conditional UI)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("establishment_id", establishmentId)
    .eq("user_id", user!.id)
    .single();

  const isOwner = membership?.role === "owner";

  const { data: halls } = await supabase
    .from("halls")
    .select("id, name, created_at")
    .eq("establishment_id", establishmentId)
    .order("name", { ascending: true });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/app/establishments" className="hover:text-foreground">
          Establishments
        </Link>
        <span>/</span>
        <span className="font-medium text-foreground">{establishment.name}</span>
      </div>

      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">
          {establishment.name}
        </h1>
        <Link
          href={`/app/establishments/${establishmentId}/activity`}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          Activity log →
        </Link>
      </div>

      {/* Create hall form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">New hall</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createHall} className="flex gap-3">
            <input type="hidden" name="establishment_id" value={establishmentId} />
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="hall-name">Name</Label>
              <Input
                id="hall-name"
                name="name"
                placeholder="Main Hall"
                required
              />
            </div>
            <div className="flex items-end">
              <Button type="submit">Create</Button>
            </div>
          </form>
          {error && (
            <p className="mt-3 text-sm text-destructive">{error}</p>
          )}
        </CardContent>
      </Card>

      {/* Halls list */}
      {halls && halls.length > 0 ? (
        <div className="space-y-2">
          {halls.map((hall) => (
            <div
              key={hall.id}
              className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 text-sm"
            >
              <Link
                href={`/app/halls/${hall.id}`}
                className="flex-1 font-medium hover:underline"
              >
                {hall.name}
              </Link>
              {isOwner && (
                <DeleteHallDialog
                  hallId={hall.id}
                  hallName={hall.name}
                  establishmentId={establishmentId}
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No halls yet — create one above.
        </p>
      )}

      {/* Danger zone — owner only */}
      {isOwner && (
        <>
          <Separator />
          <div className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-destructive">
                Danger zone
              </h2>
              <p className="text-sm text-muted-foreground">
                Deleting the establishment removes all halls, schemes, tables,
                and memberships permanently.
              </p>
            </div>
            <DeleteEstablishmentDialog
              establishmentId={establishmentId}
              establishmentName={establishment.name}
            />
          </div>
        </>
      )}
    </div>
  );
}
