<p align="center">
  <img src="./public/og.png" alt="강사 일정 보드 — 강의부터 보조강사 배정까지 한눈에 관리하세요" width="1200" />
</p>

# 강사 일정 보드

강의, 보조강의, 사무실 출근, 휴무 일정을 한 화면에서 연결하고 팀과 실시간으로 공유하는 사내 일정 운영 보드입니다.

[배포 앱 열기](https://instructor-schedule-board.lavia0711.workers.dev) · [Supabase 설정](./docs/SUPABASE_SETUP.md) · [회사 운영 환경 인수 및 배포](./docs/COMPANY_DEPLOYMENT.md)

## 이 프로젝트가 해결하는 것

강사 일정이 캘린더, 엑셀, 메신저에 흩어지면 같은 강의의 주강사와 보조강사 배정 상태를 함께 확인하기 어렵습니다. 강사 일정 보드는 일정 조회부터 배정, 변경, 취소, 원본 파일 관리까지 하나의 흐름으로 묶습니다.

| 영역 | 제공 기능 |
| --- | --- |
| 일정 통합 | 월간·주간·일간 보기, 강사·종류·상태 필터, 검색, 여러 날짜 일괄 등록 |
| 보조강사 배정 | 본강의 연결, 미배정·배정 완료·불필요 상태 관리, 본강의 취소 시 연결 일정 자동 취소 |
| Excel 가져오기 | 표준 일정표와 보조강사 배정표 자동 구분, 신규·수정·동일 항목 비교, 원본 파일 보관 |
| 팀 협업 | Supabase Auth 로그인, Realtime 동기화, 역할 기반 조회·수정 권한 |

## 주요 기능

- 데스크톱과 모바일에 대응하는 월간·주간·일간 캘린더
- 강사별 색상과 표시 순서, 일정 종류별 색상 설정
- 강사·일정 종류·상태·보조강사 배정 상태 필터
- 날짜를 여러 개 선택해 같은 일정을 한 번에 등록
- 보조강의를 같은 날짜의 본강의에 연결하고 배정 중복 방지
- 본강의 취소 시 연결된 보조강의를 함께 취소
- Excel 비고와 판별 키워드를 이용한 본강의·기타·취소 자동 분류
- 가져오기 전 변경 내용을 미리 비교하고 필요한 항목만 반영
- 전체 관리자·주강사·보조강사 역할에 따른 조회와 수정 범위 분리
- Supabase 미연결 시 브라우저 `localStorage`로 실행되는 로컬 프로토타입 모드

## 기술 스택

| 구분 | 기술 | 역할 |
| --- | --- | --- |
| UI | [React](https://github.com/facebook/react), [Next.js](https://github.com/vercel/next.js), TypeScript | 화면과 애플리케이션 구조 |
| 런타임·배포 | [Vinext](https://github.com/cloudflare/vinext), [Cloudflare Workers](https://github.com/cloudflare/workers-sdk) | Vite 기반 빌드와 Worker 배포 |
| 캘린더 | [FullCalendar React](https://github.com/fullcalendar/fullcalendar-react) | 월간·주간·일간 일정 표현과 상호작용 |
| 드래그 앤 드롭 | [dnd-kit](https://github.com/clauderic/dnd-kit) | 강사 표시 순서 변경 |
| 데이터·인증 | [Supabase](https://github.com/supabase/supabase), [supabase-js](https://github.com/supabase/supabase-js) | PostgreSQL, Auth, Realtime, RLS |
| Excel | [ExcelJS](https://github.com/exceljs/exceljs) | `.xlsx` 읽기, 비교, 원본 파일 처리 |

## 동작 구조

```mermaid
flowchart LR
  A["수동 등록·Excel 가져오기"] --> B["일정 검증·변경 비교"]
  B --> C["강사 일정 보드"]
  C --> D["Supabase Database"]
  D <--> E["Realtime 동기화"]
  F["Supabase Auth·RLS"] --> C
  C --> G["Cloudflare Workers"]
```

## 빠른 시작

Node.js 22.13 이상이 필요합니다.

```bash
git clone https://github.com/lavia0711/instructor-schedule-board.git
cd instructor-schedule-board
npm ci
npm run dev
```

브라우저에서 `http://localhost:3000`을 엽니다. 환경변수를 설정하지 않으면 로컬 프로토타입 모드로 실행됩니다.

Supabase와 연결하려면 예시 파일을 복사해 `.env.local`을 만듭니다.

```powershell
Copy-Item .env.example .env.local
```

```bash
cp .env.example .env.local
```

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
NEXT_PUBLIC_LOGIN_ACCOUNT_DOMAIN=auth.your-company.example
```

| 변수 | 설명 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저용 Publishable key |
| `NEXT_PUBLIC_LOGIN_ACCOUNT_DOMAIN` | 사내 로그인 아이디를 Auth 식별자로 변환할 도메인 |

> [!IMPORTANT]
> 브라우저에는 Publishable key만 사용합니다. Secret key, 기존 `service_role` 키, DB 비밀번호는 `NEXT_PUBLIC_*` 변수나 Git 저장소에 넣지 마세요.

## 권한 모델

| 역할 | 권한 |
| --- | --- |
| 전체 관리자 | 전체 일정, 강사, 계정 권한, 공용 설정과 Excel 가져오기 관리 |
| 주강사 | 전체 일정 조회, 자신의 일정과 자신의 본강의에 연결된 보조강의 관리 |
| 보조강사 | 자신에게 배정된 보조강의 조회·수정·삭제 |

Supabase 프로젝트 생성, 마이그레이션, Auth와 최초 관리자 설정은 [Supabase 설정 안내](./docs/SUPABASE_SETUP.md)를 따르세요.

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

## 검사

```bash
npm run lint
npm test
npm run handoff:check
```

Docker Desktop과 Supabase CLI가 준비되어 있으면 마이그레이션과 실제 RLS 정책도 검증할 수 있습니다.

```bash
npm run supabase:start
npm run supabase:reset
npm run supabase:lint
npm run supabase:verify
```

## Cloudflare Workers 배포

이 저장소는 Vinext와 Wrangler로 Cloudflare Workers에 직접 배포합니다.

```bash
npx wrangler login
npx wrangler whoami
npm run deploy
```

실제 배포 없이 번들만 확인하려면 다음 명령을 사용합니다.

```bash
npm run deploy:dry-run
```

회사 GitHub·Supabase·Cloudflare 계정으로 독립 운영하려면 [회사 운영 환경 인수 및 배포](./docs/COMPANY_DEPLOYMENT.md)를 확인하세요.

## 데이터 저장 범위

Supabase에는 일정, 본강의별 보조강사 필요 여부, 강사 색상·정렬, 일정 종류 색상, Excel 판별 항목, 사용자 권한이 저장됩니다. 검색어, 현재 필터, 보고 있는 캘린더 화면 같은 개인 UI 상태는 서버에 저장하지 않습니다.

## 라이선스

[MIT](./LICENSE)
