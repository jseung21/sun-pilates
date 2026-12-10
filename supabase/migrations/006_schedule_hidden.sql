-- 스케줄에서 지운 자리: 수업을 삭제하면 그 날짜·시간(개인은 회원)의 예정 칸을 스케줄에 다시 띄우지 않음
create table if not exists public.schedule_hidden (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slot_date   date not null,
  slot_time   text,            -- 그룹: 09:10 / 비어 있으면 그날 공통 수업이 차지하던 칸 / 개인: 비움(그날 그 회원 칸)
  kind        text not null,   -- personal / group
  member_id   bigint,
  created_at  timestamptz not null default now()
);
create index if not exists schedule_hidden_date_idx on public.schedule_hidden(owner_id, slot_date);
alter table public.schedule_hidden enable row level security;
drop policy if exists "own rows" on public.schedule_hidden;
create policy "own rows" on public.schedule_hidden for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
