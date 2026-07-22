import type { AppRole, Schedule } from "@/lib/schedule-types";

export type ScheduleAccess = {
  role: AppRole;
  instructorName?: string;
};

function ownsSchedule(
  access: ScheduleAccess,
  schedule: Schedule,
) {
  return Boolean(
    access.instructorName && schedule.instructor === access.instructorName,
  );
}

function ownsParentLecture(
  access: ScheduleAccess,
  schedule: Schedule,
  allSchedules: Schedule[],
) {
  if (schedule.kind !== "assistant" || !schedule.parentScheduleId) return false;
  const parent = allSchedules.find(
    (candidate) => candidate.id === schedule.parentScheduleId,
  );
  return Boolean(
    parent &&
      parent.kind === "lecture" &&
      access.instructorName &&
      parent.instructor === access.instructorName,
  );
}

export function canViewSchedule(
  access: ScheduleAccess,
  schedule: Schedule,
) {
  if (access.role === "admin" || access.role === "lead") return true;
  return schedule.kind === "assistant" && ownsSchedule(access, schedule);
}

export function visibleSchedules(
  access: ScheduleAccess,
  schedules: Schedule[],
) {
  return schedules.filter((schedule) => canViewSchedule(access, schedule));
}

export function canCreateSchedule(
  access: ScheduleAccess,
  schedule: Schedule,
  allSchedules: Schedule[],
) {
  if (access.role === "admin") return true;
  if (access.role !== "lead") return false;
  return schedule.kind === "assistant"
    ? ownsParentLecture(access, schedule, allSchedules)
    : ownsSchedule(access, schedule);
}

export function canManageSchedule(
  access: ScheduleAccess,
  schedule: Schedule,
  allSchedules: Schedule[],
) {
  if (access.role === "admin") return true;
  if (access.role === "lead") {
    return schedule.kind === "assistant"
      ? ownsParentLecture(access, schedule, allSchedules)
      : ownsSchedule(access, schedule);
  }
  return schedule.kind === "assistant" && ownsSchedule(access, schedule);
}

export function canEditScheduleCore(access: ScheduleAccess) {
  return access.role !== "assistant";
}

export function canRegisterSchedules(access: ScheduleAccess) {
  return access.role === "admin" || access.role === "lead";
}
