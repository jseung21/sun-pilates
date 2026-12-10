-- original planned slot ("YYYY-MM-DD HH:MM") of a lesson that was dragged to another day/time on the schedule;
-- the schedule hides that now-empty planned slot instead of offering "수업 생성" there again.
alter table public.sessions add column if not exists moved_from text;
