"""
정리한 엑셀 두 개를 Supabase(Postgres)에 넣는 스크립트.

사용법
  pip install "psycopg[binary]" openpyxl
  # Supabase 대시보드 > Connect > Session pooler 연결 문자열 (비밀번호 포함)
  export DATABASE_URL='postgresql://postgres.xxxx:비밀번호@aws-...pooler.supabase.com:5432/postgres'
  python import_excel.py --email 내이메일@example.com \
      --personal 필라테스_개인수업_정리.xlsx --group 필라테스_그룹수업_정리.xlsx

  --email   : Supabase Auth에 먼저 만들어 둔 본인 계정 이메일 (이 계정 소유로 저장)
  --reset   : 이 계정의 기존 데이터를 모두 지우고 다시 넣기 (다시 실행할 때)
"""
import argparse
import datetime as dt
import os
import sys

import openpyxl
import psycopg


def rows(wb, sheet, ncols=None):
    """Header-keyed rows from a sheet (values only)."""
    it = wb[sheet].iter_rows(values_only=True)
    header = [h for h in next(it)]
    if ncols:
        header = header[:ncols]
    for r in it:
        r = r[:len(header)]
        if all(v is None or v == '' for v in r):
            continue
        yield dict(zip(header, r))


def t(v):
    """Text or None."""
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).strip()
    return s or None


def i(v):
    try:
        return int(v) if v not in (None, '') else None
    except (TypeError, ValueError):
        return None


def d(v):
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    if isinstance(v, str) and len(v) >= 10:
        try:
            return dt.date.fromisoformat(v[:10])
        except ValueError:
            return None
    return None


def copy(cur, table, cols, data):
    with cur.copy(f"copy public.{table} ({', '.join(cols)}) from stdin") as cp:
        for rec in data:
            cp.write_row(rec)
    return len(data)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--email', required=True)
    ap.add_argument('--personal', required=True)
    ap.add_argument('--group', required=True)
    ap.add_argument('--reset', action='store_true')
    a = ap.parse_args()
    url = os.environ.get('DATABASE_URL')
    if not url:
        sys.exit('DATABASE_URL 환경변수를 먼저 설정하세요.')

    pw = openpyxl.load_workbook(a.personal, read_only=True, data_only=True)
    gw = openpyxl.load_workbook(a.group, read_only=True, data_only=True)

    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.execute('select id from auth.users where lower(email) = lower(%s)', (a.email,))
        r = cur.fetchone()
        if not r:
            sys.exit(f'{a.email} 계정이 없습니다. Supabase > Authentication > Users 에서 먼저 만드세요.')
        owner = r[0]

        cur.execute('select count(*) from public.sessions where owner_id = %s', (owner,))
        existing = cur.fetchone()[0]
        if existing and not a.reset:
            sys.exit(f'이미 수업 {existing}건이 있습니다. 다시 넣으려면 --reset 을 붙이세요.')
        if a.reset:
            for tb in ['attendance', 'session_lines', 'sessions', 'weekly_schedule', 'reference_sequences', 'notes', 'members']:
                cur.execute(f'delete from public.{tb} where owner_id = %s', (owner,))

        # ---- members
        mem = []
        for r in rows(pw, '회원목록'):
            mem.append((owner, t(r['회원명']), t(r['구분']) or '개인', t(r['스케줄']), t(r['회원특징']), t(r['운동방향성']),
                        t(r['참고']), t(r['비고']), t(r['원본시트']), t(r['원본시트'])))
        n_mem = copy(cur, 'members', ['owner_id', 'name', 'kind', 'schedule', 'traits', 'direction', 'notes', 'memo',
                                      'source_sheet', 'import_key'], mem)
        cur.execute('select name, id from public.members where owner_id = %s', (owner,))
        member_id = dict(cur.fetchall())

        # ---- sessions
        ses = []
        for r in rows(pw, '수업기록'):
            ses.append((owner, 'personal', member_id.get(t(r['회원명'])), None, i(r['등록차수']), i(r['회차']), d(r['날짜(추정)']),
                        t(r['원본 회차표기']), t(r['기구']), t(r['목적']), t(r['회차 메모']),
                        '회차 미지정 블록' if t(r['블록유형']) == '회차 미지정 블록' else None, t(r['원본위치']), 'P:' + t(r['수업ID'])))
        for r in rows(gw, '수업일정'):
            chk = t(r['확인'])
            ses.append((owner, 'group', None, None, None, None, d(r['날짜']), t(r['원본 날짜표기']), t(r['기구']), t(r['목적']),
                        t(r['메모']), chk, f"{t(r['원본시트'])}!{t(r['원본위치'])}", 'G:' + t(r['수업ID'])))
        templates = {}
        for r in rows(gw, '비기너프로그램'):
            key = (t(r['프로그램']), i(r['회차']))
            if key not in templates:
                templates[key] = (t(r['기구']), t(r['목적']))
        for (name, no), (eq, pu) in templates.items():
            ses.append((owner, 'template', None, name, None, no, None, None, eq, pu, None, None, None, f'T:{name}:{no}'))
        n_ses = copy(cur, 'sessions', ['owner_id', 'kind', 'member_id', 'title', 'cycle_no', 'session_no', 'session_date', 'date_raw',
                                       'equipment', 'purpose', 'memo', 'needs_review', 'source_ref', 'import_key'], ses)
        cur.execute('select import_key, id from public.sessions where owner_id = %s and import_key is not null', (owner,))
        sid = dict(cur.fetchall())

        # ---- lines
        lines, counters = [], {}
        def add_line(key, r, ref_col='원본셀'):
            s_id = sid[key]
            counters[s_id] = counters.get(s_id, 0) + 1
            lines.append((owner, s_id, counters[s_id], t(r['순서']), t(r['운동부위']), t(r['세팅']), t(r['구분']) or '메모',
                          i(r['동작번호']), t(r['내용']), t(r['비고']), t(r.get(ref_col))))
        for r in rows(pw, '운동상세'):
            add_line('P:' + t(r['수업ID']), r)
        for r in rows(gw, '시퀀스상세'):
            add_line('G:' + t(r['수업ID']), r)
        for r in rows(gw, '비기너프로그램'):
            if r['회차'] is None:      # sheet-level memo rows
                continue
            add_line(f"T:{t(r['프로그램'])}:{i(r['회차'])}", r)
        n_lines = copy(cur, 'session_lines', ['owner_id', 'session_id', 'line_no', 'block_order', 'body_part', 'setup', 'line_type',
                                              'step_no', 'content', 'note', 'source_ref'], lines)

        # ---- attendance
        att = [(owner, sid['G:' + t(r['수업ID'])], t(r['시간']), t(r['이름']), t(r['표시']), t(r['비고']), t(r['원본 명단']), t(r['원본셀']))
               for r in rows(gw, '출석')]
        n_att = copy(cur, 'attendance', ['owner_id', 'session_id', 'class_time', 'attendee', 'tag', 'note', 'raw_names', 'source_ref'], att)

        # ---- reference sequences
        ref = [(owner, t(r['출처시트']), i(r['기록']), t(r['기록번호']), t(r['날짜/출처']), t(r['기구']), t(r['운동부위']), t(r['동작NO']),
                t(r['시작 스트레칭']), t(r['본동작']), t(r['자세 포인트']), t(r['큐잉 포인트']), t(r['스프링']), t(r['마무리 스트레칭']),
                t(r['비고']), i(r['원본행'])) for r in rows(gw, '참고시퀀스')]
        n_ref = copy(cur, 'reference_sequences', ['owner_id', 'source_sheet', 'record_no', 'record_label', 'date_or_source', 'equipment',
                                                  'body_part', 'move_no', 'warmup', 'main_move', 'posture_point', 'cue_point', 'spring',
                                                  'cooldown', 'note', 'source_row'], ref)

        # ---- weekly schedule (first 4 columns of 주간시간표)
        wk = [(owner, t(r['요일']), t(r['시간']), t(r['수업']), t(r['구분']) or '개인', member_id.get(t(r['수업'])))
              for r in rows(pw, '주간시간표', ncols=4) if t(r['요일'])]
        n_wk = copy(cur, 'weekly_schedule', ['owner_id', 'weekday', 'start_time', 'label', 'kind', 'member_id'], wk)

        # ---- notes
        nt = [(owner, '지도노트', t(r['번호']), t(r['내용']), f"0. 개인스케줄 {r['원본 행']}행") for r in rows(pw, '지도노트')]
        nt += [(owner, '참고자료', t(r['항목']), t(r['내용']), f"비고 {r['원본 행']}행") for r in rows(gw, '참고자료')]
        nt += [(owner, '비기너 메모', None, t(r['내용']), t(r['원본셀'])) for r in rows(gw, '비기너프로그램') if r['회차'] is None]
        n_nt = copy(cur, 'notes', ['owner_id', 'category', 'title', 'body', 'source_ref'], nt)

        conn.commit()
    print(f'완료 — 회원 {n_mem}, 수업 {n_ses}, 동작 줄 {n_lines}, 출석 {n_att}, 참고시퀀스 {n_ref}, 시간표 {n_wk}, 노트 {n_nt}')


if __name__ == '__main__':
    main()
