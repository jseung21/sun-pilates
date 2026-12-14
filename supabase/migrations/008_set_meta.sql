-- 수업 안 동작 세트별 기구·메모 (이름 = 운동부위 | 기구 | 메모). 세트 기구가 비어 있으면 수업 기구를 따름.
alter table public.session_lines add column if not exists set_equipment text;
alter table public.session_lines add column if not exists set_note text;
-- 라이브러리에서 불러온 줄은 그 동작 세트의 기구·메모로 채움 (2026-12-14 실행)
update public.session_lines l set set_equipment = b.equipment, set_note = b.note
from public.blocks b where l.source_block_id = b.id and l.set_equipment is null and l.set_note is null;
