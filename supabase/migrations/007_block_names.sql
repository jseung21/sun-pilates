-- 2026-12-14 동작 세트 이름 규칙 변경: 이름 = "운동부위 | 기구 | 메모" (빈 칸 제외, 처음엔 " / "였다가 같은 날 " | "로 바꿈), 같은 이름 금지
-- 기존 이름은 blocks_name_backup_20261214(id, name, note)에 백업.
-- 바꾸면 이름이 겹치는 세트는 기존 이름의 설명(" · " 뒤, 없으면 전체 40자)을 메모에 넣고, 그래도 같으면 뒤에 2, 3…
create table if not exists public.blocks_name_backup_20261214 as
  select id, owner_id, name, note, now() as backed_up_at from public.blocks;
alter table public.blocks_name_backup_20261214 enable row level security;
-- (이름 일괄 변경 SQL은 2026-12-14 Supabase에서 한 번 실행함 — 저장소에는 결과 규칙만 남김)
create unique index if not exists blocks_owner_name_uniq on public.blocks(owner_id, name);
