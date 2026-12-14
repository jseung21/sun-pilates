-- 2026-12-14 동작 세트에는 시퀀스(동작) 줄만 남김: 세팅·메모 줄 삭제 (수업 12,768줄, 라이브러리 79줄)
-- 지운 줄은 백업 테이블에 그대로 보관 — 되돌리려면 backed_up_at 열을 빼고 다시 insert
create table if not exists public.session_lines_nonmove_backup_20261214 as
  select *, now() as backed_up_at from public.session_lines where line_type <> '동작';
create table if not exists public.block_lines_nonmove_backup_20261214 as
  select *, now() as backed_up_at from public.block_lines where line_type <> '동작';
alter table public.session_lines_nonmove_backup_20261214 enable row level security;
alter table public.block_lines_nonmove_backup_20261214 enable row level security;
delete from public.session_lines where line_type <> '동작';
delete from public.block_lines where line_type <> '동작';
