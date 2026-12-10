import { createClient } from "@/lib/supabase/server";
import { saveStudioSettings } from "./actions";
import SubmitButton from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string; err?: string }> }) {
  const { saved, err } = await searchParams;
  const sb = await createClient();
  const { data: s } = await sb.from("app_settings").select("sm_subdomain, sm_studio_id, sm_staff_name, sm_mobile, sm_password_enc, sm_last_sync_at, sm_last_sync_msg").maybeSingle();
  const hasPw = !!s?.sm_password_enc;
  return (
    <>
      <header>
        <h1>설정</h1>
        <div className="muted">스튜디오메이트 일정을 스케줄 화면에서 "가져오기"로 받아오기 위한 정보입니다.</div>
      </header>
      {saved && <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>저장했습니다. 스케줄 화면에서 "가져오기"를 눌러 확인하세요.</div>}
      {err && <div className="warn">저장하지 못했습니다: {err}</div>}

      <form action={saveStudioSettings} className="card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }} autoComplete="off">
        <h2 style={{ margin: 0 }}>스튜디오메이트 연동</h2>
        <div className="row">
          <label className="field" style={{ flex: "2 1 200px" }}>스튜디오 주소
            <input className="input" name="subdomain" defaultValue={s?.sm_subdomain ?? "haum-pdc"} placeholder="haum-pdc" />
            <span className="muted" style={{ fontSize: 12 }}>haum-pdc.studiomate.kr 의 앞부분</span>
          </label>
          <label className="field" style={{ flex: "1 1 120px" }}>스튜디오 번호
            <input className="input" name="studio_id" inputMode="numeric" defaultValue={s?.sm_studio_id ?? 635} />
          </label>
          <label className="field" style={{ flex: "1 1 140px" }}>가져올 강사
            <input className="input" name="staff_name" defaultValue={s?.sm_staff_name ?? "문미선"} />
          </label>
        </div>
        <div className="row">
          <label className="field" style={{ flex: "1 1 200px" }}>로그인 휴대폰 번호
            <input className="input" name="mobile" inputMode="tel" autoComplete="off" defaultValue={s?.sm_mobile ?? ""} placeholder="예: 010-0000-0000 (스튜디오메이트 로그인 ID)" />
          </label>
          <label className="field" style={{ flex: "1 1 200px" }}>비밀번호
            <input className="input" name="password" type="password" autoComplete="new-password" placeholder={hasPw ? "저장됨 — 바꿀 때만 입력" : "스튜디오메이트 비밀번호"} />
          </label>
        </div>
        {hasPw && <label className="row muted" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" name="clear_password" /> 저장된 비밀번호 지우기</label>}
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          비밀번호는 서버에서 암호화해 본인 계정 데이터로만 저장되고, 화면에 다시 보이지 않습니다.
          가져오기는 버튼을 누를 때만 스튜디오메이트에 한 번 로그인해 그 주 일정만 읽어 옵니다.
          스튜디오메이트가 공식 제공하는 연동이 아니어서, 그쪽 정책이나 화면이 바뀌면 동작하지 않거나 계정이 제한될 수 있습니다.
        </div>
        <div className="row" style={{ gap: 10 }}>
          <SubmitButton className="btn primary" pendingText="저장 중…">저장</SubmitButton>
          {s?.sm_last_sync_at && <span className="muted" style={{ fontSize: 13 }}>마지막 가져오기: {new Date(s.sm_last_sync_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</span>}
        </div>
        {s?.sm_last_sync_msg && <div className="muted" style={{ fontSize: 13 }}>최근 결과: {s.sm_last_sync_msg}</div>}
      </form>
    </>
  );
}
