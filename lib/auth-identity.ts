const LOGIN_ACCOUNT_DOMAIN =
  process.env.NEXT_PUBLIC_LOGIN_ACCOUNT_DOMAIN?.trim().toLowerCase() ||
  "auth.instructor-schedule-board.local";
const LOGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeLoginId(value: string) {
  return value.trim().toLowerCase();
}

export function loginIdToEmail(value: string) {
  const loginId = normalizeLoginId(value);

  if (!LOGIN_ID_PATTERN.test(loginId)) {
    throw new Error(
      "아이디는 영문 소문자 또는 숫자로 시작하는 3~32자의 영문, 숫자, 점, 밑줄, 하이픈만 사용할 수 있습니다.",
    );
  }

  return `${loginId}@${LOGIN_ACCOUNT_DOMAIN}`;
}
