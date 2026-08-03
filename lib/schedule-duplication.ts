import type { Schedule } from "@/lib/schedule-types";

export function duplicateScheduleDraft(
  schedule: Schedule,
  modifiedAt = new Date().toISOString(),
): Schedule {
  return {
    ...schedule,
    id: "",
    source: "manual",
    modifiedAt,
  };
}
