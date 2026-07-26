import type { ScheduleKind } from "@/lib/schedule-types";

export const DEFAULT_LECTURE_KEYWORDS = [
  "제미나이",
  "클로드",
  "유료강의",
  "유료",
];

function normalizeComparableText(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ko-KR")
    .replace(/\s+/g, "");
}

export function normalizeLectureKeywords(value: unknown) {
  if (!Array.isArray(value)) return [...DEFAULT_LECTURE_KEYWORDS];

  const keywords = Array.from(
    new Map(
      value
        .filter((keyword): keyword is string => typeof keyword === "string")
        .map((keyword) => keyword.trim())
        .filter(Boolean)
        .map((keyword) => [normalizeComparableText(keyword), keyword]),
    ).values(),
  );

  return keywords.length > 0 ? keywords : [];
}

export function classifyExcelKind(
  values: string | string[],
  lectureKeywords: string[],
): ScheduleKind {
  const normalizedSource = normalizeComparableText(
    Array.isArray(values) ? values.join(" ") : values,
  );
  const isPaidLecture =
    normalizedSource.includes("유료강의") ||
    normalizedSource.includes("유료과정") ||
    normalizedSource.includes("유료");

  return isPaidLecture ||
    lectureKeywords.some((keyword) => {
      const normalizedKeyword = normalizeComparableText(keyword);
      return normalizedKeyword && normalizedSource.includes(normalizedKeyword);
    })
    ? "lecture"
    : "other";
}
