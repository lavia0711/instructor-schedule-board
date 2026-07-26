import assert from "node:assert/strict";
import test from "node:test";

import {
  buildLectureTopicOptions,
  isScheduleWithinDateRange,
  lectureTopicKey,
} from "../lib/schedule-filters.ts";

function schedule(overrides = {}) {
  return {
    id: "schedule-1",
    date: "2026-07-20",
    instructor: "김강사",
    kind: "lecture",
    status: "confirmed",
    assistantRequired: true,
    arrivalMinutes: 30,
    source: "manual",
    modifiedAt: "2026-07-20T00:00:00.000Z",
    ...overrides,
  };
}

test("date range includes both boundary dates", () => {
  assert.equal(
    isScheduleWithinDateRange(schedule(), "2026-07-20", "2026-07-20"),
    true,
  );
  assert.equal(
    isScheduleWithinDateRange(schedule(), "2026-07-21", ""),
    false,
  );
  assert.equal(
    isScheduleWithinDateRange(schedule(), "", "2026-07-19"),
    false,
  );
});

test("lecture topics become stable individual filter options", () => {
  const options = buildLectureTopicOptions([
    schedule({ topic: "AI 리더십" }),
    schedule({ id: "schedule-2", topic: "  AI   리더십 " }),
    schedule({ id: "schedule-3", topic: "유료 강의" }),
    schedule({ id: "schedule-4", topic: undefined }),
    schedule({ id: "schedule-5", kind: "office", topic: "업무" }),
  ]);

  assert.deepEqual(
    new Set(options.map((option) => option.label)),
    new Set(["AI 리더십", "강의명 미입력", "유료 강의"]),
  );
  assert.equal(lectureTopicKey("  AI   리더십 "), lectureTopicKey("ai 리더십"));
});
