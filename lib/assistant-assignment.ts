import type { Schedule } from "@/lib/schedule-types";

export type AssistantAssignmentStatus =
  | "unassigned"
  | "assigned"
  | "not_required";

export type ParentLectureAvailability =
  | "available"
  | "cancelled_only"
  | "non_lecture_only"
  | "empty";

function normalizedInstructorName(value: string) {
  return value.trim().toLocaleLowerCase();
}

export function hasDuplicateActiveAssistantAssignment(
  schedule: Schedule,
  allSchedules: Schedule[],
): boolean {
  if (
    schedule.kind !== "assistant" ||
    schedule.status === "cancelled" ||
    !schedule.parentScheduleId
  ) {
    return false;
  }

  const instructorName = normalizedInstructorName(schedule.instructor);
  return allSchedules.some(
    (item) =>
      item.id !== schedule.id &&
      item.kind === "assistant" &&
      item.status !== "cancelled" &&
      item.parentScheduleId === schedule.parentScheduleId &&
      normalizedInstructorName(item.instructor) === instructorName,
  );
}

export function assignedAssistantNames(
  schedule: Schedule,
  allSchedules: Schedule[],
): string[] {
  if (schedule.kind !== "lecture" || schedule.status === "cancelled") {
    return [];
  }

  const names = new Set<string>();
  allSchedules.forEach((item) => {
    if (
      item.kind !== "assistant" ||
      item.parentScheduleId !== schedule.id ||
      item.status === "cancelled"
    ) {
      return;
    }

    const name = item.instructor.trim();
    if (name) names.add(name);
  });

  return [...names];
}

export function assistantDraftFromLecture(
  lecture: Schedule,
  instructor: string,
  modifiedAt = new Date().toISOString(),
): Schedule {
  return {
    id: "",
    date: lecture.date,
    startTime: lecture.startTime,
    endTime: lecture.endTime,
    instructor,
    region: lecture.region,
    venue: lecture.venue,
    session: lecture.session,
    topic: lecture.topic,
    kind: "assistant",
    status: lecture.status,
    note: undefined,
    parentScheduleId: lecture.id,
    assistantRequired: false,
    arrivalMinutes: 30,
    source: "manual",
    modifiedAt,
  };
}

export function groupLinkedAssistantSchedules(
  visibleSchedules: Schedule[],
): Schedule[] {
  const visibleLectureIds = new Set(
    visibleSchedules
      .filter((schedule) => schedule.kind === "lecture")
      .map((schedule) => schedule.id),
  );

  return visibleSchedules.filter(
    (schedule) =>
      schedule.kind !== "assistant" ||
      !schedule.parentScheduleId ||
      !visibleLectureIds.has(schedule.parentScheduleId),
  );
}

export function normalizeAssistantRequirement(schedule: Schedule): Schedule {
  return {
    ...schedule,
    assistantRequired:
      schedule.kind === "lecture" && schedule.assistantRequired !== false,
  };
}

export function assistantAssignmentStatus(
  schedule: Schedule,
  allSchedules: Schedule[],
): AssistantAssignmentStatus | null {
  if (schedule.kind !== "lecture" || schedule.status === "cancelled") {
    return null;
  }

  if (assignedAssistantNames(schedule, allSchedules).length > 0) {
    return "assigned";
  }
  return schedule.assistantRequired ? "unassigned" : "not_required";
}

export function preserveImportedAssistantRequirement(
  schedule: Schedule,
  previous?: Schedule,
): Schedule {
  if (schedule.kind !== "lecture") {
    return { ...schedule, assistantRequired: false };
  }

  return {
    ...schedule,
    assistantRequired:
      previous?.kind === "lecture" ? previous.assistantRequired : true,
  };
}

export function preserveImportedLectureClassification(
  schedule: Schedule,
  previous?: Schedule,
): Schedule {
  if (previous?.kind === "lecture" && schedule.kind === "other") {
    return preserveImportedAssistantRequirement(
      { ...schedule, kind: "lecture" },
      previous,
    );
  }
  return preserveImportedAssistantRequirement(schedule, previous);
}

export function parentLectureAvailability(
  date: string,
  schedules: Schedule[],
  excludedScheduleId = "",
): ParentLectureAvailability {
  const sameDateSchedules = schedules.filter(
    (schedule) =>
      schedule.id !== excludedScheduleId && schedule.date === date,
  );
  const lectures = sameDateSchedules.filter(
    (schedule) => schedule.kind === "lecture",
  );

  if (lectures.some((lecture) => lecture.status !== "cancelled")) {
    return "available";
  }
  if (lectures.length > 0) return "cancelled_only";
  if (sameDateSchedules.some((schedule) => schedule.kind === "other")) {
    return "non_lecture_only";
  }
  return "empty";
}
