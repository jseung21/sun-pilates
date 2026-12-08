import { login } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <form action={login} className="card" style={{ width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ fontSize: 22 }}>Sun Pilates 수업관리</h1>
        <label className="field">이메일
          <input className="input" name="email" type="email" autoComplete="email" required />
        </label>
        <label className="field">비밀번호
          <input className="input" name="password" type="password" autoComplete="current-password" required />
        </label>
        {e && <div className="err">이메일 또는 비밀번호가 맞지 않습니다.</div>}
        <button className="btn primary" type="submit">로그인</button>
      </form>
    </main>
  );
}
