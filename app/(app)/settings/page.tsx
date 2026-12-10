import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { saveStudioSettings } from "./actions";
import SubmitButton from "@/components/SubmitButton";
import BookmarkletLink from "@/components/BookmarkletLink";
import { bookmarkletHref } from "@/lib/bookmarklet";

export const dynamic = "force-dynamic";

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string; err?: string }> }) {
  const { saved, err } = await searchParams;
  const sb = await createClient();
  const { data: s } = await sb.from("app_settings").select("sm_subdomain, sm_staff_name, sm_mobile, sm_password_enc, sm_last_sync_at, sm_last_sync_msg").maybeSingle();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? "sun-pilates.vercel.app"}`;
  const staff = s?.sm_staff_name ?? "문미선";
  const sub = s?.sm_subdomain ?? "haum-pdc";
  const oldLogin = !!(s?.sm_password_enc || s?.sm_mobile);
  return (
    <>
      <header>
        <h1>설정</h1>
        <div className="muted">스튜디오메이트 일정을 스케줄로 받아오기 위한 설정입니다.</div>
      </header>
      {saved && <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>저장했습니다. 강사 이름을 바꿨다면 아래 즐겨찾기 버튼도 다시 추가하세요.</div>}
      {err && <div className="warn">저장하지 못했습니다: {err}</div>}

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 680 }}>
        <h2 style={{ margin: 0 }}>스튜디오메이트 일정 받기 (즐겨찾기 버튼)</h2>
        <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
          <li>PC 크롬에서 즐겨찾기 막대를 켭니다 (Ctrl+Shift+B).</li>
          <li>아래 <strong>☀ Sun Pilates로 보내기</strong> 버튼을 즐겨찾기 막대로 <strong>끌어다 놓습니다</strong>. (한 번만)</li>
          <li>스튜디오메이트에 로그인해 <a href={`https://${sub}.studiomate.kr/schedule`} target="_blank" rel="noreferrer">[일정] 주간 화면</a>을 열고, 수업이 다 보이면 즐겨찾기의 버튼을 누릅니다.</li>
          <li>Sun Pilates 창이 열리며 화면에 보이는 그 주의 <strong>{staff}</strong> 강사 수업이 스케줄에 들어옵니다.</li>
        </ol>
        <BookmarkletLink href={bookmarkletHref(staff, origin)} />
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          이 버튼은 스튜디오메이트 화면에 이미 보이는 수업 정보만 읽어서 Sun Pilates 창으로 넘깁니다.
          스튜디오메이트 비밀번호나 로그인 정보는 쓰지 않고, 따로 요청을 보내지도 않습니다.
          스튜디오메이트 화면 구성이 바뀌면 동작하지 않을 수 있습니다.
        </div>
        {s?.sm_last_sync_at && <div className="muted" style={{ fontSize: 13 }}>마지막 받기: {new Date(s.sm_last_sync_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</div>}
        {s?.sm_last_sync_msg && <div className="muted" style={{ fontSize: 13 }}>최근 결과: {s.sm_last_sync_msg}</div>}
      </section>

      <form action={saveStudioSettings} className="card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 680 }} autoComplete="off">
        <h2 style={{ margin: 0 }}>스튜디오 정보</h2>
        <div className="row">
          <label className="field" style={{ flex: "2 1 200px" }}>스튜디오 주소
            <input className="input" name="subdomain" defaultValue={sub} placeholder="haum-pdc" />
            <span className="muted" style={{ fontSize: 12 }}>haum-pdc.studiomate.kr 의 앞부분</span>
          </label>
          <label className="field" style={{ flex: "1 1 140px" }}>가져올 강사
            <input className="input" name="staff_name" defaultValue={staff} />
          </label>
        </div>
        {oldLogin && (
          <label className="row muted" style={{ gap: 6, fontSize: 13 }}>
            <input type="checkbox" name="clear_login" defaultChecked /> 예전 방식에 쓰던 스튜디오메이트 휴대폰 번호·비밀번호 지우기 (이제 쓰지 않음)
          </label>
        )}
        <div><SubmitButton className="btn primary" pendingText="저장 중…">저장</SubmitButton></div>
      </form>
    </>
  );
}
