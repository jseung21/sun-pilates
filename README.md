# Sun Pilates 수업관리

개인·그룹 필라테스 수업 기록 웹앱 (Next.js + Supabase, Vercel 배포).

## 화면
- **오늘** — 주간 시간표 기준 오늘 수업, 지난 회차 복사해서 기록 시작, 회원 금기·주의 표시
- **회원** — 목록·검색, 회원 카드(특징·운동방향·금기, 자주 다룬 운동부위, 수업 기록)
- **수업 기록** — 동작 세트(스트레칭 `*` / 1·2·3) 단위 편집, 동작 자동완성, 금기 동작 경고, 그룹수업 출석
- **그룹수업** — 월별 수업일, 오늘 그룹수업 시작(지난 시퀀스 복사)
- **동작 세트** — 동작 묶음 라이브러리(추가·수정·복제·삭제). 수업 기록에서 동작 세트 이름 자동완성으로 불러오고, 불러온 동작 세트를 고치면 "새 동작 세트로 저장"
- **동작 라이브러리** — 기록에서 모은 동작별 사용 횟수
- **AI 도우미** — 모든 화면 오른쪽 Drawer 챗. 현재 화면의 저장된 데이터를 함께 보내 답변
- **엑셀 가져오기** — 정리한 엑셀 2개를 브라우저에서 읽어 DB에 저장 (파일은 서버·GitHub에 올라가지 않음)

## 환경변수 (Vercel · `.env.local`)
```
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# AI 도우미 — 키가 있는 모델만 도우미 화면에서 고를 수 있음 (모델 목록: lib/models.ts)
LLM_API_KEY=gsk_...            # 무료 모델 (Groq)
# OPENAI_API_KEY=sk-...        # ChatGPT (사용량 과금)
# ANTHROPIC_API_KEY=sk-ant-... # Claude (사용량 과금)
# OPENAI_MODEL=gpt-6.2-sol     # 선택: ChatGPT 모델 이름 바꾸기
# LLM_MODEL=openai/gpt-oss-120b  # 선택
# LLM_BASE_URL=https://api.groq.com/openai/v1  # 선택: 다른 OpenAI 호환 서비스
# LLM_CONTEXT_CHARS=6000       # 선택: 화면 정보 최대 글자 수
```

## Supabase
- `supabase/schema.sql` — 테이블·RLS·뷰 (SQL Editor에서 실행)
- `supabase/migrations/002_blocks.sql` — 동작 세트 라이브러리 테이블 + 자주 쓴 동작 세트 자동 생성 (schema.sql 다음에 실행)
- `supabase/import_excel.py` — 엑셀 가져오기 CLI 버전 (웹의 "엑셀 가져오기"와 같은 결과)
- `supabase/backup.py` + `.github/workflows/backup.yml` — 주간 CSV 백업. 저장소 Secret `DATABASE_URL`을 넣으면 동작

## 개발
```
npm install
npm run dev
```
엑셀 파일과 `.env*.local`은 커밋하지 않습니다 (`.gitignore`).
