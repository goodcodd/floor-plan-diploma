import { createEstablishment } from "@/app/app/_actions/establishments";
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
import { cookies } from "next/headers";
import Link from "next/link";

interface Props {
  searchParams: Promise<{ error?: string }>;
}

export default async function EstablishmentsPage({ searchParams }: Props) {
  const { error } = await searchParams;
  const supabase = createClient(await cookies());

  const { data: establishments } = await supabase
    .from("establishments")
    .select("id, name, slug, created_at")
    .order("name", { ascending: true });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Establishments</h1>

      {/* Create form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">New establishment</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createEstablishment} className="flex gap-3">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="est-name">Name</Label>
              <Input
                id="est-name"
                name="name"
                placeholder="The Grand Bistro"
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

      {/* List */}
      {establishments && establishments.length > 0 ? (
        <div className="space-y-2">
          {establishments.map((est) => (
            <Link
              key={est.id}
              href={`/app/establishments/${est.id}`}
              className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 text-sm transition-colors hover:bg-accent"
            >
              <div>
                <span className="font-medium">{est.name}</span>
                <span className="ml-2 text-muted-foreground">/{est.slug}</span>
              </div>
              <span className="text-muted-foreground">→</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No establishments yet — create one above.
        </p>
      )}
    </div>
  );
}
