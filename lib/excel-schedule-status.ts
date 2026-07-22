import type { ScheduleStatus } from "@/lib/schedule-types";

export type ImportedScheduleState = {
  cancelled: boolean;
  pending: boolean;
  status: ScheduleStatus;
};

export function importedScheduleState(
  rawNote: string,
  rawVenue: string,
): ImportedScheduleState {
  const cancelled = /연기|취소/.test(rawNote) || /취소/.test(rawVenue);
  const pending = !cancelled && /미정|연기/.test(rawVenue);

  return {
    cancelled,
    pending,
    status: cancelled ? "cancelled" : pending ? "pending" : "confirmed",
  };
}
