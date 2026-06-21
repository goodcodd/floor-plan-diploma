import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cookies } from "next/headers";
import Link from "next/link";

export default async function DashboardPage() {
  const supabase = createClient(await cookies());

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: establishments, count } = await supabase
    .from("establishments")
    .select("id, name", { count: "exact" })
    .order("name")
    .limit(3);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Logged in as {user?.email}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Establishments</CardTitle>
          <CardDescription>
            {count != null
              ? `You have access to ${count} establishment${count !== 1 ? "s" : ""}.`
              : "Manage your restaurant establishments and halls."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {establishments && establishments.length > 0 && (
            <ul className="space-y-1 text-sm">
              {establishments.map((e) => (
                <li key={e.id}>
                  <Link
                    href={`/app/establishments/${e.id}`}
                    className="text-foreground hover:underline"
                  >
                    {e.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Button asChild>
            <Link href="/app/establishments">
              {count ? "View all →" : "Get started →"}
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
