"use server";
import { createClient } from "@/lib/supabase/server";
import { encrypt } from "@/lib/secret";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

export async function saveStudioSettings(form: FormData) {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getClaims();
  const uid = auth?.claims?.sub;
  if (!uid) redirect("/login");
  const str = (k: string) => String(form.get(k) ?? "").trim();
  const password = String(form.get("password") ?? "");
  const row: Record<string, unknown> = {
    owner_id: uid,
    sm_subdomain: str("subdomain") || null,
    sm_studio_id: str("studio_id") ? Number(str("studio_id")) : null,
    sm_staff_name: str("staff_name") || null,
    sm_mobile: str("mobile").replace(/[^0-9]/g, "") || null,
    updated_at: new Date().toISOString(),
  };
  if (password) row.sm_password_enc = encrypt(password);
  if (form.get("clear_password") === "on") row.sm_password_enc = null;
  const { error } = await sb.from("app_settings").upsert(row, { onConflict: "owner_id" });
  if (error) redirect(`/settings?err=${encodeURIComponent(error.message)}`);
  revalidatePath("/settings");
  redirect("/settings?saved=1");
}
