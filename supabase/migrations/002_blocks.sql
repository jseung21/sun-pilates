-- =====================================================================
-- 002: 블록 라이브러리
--  * blocks / block_lines : 동작 묶음(블록)을 따로 관리
--  * session_lines.source_block_id : 수업에 넣은 블록의 출처
--  * 초기 블록: 2025-07-01 이후 5개 이상 수업에서 똑같이 쓴 블록을 자동 생성
-- 여러 번 실행해도 안전합니다 (초기 블록은 비어 있을 때만 생성).
-- =====================================================================

create table if not exists public.blocks (
  id             bigint generated always as identity primary key,
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name           text not null,
  body_part      text,
  kind           text not null default 'main' check (kind in ('stretch', 'main')),
  equipment      text,
  note           text,
  source         text,                 -- '기록에서 자동 생성' / '수업에서 저장' / '직접 추가'
  origin         text,                 -- 처음 쓰인 수업 등
  history_count  int,                  -- 가져온 기록에서 쓰인 횟수
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists blocks_owner_name_idx on public.blocks(owner_id, name);

create table if not exists public.block_lines (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  block_id    bigint not null references public.blocks(id) on delete cascade,
  line_no     int not null,
  line_type   text not null default '동작' check (line_type in ('동작', '세팅·메모', '메모')),
  step_no     int,
  setup       text,
  content     text,
  note        text
);
create index if not exists block_lines_block_idx on public.block_lines(block_id, line_no);

alter table public.session_lines add column if not exists source_block_id bigint references public.blocks(id) on delete set null;
create index if not exists session_lines_source_block_idx on public.session_lines(source_block_id) where source_block_id is not null;

drop trigger if exists blocks_touch on public.blocks;
create trigger blocks_touch before update on public.blocks for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['blocks','block_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using ((select auth.uid()) = owner_id)
         with check ((select auth.uid()) = owner_id)', t);
  end loop;
end $$;

-- ---------- 초기 블록 (블록이 하나도 없을 때만) ----------
do $$
declare r record; v_id bigint;
begin
  if exists (select 1 from public.blocks) then
    raise notice 'blocks already exist, skipping seed';
    return;
  end if;

  create temp table _grp on commit drop as
  select l.owner_id, l.session_id, coalesce(l.block_order, '') as block_order,
         min(l.line_no) as first_line,
         max(l.body_part) filter (where l.body_part is not null) as body_part,
         string_agg(regexp_replace(l.content, '\s+', '', 'g'), '|' order by l.line_no) filter (where l.line_type = '동작') as sig,
         count(*) filter (where l.line_type = '동작') as moves,
         (array_agg(l.content order by l.line_no) filter (where l.line_type = '동작'))[1] as first_move
  from public.session_lines l
  join public.sessions s on s.id = l.session_id
  where s.kind in ('personal', 'group') and s.session_date >= date '2025-07-01'
  group by l.owner_id, l.session_id, coalesce(l.block_order, '');

  create temp table _pick on commit drop as
  select distinct on (g.owner_id, g.sig)
         g.owner_id, g.session_id, g.block_order, g.body_part, g.sig, g.first_move,
         count(*) over (partition by g.owner_id, g.sig) as uses
  from _grp g
  join public.sessions s on s.id = g.session_id
  where g.moves >= 2 and g.sig is not null
  order by g.owner_id, g.sig, s.session_date desc, g.session_id desc;

  delete from _pick where uses < 5;

  for r in
    select p.*, s.equipment, s.session_date, coalesce(m.name, '그룹') as who
    from _pick p
    join public.sessions s on s.id = p.session_id
    left join public.members m on m.id = s.member_id
    order by p.uses desc
  loop
    insert into public.blocks (owner_id, name, body_part, kind, equipment, source, origin, history_count)
    values (
      r.owner_id,
      coalesce(nullif(trim(split_part(r.body_part, '/', 1)), ''), case when r.block_order = '*' then '스트레칭' else '블록' end)
        || ' · ' || left(regexp_replace(trim(r.first_move), '\s+', ' ', 'g'), 30),
      r.body_part,
      case when r.block_order = '*' then 'stretch' else 'main' end,
      r.equipment, '기록에서 자동 생성',
      r.who || ' ' || coalesce(to_char(r.session_date, 'YYYY-MM-DD'), ''),
      r.uses)
    returning id into v_id;

    insert into public.block_lines (owner_id, block_id, line_no, line_type, step_no, setup, content, note)
    select l.owner_id, v_id, row_number() over (order by l.line_no), l.line_type, l.step_no, l.setup, l.content, l.note
    from public.session_lines l
    where l.session_id = r.session_id and coalesce(l.block_order, '') = r.block_order;
  end loop;
end $$;
