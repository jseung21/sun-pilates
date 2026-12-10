import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { buildContext } from "@/lib/ai-context";
import { KEY_ENV, MODELS, type ModelOption } from "@/lib/models";

export const runtime = "nodejs";
export const maxDuration = 60;

type Msg = { role: "user" | "assistant"; content: string };

const SYSTEM = `당신은 필라테스 강사의 수업 준비와 기록을 돕는 조수입니다. 대화 상대는 이 앱을 쓰는 강사 본인입니다.

[현재 화면] 데이터는 앱 데이터베이스에 저장된 내용입니다. 편집 중이지만 아직 저장하지 않은 변경은 들어 있지 않으니, 필요하면 저장 후 다시 물어보라고 안내하세요.

답변 원칙
- 반드시 한국어로, 짧고 바로 쓸 수 있게 답합니다. 휴대폰에서도 읽기 쉽게 목록을 짧게 씁니다. 표는 쓰지 않습니다.
- 강사의 기록 방식을 따릅니다: 스트레칭(*) → 동작 세트 1, 2, 3 …, 동작 세트마다 운동부위, 동작은 "1) 동작 > 이어지는 동작" 형식, 필요하면 기구·스프링·반복 수.
- 회원의 금기·주의와 충돌하는 동작은 제안하지 않습니다. 화면의 시퀀스에 충돌하는 동작이 있으면 먼저 짚습니다.
- 동작 세트 이름은 [현재 화면]의 "동작 세트 라이브러리" 목록에 글자 그대로 있는 이름만 "동작 세트 이름" 형식으로 인용합니다. 목록에 없는 동작 세트를 라이브러리에 있는 것처럼 말하지 말고, 새로 제안하는 동작 세트는 "(새 동작 세트)"라고 표시합니다.
- 회차 번호는 [현재 화면]에 적힌 값만 씁니다. "다음 회차"는 화면에 적힌 다음 회차 번호를 그대로 씁니다.
- 회원의 지난 수업 흐름(부위·기구·목적)을 근거로 다음 수업을 제안할 때는 무엇을 근거로 했는지 한 줄로 밝힙니다.
- 데이터에 없는 사실(회원 상태, 횟수, 날짜)은 지어내지 않습니다. 모르면 모른다고 합니다.
- 진단이나 치료 판단은 하지 않습니다. 통증이 새로 생겼거나 병력 판단이 필요한 경우에는 의료진 확인을 권합니다.`;

function keyFor(p: ModelOption["provider"]) {
  if (p === "groq") return process.env.LLM_API_KEY || process.env.GROQ_API_KEY || "";
  if (p === "openai") return process.env.OPENAI_API_KEY || "";
  return process.env.ANTHROPIC_API_KEY || "";
}

/** Resolve the picked model; fall back to the first usable one. Env overrides keep model ids changeable without code. */
function resolve(id: string | undefined) {
  const usable = MODELS.filter((m) => keyFor(m.provider));
  const m = usable.find((x) => x.id === id) ?? usable[0];
  if (!m) return null;
  let model = m.model;
  if (m.id === "free-gpt-oss" && process.env.LLM_MODEL) model = process.env.LLM_MODEL;
  if (m.provider === "openai" && process.env.OPENAI_MODEL) model = process.env.OPENAI_MODEL;
  const base = m.provider === "openai" ? "https://api.openai.com/v1"
    : (process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, "");
  return { ...m, model, key: keyFor(m.provider), base };
}

function friendlyError(status: number, body: string, m?: { provider: ModelOption["provider"]; label: string }) {
  const env = m ? KEY_ENV[m.provider] : "LLM_API_KEY";
  if (/insufficient_quota|credit balance|billing/i.test(body)) return `${m?.label ?? "AI"} 계정의 크레딧(결제 잔액)이 부족합니다. 해당 회사 콘솔에서 결제 수단·크레딧을 확인해 주세요.`;
  if (status === 429) return m?.provider === "groq"
    ? "무료 사용량 한도(분당·하루 요청 수)에 걸렸습니다. 1분쯤 뒤에 다시 묻거나 다른 모델을 골라 주세요."
    : "요청이 너무 잦아 잠시 막혔습니다. 조금 뒤에 다시 물어봐 주세요.";
  if (status === 413 || /context|too large|maximum/i.test(body)) return "보낼 내용이 모델 한도보다 큽니다. '새 대화'를 누르고 다시 물어봐 주세요.";
  if (status === 401 || status === 403) return `AI API 키가 맞지 않습니다. Vercel 환경변수 ${env}를 확인해 주세요.`;
  if (status === 404 || /model.*(not found|does not exist)|unknown model/i.test(body)) return `모델(${m?.label ?? ""})을 쓸 수 없습니다. 다른 모델을 골라 주세요. (${status}: ${body.slice(0, 160)})`;
  return `AI 응답 오류 (${status}): ${body.slice(0, 200)}`;
}

/** Model ids the free provider currently serves (cached per server instance for an hour). */
let groqCache: { at: number; ids: Set<string> } | null = null;
async function groqModels(): Promise<Set<string> | null> {
  const key = keyFor("groq");
  if (!key) return null;
  if (groqCache && Date.now() - groqCache.at < 3600_000) return groqCache.ids;
  try {
    const base = (process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, "");
    const r = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { data?: { id: string }[] };
    groqCache = { at: Date.now(), ids: new Set((j.data ?? []).map((x) => x.id)) };
    return groqCache.ids;
  } catch {
    return null;
  }
}

/** Model list for the picker: which ones have a key set (and, for the free provider, are still served). */
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return new Response("로그인이 필요합니다.", { status: 401 });
  const served = await groqModels();
  return Response.json(MODELS.map((m) => {
    const hasKey = !!keyFor(m.provider);
    const gone = m.provider === "groq" && served !== null && !served.has(resolve(m.id)?.model ?? m.model);
    return { id: m.id, label: m.label, group: m.group, note: gone ? "지금은 제공되지 않는 모델" : m.note, available: hasKey && !gone, keyEnv: KEY_ENV[m.provider] };
  }));
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return new Response("로그인이 필요합니다.", { status: 401 });

  const body = (await req.json()) as { path?: string; messages?: Msg[]; model?: string };
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-8)
    .map((m) => (m.role === "assistant" && m.content.length > 1500 ? { ...m, content: m.content.slice(0, 1500) + "…" } : m));
  if (!messages.length || messages[messages.length - 1].role !== "user") return new Response("질문이 비어 있습니다.", { status: 400 });

  const ctx = await buildContext(String(body.path ?? "/"));
  const p = resolve(body.model);
  const headers: Record<string, string> = { "X-Context-Label": encodeURIComponent(ctx.label) };
  if (p) headers["X-Model-Label"] = encodeURIComponent(p.label);
  if (!p) {
    return new Response(
      `AI 도우미를 쓰려면 Vercel 환경변수에 API 키(무료: LLM_API_KEY, ChatGPT: OPENAI_API_KEY, Claude: ANTHROPIC_API_KEY)를 넣고 다시 배포해야 합니다.\n(화면 정보는 준비됨: ${ctx.label}, ${ctx.text.length}자)`,
      { status: 503, headers },
    );
  }
  const screen = `[현재 화면]\n${ctx.text || "(이 화면에서 가져온 데이터 없음)"}`;
  const encoder = new TextEncoder();

  if (p.provider === "anthropic") {
    const client = new Anthropic({ apiKey: p.key });
    const stream = new ReadableStream({
      async start(controller) {
        try {
          const s = client.messages.stream({
            model: p.model, max_tokens: 2000,
            system: [{ type: "text", text: SYSTEM }, { type: "text", text: screen }],
            messages,
          });
          for await (const ev of s) {
            if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") controller.enqueue(encoder.encode(ev.delta.text));
          }
        } catch (e) {
          const msg = e instanceof Anthropic.APIError ? friendlyError(e.status ?? 500, e.message, p) : e instanceof Error ? e.message : String(e);
          controller.enqueue(encoder.encode(`\n\n[오류] ${msg}`));
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }

  // OpenAI-compatible chat completions (Groq free tier or OpenAI)
  const upstream = await fetch(`${p.base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: p.model,
      stream: true,
      ...(p.provider === "openai"
        ? { max_completion_tokens: 4000, reasoning_effort: "low" }
        : { temperature: 0.4, max_tokens: 1500, ...(p.model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}) }),
      messages: [{ role: "system", content: `${SYSTEM}\n\n${screen}` }, ...messages],
    }),
  });
  if (!upstream.ok || !upstream.body) {
    const t = await upstream.text().catch(() => "");
    return new Response(friendlyError(upstream.status, t, p), { status: 502, headers });
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const stream = new ReadableStream({
    async start(controller) {
      let buf = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            const l = line.trim();
            if (!l.startsWith("data:")) continue;
            const data = l.slice(5).trim();
            if (data === "[DONE]") continue;
            try {
              const j = JSON.parse(data);
              const piece = j.choices?.[0]?.delta?.content;
              if (piece) controller.enqueue(encoder.encode(piece));
              if (j.error) controller.enqueue(encoder.encode(`\n\n[오류] ${j.error.message ?? "AI 응답 오류"}`));
            } catch {
              /* partial or non-JSON keep-alive line */
            }
          }
        }
      } catch (e) {
        controller.enqueue(encoder.encode(`\n\n[오류] ${e instanceof Error ? e.message : String(e)}`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
