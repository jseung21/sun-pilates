-- 그룹수업을 시간대별로 따로 만들 수 있게: 수업 시간 (예: 09:10). 비어 있으면 그날 전체 시간대에 쓰는 수업.
alter table public.sessions add column if not exists class_time text;
