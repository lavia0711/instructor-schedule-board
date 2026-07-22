import type { Schedule } from "./schedule-types.ts";

export type AssistantDirectiveState =
  | "assigned"
  | "none"
  | "pending"
  | "omitted";

export type ParsedAssistantDirective = {
  key: string;
  sheetName: string;
  rowNumber: number;
  columnNumber: number;
  date: string;
  lectureText: string;
  startTime?: string;
  course?: string;
  leadInstructor?: string;
  location?: string;
  state: AssistantDirectiveState;
  assistantNames: string[];
  legacyNameNotation: boolean;
};

export type AssistantImportAction =
  | "add"
  | "keep"
  | "remove"
  | "no_change"
  | "review";

export type AssistantImportOperation = {
  key: string;
  directiveKey: string;
  sheetName: string;
  rowNumber: number;
  columnNumber: number;
  date: string;
  lectureText: string;
  directiveState: AssistantDirectiveState;
  action: AssistantImportAction;
  message: string;
  parentScheduleId?: string;
  assistantName?: string;
  scheduleId?: string;
};

type ParsedLecture = Pick<
  ParsedAssistantDirective,
  | "rowNumber"
  | "date"
  | "lectureText"
  | "startTime"
  | "course"
  | "leadInstructor"
  | "location"
>;

type ParsedDirectiveCell = {
  state: Exclude<AssistantDirectiveState, "omitted">;
  assistantNames: string[];
  legacyNameNotation: boolean;
};

function readCellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return record.text.trim();
    if (typeof record.result === "string" || typeof record.result === "number") {
      return String(record.result).trim();
    }
    if (Array.isArray(record.richText)) {
      return record.richText
        .map((part) =>
          typeof part === "object" && part && "text" in part
            ? String((part as { text: unknown }).text)
            : "",
        )
        .join("")
        .trim();
    }
  }
  return String(value).trim();
}

function formatIsoDate(year: number, month: number, day: number) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return "";
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseAssistantCalendarDate(value: unknown, baseYear: number) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatIsoDate(
      value.getFullYear(),
      value.getMonth() + 1,
      value.getDate(),
    );
  }
  if (typeof value === "number" && value > 20_000) {
    const epoch = Date.UTC(1899, 11, 30);
    const date = new Date(epoch + value * 86_400_000);
    return formatIsoDate(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
    );
  }

  const text = readCellText(value);
  const match = text.match(
    /(?:(\d{4})\s*[년./-]\s*)?(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})(?:\s*일)?/,
  );
  if (!match) return "";
  return formatIsoDate(
    Number(match[1] || baseYear),
    Number(match[2]),
    Number(match[3]),
  );
}

function parseLectureCell(value: unknown, date: string): ParsedLecture | null {
  const lectureText = readCellText(value).replace(/\s+/g, " ").trim();
  if (!lectureText) return null;

  const timeMatch = lectureText.match(/^(\d{1,2}):(\d{2})\s*\([^)]+\)\s*/);
  if (!timeMatch) {
    if (!lectureText.startsWith("**") && !lectureText.includes("강의")) {
      return null;
    }
    return { rowNumber: 0, date, lectureText };
  }

  const startTime = `${String(Number(timeMatch[1])).padStart(2, "0")}:${timeMatch[2]}`;
  const detail = lectureText.slice(timeMatch[0].length).trim();
  const separatorIndex = detail.search(/[-–—]/);
  const course =
    separatorIndex >= 0 ? detail.slice(0, separatorIndex).trim() : undefined;
  const instructorAndPlace = (
    separatorIndex >= 0 ? detail.slice(separatorIndex + 1) : detail
  )
    .replace(/\s*확정\s*$/u, "")
    .trim();
  const [leadInstructor, ...placeParts] = instructorAndPlace.split(/\s+/);

  return {
    rowNumber: 0,
    date,
    lectureText,
    startTime,
    course: course || undefined,
    leadInstructor: leadInstructor || undefined,
    location: placeParts.join(" ") || undefined,
  };
}

function splitAssistantNames(value: string) {
  return Array.from(
    new Set(
      value
        .split(/[,，、&]+/)
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  );
}

function looksLikeLegacyAssistantName(value: string) {
  return (
    value.length >= 2 &&
    value.length <= 30 &&
    !/[\d:()/\\*-]/.test(value) &&
    /^[\p{L}\s]+$/u.test(value)
  );
}

function parseDirectiveCell(value: unknown): ParsedDirectiveCell | null {
  const text = readCellText(value).replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text === "미정") {
    return {
      state: "pending",
      assistantNames: [],
      legacyNameNotation: false,
    };
  }

  const labelled = text.match(/^보조\s*강사\s*:\s*(.*)$/u);
  if (labelled) {
    const assignment = labelled[1].trim();
    if (assignment === "없음") {
      return {
        state: "none",
        assistantNames: [],
        legacyNameNotation: false,
      };
    }
    if (assignment === "미정" || !assignment) {
      return {
        state: "pending",
        assistantNames: [],
        legacyNameNotation: false,
      };
    }
    return {
      state: "assigned",
      assistantNames: splitAssistantNames(assignment),
      legacyNameNotation: false,
    };
  }

  if (!looksLikeLegacyAssistantName(text)) return null;
  return {
    state: "assigned",
    assistantNames: [text],
    legacyNameNotation: true,
  };
}

export function isAssistantAssignmentCalendar(
  rows: unknown[][],
  baseYear: number,
) {
  let assistantLabels = 0;
  let dateCells = 0;
  rows.forEach((row) => {
    row.slice(0, 7).forEach((value) => {
      const text = readCellText(value);
      if (/^보조\s*강사\s*:/u.test(text)) assistantLabels += 1;
      if (parseAssistantCalendarDate(value, baseYear)) dateCells += 1;
    });
  });
  return assistantLabels >= 2 && dateCells >= 2;
}

export function parseAssistantCalendarSheet(
  rows: unknown[][],
  sheetName: string,
  baseYear: number,
): ParsedAssistantDirective[] {
  const parsed: ParsedAssistantDirective[] = [];

  for (let columnIndex = 0; columnIndex < 7; columnIndex += 1) {
    let currentDate = "";
    let pendingLecture: ParsedLecture | null = null;

    const append = (
      lecture: ParsedLecture,
      rowNumber: number,
      directive: ParsedDirectiveCell | null,
    ) => {
      const state = directive?.state || "omitted";
      parsed.push({
        ...lecture,
        key: `${sheetName}-${lecture.rowNumber}-${columnIndex + 1}`,
        sheetName,
        rowNumber,
        columnNumber: columnIndex + 1,
        state,
        assistantNames: directive?.assistantNames || [],
        legacyNameNotation: directive?.legacyNameNotation || false,
      });
    };

    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const value = row[columnIndex];
      const date = parseAssistantCalendarDate(value, baseYear);
      if (date) {
        if (pendingLecture) append(pendingLecture, pendingLecture.rowNumber, null);
        pendingLecture = null;
        currentDate = date;
        continue;
      }
      if (!currentDate) continue;

      const lecture = parseLectureCell(value, currentDate);
      if (lecture) {
        if (pendingLecture) append(pendingLecture, pendingLecture.rowNumber, null);
        pendingLecture = { ...lecture, rowNumber: rowIndex + 1 };
        continue;
      }
      if (!pendingLecture) continue;

      const directive = parseDirectiveCell(value);
      if (!directive) continue;
      append(pendingLecture, rowIndex + 1, directive);
      pendingLecture = null;
    }

    if (pendingLecture) append(pendingLecture, pendingLecture.rowNumber, null);
  }

  return parsed.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      (left.startTime || "99:99").localeCompare(right.startTime || "99:99") ||
      left.columnNumber - right.columnNumber ||
      left.rowNumber - right.rowNumber,
  );
}

function normalizeComparable(value: string | undefined) {
  return (value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("ko-KR")
    .replace(/확정/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function locationMatches(directive: ParsedAssistantDirective, schedule: Schedule) {
  const source = normalizeComparable(directive.location);
  if (!source) return false;
  const candidates = [
    normalizeComparable(schedule.region),
    normalizeComparable(schedule.venue),
    normalizeComparable(`${schedule.region || ""}${schedule.venue || ""}`),
  ].filter(Boolean);
  return candidates.some(
    (candidate) => candidate === source || candidate.includes(source) || source.includes(candidate),
  );
}

function courseMatches(directive: ParsedAssistantDirective, schedule: Schedule) {
  const normalizeCourse = (value: string | undefined) =>
    normalizeComparable(value)
      .replace(/제미나이/g, "제미")
      .replace(/클로드/g, "클")
      .replace(/차시/g, "");
  const source = normalizeCourse(directive.course);
  const topic = normalizeCourse(schedule.topic);
  return Boolean(source && topic && (topic.includes(source) || source.includes(topic)));
}

export function matchAssistantParentLecture(
  directive: ParsedAssistantDirective,
  schedules: Schedule[],
): { schedule?: Schedule; message?: string } {
  let candidates = schedules.filter(
    (schedule) =>
      schedule.kind === "lecture" &&
      schedule.status !== "cancelled" &&
      schedule.date === directive.date,
  );
  if (candidates.length === 0) {
    return { message: "해당 날짜의 진행 중인 본강의를 찾지 못했습니다." };
  }
  if (!directive.startTime) {
    return { message: "시작 시간이 없어 본강의를 안전하게 연결할 수 없습니다." };
  }

  candidates = candidates.filter(
    (schedule) => schedule.startTime === directive.startTime,
  );
  if (candidates.length === 0) {
    return { message: "같은 날짜와 시작 시간의 본강의를 찾지 못했습니다." };
  }
  if (!directive.leadInstructor) {
    return { message: "본강사명이 없어 본강의를 안전하게 연결할 수 없습니다." };
  }

  const leadKey = normalizeComparable(directive.leadInstructor);
  candidates = candidates.filter(
    (schedule) => normalizeComparable(schedule.instructor) === leadKey,
  );
  if (candidates.length === 0) {
    return { message: "같은 날짜·시간·본강사의 본강의를 찾지 못했습니다." };
  }
  if (candidates.length === 1) return { schedule: candidates[0] };

  const locationCandidates = candidates.filter((schedule) =>
    locationMatches(directive, schedule),
  );
  if (locationCandidates.length === 1) return { schedule: locationCandidates[0] };
  if (locationCandidates.length > 0) candidates = locationCandidates;

  const courseCandidates = candidates.filter((schedule) =>
    courseMatches(directive, schedule),
  );
  if (courseCandidates.length === 1) return { schedule: courseCandidates[0] };

  return {
    message: "조건이 같은 본강의가 여러 개라 자동으로 연결하지 않았습니다.",
  };
}

function operation(
  directive: ParsedAssistantDirective,
  action: AssistantImportAction,
  message: string,
  details: Pick<
    AssistantImportOperation,
    "parentScheduleId" | "assistantName" | "scheduleId"
  > = {},
): AssistantImportOperation {
  return {
    key: `${directive.key}-${action}-${details.scheduleId || details.assistantName || "directive"}`,
    directiveKey: directive.key,
    sheetName: directive.sheetName,
    rowNumber: directive.rowNumber,
    columnNumber: directive.columnNumber,
    date: directive.date,
    lectureText: directive.lectureText,
    directiveState: directive.state,
    action,
    message,
    ...details,
  };
}

export function planAssistantAssignmentImport(
  directives: ParsedAssistantDirective[],
  schedules: Schedule[],
  knownInstructorNames: string[],
): AssistantImportOperation[] {
  const knownNames = new Map(
    knownInstructorNames.map((name) => [normalizeComparable(name), name.trim()]),
  );
  const planned: AssistantImportOperation[] = [];

  directives.forEach((directive) => {
    if (directive.state === "pending") {
      planned.push(
        operation(
          directive,
          "no_change",
          "미정 표기이므로 기존 보조강사 배정을 유지합니다.",
        ),
      );
      return;
    }
    if (directive.state === "omitted") {
      planned.push(
        operation(
          directive,
          "no_change",
          "보조강사 표기가 없어 기존 배정을 유지합니다.",
        ),
      );
      return;
    }

    const parentMatch = matchAssistantParentLecture(directive, schedules);
    if (!parentMatch.schedule) {
      planned.push(
        operation(
          directive,
          "review",
          `본강의 확인 필요: ${parentMatch.message || "자동 연결에 실패했습니다."}`,
        ),
      );
      return;
    }

    const parent = parentMatch.schedule;
    const linkedAssistants = schedules.filter(
      (schedule) =>
        schedule.kind === "assistant" && schedule.parentScheduleId === parent.id,
    );

    if (directive.state === "none") {
      if (linkedAssistants.length === 0) {
        planned.push(
          operation(
            directive,
            "no_change",
            "없음 표기이며 삭제할 기존 보조강사 배정이 없습니다.",
            { parentScheduleId: parent.id },
          ),
        );
        return;
      }
      linkedAssistants.forEach((schedule) => {
        planned.push(
          operation(directive, "remove", `${schedule.instructor} 배정을 삭제합니다.`, {
            parentScheduleId: parent.id,
            assistantName: schedule.instructor,
            scheduleId: schedule.id,
          }),
        );
      });
      return;
    }

    const unknownNames = directive.assistantNames.filter(
      (name) => !knownNames.has(normalizeComparable(name)),
    );
    if (unknownNames.length > 0) {
      planned.push(
        operation(
          directive,
          "review",
          `등록되지 않은 강사: ${unknownNames.join(", ")}. 강사를 자동 생성하지 않았습니다.`,
          { parentScheduleId: parent.id },
        ),
      );
      return;
    }

    const desiredNames = Array.from(
      new Set(
        directive.assistantNames.map(
          (name) => knownNames.get(normalizeComparable(name)) as string,
        ),
      ),
    );
    const desiredKeys = new Set(desiredNames.map(normalizeComparable));

    desiredNames.forEach((name) => {
      const nameKey = normalizeComparable(name);
      const existing = linkedAssistants.filter(
        (schedule) => normalizeComparable(schedule.instructor) === nameKey,
      );
      const active = existing.filter((schedule) => schedule.status !== "cancelled");

      if (active.length > 0) {
        planned.push(
          operation(
            directive,
            "keep",
            `${name} 배정을 유지합니다.${directive.legacyNameNotation ? " 단독 이름 표기를 인식했습니다." : ""}`,
            {
              parentScheduleId: parent.id,
              assistantName: name,
              scheduleId: active[0].id,
            },
          ),
        );
        existing
          .filter((schedule) => schedule.id !== active[0].id)
          .forEach((schedule) => {
            planned.push(
              operation(directive, "remove", `${name} 중복 배정을 삭제합니다.`, {
                parentScheduleId: parent.id,
                assistantName: name,
                scheduleId: schedule.id,
              }),
            );
          });
        return;
      }

      planned.push(
        operation(
          directive,
          "add",
          `${name} 보조강사 배정을 추가합니다.${directive.legacyNameNotation ? " 단독 이름 표기를 인식했습니다." : ""}`,
          { parentScheduleId: parent.id, assistantName: name },
        ),
      );
      existing.forEach((schedule) => {
        planned.push(
          operation(directive, "remove", `${name}의 취소된 기존 배정을 정리합니다.`, {
            parentScheduleId: parent.id,
            assistantName: name,
            scheduleId: schedule.id,
          }),
        );
      });
    });

    linkedAssistants
      .filter(
        (schedule) => !desiredKeys.has(normalizeComparable(schedule.instructor)),
      )
      .forEach((schedule) => {
        planned.push(
          operation(
            directive,
            "remove",
            `${schedule.instructor} 배정은 명단에 없어 삭제합니다.`,
            {
              parentScheduleId: parent.id,
              assistantName: schedule.instructor,
              scheduleId: schedule.id,
            },
          ),
        );
      });
  });

  return planned;
}
