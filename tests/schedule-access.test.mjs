import assert from "node:assert/strict";
import test from "node:test";

import {
  canCreateSchedule,
  canEditScheduleCore,
  canManageSchedule,
  canRegisterSchedules,
  visibleSchedules,
} from "../lib/schedule-access.ts";

function schedule(overrides = {}) {
  return {
    id: "lecture-lead",
    date: "2026-07-07",
    instructor: "주강사 김",
    kind: "lecture",
    status: "confirmed",
    assistantRequired: true,
    arrivalMinutes: 30,
    source: "manual",
    modifiedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

const lead = { role: "lead", instructorName: "주강사 김" };
const assistant = { role: "assistant", instructorName: "보조강사 박" };
const ownLecture = schedule();
const otherLecture = schedule({
  id: "lecture-other",
  instructor: "다른 주강사",
});
const ownAssistant = schedule({
  id: "assistant-own",
  instructor: "보조강사 박",
  kind: "assistant",
  parentScheduleId: ownLecture.id,
  assistantRequired: false,
});
const otherAssistant = schedule({
  id: "assistant-other",
  instructor: "다른 보조강사",
  kind: "assistant",
  parentScheduleId: otherLecture.id,
  assistantRequired: false,
});
const schedules = [ownLecture, otherLecture, ownAssistant, otherAssistant];

test("lead instructors can view all schedules but manage only related rows", () => {
  assert.deepEqual(visibleSchedules(lead, schedules), schedules);
  assert.equal(canManageSchedule(lead, ownLecture, schedules), true);
  assert.equal(canManageSchedule(lead, ownAssistant, schedules), true);
  assert.equal(canManageSchedule(lead, otherLecture, schedules), false);
  assert.equal(canManageSchedule(lead, otherAssistant, schedules), false);
});

test("assistant instructors see only their assigned assistant schedules", () => {
  assert.deepEqual(visibleSchedules(assistant, schedules), [ownAssistant]);
  assert.equal(canManageSchedule(assistant, ownAssistant, schedules), true);
  assert.equal(canManageSchedule(assistant, ownLecture, schedules), false);
  assert.equal(canEditScheduleCore(assistant), false);
});

test("assistant instructors cannot register schedules", () => {
  assert.equal(canRegisterSchedules(assistant), false);
  assert.equal(canCreateSchedule(assistant, ownAssistant, schedules), false);
});

test("lead instructors can assign assistants only to their own lecture", () => {
  assert.equal(canRegisterSchedules(lead), true);
  assert.equal(canCreateSchedule(lead, ownLecture, schedules), true);
  assert.equal(canCreateSchedule(lead, ownAssistant, schedules), true);
  assert.equal(canCreateSchedule(lead, otherLecture, schedules), false);
  assert.equal(canCreateSchedule(lead, otherAssistant, schedules), false);
});
