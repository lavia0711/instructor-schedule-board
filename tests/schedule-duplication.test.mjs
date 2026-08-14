import assert from "node:assert/strict";
import test from "node:test";

import { duplicateScheduleDraft } from "../lib/schedule-duplication.ts";

test("duplicating a schedule creates a new editable manual draft", () => {
  const original = {
    id: "schedule-1",
    date: "2026-08-03",
    startTime: "10:00",
    endTime: "12:00",
    instructor: "김강사",
    region: "서울",
    venue: "교육장",
    topic: "AI 활용 교육",
    kind: "lecture",
    status: "confirmed",
    note: "준비물 확인",
    assistantRequired: true,
    arrivalMinutes: 30,
    source: "excel",
    modifiedAt: "2026-08-01T00:00:00.000Z",
  };

  const draft = duplicateScheduleDraft(
    original,
    "2026-08-03T01:00:00.000Z",
  );

  assert.deepEqual(draft, {
    ...original,
    id: "",
    source: "manual",
    modifiedAt: "2026-08-03T01:00:00.000Z",
  });
  assert.equal(original.id, "schedule-1");
  assert.equal(original.source, "excel");
});
