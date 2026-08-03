import type { Schedule } from "@/lib/schedule-types";

export function scheduleTimeLabel(schedule: Schedule) {
  if (schedule.startTime && schedule.endTime) {
    return `${schedule.startTime}~${schedule.endTime}`;
  }
  if (schedule.startTime) return schedule.startTime;
  return schedule.kind === "off" ? "종일" : "시간 미정";
}

export function schedulesForDate(
  schedules: Schedule[],
  date: string,
  instructorOrder: string[] = [],
) {
  return schedules
    .filter((schedule) => schedule.date === date)
    .sort((a, b) => {
      const offOrder = Number(a.kind === "off") - Number(b.kind === "off");
      if (offOrder !== 0) return offOrder;

      const timeOrder = (a.startTime || "99:99").localeCompare(
        b.startTime || "99:99",
      );
      if (timeOrder !== 0) return timeOrder;

      const aInstructorRank = instructorOrder.indexOf(a.instructor);
      const bInstructorRank = instructorOrder.indexOf(b.instructor);
      const normalizedAInstructorRank =
        aInstructorRank < 0 ? Number.MAX_SAFE_INTEGER : aInstructorRank;
      const normalizedBInstructorRank =
        bInstructorRank < 0 ? Number.MAX_SAFE_INTEGER : bInstructorRank;
      if (normalizedAInstructorRank !== normalizedBInstructorRank) {
        return normalizedAInstructorRank - normalizedBInstructorRank;
      }

      const instructorNameOrder = a.instructor.localeCompare(
        b.instructor,
        "ko-KR",
      );
      if (instructorNameOrder !== 0) return instructorNameOrder;
      return (a.topic || a.id).localeCompare(b.topic || b.id, "ko-KR");
    });
}
