"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  assertMember,
  assertOwner,
  getMembership,
  logUnauthorized,
} from "./_auth";

// Authorization: owner OR manager can create halls.
// Explicit check here (rather than relying solely on RLS) catches IDOR attempts
// where a caller supplies a foreign establishment_id from a URL they guessed.
export async function createHall(formData: FormData) {
  const name = (formData.get("name") as string | null)?.trim() ?? "";
  const establishmentId = formData.get("establishment_id") as string;

  if (!name) {
    redirect(`/app/establishments/${establishmentId}?error=Name+is+required`);
  }

  const supabase = createClient(await cookies());

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/app/establishments/${establishmentId}?error=Not+authenticated`);
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("createHall", { establishmentId, userId: user.id });
    redirect(`/app/establishments/${establishmentId}?error=Not+authorized`);
  }

  // Insert hall
  const { data: hall, error: hallError } = await supabase
    .from("halls")
    .insert({ name, establishment_id: establishmentId })
    .select("id")
    .single();

  if (hallError) {
    redirect(
      `/app/establishments/${establishmentId}?error=${encodeURIComponent(hallError.message)}`,
    );
  }

  // Auto-create the default active scheme for this hall
  await supabase
    .from("schemes")
    .insert({ hall_id: hall.id, name: "Default", is_active: true });

  redirect(`/app/establishments/${establishmentId}`);
}

// Authorization: owner-only (consistent with establishment deletion).
// The RLS policy is also being tightened in migration 003 to match.
export async function deleteHall(
  hallId: string,
  establishmentId: string,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertOwner(membership);
  if (authError) {
    logUnauthorized("deleteHall", { hallId, establishmentId, userId: user.id });
    return authError;
  }

  const { error } = await supabase.from("halls").delete().eq("id", hallId);
  if (error) return { error: error.message };

  // CASCADE deletes: schemes → hall_tables
  revalidatePath(`/app/establishments/${establishmentId}`);
}
