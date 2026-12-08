-- =====================================================================
-- 필라테스 수업관리 — Supabase 스키마
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 Run.
-- 모든 테이블은 owner_id(로그인한 사용자)로 구분되고, RLS로 본인 데이터만 보입니다.
-- =====================================================================

-- ---------- 회원 ----------
create table if not exists public.members (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null,
  kind          text not null default '개인',      -- 개인 / 듀엣 / 산전 / 산후 / 임산부 / 산모
  schedule      text,                              -- 원본 스케줄 표기 (예: 월11:10 / 목 13:10)
  traits        text,                              -- 회원특징
  direction     text,                              -- 운동방향성
  cautions      text,                              -- 금기·주의 (웹에서 새로 쓰는 칸, 수업 화면 상단에 고정 표시)
  notes         text,                              -- 참고
  memo          text,                              -- 비고
  is_active     boolean not null default true,
  source_sheet  text,                              -- 원본 엑셀 시트명
  import_key    text,                              -- 엑셀 가져오기용 키 (웹에서 만든 행은 비어 있음)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (owner_id, import_key)
);
create index if not exists members_owner_idx on public.members(owner_id, is_active, name);

-- ---------- 수업 (개인 회차 · 그룹 수업일 · 템플릿을 한 테이블에) ----------
create table if not exists public.sessions (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('personal', 'group', 'template')),
  member_id     bigint references public.members(id) on delete cascade,  -- 개인수업만
  title         text,                              -- 템플릿 이름 등 (예: 비기너 3회 세트1)
  cycle_no      int,                               -- 등록차수
  session_no    int,                               -- 회차
  session_date  date,                              -- 날짜 (연도 추정값 포함)
  date_raw      text,                              -- 원본 날짜/회차 표기
  equipment     text,                              -- 기구
  purpose       text,                              -- 목적
  memo          text,                              -- 회차 메모 (결석 등)
  status        text not null default 'done' check (status in ('planned', 'done', 'cancelled')),
  needs_review  text,                              -- 가져오기 시 확인 필요 사유 (요일 불일치 등)
  source_ref    text,                              -- 원본 시트!셀
  import_key    text,                              -- 엑셀 가져오기용 키 (수업ID)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (owner_id, import_key)
);
create index if not exists sessions_owner_date_idx on public.sessions(owner_id, kind, session_date desc);
create index if not exists sessions_member_idx on public.sessions(member_id, session_date desc);

-- ---------- 수업 안의 한 줄 (스트레칭/블록/동작/세팅/메모) ----------
create table if not exists public.session_lines (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id    bigint not null references public.sessions(id) on delete cascade,
  line_no       int not null,                      -- 수업 안 순서
  block_order   text,                              -- 순서: '*' 또는 1,2,3...
  body_part     text,                              -- 운동부위
  setup         text,                              -- 세팅 (자세·기구 안내)
  line_type     text not null default '동작' check (line_type in ('동작', '세팅·메모', '메모')),
  step_no       int,                               -- 동작번호
  content       text,                              -- 내용
  note          text,                              -- 비고 (링크 포함)
  source_ref    text
);
create index if not exists session_lines_session_idx on public.session_lines(session_id, line_no);
create index if not exists session_lines_owner_idx on public.session_lines(owner_id);

-- ---------- 그룹수업 출석 ----------
create table if not exists public.attendance (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id    bigint not null references public.sessions(id) on delete cascade,
  class_time    text,                              -- 09:10 등
  attendee      text,                              -- 이름 (비어 있으면 폐강 등 표시만)
  tag           text,                              -- OT / 폐강 등
  note          text,
  raw_names     text,                              -- 원본 명단 문자열
  source_ref    text
);
create index if not exists attendance_session_idx on public.attendance(session_id);
create index if not exists attendance_owner_name_idx on public.attendance(owner_id, attendee);

-- ---------- 참고 시퀀스 (타인 시퀀스 기록 / 수업 시퀀스) ----------
create table if not exists public.reference_sequences (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_sheet  text,
  record_no     int,                               -- 시퀀스 묶음 번호
  record_label  text,                              -- 원본 기록번호
  date_or_source text,
  equipment     text,
  body_part     text,
  move_no       text,
  warmup        text,                              -- 시작 스트레칭
  main_move     text,                              -- 본동작
  posture_point text,                              -- 자세 포인트
  cue_point     text,                              -- 큐잉 포인트
  spring        text,
  cooldown      text,                              -- 마무리 스트레칭
  note          text,
  source_row    int
);
create index if not exists reference_sequences_owner_idx on public.reference_sequences(owner_id, source_sheet, record_no);

-- ---------- 주간 시간표 ----------
create table if not exists public.weekly_schedule (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  weekday       text not null check (weekday in ('월','화','수','목','금','토','일')),
  start_time    text not null,                     -- 09:10
  label         text not null,                     -- 회원명 또는 '그룹'
  kind          text not null default '개인',
  member_id     bigint references public.members(id) on delete set null
);

-- ---------- 지도 노트 · 참고자료 ----------
create table if not exists public.notes (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category      text not null,                     -- 지도노트 / 참고자료
  title         text,
  body          text,
  source_ref    text,
  created_at    timestamptz not null default now()
);

-- ---------- updated_at 자동 갱신 ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists members_touch on public.members;
create trigger members_touch before update on public.members for each row execute function public.touch_updated_at();
drop trigger if exists sessions_touch on public.sessions;
create trigger sessions_touch before update on public.sessions for each row execute function public.touch_updated_at();

-- ---------- RLS: 로그인한 본인 데이터만 ----------
do $$
declare t text;
begin
  foreach t in array array['members','sessions','session_lines','attendance','reference_sequences','weekly_schedule','notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using ((select auth.uid()) = owner_id)
         with check ((select auth.uid()) = owner_id)', t);
  end loop;
end $$;

-- ---------- 동작 라이브러리 뷰 (사용 횟수 집계) ----------
create or replace view public.exercise_usage
with (security_invoker = true) as
select
  l.owner_id,
  regexp_replace(l.content, '\s+', ' ', 'g')                       as exercise,
  count(*) filter (where s.kind = 'personal')                      as personal_count,
  count(*) filter (where s.kind = 'group')                         as group_count,
  count(distinct s.member_id)                                      as member_count,
  max(s.session_date)                                              as last_used
from public.session_lines l
join public.sessions s on s.id = l.session_id
where l.line_type = '동작' and length(l.content) between 2 and 40
group by l.owner_id, regexp_replace(l.content, '\s+', ' ', 'g');
