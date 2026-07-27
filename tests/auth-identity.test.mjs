import assert from "node:assert/strict";
import test from "node:test";

import {
  loginIdToEmail,
  normalizeLoginId,
} from "../lib/auth-identity.ts";

test("login ids are normalized before authentication", () => {
  assert.equal(normalizeLoginId("  AILeaders  "), "aileaders");
  assert.equal(
    loginIdToEmail("  AILeaders  "),
    "aileaders@auth.instructor-schedule-board.local",
  );
});

test("future instructor ids use the same internal account domain", () => {
  assert.equal(
    loginIdToEmail("instructor_01"),
    "instructor_01@auth.instructor-schedule-board.local",
  );
});

test("invalid login ids are rejected before contacting Supabase", () => {
  for (const value of ["ab", "teacher name", "@teacher", "강사1"]) {
    assert.throws(() => loginIdToEmail(value), /아이디는/);
  }
});
