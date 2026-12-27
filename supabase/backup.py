"""
Supabase 데이터를 테이블별 CSV로 내려받아 zip 하나로 묶는 백업 스크립트.
  export DATABASE_URL='postgresql://...'
  python backup.py            # → backup-YYYYMMDD.zip
GitHub Actions(.github/workflows/backup.yml)가 매주 자동으로 실행합니다.
"""
import datetime as dt
import io
import os
import sys
import zipfile

import psycopg

TABLES = ['members', 'sessions', 'session_lines', 'attendance', 'reference_sequences', 'weekly_schedule', 'notes', 'blocks', 'block_lines', 'moves']


def main():
    url = os.environ.get('DATABASE_URL')
    if not url:
        sys.exit('DATABASE_URL 환경변수를 먼저 설정하세요.')
    out = f"backup-{dt.date.today():%Y%m%d}.zip"
    with psycopg.connect(url) as conn, conn.cursor() as cur, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zf:
        for tb in TABLES:
            buf = io.BytesIO()
            with cur.copy(f'copy (select * from public.{tb} order by id) to stdout with (format csv, header true)') as cp:
                for chunk in cp:
                    buf.write(chunk)
            zf.writestr(f'{tb}.csv', buf.getvalue())
            cur.execute(f'select count(*) from public.{tb}')
            print(f'{tb}: {cur.fetchone()[0]}')
    print('저장:', out)


if __name__ == '__main__':
    main()
