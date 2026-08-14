import { loginIdToEmail, normalizeLoginId } from "./auth-identity.ts";

export const REMEMBERED_LOGIN_ID_STORAGE_KEY =
  "instructor-schedule-board-remembered-login-id-v1";

export type LoginIdStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export function loadRememberedLoginId(storage: LoginIdStorage) {
  try {
    const storedLoginId = storage.getItem(REMEMBERED_LOGIN_ID_STORAGE_KEY);
    if (!storedLoginId) return "";
    const normalizedLoginId = normalizeLoginId(storedLoginId);
    loginIdToEmail(normalizedLoginId);
    return normalizedLoginId;
  } catch {
    return "";
  }
}

export function persistRememberedLoginId(
  storage: LoginIdStorage,
  loginId: string,
  remember: boolean,
) {
  try {
    if (!remember) {
      storage.removeItem(REMEMBERED_LOGIN_ID_STORAGE_KEY);
      return;
    }
    const normalizedLoginId = normalizeLoginId(loginId);
    loginIdToEmail(normalizedLoginId);
    storage.setItem(REMEMBERED_LOGIN_ID_STORAGE_KEY, normalizedLoginId);
  } catch {
    // Browser storage preferences must never block authentication.
  }
}
