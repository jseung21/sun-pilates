import { Suspense } from "react";
import Nav from "@/components/Nav";
import NavProgress from "@/components/NavProgress";
import ChatDrawer from "@/components/ChatDrawer";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return (
    <div className="shell">
      <Suspense fallback={null}><NavProgress /></Suspense>
      <Nav />
      <main className="main">{children}</main>
      <ChatDrawer />
    </div>
  );
}
