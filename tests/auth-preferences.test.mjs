import assert from "node:assert/strict";
import test from "node:test";

import {
  loadRememberedLoginId,
  persistRememberedLoginId,
  REMEMBERED_LOGIN_ID_STORAGE_KEY,
} from "../lib/auth-preferences.ts";

function memoryStorage(initialValue = null) {
  const values = new Map();
  if (initialValue !== null) {
    values.set(REMEMBERED_LOGIN_ID_STORAGE_KEY, initialValue);
  }
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("remembered login ids are normalized and restored without a password", () => {
  const storage = memoryStorage();
  persistRememberedLoginId(storage, "  AILeaders  ", true);

  assert.equal(
    storage.getItem(REMEMBERED_LOGIN_ID_STORAGE_KEY),
    "aileaders",
  );
  assert.equal(loadRememberedLoginId(storage), "aileaders");
  assert.equal(storage.getItem("password"), null);
});

test("unchecking remember login id removes the stored preference", () => {
  const storage = memoryStorage("aileaders");
  persistRememberedLoginId(storage, "aileaders", false);
  assert.equal(loadRememberedLoginId(storage), "");
});

test("invalid values and unavailable browser storage do not break login", () => {
  assert.equal(loadRememberedLoginId(memoryStorage("강사 계정")), "");

  const unavailableStorage = {
    getItem() {
      throw new Error("unavailable");
    },
    setItem() {
      throw new Error("unavailable");
    },
    removeItem() {
      throw new Error("unavailable");
    },
  };
  assert.equal(loadRememberedLoginId(unavailableStorage), "");
  assert.doesNotThrow(() =>
    persistRememberedLoginId(unavailableStorage, "aileaders", true),
  );
});
