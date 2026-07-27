import type { Schedule } from "@/lib/schedule-types";

export const UNTITLED_LECTURE_TOPIC = "__untitled_lecture__";

export type LectureTopicOption = {
  key: string;
  label: string;
};

export function isScheduleWithinDateRange(
  schedule: Pick<Schedule, "date">,
  startDate: string,
  endDate: string,
) {
  if (startDate && schedule.date < startDate) return false;
  if (endDate && schedule.date > endDate) return false;
  return true;
}

export function lectureTopicKey(topic?: string) {
  const normalized = topic
    ?.normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("ko-KR");
  return normalized || UNTITLED_LECTURE_TOPIC;
}

export function buildLectureTopicOptions(
  schedules: Pick<Schedule, "kind" | "topic">[],
): LectureTopicOption[] {
  const options = new Map<string, string>();

  schedules.forEach((schedule) => {
    if (schedule.kind !== "lecture") return;
    const key = lectureTopicKey(schedule.topic);
    if (!options.has(key)) {
      options.set(
        key,
        key === UNTITLED_LECTURE_TOPIC
          ? "강의명 미입력"
          : schedule.topic?.trim() || "강의명 미입력",
      );
    }
  });

  return Array.from(options, ([key, label]) => ({ key, label })).sort((a, b) =>
    a.label.localeCompare(b.label, "ko-KR"),
  );
}
