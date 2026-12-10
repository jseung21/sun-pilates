-- 스튜디오메이트 일정 가져오기: 연동 설정(본인만) + 가져온 수업
create table if not exists public.app_settings (
  owner_id          uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  sm_subdomain      text,          -- 예: haum-pdc
  sm_studio_id      int,           -- 예: 635
  sm_staff_name     text,          -- 가져올 강사 이름 (예: 문미선)
  sm_mobile         text,          -- 로그인 휴대폰 번호
  sm_password_enc   text,          -- 서버에서 AES-GCM으로 암호화한 비밀번호
  sm_last_sync_at   timestamptz,
  sm_last_sync_msg  text,
  updated_at        timestamptz not null default now()
);

create table if not exists public.external_lectures (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source        text not null default 'studiomate',
  ext_id        text not null,
  lecture_date  date not null,
  start_time    text not null,     -- 09:10
  end_time      text,
  kind          text not null,     -- personal / group
  title         text,
  staff_name    text,
  room          text,
  max_trainee   int,
  trainee_count int,
  members       jsonb not null default '[]',  -- [{name, status}]
  fetched_at    timestamptz not null default now(),
  unique (owner_id, source, ext_id)
);
create index if not exists external_lectures_date_idx on public.external_lectures(owner_id, lecture_date, start_time);

alter table public.app_settings enable row level security;
alter table public.external_lectures enable row level security;
drop policy if exists "own rows" on public.app_settings;
create policy "own rows" on public.app_settings for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
drop policy if exists "own rows" on public.external_lectures;
create policy "own rows" on public.external_lectures for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
