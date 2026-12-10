import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** Key for app-stored secrets. Set SETTINGS_SECRET in Vercel to use your own; otherwise derived from the AI key. */
function key() {
  const material = process.env.SETTINGS_SECRET || process.env.LLM_API_KEY || process.env.GROQ_API_KEY;
  if (!material) throw new Error("서버 암호화 키가 없습니다. Vercel 환경변수 SETTINGS_SECRET을 설정하세요.");
  return createHash("sha256").update(`sun-pilates:${material}`).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(packed: string): string {
  const [v, iv, tag, data] = packed.split(".");
  if (v !== "v1") throw new Error("저장된 비밀번호 형식이 올바르지 않습니다.");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}
