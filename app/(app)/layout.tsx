import Nav from "@/components/Nav";
import ChatDrawer from "@/components/ChatDrawer";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return (
    <div className="shell">
      <Nav />
      <main className="main">{children}</main>
      <ChatDrawer />
    </div>
  );
}
