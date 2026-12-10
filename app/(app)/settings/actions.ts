"use server";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

export async function saveStudioSettings(form: FormData) {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getClaims();
  const uid = auth?.claims?.sub;
  if (!uid) redirect("/login");
  const str = (k: string) => String(form.get(k) ?? "").trim();
  const row: Record<string, unknown> = {
    owner_id: uid,
    sm_subdomain: str("subdomain").replace(/\.studiomate\.kr.*$/, "").replace(/^https?:\/\//, "") || null,
    sm_staff_name: str("staff_name") || null,
    updated_at: new Date().toISOString(),
  };
  if (form.get("clear_login") === "on") { row.sm_password_enc = null; row.sm_mobile = null; }
  const { error } = await sb.from("app_settings").upsert(row, { onConflict: "owner_id" });
  if (error) redirect(`/settings?err=${encodeURIComponent(error.message)}`);
  revalidatePath("/settings");
  redirect("/settings?saved=1");
}
