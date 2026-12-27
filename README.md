# Sun Pilates 수업관리

개인·그룹 필라테스 수업 기록 웹앱 (Next.js 16 + Supabase, Vercel 배포). 강사 한 명이 쓰는 개인용 앱이며, 로그인한 사용자 본인 데이터만 보이도록 모든 테이블에 RLS(`owner_id = auth.uid()`)가 걸려 있습니다.

## 화면

- **스케줄** (`/`) — 월~금 × 09~16시 주간 격자, ‹ 지난주 · 이번 주 · 다음 주 ›
  - 그 주를 스튜디오메이트에서 받았으면 그 일정(그룹은 참석 회원 이름까지), 아니면 앱의 주간 시간표 기준으로 표시
  - 카드를 누르면 수업 보기, 개인 카드의 회원 이름은 회원 화면. 수업이 없는 칸은 "수업 생성" · "지우기"
  - 수업 카드를 끌어 다른 날짜·시간 칸에 놓으면 일정 변경(분은 유지). 옮긴 수업의 원래 자리는 스케줄에서 빠짐
  - 수업을 삭제하거나 "지우기"를 누르면 그 칸이 스케줄에서 빠짐. 스튜디오메이트에서 다시 받아오면 그 기간은 스튜디오메이트 일정이 우선(다시 나타남)
  - 같은 날 같은 회원 개인수업, 같은 날짜·시간 그룹수업은 중복 생성하지 않고 기존 수업을 엶
- **수업 보기 / 수정** (`/sessions/[id]`)
  - 보기: 날짜·시간·기구·목적, 동작 세트별 카드, 금기 동작 주황 표시, 그룹은 참석 회원. 시간대로 들어온 그룹수업은 그 시간만(`?t=`)
  - **수업 메모**: 수업 후 바로 적고 저장(수정 화면을 열지 않음). 개인·그룹 공통
  - 상단 "수정" · "삭제"(확인 창). 오른쪽 아래 "지난 수업" 서랍에서 지난 시퀀스 참고
  - 수정(`?edit=1`): 동작 세트(번호는 위에서부터 1·2·3) 단위 편집, 제목 줄을 끌어 순서 변경(바로 저장), 세트 삭제, 금기 동작 경고. 세트의 "동작 수정"을 누르면 등록된 동작이 모두 나오고, 체크한 동작은 위(끌어서 순서 변경)·나머지는 아래(가나다순)에 표시. 신규 동작은 하나씩 따로 저장, "수정 완료"를 누르면 저장하고 체크한 동작만 보임, 그룹은 시간(09:10~15:10)·참석 회원. 아래 저장·취소
- **회원** — 현재 회원 / 지난 회원 / 전체, 회원 카드(특징·운동방향·금기, 자주 다룬 운동부위). 수업 기록은 회차를 누르면 아래로 펼쳐져 시퀀스·메모 표시
- **그룹수업** — 날짜별 시간대 줄. 시간을 누르면 출석·시퀀스가 펼쳐지고 "복사하여 신규 수업 생성". "+ 신규 그룹수업 생성"
- **동작 세트** — 동작 묶음 라이브러리(추가·수정·복제·삭제, 목록에서 펼쳐서 편집, 동작은 손잡이를 끌어 순서 변경). 수업 수정에서 이름 자동완성으로 불러오고, 고치면 "새 동작 세트로 저장"
- **동작 라이브러리** — 기록에서 모은 동작별 사용 횟수
- **통계** — 최근 3/6/12개월: 이번 달 수업 수, 월별 개인/그룹, 회원별·운동부위별·요일별, 자주 쓴 동작
- **엑셀 가져오기** — 처음 정리한 엑셀 2개를 브라우저에서 읽어 DB에 저장 (파일은 서버·GitHub에 올라가지 않음)
- **엑셀 내보내기** — 전체 데이터를 시트별로 나눈 엑셀 파일 하나로 받기 (브라우저에서 생성)
- **설정** — 스튜디오메이트 주소·강사 이름, "Sun Pilates로 보내기" 즐겨찾기 버튼
- **AI 도우미** — 모든 화면 오른쪽 Drawer 챗. 현재 화면의 저장된 데이터를 함께 보내 답변, 모델 선택(무료 / ChatGPT / Claude)

## 스튜디오메이트 일정 받기 (즐겨찾기 버튼)

스튜디오메이트는 공식 연동 API가 없고 서버에서의 로그인 요청은 차단되므로, 강사가 로그인한 브라우저 화면에서 일정을 넘겨받는 방식을 씁니다.

1. 설정 화면의 **☀ Sun Pilates로 보내기**를 PC 크롬 즐겨찾기 막대로 끌어다 놓기 (한 번)
2. 스튜디오메이트 [일정] 주간 화면에서 수업이 다 보이면 그 즐겨찾기를 누름
3. Sun Pilates `/studiomate` 창이 열리며 화면에 보이는 기간의 설정된 강사 수업이 저장됨

- 북마클릿(`lib/bookmarklet.ts`)은 화면에 이미 그려진 수업 상세(`.event-item-popover`)만 읽습니다. 쿠키·토큰·저장소를 읽지 않고 스튜디오메이트에 요청도 보내지 않습니다.
- 데이터는 창끼리 `postMessage`로 전달(주소에 회원 이름이 남지 않음). 받는 쪽은 `*.studiomate.kr` 출처만 받고 서버에서 강사 이름으로 다시 거릅니다(`lib/studiomate.ts`).
- 받은 기간의 기존 스튜디오메이트 일정을 교체하고, 그룹 참석 회원을 앱 그룹수업 출석에 반영(결석·대기 표시)합니다.
- 스튜디오메이트 화면 구성이 바뀌면 동작하지 않을 수 있습니다 → `lib/bookmarklet.ts` 수정 후 즐겨찾기를 다시 추가하세요.

## 서버 위치

앱 서버(Vercel Functions)는 `vercel.json`의 `regions`로 도쿄(`hnd1`)에 둡니다. Supabase DB(도쿄, ap-northeast-1)와 가까워야 화면이 빨리 뜹니다. DB 지역을 옮기면 같이 바꾸세요.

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

SQL Editor에서 순서대로 실행합니다.

| 파일 | 내용 |
|---|---|
| `supabase/schema.sql` | 기본 테이블(members, sessions, session_lines, attendance, reference_sequences, weekly_schedule, notes)·RLS·뷰 |
| `migrations/002_blocks.sql` | 동작 세트 라이브러리(blocks, block_lines) + 자주 쓴 동작 세트 자동 생성 |
| `migrations/003_session_time.sql` | `sessions.class_time` — 수업 시간(그룹에서 비어 있으면 그날 공통 수업) |
| `migrations/004_studiomate.sql` | `app_settings`(스튜디오 주소·강사), `external_lectures`(받아온 스튜디오메이트 일정) |
| `migrations/005_moved_from.sql` | `sessions.moved_from` — 드래그로 옮긴 수업의 원래 자리 |
| `migrations/006_schedule_hidden.sql` | `schedule_hidden` — 수업 삭제·"지우기"로 스케줄에서 뺀 자리 |
| `migrations/010_moves.sql` | `moves` — 운동부위별 등록 동작 목록(동작 세트 수정에서 체크해 고르는 동작) + 지금 동작 세트의 동작으로 채움 |

- `supabase/import_excel.py` — 엑셀 가져오기 CLI 버전 (웹의 "엑셀 가져오기"와 같은 결과)
- `supabase/backup.py` + `.github/workflows/backup.yml` — 주간 CSV 백업. 저장소 Secret `DATABASE_URL`을 넣으면 동작

## 폴더

```
app/(app)/        화면 (page.tsx = 스케줄, sessions, members, group, blocks, library, stats, import, export, settings, studiomate)
app/api/chat/     AI 도우미 API
components/       화면 컴포넌트 (SessionEditor, SessionView, LessonMemo, ScheduleDnD, MemberLessons, StudiomateReceiver …)
lib/actions.ts    서버 액션 (수업 생성·복사·삭제, 스케줄 칸 지우기)
lib/studiomate.ts 받은 스튜디오메이트 일정 검증·저장
lib/bookmarklet.ts "Sun Pilates로 보내기" 즐겨찾기 코드
lib/models.ts     AI 모델 목록
supabase/         스키마·마이그레이션·가져오기·백업 스크립트
```

## 개발

```
npm install
npm run dev
```

`main`에 push하면 Vercel이 자동 배포합니다. 엑셀 파일과 `.env*.local`은 커밋하지 않습니다 (`.gitignore`). 회원 개인정보·건강 정보는 저장소에 올리지 않습니다.
