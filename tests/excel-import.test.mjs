import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyExcelKind,
  DEFAULT_LECTURE_KEYWORDS,
  normalizeLectureKeywords,
} from "../lib/excel-import.ts";

test("paid lectures are recognized with or without spacing", () => {
  assert.equal(
    classifyExcelKind("유료강의", DEFAULT_LECTURE_KEYWORDS),
    "lecture",
  );
  assert.equal(
    classifyExcelKind("기업 대상 유료 강의 진행", DEFAULT_LECTURE_KEYWORDS),
    "lecture",
  );
  assert.equal(classifyExcelKind("유료 과정", ["제미나이", "클로드"]), "lecture");
  assert.equal(
    classifyExcelKind(["서울", "유료 과정"], DEFAULT_LECTURE_KEYWORDS),
    "lecture",
  );
});

test("non-lecture rows remain other", () => {
  assert.equal(
    classifyExcelKind("내부 미팅", DEFAULT_LECTURE_KEYWORDS),
    "other",
  );
});

test("lecture keywords are deduplicated after whitespace normalization", () => {
  assert.deepEqual(
    normalizeLectureKeywords(["유료 강의", " 유료강의 ", "클로드"]),
    ["유료강의", "클로드"],
  );
});
