import assert from "node:assert/strict";
import test from "node:test";

import { importedScheduleState } from "../lib/excel-schedule-status.ts";

test("cancellation in the note has priority over every venue state", () => {
  assert.deepEqual(importedScheduleState("일정 취소", "장소 미정"), {
    cancelled: true,
    pending: false,
    status: "cancelled",
  });
  assert.equal(importedScheduleState("연기", "").status, "cancelled");
});

test("a cancellation entered before the venue is decided is cancelled", () => {
  assert.deepEqual(importedScheduleState("클로드", "취소"), {
    cancelled: true,
    pending: false,
    status: "cancelled",
  });
  assert.equal(
    importedScheduleState("제미나이", "장소 확정 전 취소").status,
    "cancelled",
  );
});

test("unknown or postponed venues remain pending when not cancelled", () => {
  assert.equal(importedScheduleState("클로드", "미정").status, "pending");
  assert.equal(importedScheduleState("클로드", "장소 연기").status, "pending");
  assert.equal(
    importedScheduleState("클로드", "컨벤션센터").status,
    "confirmed",
  );
});
