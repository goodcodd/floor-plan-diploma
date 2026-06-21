"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function createEstablishment(formData: FormData) {
  const name = (formData.get("name") as string | null)?.trim() ?? "";

  if (!name) {
    redirect("/app/establishments?error=Name+is+required");
  }

  const slug = slugify(name);

  const supabase = createClient(await cookies());

  // Direct INSERT — the handle_new_establishment trigger (SECURITY DEFINER)
  // fires automatically and creates the owner membership for auth.uid().
  const { error } = await supabase
    .from("establishments")
    .insert({ name, slug });

  if (error) {
    redirect(`/app/establishments?error=${encodeURIComponent(error.message)}`);
  }

  redirect("/app/establishments");
}

// Authorization: owner-only (mirrored by RLS policy "establishments: owners can delete").
// The explicit membership check here gives a clearer error message than the RLS failure.
export async function deleteEstablishment(
  establishmentId: string,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated." };

  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("establishment_id", establishmentId)
    .eq("user_id", user.id)
    .single();

  if (!membership || membership.role !== "owner") {
    return { error: "Only owners can delete an establishment." };
  }

  const { error } = await supabase
    .from("establishments")
    .delete()
    .eq("id", establishmentId);

  if (error) return { error: error.message };

  // CASCADE deletes: memberships → halls → schemes → hall_tables
  redirect("/app/establishments");
}
