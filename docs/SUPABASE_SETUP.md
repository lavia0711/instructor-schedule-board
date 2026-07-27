# Supabase 설정 안내

이 저장소는 앱 코드와 DB 구조를 공유하고, 실제 연결 정보와 데이터는 Supabase 프로젝트마다 분리하도록 구성되어 있습니다.

## 1. 프로젝트 만들기

Supabase에서 새 프로젝트를 만든 뒤 Dashboard의 **Project Settings → API**에서 다음 값을 확인합니다.

- Project URL
- Publishable key (`sb_publishable_...`)
- Project reference

프로젝트 루트에 `.env.local`을 만들고 URL과 Publishable key를 입력합니다.

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
NEXT_PUBLIC_LOGIN_ACCOUNT_DOMAIN=auth.your-company.example
```

`.env.local`은 `.gitignore`에 포함되어 있습니다.

## 2. DB 구조 적용

```bash
npm install
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --dry-run
npx supabase db push
```

다음 항목이 `supabase/migrations`에서 생성됩니다.

- `instructors`: 강사명, 색상, 표시 순서
- `schedules`: 전체 일정과 본강의 연결
- `workspace_settings`: 일정 종류 색상과 엑셀 본강의 판별 항목
- `profiles`: Auth 사용자 역할과 담당 강사 연결
- RLS 정책과 명시적 Data API 권한
- Realtime 대상 테이블 설정

## 3. Auth 설정

Supabase Dashboard의 **Authentication → Sign In / Providers**에서 Email 로그인을 활성화하고, 공개 회원가입은 비활성화하는 것을 권장합니다. 회사 사용자는 관리자가 Dashboard에서 직접 생성합니다.

Site URL과 Redirect URL에는 실제 배포 주소와 로컬 개발 주소를 등록합니다.

```text
http://localhost:3000
https://your-company-app.example.com
```

## 4. 로그인 아이디 규칙

앱 사용자는 이메일 주소 대신 회사가 발급한 아이디를 입력합니다. 앱은 로그인할 때 아이디를 소문자로 정규화하고 `NEXT_PUBLIC_LOGIN_ACCOUNT_DOMAIN`에 설정한 내부 Auth 도메인으로 변환합니다.

```text
aileaders -> aileaders@auth.your-company.example
instructor_01 -> instructor_01@auth.your-company.example
```

아이디는 영문 소문자 또는 숫자로 시작하는 3~32자의 영문, 숫자, 점, 밑줄, 하이픈만 사용합니다. 내부 주소는 Supabase Auth 식별자일 뿐 실제 이메일 발송에 사용하지 않으며 로그인 화면에도 노출하지 않습니다.

## 5. 최초 전체 관리자 지정

Dashboard의 **Authentication → Users**에서 내부 Auth 주소로 첫 사용자를 만들고 이메일 확인을 완료 상태로 지정합니다. 그다음 SQL Editor에서 해당 사용자를 전체 관리자로 지정합니다.

```sql
update public.profiles
set role = 'admin', instructor_name = null
where email = 'aileaders@auth.your-company.example';
```

앱에 로그인한 전체 관리자는 엑셀 가져오기, 전체 일정 수정, 강사 색상·순서와 공용 설정 변경을 할 수 있습니다.

## 6. 강사 계정 연결

먼저 관리자가 엑셀 일정을 가져오거나 수동 등록해서 강사명을 `instructors`에 등록합니다. 그다음 Dashboard에서 강사 아이디를 내부 Auth 주소로 변환해 사용자를 만듭니다. 새 계정은 기본적으로 일정이 보이지 않는 보조강사 미연결 상태로 생성됩니다.

전체 관리자가 앱의 **계정 권한**에서 로그인 계정에 강사명을 연결하고 `주강사` 또는 `보조강사`를 지정합니다.

- 주강사: 전체 일정을 조회하고 자신의 본강의와 연결된 보조강의를 관리합니다.
- 보조강사: 자신에게 배정된 보조강의만 조회·수정·삭제할 수 있으며 일정을 직접 등록할 수 없습니다.
- 전체 관리자: 전체 일정, 강사, 계정 권한과 공용 설정을 관리합니다.

## 7. 기존 로컬 데이터

Supabase 연결 이후 서버 데이터가 원본이 됩니다. 기존 브라우저 `localStorage` 데이터는 자동 업로드하지 않습니다. 중복 반영을 막기 위한 동작이며, 기존 일정을 서버로 옮길 때는 표준 엑셀 파일을 관리자로 다시 가져오면 됩니다.

## 8. 회사의 독립 저장소에서 사용하기

공개 포트폴리오 저장소를 회사에서 비공개로 운영할 때는 Fork 대신 회사 조직의 독립된 비공개 저장소로 복제합니다. 상세한 GitHub 인수, CI와 Cloudflare 배포 절차는 [회사 운영 환경 인수 및 배포](COMPANY_DEPLOYMENT.md)를 따릅니다.

1. 회사 GitHub 계정이나 조직에 빈 비공개 저장소를 만듭니다.
2. 개인 저장소의 `main` 이력을 회사 저장소로 푸시합니다.
3. 회사 계정으로 별도의 Supabase 프로젝트를 만듭니다.
4. 회사 프로젝트에 `supabase db push`를 실행합니다.
5. 회사 환경의 `.env.local`과 배포 환경변수에 회사 URL, Publishable key, 로그인 계정 도메인을 넣습니다.
6. 회사 관리자와 강사 계정을 생성하고 역할을 연결합니다.

회사의 독립 프로젝트는 코드와 DB 구조만 공유합니다. 사용자, 일정, Auth 세션, 키와 비밀번호는 원본 프로젝트와 공유되지 않습니다.

## 보안 원칙

- 브라우저에는 Publishable key만 사용합니다.
- Secret Key, 기존 `service_role` 키, DB 비밀번호를 Git이나 `NEXT_PUBLIC_` 변수에 넣지 않습니다.
- `public` 스키마의 모든 업무 테이블에는 RLS가 활성화되어 있습니다.
- 역할은 사용자가 변경할 수 있는 `user_metadata`가 아니라 `profiles` 테이블에서 관리합니다.
- 익명 사용자는 업무 테이블에 접근할 수 없습니다.
