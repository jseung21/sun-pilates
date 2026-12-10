import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import BlockEditor from "@/components/BlockEditor";

export default async function NewBlock() {
  const supabase = await createClient();
  const { data: names } = await supabase.from("exercise_usage").select("exercise").order("personal_count", { ascending: false }).limit(1000);
  return (
    <>
      <header className="row"><Link href="/blocks">← 동작 세트</Link><h1 style={{ flex: 1 }}>새 동작 세트</h1></header>
      <BlockEditor block={{ name: "", body_part: null, kind: "main", equipment: null, note: null }} initialLines={[]} names={(names ?? []).map((n) => n.exercise)} />
    </>
  );
}
