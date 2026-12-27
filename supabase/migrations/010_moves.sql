-- 2026-12-27 등록 동작 목록(moves): 수업의 동작 세트 수정 화면에서 체크해 고르는 동작들
--  * 운동부위별로 한 동작을 한 번만 보관. 기구는 동작이 아니라 동작 세트의 정보라 넣지 않음
--  * 동작 세트를 저장하면 그 동작이 여기에도 등록되고, 세트에서 체크를 풀어도 목록에는 남음
--  * 처음 내용은 지금 동작 세트 라이브러리(block_lines)의 동작
-- 여러 번 실행해도 안전합니다. 기존 표는 바꾸지 않습니다.
create table if not exists public.moves (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body_part   text not null default '',   -- 운동부위 (동작 세트의 운동부위와 같은 표기)
  content     text not null check (btrim(content) <> ''),
  note        text,
  created_at  timestamptz not null default now(),
  unique (owner_id, body_part, content)
);
alter table public.moves enable row level security;
drop policy if exists "own rows" on public.moves;
create policy "own rows" on public.moves for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.moves to authenticated;

insert into public.moves (owner_id, body_part, content, note)
select distinct on (l.owner_id, p.part, btrim(l.content))
       l.owner_id, p.part, btrim(l.content), nullif(btrim(l.note), '')
from public.block_lines l
join public.blocks b on b.id = l.block_id
cross join lateral (select btrim(regexp_replace(coalesce(b.body_part, ''), '\s+', ' ', 'g')) as part) p
where l.line_type = '동작' and btrim(coalesce(l.content, '')) <> ''
order by l.owner_id, p.part, btrim(l.content), (nullif(btrim(l.note), '') is null), l.id
on conflict (owner_id, body_part, content) do nothing;
