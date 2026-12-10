/** AI models the chat drawer can use. A model shows as usable only when its provider's key is set in Vercel. */
export type Provider = "groq" | "openai" | "anthropic";

export type ModelOption = {
  id: string;          // stable id stored in the browser
  label: string;       // shown in the picker
  group: string;       // picker group
  provider: Provider;
  model: string;       // provider's model id
  note: string;        // one-line hint
};

export const MODELS: ModelOption[] = [
  { id: "free-gpt-oss", label: "GPT-OSS 120B (무료·기본)", group: "무료 (Groq)", provider: "groq", model: "openai/gpt-oss-120b", note: "무료. 분당·하루 사용 한도가 있음" },
  { id: "free-fast", label: "GPT-OSS 20B (무료·빠름)", group: "무료 (Groq)", provider: "groq", model: "openai/gpt-oss-20b", note: "무료. 더 빠르지만 답의 깊이는 120B보다 얕음" },
  { id: "chatgpt", label: "ChatGPT (GPT-6.2 Sol)", group: "유료 (사용한 만큼 요금)", provider: "openai", model: "gpt-6.2-sol", note: "OpenAI API 키 필요, 사용량만큼 과금" },
  { id: "claude-sonnet", label: "Claude Sonnet 5.5", group: "유료 (사용한 만큼 요금)", provider: "anthropic", model: "claude-sonnet-5-5", note: "Anthropic API 키 필요, 사용량만큼 과금" },
  { id: "claude-haiku", label: "Claude Haiku 5.5 (저렴)", group: "유료 (사용한 만큼 요금)", provider: "anthropic", model: "claude-haiku-5-5", note: "Anthropic API 키 필요, Sonnet보다 저렴·빠름" },
];

export const KEY_ENV: Record<Provider, string> = { groq: "LLM_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };
