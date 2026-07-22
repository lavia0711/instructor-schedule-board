import assert from "node:assert/strict";
import test from "node:test";

import {
  isAssistantAssignmentCalendar,
  matchAssistantParentLecture,
  parseAssistantCalendarSheet,
  planAssistantAssignmentImport,
} from "../lib/assistant-import.ts";

function schedule(overrides = {}) {
  return {
    id: "lecture-1",
    date: "2026-08-13",
    startTime: "10:00",
    endTime: "12:00",
    instructor: "이이슬",
    region: "경기",
    venue: "평택",
    topic: "제미나이 1차시",
    kind: "lecture",
    status: "confirmed",
    assistantRequired: true,
    arrivalMinutes: 30,
    source: "manual",
    modifiedAt: "2026-07-22T00:00:00.000Z",
    ...overrides,
  };
}

test("calendar parser pairs each lecture with its following assistant notation", () => {
  const rows = [
    ["8월", "8월", "8월", "8월", "8월", "8월", "8월"],
    [new Date(2026, 7, 9), new Date(2026, 7, 10)],
    ["10:00(전) 제미1-이이슬 성남 확정", "10:00(전) 제미1-이이슬 안산 확정"],
    ["보조강사: 유혜정", "미정"],
    ["15:00(후) 클1-문건우 포천", "19:20(야) 클1-문건우 군포"],
    ["보조강사: 없음", "최은지"],
  ];

  assert.equal(isAssistantAssignmentCalendar(rows, 2026), true);
  const parsed = parseAssistantCalendarSheet(rows, "AI리더스스케쥴", 2026);

  assert.deepEqual(
    parsed.map((item) => ({
      date: item.date,
      time: item.startTime,
      lead: item.leadInstructor,
      location: item.location,
      state: item.state,
      names: item.assistantNames,
      legacy: item.legacyNameNotation,
    })),
    [
      {
        date: "2026-08-09",
        time: "10:00",
        lead: "이이슬",
        location: "성남",
        state: "assigned",
        names: ["유혜정"],
        legacy: false,
      },
      {
        date: "2026-08-09",
        time: "15:00",
        lead: "문건우",
        location: "포천",
        state: "none",
        names: [],
        legacy: false,
      },
      {
        date: "2026-08-10",
        time: "10:00",
        lead: "이이슬",
        location: "안산",
        state: "pending",
        names: [],
        legacy: false,
      },
      {
        date: "2026-08-10",
        time: "19:20",
        lead: "문건우",
        location: "군포",
        state: "assigned",
        names: ["최은지"],
        legacy: true,
      },
    ],
  );
});

test("missing assistant notation is distinct from pending and explicit none", () => {
  const parsed = parseAssistantCalendarSheet(
    [
      [new Date(2026, 7, 27)],
      ["10:00(전) 제미1-문건우 제주"],
      ["15:00(후) 제미1-이이슬 제주"],
      ["19:20(야) 클1-문건우 제주"],
    ],
    "calendar",
    2026,
  );

  assert.deepEqual(
    parsed.map((item) => item.state),
    ["omitted", "omitted", "omitted"],
  );
});

test("parent matcher uses date, time and lead before location disambiguation", () => {
  const directive = parseAssistantCalendarSheet(
    [
      [new Date(2026, 7, 13)],
      ["10:00(전) 제미1-이이슬 평택"],
      ["보조강사: 김진희"],
    ],
    "calendar",
    2026,
  )[0];
  const schedules = [
    schedule(),
    schedule({ id: "lecture-2", instructor: "문건우", venue: "동두천" }),
    schedule({ id: "lecture-3", venue: "평택", status: "cancelled" }),
  ];

  assert.equal(
    matchAssistantParentLecture(directive, schedules).schedule?.id,
    "lecture-1",
  );
});

test("explicit assistant names synchronize only linked assistant schedules", () => {
  const parent = schedule();
  const keep = schedule({
    id: "assistant-keep",
    instructor: "김진희",
    kind: "assistant",
    parentScheduleId: parent.id,
    assistantRequired: false,
  });
  const remove = schedule({
    id: "assistant-remove",
    instructor: "전민",
    kind: "assistant",
    parentScheduleId: parent.id,
    assistantRequired: false,
  });
  const unrelated = schedule({
    id: "assistant-unrelated",
    instructor: "문건우",
    kind: "assistant",
    parentScheduleId: "another-lecture",
    assistantRequired: false,
  });
  const directive = parseAssistantCalendarSheet(
    [
      [new Date(2026, 7, 13)],
      ["10:00(전) 제미1-이이슬 평택"],
      ["보조강사: 김진희, 문건우"],
    ],
    "calendar",
    2026,
  );

  const operations = planAssistantAssignmentImport(
    directive,
    [parent, keep, remove, unrelated],
    ["김진희", "전민", "문건우"],
  );

  assert.deepEqual(
    operations.map((item) => [item.action, item.assistantName, item.scheduleId]),
    [
      ["keep", "김진희", "assistant-keep"],
      ["add", "문건우", undefined],
      ["remove", "전민", "assistant-remove"],
    ],
  );
  assert.equal(
    operations.some((item) => item.scheduleId === unrelated.id),
    false,
  );
});

test("none deletes linked assistants while pending and omission do not mutate", () => {
  const parent = schedule();
  const linked = schedule({
    id: "assistant-1",
    instructor: "김진희",
    kind: "assistant",
    parentScheduleId: parent.id,
    assistantRequired: false,
  });
  const rows = [
    [new Date(2026, 7, 13), new Date(2026, 7, 14), new Date(2026, 7, 15)],
    [
      "10:00(전) 제미1-이이슬 평택",
      "10:00(전) 제미1-이이슬 수원",
      "10:00(전) 제미1-이이슬 용인",
    ],
    ["보조강사: 없음", "미정", ""],
  ];
  const schedules = [
    parent,
    linked,
    schedule({ id: "lecture-2", date: "2026-08-14", venue: "수원" }),
    schedule({ id: "lecture-3", date: "2026-08-15", venue: "용인" }),
  ];

  const operations = planAssistantAssignmentImport(
    parseAssistantCalendarSheet(rows, "calendar", 2026),
    schedules,
    ["김진희"],
  );

  assert.deepEqual(
    operations.map((item) => item.action),
    ["remove", "no_change", "no_change"],
  );
  assert.equal(operations[1].directiveState, "pending");
  assert.equal(operations[2].directiveState, "omitted");
});

test("unknown assistants and ambiguous parents produce review without mutations", () => {
  const directive = parseAssistantCalendarSheet(
    [
      [new Date(2026, 7, 13)],
      ["10:00(전) 제미1-이이슬 평택"],
      ["보조강사: 새강사"],
    ],
    "calendar",
    2026,
  );
  const unknown = planAssistantAssignmentImport(directive, [schedule()], ["김진희"]);
  assert.deepEqual(unknown.map((item) => item.action), ["review"]);

  const ambiguous = planAssistantAssignmentImport(
    directive,
    [schedule(), schedule({ id: "lecture-2" })],
    ["새강사"],
  );
  assert.deepEqual(ambiguous.map((item) => item.action), ["review"]);
});

test("reapplying the same explicit assignment is idempotent", () => {
  const parent = schedule();
  const directive = parseAssistantCalendarSheet(
    [
      [new Date(2026, 7, 13)],
      ["10:00(전) 제미1-이이슬 평택"],
      ["보조강사: 김진희"],
    ],
    "calendar",
    2026,
  );
  const first = planAssistantAssignmentImport(directive, [parent], ["김진희"]);
  assert.deepEqual(first.map((item) => item.action), ["add"]);

  const linked = schedule({
    id: "assistant-added",
    instructor: "김진희",
    kind: "assistant",
    parentScheduleId: parent.id,
    assistantRequired: false,
  });
  const second = planAssistantAssignmentImport(
    directive,
    [parent, linked],
    ["김진희"],
  );
  assert.deepEqual(second.map((item) => item.action), ["keep"]);
});
