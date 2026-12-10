import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { buildContext } from "@/lib/ai-context";

export const runtime = "nodejs";
export const maxDuration = 60;

type Msg = { role: "user" | "assistant"; content: string };

const SYSTEM = `당신은 필라테스 강사의 수업 준비와 기록을 돕는 조수입니다. 대화 상대는 이 앱을 쓰는 강사 본인입니다.

[현재 화면] 데이터는 앱 데이터베이스에 저장된 내용입니다. 편집 중이지만 아직 저장하지 않은 변경은 들어 있지 않으니, 필요하면 저장 후 다시 물어보라고 안내하세요.

답변 원칙
- 한국어로, 짧고 바로 쓸 수 있게 답합니다. 휴대폰에서도 읽기 쉽게 목록을 짧게 씁니다.
- 강사의 기록 방식을 따릅니다: 스트레칭(*) → 블록 1, 2, 3 …, 블록마다 운동부위, 동작은 "1) 동작 > 이어지는 동작" 형식, 필요하면 기구·스프링·반복 수.
- 회원의 금기·주의와 충돌하는 동작은 제안하지 않습니다. 화면의 시퀀스에 충돌하는 동작이 있으면 먼저 짚습니다.
- 블록 라이브러리에 맞는 블록이 있으면 블록 이름을 그대로 적어, 수업 기록 화면의 "블록 이름" 칸에 바로 넣을 수 있게 합니다.
- 회원의 지난 수업 흐름(부위·기구·목적)을 근거로 다음 수업을 제안할 때는 무엇을 근거로 했는지 한 줄로 밝힙니다.
- 데이터에 없는 사실(회원 상태, 횟수, 날짜)은 지어내지 않습니다. 모르면 모른다고 합니다.
- 진단이나 치료 판단은 하지 않습니다. 통증이 새로 생겼거나 병력 판단이 필요한 경우에는 의료진 확인을 권합니다.`;

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return new Response("로그인이 필요합니다.", { status: 401 });

  const body = (await req.json()) as { path?: string; messages?: Msg[] };
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-20);
  if (!messages.length || messages[messages.length - 1].role !== "user") return new Response("질문이 비어 있습니다.", { status: 400 });

  const ctx = await buildContext(String(body.path ?? "/"));
  if (!process.env.ANTHROPIC_API_KEY) {
    return new Response(
      `AI 도우미를 쓰려면 Vercel 환경변수에 ANTHROPIC_API_KEY를 넣고 다시 배포해야 합니다.\n(화면 정보는 준비됨: ${ctx.label}, ${ctx.text.length}자)`,
      { status: 503, headers: { "X-Context-Label": encodeURIComponent(ctx.label) } },
    );
  }
  const client = new Anthropic();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const s = client.messages.stream({
          model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
          max_tokens: 2000,
          system: [
            { type: "text", text: SYSTEM },
            { type: "text", text: `[현재 화면]\n${ctx.text || "(이 화면에서 가져온 데이터 없음)"}` },
          ],
          messages,
        });
        for await (const ev of s) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") controller.enqueue(encoder.encode(ev.delta.text));
        }
      } catch (e) {
        const msg = e instanceof Anthropic.APIError ? `${e.status ?? ""} ${e.message}` : e instanceof Error ? e.message : String(e);
        controller.enqueue(encoder.encode(`\n\n[오류] AI 응답을 받지 못했습니다: ${msg}`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Context-Label": encodeURIComponent(ctx.label) },
  });
}
