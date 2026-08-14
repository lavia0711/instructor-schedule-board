import assert from "node:assert/strict";
import test from "node:test";

import {
  schedulesForDate,
  scheduleTimeLabel,
} from "../lib/schedule-presentation.ts";

function schedule(overrides) {
  return {
    id: overrides.id,
    date: "2026-07-07",
    instructor: "김강사",
    kind: "lecture",
    status: "confirmed",
    assistantRequired: true,
    arrivalMinutes: 30,
    source: "manual",
    modifiedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

test("schedulesForDate orders days off last regardless of their time", () => {
  const schedules = [
    schedule({ id: "all-day", instructor: "김강사" }),
    schedule({ id: "late", startTime: "15:00", endTime: "16:00" }),
    schedule({ id: "early-off", kind: "off", startTime: "08:00" }),
    schedule({ id: "other-day", date: "2026-07-08", startTime: "09:00" }),
    schedule({ id: "early-b", instructor: "박강사", startTime: "09:00" }),
    schedule({ id: "early-a", instructor: "김강사", startTime: "09:00" }),
  ];

  assert.deepEqual(
    schedulesForDate(schedules, "2026-07-07", ["박강사", "김강사"]).map(
      (item) => item.id,
    ),
    ["early-b", "early-a", "late", "all-day", "early-off"],
  );
});

test("scheduleTimeLabel distinguishes ranges, untimed schedules, and days off", () => {
  assert.equal(
    scheduleTimeLabel(
      schedule({ id: "range", startTime: "11:30", endTime: "13:00" }),
    ),
    "11:30~13:00",
  );
  assert.equal(scheduleTimeLabel(schedule({ id: "untimed" })), "시간 미정");
  assert.equal(
    scheduleTimeLabel(schedule({ id: "off", kind: "off" })),
    "종일",
  );
});
