"use client";

import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, { type DateClickArg } from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import timeGridPlugin from "@fullcalendar/timegrid";
import type {
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventInput,
} from "@fullcalendar/core";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Cloud,
  Clock3,
  Copy,
  Download,
  FileSpreadsheet,
  Filter,
  GripVertical,
  Link2,
  ListPlus,
  LoaderCircle,
  LogOut,
  MapPin,
  Palette,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type SetStateAction,
} from "react";
import type {
  AppRole,
  Schedule,
  ScheduleImportFileRecord,
  ScheduleKind,
  ScheduleStatus,
  UserProfile,
} from "@/lib/schedule-types";
import {
  canCreateSchedule,
  canEditScheduleCore,
  canManageSchedule,
  canRegisterSchedules,
  visibleSchedules,
} from "@/lib/schedule-access";
import { formatAuthError } from "@/lib/auth-error";
import { loginIdToEmail } from "@/lib/auth-identity";
import {
  loadRememberedLoginId,
  persistRememberedLoginId,
} from "@/lib/auth-preferences";
import { cascadeCancelledLectureAssistants } from "@/lib/schedule-cancellation";
import {
  instructorDeletionImpact,
  instructorNameExists,
  normalizeInstructorName,
  removeInstructorSchedules,
  removeScheduleWithLinkedAssistants,
} from "@/lib/instructor-management";
import {
  promoteImportedLectureClassifications,
} from "@/lib/lecture-classification";
import { importedScheduleState } from "@/lib/excel-schedule-status";
import {
  distributeInstructorColors,
  ensureLectureKeywordColors,
  instructorColor,
  lectureClassificationColor,
  lectureKeywordColorKey,
} from "@/lib/schedule-colors";
import {
  calendarDisplayView,
  logicalCalendarView,
  registrationDate,
  type CalendarView,
} from "@/lib/calendar-responsive";
import {
  schedulesForDate,
  scheduleTimeLabel,
} from "@/lib/schedule-presentation";
import { duplicateScheduleDraft } from "@/lib/schedule-duplication";
import {
  classifyExcelKind,
  DEFAULT_LECTURE_KEYWORDS,
  normalizeLectureKeywords,
} from "@/lib/excel-import";
import {
  MOBILE_CLICK_SUPPRESSION_MS,
  isScrollGesture,
  shouldSuppressTap,
} from "@/lib/mobile-tap-guard";
import {
  buildLectureTopicOptions,
  isScheduleWithinDateRange,
  lectureTopicKey,
} from "@/lib/schedule-filters";
import {
  assignedAssistantNames,
  assistantDraftFromLecture,
  assistantAssignmentStatus,
  groupLinkedAssistantSchedules,
  hasDuplicateActiveAssistantAssignment,
  normalizeAssistantRequirement,
  parentLectureAvailability,
  preserveImportedAssistantRequirement,
  preserveImportedLectureClassification,
  type AssistantAssignmentStatus,
  type ParentLectureAvailability,
} from "@/lib/assistant-assignment";
import {
  isAssistantAssignmentCalendar,
  parseAssistantCalendarSheet,
  planAssistantAssignmentImport,
  type AssistantImportAction,
  type AssistantImportOperation,
  type ParsedAssistantDirective,
} from "@/lib/assistant-import";
import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import {
  archiveScheduleImportFile,
  deleteRemoteInstructor,
  deleteScheduleImportFile,
  deleteRemoteSchedule,
  downloadScheduleImportFile,
  loadScheduleImportFiles,
  loadCurrentProfile,
  loadRemoteProfiles,
  loadRemoteWorkspace,
  saveRemoteInstructors,
  saveRemoteSchedules,
  saveRemoteWorkspaceSettings,
  subscribeToRemoteWorkspace,
  updateRemoteProfileAccess,
  updateRemoteSchedule,
} from "@/lib/supabase/schedule-repository";

type StaffRole = Exclude<AppRole, "admin">;
type RoleKey = "admin" | `${StaffRole}:${string}`;

type DayAgendaSelection = {
  date: string;
  suggestedStartTime?: string;
};

type ImportAction = "new" | "update" | "unchanged" | "error";
type ImportMode = "schedule" | "assistant";

type ImportCandidate = {
  key: string;
  rowNumber: number;
  sheetName: string;
  action: ImportAction;
  message: string;
  schedule?: Schedule;
  matchId?: string;
};

const STORAGE_KEY = "lecture-schedule-prototype-v1";
const COLOR_STORAGE_KEY = "lecture-schedule-instructor-colors-v1";
const KIND_COLOR_STORAGE_KEY = "lecture-schedule-kind-colors-v1";
const INSTRUCTOR_ORDER_STORAGE_KEY = "lecture-schedule-instructor-order-v1";
const LECTURE_KEYWORDS_STORAGE_KEY = "lecture-schedule-import-keywords-v1";
const LECTURE_KEYWORD_COLORS_STORAGE_KEY =
  "lecture-schedule-import-keyword-colors-v1";
const TODAY = isoFromLocalDate(new Date());
const CORE_INSTRUCTORS: readonly string[] = [];

const KIND_META: Record<
  ScheduleKind,
  { label: string; color: string; soft: string }
> = {
  lecture: { label: "본강의", color: "#2563eb", soft: "#eff6ff" },
  assistant: { label: "보조강의", color: "#8b5cf6", soft: "#f3efff" },
  office: { label: "사무실 출근", color: "#0f9f88", soft: "#e8faf5" },
  off: { label: "휴무", color: "#64748b", soft: "#f1f5f9" },
  other: { label: "기타", color: "#d97706", soft: "#fff7ed" },
};

const STATUS_META: Record<ScheduleStatus, { label: string; color: string }> = {
  confirmed: { label: "확정", color: "#1f9d73" },
  pending: { label: "확인 필요", color: "#e58b22" },
  cancelled: { label: "취소", color: "#7b8494" },
};

const ASSISTANT_ASSIGNMENT_META: Record<
  AssistantAssignmentStatus,
  { label: string; color: string }
> = {
  unassigned: { label: "보조 미배정", color: "#ea6b27" },
  assigned: { label: "배정 완료", color: "#16966f" },
  not_required: { label: "보조 불필요", color: "#64748b" },
};

const FILTERABLE_ASSISTANT_STATUSES: AssistantAssignmentStatus[] = [
  "unassigned",
  "assigned",
];

function assistantSummaryValue(
  status: AssistantAssignmentStatus | null,
  names: string[],
) {
  if (status === "assigned") return names.join(" · ");
  if (status === "unassigned") return "미배정";
  if (status === "not_required") return "불필요";
  return "";
}

const DEFAULT_KIND_COLORS: Record<ScheduleKind, string> = {
  lecture: KIND_META.lecture.color,
  assistant: KIND_META.assistant.color,
  office: KIND_META.office.color,
  off: KIND_META.off.color,
  other: KIND_META.other.color,
};

const INSTRUCTOR_COLOR_OVERRIDES: Record<string, string> = {};

function isoFromLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function koreanDateLabel(date: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date(`${date}T12:00:00`));
}

function currentWeekRange(dateIso: string) {
  const date = new Date(`${dateIso}T12:00:00`);
  const sundayOffset = date.getDay();
  const start = new Date(date);
  start.setDate(date.getDate() - sundayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: isoFromLocalDate(start), end: isoFromLocalDate(end) };
}

function timeFromLocalDate(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
}

function addMinutesToTime(time: string, minutes: number) {
  const [hour, minute] = time.split(":").map(Number);
  const total = Math.min(hour * 60 + minute + minutes, 23 * 60 + 30);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(
    total % 60,
  ).padStart(2, "0")}`;
}

function deriveSession(startTime?: string) {
  if (!startTime) return "종일";
  const hour = Number(startTime.split(":")[0]);
  if (hour < 13) return "오전";
  if (hour < 19) return "오후";
  return "야간";
}

function calculateArrival(startTime?: string, minutes = 30) {
  if (!startTime || minutes === 0) return undefined;
  const [hour, minute] = startTime.split(":").map(Number);
  const total = hour * 60 + minute - minutes;
  const normalized = (total + 24 * 60) % (24 * 60);
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60,
  ).padStart(2, "0")}`;
}

function parentLectureLabel(schedule: Schedule) {
  const time =
    schedule.startTime && schedule.endTime
      ? `${schedule.startTime}-${schedule.endTime}`
      : "시간 미정";
  const place = [schedule.region, schedule.venue].filter(Boolean).join(" · ");
  return [
    schedule.date.replaceAll("-", "."),
    time,
    schedule.instructor,
    schedule.topic || "본강의",
    place || "지역·장소 미정",
    schedule.status === "cancelled" ? "취소" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function parentLectureAvailabilityMessage(
  availability: ParentLectureAvailability,
) {
  if (availability === "cancelled_only") {
    return "취소된 본강의만 있어 연결할 수 없습니다.";
  }
  if (availability === "non_lecture_only") {
    return "같은 날짜에 기타 일정만 있습니다. 연결하려는 일정이라면 종류를 본강의로 변경해주세요.";
  }
  return "이 날짜에는 등록된 본강의가 없습니다.";
}

function parentLectureAvailabilityOptionLabel(
  availability: ParentLectureAvailability,
) {
  if (availability === "cancelled_only") {
    return "취소된 본강의만 있습니다";
  }
  if (availability === "non_lecture_only") {
    return "기타로 분류된 일정만 있습니다";
  }
  return "이 날짜에는 본강의가 없습니다";
}

function scheduleIdentityKey(schedule: Schedule) {
  const untimedSession =
    schedule.startTime || schedule.endTime
      ? ""
      : schedule.session || deriveSession(schedule.startTime);
  return [
    schedule.date,
    schedule.instructor.trim(),
    schedule.startTime ?? "",
    schedule.endTime ?? "",
    untimedSession,
  ]
    .join("|")
    .toLocaleLowerCase("ko-KR");
}

function scheduleSlotKey(schedule: Schedule) {
  return [
    schedule.date,
    schedule.instructor.trim(),
    schedule.kind,
    schedule.session || deriveSession(schedule.startTime),
  ]
    .join("|")
    .toLocaleLowerCase("ko-KR");
}

function changedScheduleFields(previous: Schedule, next: Schedule) {
  const emptyText = (value?: string) => value?.trim() || "없음";
  const timeText = (schedule: Schedule) =>
    schedule.startTime && schedule.endTime
      ? `${schedule.startTime}-${schedule.endTime}`
      : "시간 미정";
  const fields: Array<[string, string, string]> = [
    ["시간", timeText(previous), timeText(next)],
    ["지역", emptyText(previous.region), emptyText(next.region)],
    ["장소", emptyText(previous.venue), emptyText(next.venue)],
    ["시간대", emptyText(previous.session), emptyText(next.session)],
    ["강의명·내용", emptyText(previous.topic), emptyText(next.topic)],
    ["일정 종류", KIND_META[previous.kind].label, KIND_META[next.kind].label],
    ["상태", STATUS_META[previous.status].label, STATUS_META[next.status].label],
    ["메모", emptyText(previous.note), emptyText(next.note)],
    [
      "도착 준비 시간",
      previous.arrivalMinutes ? `${previous.arrivalMinutes}분 전` : "설정 안 함",
      next.arrivalMinutes ? `${next.arrivalMinutes}분 전` : "설정 안 함",
    ],
  ];
  return fields
    .filter(([, previousValue, nextValue]) => previousValue !== nextValue)
    .map(([label, previousValue, nextValue]) => ({
      label,
      previousValue,
      nextValue,
    }));
}

function classifyImportCandidate(
  schedule: Schedule,
  existingSchedules: Schedule[],
  context: Pick<ImportCandidate, "key" | "rowNumber" | "sheetName">,
): ImportCandidate {
  const identityMatches = existingSchedules.filter(
    (item) => scheduleIdentityKey(item) === scheduleIdentityKey(schedule),
  );

  if (identityMatches.length > 1) {
    return {
      ...context,
      action: "error",
      message: "같은 날짜·강사·시간 일정이 여러 건이라 먼저 중복 정리가 필요합니다.",
      schedule,
    };
  }

  const exactIdentityMatch = identityMatches[0];
  if (exactIdentityMatch) {
    const nextSchedule = preserveImportedLectureClassification(
      schedule,
      exactIdentityMatch,
    );
    const changedFields = changedScheduleFields(
      exactIdentityMatch,
      nextSchedule,
    );
    if (changedFields.length === 0) {
      return {
        ...context,
        action: "unchanged",
        message: "모든 일정 정보가 동일합니다.",
        schedule: nextSchedule,
        matchId: exactIdentityMatch.id,
      };
    }
    const detail = changedFields
      .slice(0, 3)
      .map(
        ({ label, previousValue, nextValue }) =>
          `${label}: ${previousValue} → ${nextValue}`,
      )
      .join(" · ");
    const remainder =
      changedFields.length > 3 ? ` 외 ${changedFields.length - 3}개` : "";
    return {
      ...context,
      action: "update",
      message: `${detail}${remainder}`,
      schedule: nextSchedule,
      matchId: exactIdentityMatch.id,
    };
  }

  const slotMatches = existingSchedules.filter(
    (item) => scheduleSlotKey(item) === scheduleSlotKey(schedule),
  );
  if (slotMatches.length > 1) {
    return {
      ...context,
      action: "error",
      message: "같은 시간대 일정이 여러 건이라 자동 판단할 수 없습니다.",
      schedule,
    };
  }
  if (slotMatches.length === 1) {
    const nextSchedule = preserveImportedLectureClassification(
      schedule,
      slotMatches[0],
    );
    const changedFields = changedScheduleFields(slotMatches[0], nextSchedule);
    const detail = changedFields
      .slice(0, 3)
      .map(
        ({ label, previousValue, nextValue }) =>
          `${label}: ${previousValue} → ${nextValue}`,
      )
      .join(" · ");
    const remainder =
      changedFields.length > 3 ? ` 외 ${changedFields.length - 3}개` : "";
    return {
      ...context,
      action: "update",
      message: `${detail || "일정 정보가 변경됩니다."}${remainder}`,
      schedule: nextSchedule,
      matchId: slotMatches[0].id,
    };
  }
  return {
    ...context,
    action: "new",
    message: "새 일정으로 등록합니다.",
    schedule: preserveImportedAssistantRequirement(schedule),
  };
}

function roleInstructor(roleKey: RoleKey) {
  return roleKey === "admin" ? undefined : roleKey.slice(roleKey.indexOf(":") + 1);
}

function roleFromKey(roleKey: RoleKey): AppRole {
  if (roleKey === "admin") return "admin";
  return roleKey.startsWith("lead:") ? "lead" : "assistant";
}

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
        .map((part) => {
          if (typeof part === "object" && part && "text" in part) {
            return String((part as { text: unknown }).text);
          }
          return "";
        })
        .join("")
        .trim();
    }
  }
  return String(value).trim();
}

function regionText(schedule: Schedule) {
  if (schedule.kind === "office" || schedule.kind === "off") return "";
  return schedule.region || "지역 미정";
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatImportedAt(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function parseExcelDate(value: unknown, baseYear: number) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return isoFromLocalDate(value);
  }
  if (typeof value === "number") {
    const epoch = Date.UTC(1899, 11, 30);
    const date = new Date(epoch + value * 86_400_000);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(
      2,
      "0",
    )}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  const text = readCellText(value);
  const koreanDate = text.match(/(?:(\d{4})\s*[년./-]\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (koreanDate) {
    const year = Number(koreanDate[1] || baseYear);
    return `${year}-${String(Number(koreanDate[2])).padStart(2, "0")}-${String(
      Number(koreanDate[3]),
    ).padStart(2, "0")}`;
  }
  const plainDate = text.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (plainDate) {
    return `${plainDate[1]}-${String(Number(plainDate[2])).padStart(
      2,
      "0",
    )}-${String(Number(plainDate[3])).padStart(2, "0")}`;
  }
  return null;
}

function parseTimeRange(value: unknown) {
  const text = readCellText(value).replace(/\s/g, "");
  const match = text.match(
    /(\d{1,2}):(\d{2})[~\-–—〜](\d{1,2}):(\d{2})/,
  );
  if (!match) return null;
  return {
    startTime: `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`,
    endTime: `${String(Number(match[3])).padStart(2, "0")}:${match[4]}`,
  };
}

function emptySchedule(date = TODAY, instructor = ""): Schedule {
  return {
    id: "",
    date,
    startTime: "11:30",
    endTime: "13:00",
    instructor,
    session: "오전",
    kind: "lecture",
    status: "confirmed",
    assistantRequired: true,
    arrivalMinutes: 30,
    source: "manual",
    modifiedAt: new Date().toISOString(),
  };
}

export default function Home() {
  const calendarRef = useRef<FullCalendar | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const calendarTouchRef = useRef<{
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const suppressCalendarClickUntilRef = useRef(0);
  const [schedules, setScheduleState] = useState<Schedule[]>([]);
  const setSchedules = useCallback((next: SetStateAction<Schedule[]>) => {
    setScheduleState((current) =>
      cascadeCancelledLectureAssistants(
        typeof next === "function" ? next(current) : next,
      ),
    );
  }, []);
  const [instructorColors, setInstructorColors] = useState<Record<string, string>>(
    INSTRUCTOR_COLOR_OVERRIDES,
  );
  const [kindColors, setKindColors] = useState<Record<ScheduleKind, string>>(
    DEFAULT_KIND_COLORS,
  );
  const [instructorOrder, setInstructorOrder] = useState<string[]>([
    ...CORE_INSTRUCTORS,
  ]);
  const [hydrated, setHydrated] = useState(false);
  const [roleKey, setRoleKey] = useState<RoleKey>("admin");
  const [calendarView, setCalendarView] =
    useState<CalendarView>("dayGridMonth");
  const [calendarTitle, setCalendarTitle] = useState("2026년 7월");
  const [isMobileLayout, setIsMobileLayout] = useState(false);
  const [isMobileLayoutReady, setIsMobileLayoutReady] = useState(false);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
  const [isMobileFilterMotionEnabled, setIsMobileFilterMotionEnabled] =
    useState(false);
  const [mobileSelectedDate, setMobileSelectedDate] = useState(TODAY);
  const [instructorFilter, setInstructorFilter] = useState("all");
  const [dateFilterStart, setDateFilterStart] = useState("");
  const [dateFilterEnd, setDateFilterEnd] = useState("");
  const [excludedLectureTopics, setExcludedLectureTopics] = useState<string[]>(
    [],
  );
  const [kindFilters, setKindFilters] = useState<ScheduleKind[]>([
    "lecture",
    "assistant",
    "office",
    "off",
    "other",
  ]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilters, setStatusFilters] = useState<ScheduleStatus[]>([
    "confirmed",
    "pending",
    "cancelled",
  ]);
  const [assistantFilters, setAssistantFilters] = useState<
    AssistantAssignmentStatus[]
  >([...FILTERABLE_ASSISTANT_STATUSES]);
  const [editorSchedule, setEditorSchedule] = useState<Schedule | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [dayAgenda, setDayAgenda] = useState<DayAgendaSelection | null>(null);
  const [detailScheduleId, setDetailScheduleId] = useState<string | null>(null);
  const [isBulkSelectionMode, setIsBulkSelectionMode] = useState(false);
  const [bulkSelectedDates, setBulkSelectedDates] = useState<string[]>([]);
  const [bulkSelectedScheduleIds, setBulkSelectedScheduleIds] = useState<
    string[]
  >([]);
  const [bulkEditorDates, setBulkEditorDates] = useState<string[] | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isInstructorAddOpen, setIsInstructorAddOpen] = useState(false);
  const [isAccessManagerOpen, setIsAccessManagerOpen] = useState(false);
  const [managedProfiles, setManagedProfiles] = useState<UserProfile[]>([]);
  const [isSavingAccess, setIsSavingAccess] = useState(false);
  const [accessManagerError, setAccessManagerError] = useState("");
  const [newInstructorName, setNewInstructorName] = useState("");
  const [instructorAddError, setInstructorAddError] = useState("");
  const [isAddingInstructor, setIsAddingInstructor] = useState(false);
  const [importYear, setImportYear] = useState(new Date().getFullYear());
  const [lectureKeywords, setLectureKeywords] = useState<string[]>(
    DEFAULT_LECTURE_KEYWORDS,
  );
  const [lectureKeywordColors, setLectureKeywordColors] = useState<
    Record<string, string>
  >(() => ensureLectureKeywordColors(DEFAULT_LECTURE_KEYWORDS, {}));
  const [lectureKeywordInput, setLectureKeywordInput] = useState("");
  const [importMode, setImportMode] = useState<ImportMode>("schedule");
  const [importCandidates, setImportCandidates] = useState<ImportCandidate[]>([]);
  const [assistantImportDirectives, setAssistantImportDirectives] = useState<
    ParsedAssistantDirective[]
  >([]);
  const [assistantImportOperations, setAssistantImportOperations] = useState<
    AssistantImportOperation[]
  >([]);
  const [importFileName, setImportFileName] = useState("");
  const [importSourceFile, setImportSourceFile] = useState<File | null>(null);
  const [importMessage, setImportMessage] = useState(
    "표준 일정표를 선택하면 반영 전에 결과를 확인할 수 있습니다.",
  );
  const [isParsing, setIsParsing] = useState(false);
  const [scheduleImportFiles, setScheduleImportFiles] = useState<
    ScheduleImportFileRecord[]
  >([]);
  const [importArchiveMessage, setImportArchiveMessage] = useState("");
  const [isImportArchiveLoading, setIsImportArchiveLoading] = useState(false);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [currentProfile, setCurrentProfile] = useState<UserProfile | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [loginId, setLoginId] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberLoginId, setRememberLoginId] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [isLoginLoading, setIsLoginLoading] = useState(false);
  const hasOpenScheduleDetail = Boolean(
    detailScheduleId &&
      schedules.some((schedule) => schedule.id === detailScheduleId),
  );
  const dragSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    const rememberedLoginId = loadRememberedLoginId(window.localStorage);
    if (!rememberedLoginId) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoginId(rememberedLoginId);
      setRememberLoginId(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const setMobileFiltersOpenWithMotion = useCallback((open: boolean) => {
    setIsMobileFilterMotionEnabled(true);
    setIsMobileFiltersOpen(open);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 820px)");
    const syncLayout = () => {
      setIsMobileLayout(mediaQuery.matches);
      setIsMobileLayoutReady(true);
      setIsMobileFilterMotionEnabled(false);
      setIsMobileFiltersOpen(false);
    };
    syncLayout();
    mediaQuery.addEventListener("change", syncLayout);
    return () => mediaQuery.removeEventListener("change", syncLayout);
  }, []);

  useEffect(() => {
    const calendar = calendarRef.current?.getApi();
    if (!calendar) return;
    const displayView = calendarDisplayView(calendarView, isMobileLayout);
    if (calendar.view.type !== displayView) {
      calendar.changeView(displayView);
    }
  }, [calendarView, isMobileLayout]);

  useEffect(() => {
    if (
      !isMobileFiltersOpen &&
      !isEditorOpen &&
      !isImportOpen &&
      !isAccessManagerOpen &&
      !dayAgenda &&
      !hasOpenScheduleDetail
    ) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (isEditorOpen) {
        setIsEditorOpen(false);
        return;
      }
      if (isImportOpen) {
        setIsImportOpen(false);
        return;
      }
      if (isAccessManagerOpen) {
        setIsAccessManagerOpen(false);
        return;
      }
      if (hasOpenScheduleDetail) {
        setDetailScheduleId(null);
        return;
      }
      if (dayAgenda) {
        setDayAgenda(null);
        return;
      }
      setMobileFiltersOpenWithMotion(false);
    };
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [
    dayAgenda,
    hasOpenScheduleDetail,
    isEditorOpen,
    isImportOpen,
    isAccessManagerOpen,
    isMobileFiltersOpen,
    setMobileFiltersOpenWithMotion,
  ]);

  const hydrateRemoteWorkspace = useCallback(async (userId: string) => {
    const [workspace, profile] = await Promise.all([
      loadRemoteWorkspace(),
      loadCurrentProfile(userId),
    ]);
    const remoteInstructorOrder = workspace.instructors.map((item) => item.name);
    const remoteInstructorColors = distributeInstructorColors(
      remoteInstructorOrder,
      {
        ...INSTRUCTOR_COLOR_OVERRIDES,
        ...Object.fromEntries(
          workspace.instructors.map((item) => [item.name, item.color]),
        ),
      },
    );
    const remoteLectureKeywords = normalizeLectureKeywords(
      workspace.settings.lectureKeywords,
    );
    const classificationRepair = promoteImportedLectureClassifications(
      workspace.schedules,
      remoteLectureKeywords,
    );
    setSchedules(classificationRepair.schedules);
    setInstructorOrder(remoteInstructorOrder);
    setInstructorColors(remoteInstructorColors);
    setKindColors({
      ...DEFAULT_KIND_COLORS,
      ...workspace.settings.kindColors,
    });
    setLectureKeywords(remoteLectureKeywords);
    setLectureKeywordColors(
      ensureLectureKeywordColors(
        remoteLectureKeywords,
        workspace.settings.lectureKeywordColors,
      ),
    );
    setCurrentProfile(profile);
    setManagedProfiles(
      profile.role === "admin" ? await loadRemoteProfiles() : [profile],
    );
    setRoleKey(
      profile.role === "admin"
        ? "admin"
        : `${profile.role}:${profile.instructorName || ""}`,
    );
    if (
      profile.role === "admin" &&
      classificationRepair.promotedSchedules.length > 0
    ) {
      try {
        const savedSchedules = await saveRemoteSchedules(
          classificationRepair.promotedSchedules,
        );
        const savedById = new Map(
          savedSchedules.map((schedule) => [schedule.id, schedule]),
        );
        setSchedules((current) =>
          current.map((schedule) => savedById.get(schedule.id) || schedule),
        );
        setSyncMessage(
          `${savedSchedules.length}개 기존 엑셀 일정을 본강의로 다시 분류했습니다.`,
        );
      } catch (error) {
        setSyncMessage(
          error instanceof Error
            ? `기존 본강의 분류 저장 실패: ${error.message}`
            : "기존 본강의 분류를 서버에 저장하지 못했습니다.",
        );
      }
    }
    setHydrated(true);
  }, [setSchedules]);

  useEffect(() => {
    if (isSupabaseConfigured) return;
    const timer = window.setTimeout(() => {
      let restoredSchedules: Schedule[] = [];
      let restoredScheduleInstructors: string[] = [];
      let restoredInstructorOrder = [...CORE_INSTRUCTORS];
      let restoredLectureKeywords = [...DEFAULT_LECTURE_KEYWORDS];
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const savedSchedules = JSON.parse(saved) as Schedule[];
          restoredSchedules = (
            Array.isArray(savedSchedules) ? savedSchedules : []
          )
            .filter((schedule) => schedule.source !== "sample")
            .map(normalizeAssistantRequirement);
          restoredScheduleInstructors = restoredSchedules.map(
            (schedule) => schedule.instructor,
          );
        } catch {
          restoredSchedules = [];
        }
      }
      const savedColors = window.localStorage.getItem(COLOR_STORAGE_KEY);
      if (savedColors) {
        try {
          setInstructorColors({
            ...INSTRUCTOR_COLOR_OVERRIDES,
            ...(JSON.parse(savedColors) as Record<string, string>),
          });
        } catch {
          setInstructorColors(INSTRUCTOR_COLOR_OVERRIDES);
        }
      }
      const savedKindColors = window.localStorage.getItem(KIND_COLOR_STORAGE_KEY);
      if (savedKindColors) {
        try {
          setKindColors({
            ...DEFAULT_KIND_COLORS,
            ...(JSON.parse(savedKindColors) as Partial<
              Record<ScheduleKind, string>
            >),
          });
        } catch {
          setKindColors(DEFAULT_KIND_COLORS);
        }
      }
      const savedInstructorOrder = window.localStorage.getItem(
        INSTRUCTOR_ORDER_STORAGE_KEY,
      );
      if (savedInstructorOrder) {
        try {
          restoredInstructorOrder = JSON.parse(savedInstructorOrder) as string[];
          setInstructorOrder(restoredInstructorOrder);
        } catch {
          setInstructorOrder([...CORE_INSTRUCTORS]);
        }
      }
      const savedLectureKeywords = window.localStorage.getItem(
        LECTURE_KEYWORDS_STORAGE_KEY,
      );
      if (savedLectureKeywords) {
        try {
          restoredLectureKeywords = normalizeLectureKeywords(
            JSON.parse(savedLectureKeywords),
          );
          setLectureKeywords(restoredLectureKeywords);
        } catch {
          setLectureKeywords([...DEFAULT_LECTURE_KEYWORDS]);
        }
      }
      const savedLectureKeywordColors = window.localStorage.getItem(
        LECTURE_KEYWORD_COLORS_STORAGE_KEY,
      );
      if (savedLectureKeywordColors) {
        try {
          setLectureKeywordColors(
            JSON.parse(savedLectureKeywordColors) as Record<string, string>,
          );
        } catch {
          setLectureKeywordColors(
            ensureLectureKeywordColors(DEFAULT_LECTURE_KEYWORDS, {}),
          );
        }
      }
      const restoredInstructors = Array.from(
        new Set([...restoredInstructorOrder, ...restoredScheduleInstructors]),
      );
      setInstructorColors((current) =>
        distributeInstructorColors(restoredInstructors, current),
      );
      setLectureKeywordColors((current) =>
        ensureLectureKeywordColors(restoredLectureKeywords, current),
      );
      setSchedules(
        promoteImportedLectureClassifications(
          restoredSchedules,
          restoredLectureKeywords,
        ).schedules,
      );
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [setSchedules]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const client = getSupabaseClient();
    if (!client) return;

    let active = true;
    let stopRealtime: (() => void) | undefined;

    const activateSession = async (userId: string) => {
      setIsSyncing(true);
      setSyncMessage("서버 일정을 불러오는 중입니다.");
      try {
        await hydrateRemoteWorkspace(userId);
        if (!active) return;
        stopRealtime?.();
        stopRealtime = subscribeToRemoteWorkspace(() => {
          void hydrateRemoteWorkspace(userId).catch((error: unknown) => {
            setSyncMessage(
              error instanceof Error
                ? `실시간 동기화 실패: ${error.message}`
                : "실시간 동기화에 실패했습니다.",
            );
          });
        });
        setSyncMessage("서버와 동기화되었습니다.");
      } catch (error) {
        if (!active) return;
        setCurrentProfile(null);
        setLoginError(formatAuthError(error, "서버 초기화에 실패했습니다."));
      } finally {
        if (active) {
          setAuthReady(true);
          setIsSyncing(false);
          setIsLoginLoading(false);
        }
      }
    };

    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setLoginError(formatAuthError(error));
        setAuthReady(true);
        return;
      }
      if (data.session?.user.id) {
        void activateSession(data.session.user.id);
      } else {
        setAuthReady(true);
      }
    });

    const { data: authListener } = client.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;
        if (event === "SIGNED_OUT" || !session) {
          stopRealtime?.();
          stopRealtime = undefined;
          setCurrentProfile(null);
          setManagedProfiles([]);
          setSchedules([]);
          setAuthReady(true);
          setIsLoginLoading(false);
          return;
        }
        if (event === "SIGNED_IN") {
          window.setTimeout(() => {
            if (active) void activateSession(session.user.id);
          }, 0);
        }
      },
    );

    return () => {
      active = false;
      stopRealtime?.();
      authListener.subscription.unsubscribe();
    };
  }, [hydrateRemoteWorkspace, setSchedules]);

  useEffect(() => {
    if (hydrated && !isSupabaseConfigured) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(schedules));
    }
  }, [hydrated, schedules]);

  useEffect(() => {
    if (hydrated && !isSupabaseConfigured) {
      window.localStorage.setItem(
        COLOR_STORAGE_KEY,
        JSON.stringify(instructorColors),
      );
    }
  }, [hydrated, instructorColors]);

  useEffect(() => {
    if (hydrated && !isSupabaseConfigured) {
      window.localStorage.setItem(
        KIND_COLOR_STORAGE_KEY,
        JSON.stringify(kindColors),
      );
    }
  }, [hydrated, kindColors]);

  useEffect(() => {
    if (hydrated && !isSupabaseConfigured) {
      window.localStorage.setItem(
        INSTRUCTOR_ORDER_STORAGE_KEY,
        JSON.stringify(instructorOrder),
      );
    }
  }, [hydrated, instructorOrder]);

  useEffect(() => {
    if (hydrated && !isSupabaseConfigured) {
      window.localStorage.setItem(
        LECTURE_KEYWORDS_STORAGE_KEY,
        JSON.stringify(lectureKeywords),
      );
    }
  }, [hydrated, lectureKeywords]);

  useEffect(() => {
    if (hydrated && !isSupabaseConfigured) {
      window.localStorage.setItem(
        LECTURE_KEYWORD_COLORS_STORAGE_KEY,
        JSON.stringify(lectureKeywordColors),
      );
    }
  }, [hydrated, lectureKeywordColors]);

  const availableInstructors = useMemo(
    () =>
      Array.from(
        new Set([
          ...CORE_INSTRUCTORS,
          ...instructorOrder,
          ...schedules.map((item) => item.instructor),
        ]),
      ).sort((a, b) => a.localeCompare(b, "ko-KR")),
    [instructorOrder, schedules],
  );

  const instructors = useMemo(
    () => [
      ...instructorOrder.filter((name) => availableInstructors.includes(name)),
      ...availableInstructors.filter((name) => !instructorOrder.includes(name)),
    ],
    [availableInstructors, instructorOrder],
  );

  const activeInstructor = roleInstructor(roleKey);
  const appRole = roleFromKey(roleKey);
  const isAdmin = appRole === "admin";
  const access = useMemo(
    () => ({ role: appRole, instructorName: activeInstructor }),
    [activeInstructor, appRole],
  );
  const accessibleSchedules = useMemo(
    () => visibleSchedules(access, schedules),
    [access, schedules],
  );
  const visibleInstructors = useMemo(
    () =>
      appRole === "assistant"
        ? activeInstructor
          ? [activeInstructor]
          : []
        : instructors,
    [activeInstructor, appRole, instructors],
  );
  const colorSettingInstructors =
    instructorFilter === "all"
      ? visibleInstructors
      : visibleInstructors.filter(
          (instructor) => instructor === instructorFilter,
        );
  const mainLectures = useMemo(
    () =>
      accessibleSchedules
        .filter((schedule) => schedule.kind === "lecture")
        .sort((a, b) =>
          `${a.date}|${a.startTime || "99:99"}|${a.instructor}`.localeCompare(
            `${b.date}|${b.startTime || "99:99"}|${b.instructor}`,
            "ko-KR",
          ),
        ),
    [accessibleSchedules],
  );
  const manageableMainLectures = useMemo(
    () =>
      mainLectures.filter((schedule) =>
        canManageSchedule(access, schedule, schedules),
      ),
    [access, mainLectures, schedules],
  );
  const canRegister = canRegisterSchedules(access);

  const refreshScheduleImportFiles = useCallback(async () => {
    if (!isSupabaseConfigured || !isAdmin) {
      setScheduleImportFiles([]);
      return;
    }

    setIsImportArchiveLoading(true);
    try {
      setScheduleImportFiles(await loadScheduleImportFiles());
      setImportArchiveMessage("");
    } catch (error) {
      setImportArchiveMessage(
        error instanceof Error
          ? `원본 파일 목록을 불러오지 못했습니다: ${error.message}`
          : "원본 파일 목록을 불러오지 못했습니다.",
      );
    } finally {
      setIsImportArchiveLoading(false);
    }
  }, [isAdmin]);

  const latestImportByInstructor = useMemo(() => {
    const latest = new Map<string, ScheduleImportFileRecord>();
    scheduleImportFiles.forEach((record) => {
      record.instructors.forEach((instructor) => {
        if (!latest.has(instructor)) latest.set(instructor, record);
      });
    });
    return Array.from(latest, ([label, record]) => ({ label, record })).sort(
      (a, b) => {
        const first = instructors.indexOf(a.label);
        const second = instructors.indexOf(b.label);
        if (first >= 0 && second >= 0) return first - second;
        if (first >= 0) return -1;
        if (second >= 0) return 1;
        return a.label.localeCompare(b.label, "ko-KR");
      },
    );
  }, [instructors, scheduleImportFiles]);

  const latestAssistantImports = useMemo(() => {
    const latest = new Map<string, ScheduleImportFileRecord>();
    const assistantInstructors = new Set(
      schedules
        .filter((schedule) => schedule.kind === "assistant")
        .map((schedule) => schedule.instructor),
    );
    scheduleImportFiles.forEach((record) => {
      record.instructors.forEach((instructor) => {
        if (
          (record.scheduleKinds.includes("assistant") ||
            assistantInstructors.has(instructor)) &&
          !latest.has(instructor)
        ) {
          latest.set(instructor, record);
        }
      });
    });
    return Array.from(latest, ([label, record]) => ({ label, record })).sort(
      (a, b) => a.label.localeCompare(b.label, "ko-KR"),
    );
  }, [scheduleImportFiles, schedules]);
  const canEdit = (schedule: Schedule) =>
    canManageSchedule(access, schedule, schedules);

  function showSyncError(error: unknown, fallback: string) {
    setSyncMessage(error instanceof Error ? error.message : fallback);
  }

  async function saveProfileAccess(
    profileId: string,
    role: StaffRole,
    instructorName: string,
  ) {
    if (!isAdmin || !instructorName || isSavingAccess) return;
    setIsSavingAccess(true);
    setAccessManagerError("");
    try {
      const saved = await updateRemoteProfileAccess(
        profileId,
        role,
        instructorName,
      );
      setManagedProfiles((profiles) =>
        profiles.map((profile) =>
          profile.id === saved.id ? saved : profile,
        ),
      );
      setSyncMessage(`${instructorName} 강사의 계정 권한을 저장했습니다.`);
    } catch (error) {
      setAccessManagerError(
        error instanceof Error
          ? error.message
          : "계정 권한을 저장하지 못했습니다.",
      );
    } finally {
      setIsSavingAccess(false);
    }
  }

  async function persistInstructorConfiguration(
    nextOrder: string[],
    nextColors: Record<string, string>,
  ) {
    if (!isSupabaseConfigured || !isAdmin) return;
    setIsSyncing(true);
    try {
      await saveRemoteInstructors(
        nextOrder.map((name, index) => ({
          name,
          color: instructorColor(name, nextColors),
          sortOrder: index,
        })),
      );
      setSyncMessage("강사 설정이 서버에 저장되었습니다.");
    } catch (error) {
      showSyncError(error, "강사 설정을 저장하지 못했습니다.");
    } finally {
      setIsSyncing(false);
    }
  }

  async function persistWorkspaceSettings(
    nextKindColors: Record<ScheduleKind, string>,
    nextLectureKeywords: string[],
    nextLectureKeywordColors: Record<string, string>,
  ) {
    if (!isSupabaseConfigured || !isAdmin) return;
    setIsSyncing(true);
    try {
      await saveRemoteWorkspaceSettings({
        kindColors: nextKindColors,
        lectureKeywords: nextLectureKeywords,
        lectureKeywordColors: nextLectureKeywordColors,
      });
      setSyncMessage("공용 화면 설정이 서버에 저장되었습니다.");
    } catch (error) {
      showSyncError(error, "공용 화면 설정을 저장하지 못했습니다.");
    } finally {
      setIsSyncing(false);
    }
  }

  const lectureTopicOptions = useMemo(
    () => buildLectureTopicOptions(schedules),
    [schedules],
  );
  const hasInvalidDateRange = Boolean(
    dateFilterStart && dateFilterEnd && dateFilterStart > dateFilterEnd,
  );

  const {
    filteredSchedules,
    kindCounts,
    statusCounts,
    assistantCounts,
    lectureTopicCounts,
  } = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("ko-KR");
    const instructorAndSearchSchedules = accessibleSchedules.filter((schedule) => {
      if (
        appRole !== "assistant" &&
        instructorFilter !== "all" &&
        schedule.instructor !== instructorFilter
      ) {
        return false;
      }
      if (
        !isScheduleWithinDateRange(
          schedule,
          dateFilterStart,
          dateFilterEnd,
        )
      ) {
        return false;
      }
      if (!query) return true;
      return [
        schedule.instructor,
        schedule.region,
        schedule.venue,
        schedule.topic,
        schedule.note,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("ko-KR")
        .includes(query);
    });
    const passesAssistantFilter = (schedule: Schedule) => {
      if (
        assistantFilters.length === FILTERABLE_ASSISTANT_STATUSES.length
      ) {
        return true;
      }
      const assignment = assistantAssignmentStatus(
        schedule,
        accessibleSchedules,
      );
      if (assignment === null || assignment === "not_required") return true;
      return assistantFilters.includes(assignment);
    };
    const passesLectureTopicFilter = (schedule: Schedule) =>
      schedule.kind !== "lecture" ||
      !excludedLectureTopics.includes(lectureTopicKey(schedule.topic));
    const kindCountSource = instructorAndSearchSchedules.filter(
      (schedule) =>
        statusFilters.includes(schedule.status) &&
        passesAssistantFilter(schedule) &&
        passesLectureTopicFilter(schedule),
    );
    const statusCountSource = instructorAndSearchSchedules.filter(
      (schedule) =>
        kindFilters.includes(schedule.kind) &&
        passesAssistantFilter(schedule) &&
        passesLectureTopicFilter(schedule),
    );
    const assistantCountSource = instructorAndSearchSchedules.filter(
      (schedule) =>
        kindFilters.includes(schedule.kind) &&
        statusFilters.includes(schedule.status) &&
        passesLectureTopicFilter(schedule),
    );
    const lectureTopicCountSource = instructorAndSearchSchedules.filter(
      (schedule) =>
        schedule.kind === "lecture" &&
        statusFilters.includes(schedule.status) &&
        passesAssistantFilter(schedule),
    );
    return {
      filteredSchedules: instructorAndSearchSchedules.filter(
        (schedule) =>
          kindFilters.includes(schedule.kind) &&
          statusFilters.includes(schedule.status) &&
          passesAssistantFilter(schedule) &&
          passesLectureTopicFilter(schedule),
      ),
      kindCounts: Object.fromEntries(
        (Object.keys(KIND_META) as ScheduleKind[]).map((kind) => [
          kind,
          kindCountSource.filter((schedule) => schedule.kind === kind).length,
        ]),
      ) as Record<ScheduleKind, number>,
      statusCounts: Object.fromEntries(
        (Object.keys(STATUS_META) as ScheduleStatus[]).map((status) => [
          status,
          statusCountSource.filter((schedule) => schedule.status === status)
            .length,
        ]),
      ) as Record<ScheduleStatus, number>,
      assistantCounts: Object.fromEntries(
        FILTERABLE_ASSISTANT_STATUSES.map((status) => [
          status,
          assistantCountSource.filter(
            (schedule) =>
              assistantAssignmentStatus(schedule, accessibleSchedules) === status,
          ).length,
        ]),
      ) as Record<AssistantAssignmentStatus, number>,
      lectureTopicCounts: Object.fromEntries(
        lectureTopicOptions.map((option) => [
          option.key,
          lectureTopicCountSource.filter(
            (schedule) => lectureTopicKey(schedule.topic) === option.key,
          ).length,
        ]),
      ) as Record<string, number>,
    };
  }, [
    appRole,
    assistantFilters,
    dateFilterEnd,
    dateFilterStart,
    excludedLectureTopics,
    instructorFilter,
    kindFilters,
    accessibleSchedules,
    lectureTopicOptions,
    searchQuery,
    statusFilters,
  ]);

  const groupedCalendarSchedules = useMemo(
    () => groupLinkedAssistantSchedules(filteredSchedules),
    [filteredSchedules],
  );

  const dayAgendaSchedules = useMemo(
    () =>
      dayAgenda
        ? schedulesForDate(
            filteredSchedules,
            dayAgenda.date,
            visibleInstructors,
          )
        : [],
    [dayAgenda, filteredSchedules, visibleInstructors],
  );

  const detailSchedule = useMemo(
    () =>
      detailScheduleId
        ? accessibleSchedules.find(
            (schedule) => schedule.id === detailScheduleId,
          ) || null
        : null,
    [accessibleSchedules, detailScheduleId],
  );

  const calendarEvents = useMemo<EventInput[]>(
    () =>
      groupedCalendarSchedules.map((schedule) => {
        const meta = KIND_META[schedule.kind];
        const isAllDay = !schedule.startTime || !schedule.endTime;
        const assistantStatus = assistantAssignmentStatus(
          schedule,
          accessibleSchedules,
        );
        const assistantNames = assignedAssistantNames(
          schedule,
          accessibleSchedules,
        );
        return {
          id: schedule.id,
          title: [
            schedule.instructor,
            schedule.topic || meta.label,
            regionText(schedule),
          ]
            .filter(Boolean)
            .join(" · "),
          start: isAllDay
            ? schedule.date
            : `${schedule.date}T${schedule.startTime}:00`,
          end: isAllDay
            ? undefined
            : `${schedule.date}T${schedule.endTime}:00`,
          allDay: isAllDay,
          backgroundColor: instructorColor(schedule.instructor, instructorColors),
          borderColor: "transparent",
          textColor: "#ffffff",
          offRank: schedule.kind === "off" ? 1 : 0,
          instructorRank: visibleInstructors.indexOf(schedule.instructor),
          editable: canManageSchedule(access, schedule, schedules),
          classNames: [
            `schedule-${schedule.kind}`,
            `schedule-${schedule.status}`,
            ...(bulkSelectedScheduleIds.includes(schedule.id)
              ? ["bulk-selected-schedule"]
              : []),
          ],
          extendedProps: {
            schedule,
            courseColor: lectureClassificationColor(
              schedule,
              accessibleSchedules,
              lectureKeywords,
              lectureKeywordColors,
              kindColors[schedule.kind],
            ),
            assistantStatus,
            assistantNames,
          },
        };
      }),
    [
      access,
      accessibleSchedules,
      bulkSelectedScheduleIds,
      groupedCalendarSchedules,
      instructorColors,
      visibleInstructors,
      kindColors,
      lectureKeywordColors,
      lectureKeywords,
      schedules,
    ],
  );

  const todaySchedules = schedulesForDate(
    filteredSchedules,
    TODAY,
    visibleInstructors,
  ).filter(
      (item) =>
        item.kind !== "off" &&
        item.status !== "cancelled",
    );
  const weekRange = currentWeekRange(TODAY);
  const weekCount = filteredSchedules.filter(
    (item) =>
      item.kind !== "off" &&
      item.status !== "cancelled" &&
      item.date >= weekRange.start &&
      item.date <= weekRange.end,
  ).length;

  const mobileSelectedSchedules = useMemo(
    () =>
      schedulesForDate(
        groupedCalendarSchedules,
        mobileSelectedDate,
        visibleInstructors,
      ),
    [groupedCalendarSchedules, mobileSelectedDate, visibleInstructors],
  );

  function changeView(view: CalendarView) {
    setCalendarView(view);
    calendarRef.current
      ?.getApi()
      .changeView(calendarDisplayView(view, isMobileLayout));
  }

  function showCurrentWeek() {
    calendarRef.current?.getApi().gotoDate(TODAY);
    setMobileSelectedDate(TODAY);
    changeView("timeGridWeek");
  }

  function showToday() {
    setMobileSelectedDate(TODAY);
    calendarRef.current?.getApi().today();
  }

  function handleCalendarTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    if (!isMobileLayout || event.touches.length !== 1) return;
    const touch = event.touches[0];
    calendarTouchRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      moved: false,
    };
  }

  function handleCalendarTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    const gesture = calendarTouchRef.current;
    const touch = event.touches[0];
    if (!isMobileLayout || !gesture || !touch || gesture.moved) return;
    if (
      isScrollGesture(
        { x: gesture.startX, y: gesture.startY },
        { x: touch.clientX, y: touch.clientY },
      )
    ) {
      gesture.moved = true;
      suppressCalendarClickUntilRef.current =
        Date.now() + MOBILE_CLICK_SUPPRESSION_MS;
    }
  }

  function handleCalendarTouchEnd() {
    if (calendarTouchRef.current?.moved) {
      suppressCalendarClickUntilRef.current =
        Date.now() + MOBILE_CLICK_SUPPRESSION_MS;
    }
    calendarTouchRef.current = null;
  }

  function ignoreCalendarClick(event: MouseEvent) {
    if (
      !isMobileLayout ||
      !shouldSuppressTap(suppressCalendarClickUntilRef.current)
    ) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function handleInstructorDragEnd(event: DragEndEvent) {
    if (!isAdmin || !event.over || event.active.id === event.over.id) return;
    const oldIndex = instructors.indexOf(String(event.active.id));
    const newIndex = instructors.indexOf(String(event.over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const nextOrder = arrayMove(instructors, oldIndex, newIndex);
    setInstructorOrder(nextOrder);
    void persistInstructorConfiguration(nextOrder, instructorColors);
  }

  function closeInstructorAdd() {
    if (isAddingInstructor) return;
    setIsInstructorAddOpen(false);
    setNewInstructorName("");
    setInstructorAddError("");
  }

  async function addInstructor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin || isAddingInstructor) return;

    const name = normalizeInstructorName(newInstructorName);
    if (!name) {
      setInstructorAddError("강사명을 입력하세요.");
      return;
    }
    if (instructorNameExists(instructors, name)) {
      setInstructorAddError("이미 등록된 강사명입니다.");
      return;
    }

    const nextOrder = [...instructors, name];
    const nextColors = distributeInstructorColors(
      nextOrder,
      instructorColors,
    );
    setIsAddingInstructor(true);
    setInstructorAddError("");

    if (isSupabaseConfigured) setIsSyncing(true);
    try {
      if (isSupabaseConfigured) {
        await saveRemoteInstructors([
          {
            name,
            color: instructorColor(name, nextColors),
            sortOrder: nextOrder.length - 1,
          },
        ]);
      }
      setInstructorOrder(nextOrder);
      setInstructorColors(nextColors);
      setIsInstructorAddOpen(false);
      setNewInstructorName("");
      setSyncMessage(`${name} 강사가 추가되었습니다.`);
    } catch (error) {
      setInstructorAddError("강사를 추가하지 못했습니다.");
      showSyncError(error, "강사를 추가하지 못했습니다.");
    } finally {
      setIsAddingInstructor(false);
      if (isSupabaseConfigured) setIsSyncing(false);
    }
  }

  async function deleteInstructor(instructor: string) {
    if (!isAdmin) return;
    const impact = instructorDeletionImpact(schedules, instructor);
    const detail = impact.totalScheduleCount
      ? [
          `해당 강사의 일정 ${impact.directScheduleCount}건`,
          impact.linkedAssistantCount
            ? `연결된 다른 강사의 보조강의 ${impact.linkedAssistantCount}건`
            : "",
          `총 ${impact.totalScheduleCount}건이 함께 삭제됩니다.`,
        ]
          .filter(Boolean)
          .join("\n")
      : "등록된 일정은 없습니다.";
    if (
      !window.confirm(
        `${instructor} 강사를 삭제할까요?\n\n${detail}\n삭제한 내용은 복구할 수 없습니다.`,
      )
    ) {
      return;
    }

    if (isSupabaseConfigured) {
      setIsSyncing(true);
      try {
        await deleteRemoteInstructor(instructor);
        setSyncMessage(`${instructor} 강사와 관련 일정을 삭제했습니다.`);
      } catch (error) {
        showSyncError(error, "강사를 삭제하지 못했습니다.");
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    }

    const deletedIds = new Set(impact.scheduleIds);
    setSchedules((items) => removeInstructorSchedules(items, instructor));
    setInstructorOrder((items) =>
      items.filter((item) => item !== instructor),
    );
    setInstructorColors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([name]) => name !== instructor),
      ),
    );
    setInstructorFilter((current) =>
      current === instructor ? "all" : current,
    );
    setBulkSelectedScheduleIds((current) =>
      current.filter((id) => !deletedIds.has(id)),
    );
    if (editorSchedule && deletedIds.has(editorSchedule.id)) {
      setIsEditorOpen(false);
      setEditorSchedule(null);
    }
    if (detailScheduleId && deletedIds.has(detailScheduleId)) {
      setDetailScheduleId(null);
    }
  }

  function openNewSchedule(date = TODAY, startTime?: string) {
    if (!canRegister) return;
    const preferredInstructor =
      activeInstructor ||
      (instructorFilter !== "all" ? instructorFilter : instructors[0] || "");
    const schedule = emptySchedule(date, preferredInstructor);
    setDayAgenda(null);
    setDetailScheduleId(null);
    setEditorSchedule(
      startTime
        ? {
            ...schedule,
            startTime,
            endTime: addMinutesToTime(startTime, 60),
            session: deriveSession(startTime),
          }
        : schedule,
    );
    setIsBulkSelectionMode(false);
    setBulkSelectedDates([]);
    setBulkSelectedScheduleIds([]);
    setBulkEditorDates(null);
    setIsEditorOpen(true);
  }

  function openExistingScheduleEditor(schedule: Schedule) {
    setDayAgenda(null);
    setDetailScheduleId(null);
    setEditorSchedule(schedule);
    setBulkEditorDates(null);
    setIsEditorOpen(true);
  }

  function openDuplicateScheduleEditor(schedule: Schedule) {
    const draft = duplicateScheduleDraft(schedule);
    if (!canCreateSchedule(access, draft, schedules)) return;
    setDayAgenda(null);
    setDetailScheduleId(null);
    setEditorSchedule(draft);
    setBulkEditorDates(null);
    setIsEditorOpen(true);
  }

  function openDayScheduleAgenda(date: string, suggestedStartTime?: string) {
    setMobileSelectedDate(date);
    setDetailScheduleId(null);
    setDayAgenda({ date, suggestedStartTime });
  }

  function openScheduleForVisibleDate() {
    const calendarDate = calendarRef.current?.getApi().getDate();
    openNewSchedule(registrationDate({
      view: calendarView,
      mobile: isMobileLayout,
      mobileSelectedDate,
      calendarDate: calendarDate ? isoFromLocalDate(calendarDate) : undefined,
      today: TODAY,
    }));
  }

  function toggleBulkDate(date: string) {
    setBulkSelectedDates((current) =>
      current.includes(date)
        ? current.filter((item) => item !== date)
        : [...current, date].sort(),
    );
  }

  function toggleBulkSelectionMode() {
    if (!canRegister) return;
    if (isBulkSelectionMode) {
      setBulkSelectedDates([]);
      setBulkSelectedScheduleIds([]);
      setIsBulkSelectionMode(false);
      setMobileSelectedDate(TODAY);
      return;
    }
    setMobileSelectedDate(TODAY);
    setIsBulkSelectionMode(true);
  }

  function openBulkScheduleEditor() {
    if (!canRegister || bulkSelectedDates.length === 0) return;
    const preferredInstructor =
      activeInstructor ||
      (instructorFilter !== "all" ? instructorFilter : instructors[0] || "");
    setEditorSchedule(emptySchedule(bulkSelectedDates[0], preferredInstructor));
    setBulkEditorDates([...bulkSelectedDates]);
    setIsEditorOpen(true);
  }

  function handleScheduleClick(schedule: Schedule) {
    if (isBulkSelectionMode) {
      if (
        schedule.kind === "lecture" &&
        schedule.status !== "cancelled" &&
        canEdit(schedule)
      ) {
        setBulkSelectedScheduleIds((current) =>
          current.includes(schedule.id)
            ? current.filter((item) => item !== schedule.id)
            : [...current, schedule.id],
        );
      } else {
        toggleBulkDate(schedule.date);
      }
      return;
    }
    setDayAgenda(null);
    setDetailScheduleId(schedule.id);
  }

  function openAssistantForLecture(lecture: Schedule) {
    if (
      appRole === "assistant" ||
      !canManageSchedule(access, lecture, schedules)
    ) {
      return;
    }
    const preferredInstructor =
      (activeInstructor && activeInstructor !== lecture.instructor
        ? activeInstructor
        : undefined) ||
      (instructorFilter !== "all" && instructorFilter !== lecture.instructor
        ? instructorFilter
        : undefined) ||
      instructors.find((instructor) => instructor !== lecture.instructor) ||
      activeInstructor ||
      lecture.instructor;
    setDayAgenda(null);
    setDetailScheduleId(null);
    setEditorSchedule(
      assistantDraftFromLecture(lecture, preferredInstructor),
    );
    setBulkEditorDates(null);
    setIsEditorOpen(true);
  }

  function handleEventClick(info: EventClickArg) {
    if (ignoreCalendarClick(info.jsEvent)) return;
    const schedule = schedules.find((item) => item.id === info.event.id);
    if (schedule) handleScheduleClick(schedule);
  }

  function handleDateClick(info: DateClickArg) {
    if (ignoreCalendarClick(info.jsEvent)) return;
    const date = info.dateStr.slice(0, 10);
    if (isBulkSelectionMode) {
      toggleBulkDate(date);
      return;
    }
    openDayScheduleAgenda(
      date,
      info.allDay ? undefined : timeFromLocalDate(info.date),
    );
  }

  function handleDatesSet(info: DatesSetArg) {
    setCalendarTitle(info.view.title);
    const logicalView = logicalCalendarView(info.view.type);
    if (logicalView) setCalendarView(logicalView);
  }

  async function saveSchedule(schedule: Schedule) {
    const nextSchedule: Schedule = {
      ...schedule,
      id: schedule.id || crypto.randomUUID(),
      session: schedule.session || deriveSession(schedule.startTime),
      assistantRequired:
        schedule.kind === "lecture" && schedule.assistantRequired,
      modifiedAt: new Date().toISOString(),
    };
    const isNewSchedule = !schedule.id;
    if (hasDuplicateActiveAssistantAssignment(nextSchedule, schedules)) {
      setSyncMessage(
        `${nextSchedule.instructor} 강사는 이미 선택한 본강의에 배정되어 있습니다.`,
      );
      return;
    }
    const permitted = isNewSchedule
      ? canCreateSchedule(access, nextSchedule, schedules)
      : canManageSchedule(access, schedule, schedules);
    if (!permitted) {
      setSyncMessage("이 일정을 저장할 권한이 없습니다.");
      return;
    }

    if (isSupabaseConfigured) {
      setIsSyncing(true);
      try {
        if (isAdmin) {
          await saveRemoteInstructors([
            {
              name: nextSchedule.instructor,
              color: instructorColor(nextSchedule.instructor, instructorColors),
              sortOrder: Math.max(instructors.indexOf(nextSchedule.instructor), 0),
            },
          ]);
        }
        const saved =
          appRole === "assistant"
            ? await updateRemoteSchedule(nextSchedule)
            : (await saveRemoteSchedules([nextSchedule]))[0];
        setSchedules((items) => {
          const exists = items.some((item) => item.id === saved.id);
          return exists
            ? items.map((item) => (item.id === saved.id ? saved : item))
            : [...items, saved];
        });
        setSyncMessage("일정이 서버에 저장되었습니다.");
      } catch (error) {
        showSyncError(error, "일정을 저장하지 못했습니다.");
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    } else {
      setSchedules((items) => {
        const exists = items.some((item) => item.id === nextSchedule.id);
        return exists
          ? items.map((item) =>
              item.id === nextSchedule.id ? nextSchedule : item,
            )
          : [...items, nextSchedule];
      });
    }
    setIsEditorOpen(false);
    setBulkEditorDates(null);
  }

  async function saveBulkSchedules(
    template: Schedule,
    dates: string[],
    parentScheduleIds: Record<string, string>,
  ) {
    if (!canRegister) return;
    const created = dates.reduce<Schedule[]>((items, date) => {
      const parentScheduleId = parentScheduleIds[date];
      const parentLecture = schedules.find(
        (item) => item.id === parentScheduleId && item.kind === "lecture",
      );
      if (template.kind === "assistant" && !parentLecture) return items;

      const nextSchedule: Schedule = parentLecture
        ? {
            ...template,
            id: crypto.randomUUID(),
            date,
            startTime: parentLecture.startTime,
            endTime: parentLecture.endTime,
            region: parentLecture.region,
            venue: parentLecture.venue,
            session:
              parentLecture.session || deriveSession(parentLecture.startTime),
            topic: parentLecture.topic,
            status: parentLecture.status,
            parentScheduleId: parentLecture.id,
            assistantRequired: false,
            modifiedAt: new Date().toISOString(),
          }
        : {
            ...template,
            id: crypto.randomUUID(),
            date,
            parentScheduleId: undefined,
            session: template.session || deriveSession(template.startTime),
            assistantRequired:
              template.kind === "lecture" && template.assistantRequired,
            modifiedAt: new Date().toISOString(),
          };
      if (
        hasDuplicateActiveAssistantAssignment(nextSchedule, [
          ...schedules,
          ...items,
        ])
      ) {
        return items;
      }
      return [...items, nextSchedule];
    }, []);

    if (created.length === 0) {
      setSyncMessage("이미 배정된 보조강사 일정이거나 등록할 일정이 없습니다.");
      return;
    }

    if (isSupabaseConfigured) {
      setIsSyncing(true);
      try {
        if (isAdmin && created[0]) {
          await saveRemoteInstructors([
            {
              name: created[0].instructor,
              color: instructorColor(created[0].instructor, instructorColors),
              sortOrder: Math.max(instructors.indexOf(created[0].instructor), 0),
            },
          ]);
        }
        const saved = await saveRemoteSchedules(created);
        setSchedules((items) => [...items, ...saved]);
        setSyncMessage(`${saved.length}개 일정이 서버에 저장되었습니다.`);
      } catch (error) {
        showSyncError(error, "여러 일정을 저장하지 못했습니다.");
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    } else {
      setSchedules((items) => [...items, ...created]);
    }
    setIsEditorOpen(false);
    setBulkEditorDates(null);
    setBulkSelectedDates([]);
    setBulkSelectedScheduleIds([]);
    setIsBulkSelectionMode(false);
  }

  async function updateBulkAssistantRequirement(required: boolean) {
    const updates = schedules
      .filter(
        (schedule) =>
          bulkSelectedScheduleIds.includes(schedule.id) &&
          schedule.kind === "lecture" &&
          schedule.status !== "cancelled" &&
          canEdit(schedule),
      )
      .map((schedule) => ({
        ...schedule,
        assistantRequired: required,
        modifiedAt: new Date().toISOString(),
      }));
    if (updates.length === 0) return;

    if (isSupabaseConfigured) {
      setIsSyncing(true);
      try {
        const saved = await saveRemoteSchedules(updates);
        const savedById = new Map(saved.map((schedule) => [schedule.id, schedule]));
        setSchedules((items) =>
          items.map((item) => savedById.get(item.id) || item),
        );
        setSyncMessage(
          `${saved.length}개 본강의를 ${
            required ? "보조 필요" : "보조 불필요"
          }로 변경했습니다.`,
        );
      } catch (error) {
        showSyncError(error, "보조강사 상태를 일괄 변경하지 못했습니다.");
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    } else {
      const updateIds = new Set(updates.map((schedule) => schedule.id));
      const updatesById = new Map(
        updates.map((schedule) => [schedule.id, schedule]),
      );
      setSchedules((items) =>
        items.map((item) =>
          updateIds.has(item.id) ? updatesById.get(item.id) || item : item,
        ),
      );
    }
    setBulkSelectedScheduleIds([]);
  }

  async function deleteSchedule(schedule: Schedule) {
    if (!canManageSchedule(access, schedule, schedules)) return;
    if (
      !window.confirm(
        `${schedule.topic || KIND_META[schedule.kind].label} 일정을 삭제할까요?`,
      )
    ) {
      return;
    }
    if (isSupabaseConfigured) {
      setIsSyncing(true);
      try {
        await deleteRemoteSchedule(schedule.id);
        setSchedules((items) =>
          removeScheduleWithLinkedAssistants(items, schedule.id),
        );
        setSyncMessage("일정 변경이 서버에 반영되었습니다.");
      } catch (error) {
        showSyncError(error, "일정을 삭제하지 못했습니다.");
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    } else {
      setSchedules((items) =>
        removeScheduleWithLinkedAssistants(items, schedule.id),
      );
    }
    setDetailScheduleId(null);
    setIsEditorOpen(false);
  }

  async function parseWorkbook(file: File) {
    setIsParsing(true);
    setImportMode("schedule");
    setImportCandidates([]);
    setAssistantImportDirectives([]);
    setAssistantImportOperations([]);
    setImportFileName(file.name);
    setImportSourceFile(file);
    setImportMessage("일정표 구조와 날짜 형식을 확인하고 있습니다.");

    try {
      const ExcelJS = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      const buffer = await file.arrayBuffer();
      await workbook.xlsx.load(buffer);

      const calendarSheets = workbook.worksheets.flatMap((worksheet) => {
        const rows = Array.from({ length: worksheet.rowCount }, (_, rowIndex) =>
          Array.from(
            { length: 7 },
            (_, columnIndex) =>
              worksheet.getCell(rowIndex + 1, columnIndex + 1).value,
          ),
        );
        return isAssistantAssignmentCalendar(rows, importYear)
          ? [{ worksheet, rows }]
          : [];
      });

      if (calendarSheets.length > 0) {
        const directives = calendarSheets.flatMap(({ worksheet, rows }) =>
          parseAssistantCalendarSheet(rows, worksheet.name, importYear),
        );
        const operations = planAssistantAssignmentImport(
          directives,
          schedules,
          instructors,
        );
        const mutationCount = operations.filter(
          (item) => item.action === "add" || item.action === "remove",
        ).length;
        const reviewCount = operations.filter(
          (item) => item.action === "review",
        ).length;

        setImportMode("assistant");
        setAssistantImportDirectives(directives);
        setAssistantImportOperations(operations);
        setImportMessage(
          `${calendarSheets.length}개 시트에서 ${directives.length}개 강의를 확인했습니다. 변경 ${mutationCount}건 · 확인 필요 ${reviewCount}건`,
        );
        return;
      }

      const parsed: ImportCandidate[] = [];

      workbook.eachSheet((worksheet) => {
        let headerRowNumber = 0;
        const headers = new Map<string, number>();

        for (let rowNumber = 1; rowNumber <= Math.min(10, worksheet.rowCount); rowNumber += 1) {
          const row = worksheet.getRow(rowNumber);
          const rowValues: string[] = [];
          row.eachCell({ includeEmpty: true }, (cell) => {
            rowValues.push(readCellText(cell.value));
          });
          if (rowValues.includes("날짜") && rowValues.includes("강사")) {
            headerRowNumber = rowNumber;
            row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
              headers.set(readCellText(cell.value).replace(/\s/g, ""), columnNumber);
            });
            break;
          }
        }

        if (!headerRowNumber) {
          parsed.push({
            key: `${worksheet.name}-header`,
            rowNumber: 0,
            sheetName: worksheet.name,
            action: "error",
            message: "날짜와 강사 열을 찾지 못했습니다.",
          });
          return;
        }

        const column = (label: string) => {
          const normalized = label.replace(/\s/g, "");
          const direct = headers.get(normalized);
          if (direct) return direct;
          for (const [header, index] of headers) {
            if (header.includes(normalized)) return index;
          }
          return 0;
        };

        const dateColumn = column("날짜");
        const instructorColumn = column("강사");
        const regionColumn = column("지역");
        const venueColumn = column("장소");
        const sessionColumn = column("전/후");
        const timeColumn = column("강연시간");
        const noteColumn = column("비고");

        for (
          let rowNumber = headerRowNumber + 1;
          rowNumber <= worksheet.rowCount;
          rowNumber += 1
        ) {
          const row = worksheet.getRow(rowNumber);
          const rawDate = row.getCell(dateColumn).value;
          const instructor = readCellText(row.getCell(instructorColumn).value);
          const date = parseExcelDate(rawDate, importYear);
          const rawTime = readCellText(row.getCell(timeColumn).value);
          const timeRange = parseTimeRange(rawTime);

          if (!date && !instructor && !rawTime) continue;
          if (!date || !instructor) {
            parsed.push({
              key: `${worksheet.name}-${rowNumber}`,
              rowNumber,
              sheetName: worksheet.name,
              action: "error",
              message: !date ? "날짜를 읽을 수 없습니다." : "강사명이 비어 있습니다.",
            });
            continue;
          }

          const region = readCellText(row.getCell(regionColumn).value);
          const rawVenue = readCellText(row.getCell(venueColumn).value);
          const rawSession = readCellText(row.getCell(sessionColumn).value);
          const rawNote = readCellText(row.getCell(noteColumn).value);
          const rowTextValues: string[] = [];
          row.eachCell({ includeEmpty: false }, (cell) => {
            rowTextValues.push(readCellText(cell.value));
          });
          const { cancelled, pending, status } = importedScheduleState(
            rawNote,
            rawVenue,
          );
          const importedKind = classifyExcelKind(
            rowTextValues,
            lectureKeywords,
          );
          const sourceNote = [
            pending && rawVenue ? `원본 장소 표기: ${rawVenue}` : "",
            cancelled && rawVenue ? rawVenue : "",
          ]
            .filter(Boolean)
            .join(" · ");

          const schedule: Schedule = {
            id: "",
            date,
            startTime: timeRange?.startTime,
            endTime: timeRange?.endTime,
            instructor,
            region: region || undefined,
            venue: pending && rawVenue.includes("연기") ? undefined : rawVenue || undefined,
            session: rawSession || deriveSession(timeRange?.startTime),
            topic: rawNote || undefined,
            kind: importedKind,
            status,
            note: sourceNote || undefined,
            assistantRequired: importedKind === "lecture",
            arrivalMinutes: timeRange ? 30 : 0,
            source: "excel",
            modifiedAt: new Date().toISOString(),
          };

          parsed.push(
            classifyImportCandidate(schedule, schedules, {
              key: `${worksheet.name}-${rowNumber}`,
              rowNumber,
              sheetName: worksheet.name,
            }),
          );
        }
      });

      setImportCandidates(parsed);
      const validCount = parsed.filter((item) => item.action !== "error").length;
      setImportMessage(
        `${workbook.worksheets.length}개 시트에서 ${validCount}개 일정을 확인했습니다.`,
      );
    } catch (error) {
      setImportCandidates([]);
      setAssistantImportDirectives([]);
      setAssistantImportOperations([]);
      setImportSourceFile(null);
      setImportMessage(
        error instanceof Error
          ? `파일을 읽지 못했습니다: ${error.message}`
          : "파일을 읽지 못했습니다.",
      );
    } finally {
      setIsParsing(false);
    }
  }

  function applyLectureKeywords(nextKeywords: string[]) {
    const normalizedKeywords = normalizeLectureKeywords(nextKeywords);
    const nextKeywordColors = ensureLectureKeywordColors(
      normalizedKeywords,
      lectureKeywordColors,
    );
    const classificationRepair = promoteImportedLectureClassifications(
      schedules,
      normalizedKeywords,
    );
    setLectureKeywords(normalizedKeywords);
    setLectureKeywordColors(nextKeywordColors);
    if (classificationRepair.promotedSchedules.length > 0) {
      setSchedules(classificationRepair.schedules);
    }
    if (isSupabaseConfigured && isAdmin) {
      setIsSyncing(true);
      void Promise.all([
        saveRemoteWorkspaceSettings({
          kindColors,
          lectureKeywords: normalizedKeywords,
          lectureKeywordColors: nextKeywordColors,
        }),
        saveRemoteSchedules(classificationRepair.promotedSchedules),
      ])
        .then(([, savedSchedules]) => {
          if (savedSchedules.length > 0) {
            const savedById = new Map(
              savedSchedules.map((schedule) => [schedule.id, schedule]),
            );
            setSchedules((current) =>
              current.map(
                (schedule) => savedById.get(schedule.id) || schedule,
              ),
            );
            setSyncMessage(
              `${savedSchedules.length}개 기존 엑셀 일정을 본강의로 다시 분류했습니다.`,
            );
          } else {
            setSyncMessage("공용 화면 설정이 서버에 저장되었습니다.");
          }
        })
        .catch((error: unknown) => {
          showSyncError(error, "본강의 판별 항목을 저장하지 못했습니다.");
        })
        .finally(() => setIsSyncing(false));
    }
    setImportCandidates((current) =>
      current.map((candidate) => {
        if (!candidate.schedule) return candidate;
        const kind = classifyExcelKind(
          [
            candidate.schedule.topic || "",
            candidate.schedule.region || "",
            candidate.schedule.venue || "",
            candidate.schedule.session || "",
            candidate.schedule.note || "",
          ],
          normalizedKeywords,
        );
        const schedule = {
          ...candidate.schedule,
          kind,
          assistantRequired:
            kind === "lecture"
              ? candidate.schedule.kind === "lecture"
                ? candidate.schedule.assistantRequired
                : true
              : false,
        };
        return classifyImportCandidate(
          schedule,
          classificationRepair.schedules,
          {
            key: candidate.key,
            rowNumber: candidate.rowNumber,
            sheetName: candidate.sheetName,
          },
        );
      }),
    );
    if (importCandidates.length > 0) {
      setImportMessage(
        "본강의 판별 항목을 변경하고 가져오기 결과를 다시 계산했습니다.",
      );
    }
  }

  function addLectureKeyword() {
    const keyword = lectureKeywordInput.trim();
    if (!keyword) return;
    const normalizedKeyword = keyword.toLocaleLowerCase("ko-KR");
    if (
      lectureKeywords.some(
        (item) => item.toLocaleLowerCase("ko-KR") === normalizedKeyword,
      )
    ) {
      setLectureKeywordInput("");
      return;
    }
    applyLectureKeywords([...lectureKeywords, keyword]);
    setLectureKeywordInput("");
  }

  function removeLectureKeyword(keyword: string) {
    applyLectureKeywords(
      lectureKeywords.filter((item) => item !== keyword),
    );
  }

  function changeLectureKeywordColor(keyword: string, color: string) {
    const nextKeywordColors = {
      ...lectureKeywordColors,
      [lectureKeywordColorKey(keyword)]: color,
    };
    setLectureKeywordColors(nextKeywordColors);
    void persistWorkspaceSettings(
      kindColors,
      lectureKeywords,
      nextKeywordColors,
    );
  }

  async function applyAssistantImport() {
    const operations = planAssistantAssignmentImport(
      assistantImportDirectives,
      schedules,
      instructors,
    );
    setAssistantImportOperations(operations);

    const additionKeys = new Set<string>();
    const additions = operations.flatMap((item) => {
      if (
        item.action !== "add" ||
        !item.parentScheduleId ||
        !item.assistantName
      ) {
        return [];
      }
      const parent = schedules.find(
        (schedule) =>
          schedule.id === item.parentScheduleId &&
          schedule.kind === "lecture" &&
          schedule.status !== "cancelled",
      );
      const additionKey = `${item.parentScheduleId}|${item.assistantName}`;
      if (!parent || additionKeys.has(additionKey)) return [];
      additionKeys.add(additionKey);
      return [
        {
          ...assistantDraftFromLecture(
            parent,
            item.assistantName,
            new Date().toISOString(),
          ),
          id: crypto.randomUUID(),
          source: "excel" as const,
        },
      ];
    });
    const removalIds = Array.from(
      new Set(
        operations.flatMap((item) =>
          item.action === "remove" && item.scheduleId ? [item.scheduleId] : [],
        ),
      ),
    );

    if (additions.length === 0 && removalIds.length === 0) {
      setImportMessage(
        "적용할 보조강사 변경이 없습니다. 확인 필요 항목은 수정하지 않았습니다.",
      );
      return;
    }

    if (isSupabaseConfigured) {
      setIsSyncing(true);
      try {
        await saveRemoteSchedules(additions);
        await Promise.all(removalIds.map((id) => deleteRemoteSchedule(id)));
        if (currentProfile) {
          await hydrateRemoteWorkspace(currentProfile.id);
        }
        setSyncMessage(
          `보조강사 배정 추가 ${additions.length}건 · 삭제 ${removalIds.length}건을 서버에 반영했습니다.`,
        );
      } catch (error) {
        setImportMessage(
          error instanceof Error
            ? `서버 반영 실패: ${error.message}`
            : "보조강사 배정을 서버에 반영하지 못했습니다.",
        );
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    } else {
      const removalIdSet = new Set(removalIds);
      setSchedules((items) => [
        ...items.filter((item) => !removalIdSet.has(item.id)),
        ...additions,
      ]);
    }

    setImportMessage(
      `보조강사 배정 추가 ${additions.length}건 · 삭제 ${removalIds.length}건을 반영했습니다.`,
    );
    setImportCandidates([]);
    setAssistantImportDirectives([]);
    setAssistantImportOperations([]);
    setImportFileName("");
    setImportMode("schedule");
    if (fileInputRef.current) fileInputRef.current.value = "";
    setIsImportOpen(false);
  }

  async function applyImport() {
    if (importMode === "assistant") {
      await applyAssistantImport();
      return;
    }
    const importedSchedules = importCandidates.flatMap((candidate) =>
      candidate.schedule && candidate.action !== "error"
        ? [candidate.schedule]
        : [],
    );
    const importedInstructors = Array.from(
      new Set(
        importCandidates.flatMap((candidate) =>
          candidate.schedule ? [candidate.schedule.instructor] : [],
        ),
      ),
    );
    const nextInstructorOrder = [
      ...instructorOrder,
      ...importedInstructors.filter((name) => !instructorOrder.includes(name)),
    ];
    const nextInstructorColors = distributeInstructorColors(
      nextInstructorOrder,
      instructorColors,
    );
    const changedSchedules = importCandidates.flatMap((candidate) => {
      if (!candidate.schedule) return [];
      if (candidate.action === "new") {
        return [{ ...candidate.schedule, id: crypto.randomUUID() }];
      }
      if (candidate.action === "update" && candidate.matchId) {
        return [{ ...candidate.schedule, id: candidate.matchId }];
      }
      return [];
    });

    if (isSupabaseConfigured) {
      let schedulesPersisted = false;
      setIsSyncing(true);
      try {
        await saveRemoteInstructors(
          nextInstructorOrder.map((name, index) => ({
            name,
            color: instructorColor(name, nextInstructorColors),
            sortOrder: index,
          })),
        );
        await saveRemoteSchedules(changedSchedules);
        schedulesPersisted = true;
        let archiveSummary = "";
        if (importSourceFile) {
          const archiveResult = await archiveScheduleImportFile(
            importSourceFile,
            importedSchedules,
          );
          archiveSummary =
            archiveResult.replacedCount > 0
              ? ` 이전 원본 ${archiveResult.replacedCount}개를 대체했습니다.`
              : "";
          if (archiveResult.cleanupWarning) {
            archiveSummary = ` ${archiveResult.cleanupWarning}`;
          }
          await refreshScheduleImportFiles();
        }
        if (currentProfile) {
          await hydrateRemoteWorkspace(currentProfile.id);
        }
        setSyncMessage(
          changedSchedules.length > 0
            ? `${changedSchedules.length}개 엑셀 일정이 서버에 반영되었습니다.${archiveSummary}`
            : `변경 사항이 없어 서버 데이터를 유지했습니다.${archiveSummary}`,
        );
      } catch (error) {
        setImportMessage(
          schedulesPersisted
            ? error instanceof Error
              ? `일정은 반영됐지만 원본 파일 보관에 실패했습니다: ${error.message}`
              : "일정은 반영됐지만 원본 파일을 보관하지 못했습니다."
            : error instanceof Error
              ? `서버 반영 실패: ${error.message}`
              : "서버에 일정을 반영하지 못했습니다.",
        );
        setIsSyncing(false);
        return;
      }
      setIsSyncing(false);
    } else {
      setInstructorOrder(nextInstructorOrder);
      setInstructorColors(nextInstructorColors);
      setSchedules((items) => {
        const next = [...items];
        changedSchedules.forEach((schedule) => {
          const index = next.findIndex((item) => item.id === schedule.id);
          if (index >= 0) next[index] = schedule;
          else next.push(schedule);
        });
        return next;
      });
    }
    const applied = importCandidates.filter(
      (item) => item.action === "new" || item.action === "update",
    ).length;
    setImportMessage(
      applied > 0
        ? `${applied}개 일정이 달력에 반영되었습니다.`
        : "변경된 내용이 없어 기존 일정을 그대로 유지했습니다.",
    );
    setImportCandidates([]);
    setImportFileName("");
    setImportSourceFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setIsImportOpen(false);
  }

  async function downloadImportedWorkbook(record: ScheduleImportFileRecord) {
    setIsImportArchiveLoading(true);
    try {
      const blob = await downloadScheduleImportFile(record);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = record.originalName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setImportArchiveMessage(`${record.originalName} 다운로드를 시작했습니다.`);
    } catch (error) {
      setImportArchiveMessage(
        error instanceof Error
          ? `원본 파일을 내려받지 못했습니다: ${error.message}`
          : "원본 파일을 내려받지 못했습니다.",
      );
    } finally {
      setIsImportArchiveLoading(false);
    }
  }

  function openImportModal() {
    setIsImportOpen(true);
    void refreshScheduleImportFiles();
  }

  async function removeImportedWorkbook(record: ScheduleImportFileRecord) {
    const confirmed = window.confirm(
      `"${record.originalName}" 원본 파일을 삭제할까요?\n이미 반영된 일정은 삭제되지 않습니다.`,
    );
    if (!confirmed) return;

    setIsImportArchiveLoading(true);
    try {
      await deleteScheduleImportFile(record);
      await refreshScheduleImportFiles();
      setImportArchiveMessage(
        `${record.originalName} 원본 파일을 삭제했습니다. 일정 데이터는 유지됩니다.`,
      );
    } catch (error) {
      setImportArchiveMessage(
        error instanceof Error
          ? `원본 파일을 삭제하지 못했습니다: ${error.message}`
          : "원본 파일을 삭제하지 못했습니다.",
      );
    } finally {
      setIsImportArchiveLoading(false);
    }
  }

  function toggleKind(kind: ScheduleKind) {
    setKindFilters((current) =>
      current.includes(kind)
        ? current.filter((item) => item !== kind)
        : [...current, kind],
    );
  }

  function toggleLectureTopic(topicKey: string) {
    setExcludedLectureTopics((current) =>
      current.includes(topicKey)
        ? current.filter((item) => item !== topicKey)
        : [...current, topicKey],
    );
  }

  function toggleStatus(status: ScheduleStatus) {
    setStatusFilters((current) =>
      current.includes(status)
        ? current.filter((item) => item !== status)
        : [...current, status],
    );
  }

  function toggleAssistantFilter(status: AssistantAssignmentStatus) {
    setAssistantFilters((current) =>
      current.includes(status)
        ? current.filter((item) => item !== status)
        : [...current, status],
    );
  }

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;
    setIsLoginLoading(true);
    setLoginError("");
    try {
      const { error } = await client.auth.signInWithPassword({
        email: loginIdToEmail(loginId),
        password: loginPassword,
      });
      if (error) {
        setLoginError(formatAuthError(error));
      } else {
        persistRememberedLoginId(
          window.localStorage,
          loginId,
          rememberLoginId,
        );
      }
    } catch (error) {
      setLoginError(formatAuthError(error));
    } finally {
      setIsLoginLoading(false);
    }
  }

  async function handleLogout() {
    const client = getSupabaseClient();
    if (!client) return;
    setIsSyncing(true);
    const { error } = await client.auth.signOut();
    if (error) showSyncError(error, "로그아웃하지 못했습니다.");
    setIsSyncing(false);
  }

  if (isSupabaseConfigured && (!authReady || !currentProfile)) {
    return (
      <AuthScreen
        ready={authReady}
        loginId={loginId}
        password={loginPassword}
        rememberLoginId={rememberLoginId}
        error={loginError}
        loading={isLoginLoading}
        onLoginIdChange={setLoginId}
        onPasswordChange={setLoginPassword}
        onRememberLoginIdChange={setRememberLoginId}
        onSubmit={handleLogin}
      />
    );
  }

  return (
    <main
      className={`app-shell ${
        isMobileFiltersOpen ? "mobile-filters-open" : ""
      } ${isMobileFilterMotionEnabled ? "mobile-filter-motion" : ""} ${
        isMobileLayoutReady ? "mobile-layout-ready" : ""
      }`}
    >
      {isMobileFiltersOpen && (
        <button
          type="button"
          className="mobile-sidebar-backdrop"
          aria-label="필터 닫기"
          onClick={() => setMobileFiltersOpenWithMotion(false)}
        />
      )}
      <aside
        className="sidebar"
        role={isMobileLayout ? "dialog" : undefined}
        aria-modal={isMobileLayout ? true : undefined}
        aria-label={isMobileLayout ? "일정 필터" : undefined}
      >
        <div className="brand-row">
          <div className="brand-mark">
            <CalendarDays size={20} />
          </div>
          <div>
            <strong>강사 일정 보드</strong>
            <span>사내 통합 스케줄</span>
          </div>
          <button
            type="button"
            className="mobile-sidebar-close"
            aria-label="필터 닫기"
            onClick={() => setMobileFiltersOpenWithMotion(false)}
          >
            <X size={19} />
          </button>
        </div>

        {canRegister && (
          <button className="primary-action" onClick={openScheduleForVisibleDate}>
            <Plus size={18} />
            일정 등록
          </button>
        )}
        {isAdmin && isSupabaseConfigured && (
          <button
            type="button"
            className="access-manager-action"
            onClick={() => {
              setAccessManagerError("");
              setIsAccessManagerOpen(true);
            }}
          >
            <ShieldCheck size={17} />
            계정 권한
          </button>
        )}

        {appRole !== "assistant" && <section className="filter-section">
          <div className="section-label">
            <UsersRound size={15} />
            강사
          </div>
          <label className="select-wrap">
            <select
              value={instructorFilter}
              onChange={(event) => setInstructorFilter(event.target.value)}
            >
              <option value="all">전체 강사</option>
              {visibleInstructors.map((instructor) => (
                <option value={instructor} key={instructor}>
                  {instructor}
                </option>
              ))}
            </select>
          </label>
        </section>}

        <section className="filter-section">
          <div className="section-label with-actions">
            <span className="section-label-title">
              <CalendarDays size={15} />
              기간
            </span>
            <span className="filter-bulk-actions">
              <button
                type="button"
                disabled={!dateFilterStart && !dateFilterEnd}
                onClick={() => {
                  setDateFilterStart("");
                  setDateFilterEnd("");
                }}
              >
                초기화
              </button>
            </span>
          </div>
          <div className="date-filter-grid">
            <label>
              <span>시작일</span>
              <input
                type="date"
                value={dateFilterStart}
                max={dateFilterEnd || undefined}
                onChange={(event) => setDateFilterStart(event.target.value)}
              />
            </label>
            <label>
              <span>종료일</span>
              <input
                type="date"
                value={dateFilterEnd}
                min={dateFilterStart || undefined}
                onChange={(event) => setDateFilterEnd(event.target.value)}
              />
            </label>
          </div>
          {hasInvalidDateRange && (
            <small className="date-filter-error">
              시작일은 종료일보다 늦을 수 없습니다.
            </small>
          )}
        </section>

        <section className="filter-section instructor-color-section">
          <div className="section-label with-actions">
            <span className="section-label-title">
              <Palette size={15} />
              강사별 색상
            </span>
            {isAdmin && hydrated && (
              <button
                type="button"
                className="section-icon-action"
                aria-label="강사 추가"
                title="강사 추가"
                disabled={isSyncing || isAddingInstructor}
                onClick={() => {
                  setIsInstructorAddOpen(true);
                  setInstructorAddError("");
                }}
              >
                <UserPlus size={16} />
              </button>
            )}
          </div>
          {isInstructorAddOpen && (
            <form className="instructor-add-form" onSubmit={addInstructor}>
              <input
                autoFocus
                type="text"
                value={newInstructorName}
                maxLength={40}
                placeholder="강사명"
                aria-label="새 강사명"
                aria-invalid={Boolean(instructorAddError)}
                disabled={isAddingInstructor}
                onChange={(event) => {
                  setNewInstructorName(event.target.value);
                  if (instructorAddError) setInstructorAddError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeInstructorAdd();
                }}
              />
              <button
                type="submit"
                className="instructor-add-action submit"
                aria-label="강사 등록"
                title="강사 등록"
                disabled={isAddingInstructor}
              >
                {isAddingInstructor ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <Check size={16} />
                )}
              </button>
              <button
                type="button"
                className="instructor-add-action"
                aria-label="강사 추가 취소"
                title="취소"
                disabled={isAddingInstructor}
                onClick={closeInstructorAdd}
              >
                <X size={16} />
              </button>
              {instructorAddError && (
                <small className="instructor-add-error" role="alert">
                  {instructorAddError}
                </small>
              )}
            </form>
          )}
          {hydrated ? (
            <DndContext
              sensors={dragSensors}
              collisionDetection={closestCenter}
              onDragEnd={handleInstructorDragEnd}
            >
              <SortableContext
                items={colorSettingInstructors}
                strategy={verticalListSortingStrategy}
              >
                <div className="instructor-color-list">
                  {colorSettingInstructors.map((instructor) => (
                    <SortableInstructorColorRow
                      key={instructor}
                      instructor={instructor}
                      color={instructorColor(instructor, instructorColors)}
                      canChangeColor={
                        isAdmin ||
                        (!isSupabaseConfigured && instructor === activeInstructor)
                      }
                      canReorder={isAdmin && instructorFilter === "all"}
                      canDelete={isAdmin}
                      onColorChange={(color) => {
                        const nextColors = {
                          ...instructorColors,
                          [instructor]: color,
                        };
                        setInstructorColors(nextColors);
                        void persistInstructorConfiguration(
                          instructors,
                          nextColors,
                        );
                      }}
                      onDelete={() => void deleteInstructor(instructor)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          ) : (
            <div className="instructor-color-list" aria-hidden="true">
              {colorSettingInstructors.map((instructor) => (
                <div className="instructor-color-row" key={instructor}>
                  <button className="drag-handle" type="button" disabled>
                    <GripVertical size={18} />
                  </button>
                  <span
                    className="instructor-color-preview"
                    style={{
                      background: instructorColor(instructor, instructorColors),
                    }}
                  />
                  <span className="instructor-name">{instructor}</span>
                  <input
                    type="color"
                    value={instructorColor(instructor, instructorColors)}
                    disabled
                  />
                </div>
              ))}
            </div>
          )}
          <small className="color-setting-help">
            {instructorFilter !== "all"
              ? "선택한 강사의 달력 색상을 지정하세요."
              : isAdmin
              ? "손잡이로 순서를 바꾸고, 색상 칸에서 달력 색상을 지정하세요."
              : "내 강사 색상만 변경할 수 있습니다."}
          </small>
        </section>

        {appRole !== "assistant" && <section className="filter-section">
          <div className="section-label with-actions">
            <span className="section-label-title">
              <Filter size={15} />
              일정 종류
            </span>
            <span className="filter-bulk-actions">
              <button
                type="button"
                onClick={() =>
                  setKindFilters(
                    kindFilters.length === Object.keys(KIND_META).length
                      ? []
                      : (Object.keys(KIND_META) as ScheduleKind[]),
                  )
                }
              >
                {kindFilters.length === Object.keys(KIND_META).length
                  ? "전체 해제"
                  : "전체 선택"}
              </button>
            </span>
          </div>
          <div className="kind-filter-list">
            {(Object.keys(KIND_META) as ScheduleKind[]).map((kind) => {
              const meta = KIND_META[kind];
              const color = kindColors[kind];
              const checked = kindFilters.includes(kind);
              const canSetKindColor = kind !== "lecture" && kind !== "assistant";
              const filterColor = canSetKindColor ? color : meta.color;
              return (
                <div
                  className={`kind-filter-row ${
                    canSetKindColor ? "has-color-control" : ""
                  }`}
                  key={kind}
                >
                  <label className="filter-check">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleKind(kind)}
                    />
                    <span
                      className="check-box"
                      style={{
                        background: checked ? filterColor : "transparent",
                        borderColor: checked ? filterColor : "#cbd5e1",
                      }}
                    >
                      {checked && <Check size={12} />}
                    </span>
                    <span
                      className="kind-dot"
                      style={{ background: filterColor }}
                    />
                    {meta.label}
                    <span className="filter-count">
                      {kindCounts[kind]}
                    </span>
                  </label>
                  {canSetKindColor && (
                    <input
                      className="kind-color-input"
                      type="color"
                      value={color}
                      disabled={!isAdmin}
                      aria-label={`${meta.label} 색상 선택`}
                      title={
                        isAdmin
                          ? `${meta.label} 색상 선택`
                          : "전체 관리자만 변경할 수 있습니다"
                      }
                      onChange={(event) => {
                        const nextColors = {
                          ...kindColors,
                          [kind]: event.target.value,
                        };
                        setKindColors(nextColors);
                        void persistWorkspaceSettings(
                          nextColors,
                          lectureKeywords,
                          lectureKeywordColors,
                        );
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>}

        <section className="filter-section">
          <div className="section-label with-actions">
            <span className="section-label-title">
              <Filter size={15} />
              본강의별
            </span>
            <span className="filter-bulk-actions">
              <button
                type="button"
                disabled={lectureTopicOptions.length === 0}
                onClick={() => {
                  const allSelected = lectureTopicOptions.every(
                    (option) => !excludedLectureTopics.includes(option.key),
                  );
                  setExcludedLectureTopics(
                    allSelected
                      ? lectureTopicOptions.map((option) => option.key)
                      : [],
                  );
                }}
              >
                {lectureTopicOptions.every(
                  (option) => !excludedLectureTopics.includes(option.key),
                )
                  ? "전체 해제"
                  : "전체 선택"}
              </button>
            </span>
          </div>
          <div className="lecture-topic-filter-list">
            {lectureTopicOptions.length > 0 ? (
              lectureTopicOptions.map((option) => {
                const checked = !excludedLectureTopics.includes(option.key);
                return (
                  <label className="filter-check" key={option.key}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleLectureTopic(option.key)}
                    />
                    <span
                      className="check-box"
                      style={{
                        background: checked
                          ? kindColors.lecture
                          : "transparent",
                        borderColor: checked
                          ? kindColors.lecture
                          : "#cbd5e1",
                      }}
                    >
                      {checked && <Check size={12} />}
                    </span>
                    <span className="lecture-topic-name">{option.label}</span>
                    <span className="filter-count">
                      {lectureTopicCounts[option.key] || 0}
                    </span>
                  </label>
                );
              })
            ) : (
              <small className="status-filter-help">
                등록된 본강의가 없습니다.
              </small>
            )}
          </div>
          <small className="status-filter-help">
            본강의의 강의명별로 달력 표시 여부를 선택합니다.
          </small>
        </section>

        <section className="filter-section">
          <div className="section-label with-actions">
            <span className="section-label-title">
              <CircleAlert size={15} />
              일정 상태
            </span>
            <span className="filter-bulk-actions">
              <button
                type="button"
                onClick={() =>
                  setStatusFilters(
                    statusFilters.length === Object.keys(STATUS_META).length
                      ? []
                      : (Object.keys(STATUS_META) as ScheduleStatus[]),
                  )
                }
              >
                {statusFilters.length === Object.keys(STATUS_META).length
                  ? "전체 해제"
                  : "전체 선택"}
              </button>
            </span>
          </div>
          <div className="status-filter-list">
            {(Object.keys(STATUS_META) as ScheduleStatus[]).map((status) => {
              const meta = STATUS_META[status];
              const checked = statusFilters.includes(status);
              return (
                <label className="filter-check" key={status}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStatus(status)}
                  />
                  <span
                    className="check-box"
                    style={{
                      background: checked ? meta.color : "transparent",
                      borderColor: checked ? meta.color : "#cbd5e1",
                    }}
                  >
                    {checked && <Check size={12} />}
                  </span>
                  <span className="kind-dot" style={{ background: meta.color }} />
                  {meta.label}
                  <span className="filter-count">
                    {statusCounts[status]}
                  </span>
                </label>
              );
            })}
          </div>
          <small className="status-filter-help">
            장소가 미정·연기이거나 직접 상태를 지정한 일정은 확인 필요로
            표시됩니다.
          </small>
        </section>

        {appRole !== "assistant" && <section className="filter-section">
          <div className="section-label with-actions">
            <span className="section-label-title">
              <Link2 size={15} />
              보조강사
            </span>
            <span className="filter-bulk-actions">
              <button
                type="button"
                onClick={() =>
                  setAssistantFilters(
                    assistantFilters.length ===
                      FILTERABLE_ASSISTANT_STATUSES.length
                      ? []
                      : [...FILTERABLE_ASSISTANT_STATUSES],
                  )
                }
              >
                {assistantFilters.length ===
                FILTERABLE_ASSISTANT_STATUSES.length
                  ? "전체 해제"
                  : "전체 선택"}
              </button>
            </span>
          </div>
          <div className="status-filter-list">
            {FILTERABLE_ASSISTANT_STATUSES.map((status) => {
              const meta = ASSISTANT_ASSIGNMENT_META[status];
              const checked = assistantFilters.includes(status);
              return (
                <label className="filter-check" key={status}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAssistantFilter(status)}
                  />
                  <span
                    className="check-box"
                    style={{
                      background: checked ? meta.color : "transparent",
                      borderColor: checked ? meta.color : "#cbd5e1",
                    }}
                  >
                    {checked && <Check size={12} />}
                  </span>
                  <span className="kind-dot" style={{ background: meta.color }} />
                  {meta.label}
                  <span className="filter-count">
                    {assistantCounts[status]}
                  </span>
                </label>
              );
            })}
          </div>
          <small className="status-filter-help">
            취소되지 않은 연결 보조강의가 한 건 이상이면 배정 완료입니다.
          </small>
        </section>}

        <section className="today-card">
          <span className="eyebrow">오늘의 일정</span>
          <strong>{todaySchedules.length}건</strong>
          <div className="today-stack">
            {todaySchedules.length ? (
              todaySchedules.slice(0, 3).map((schedule) => (
                <button
                  key={schedule.id}
                  onClick={() => handleScheduleClick(schedule)}
                >
                  <span
                    style={{
                      background: instructorColor(
                        schedule.instructor,
                        instructorColors,
                      ),
                    }}
                  />
                  <div>
                    <b>{schedule.instructor}</b>
                    <small>
                      {[
                        schedule.startTime || "종일",
                        schedule.topic || KIND_META[schedule.kind].label,
                        regionText(schedule),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                </button>
              ))
            ) : (
              <p>조건에 맞는 오늘 일정이 없습니다.</p>
            )}
          </div>
        </section>

      </aside>

      <section className="workspace">
        <header className="topbar">
          <button
            type="button"
            className="mobile-filter-button"
            aria-label="필터 열기"
            onClick={() => setMobileFiltersOpenWithMotion(true)}
          >
            <Filter size={19} />
          </button>
          <div className="search-box">
            <Search size={17} />
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="강사, 지역, 장소 검색"
              aria-label="일정 검색"
            />
            {searchQuery && (
              <button aria-label="검색 지우기" onClick={() => setSearchQuery("")}>
                <X size={15} />
              </button>
            )}
          </div>
          <div className="topbar-spacer" />
          {isSupabaseConfigured ? (
            <>
              <span
                className={`prototype-badge server-badge ${
                  isSyncing ? "is-syncing" : ""
                }`}
                title={syncMessage || "Supabase 서버 연결됨"}
              >
                {isSyncing ? (
                  <LoaderCircle size={14} className="spin" />
                ) : (
                  <Cloud size={14} />
                )}
                {isSyncing ? "동기화 중" : "서버 연결"}
              </span>
              <div className="account-chip">
                <ShieldCheck size={17} />
                <span>
                  <b>
                    {isAdmin
                      ? currentProfile?.displayName || currentProfile?.email
                      : activeInstructor || "강사 연결 필요"}
                  </b>
                  <small>
                    {isAdmin
                      ? "전체 관리자"
                      : currentProfile?.displayName || currentProfile?.email}
                  </small>
                </span>
                <button
                  type="button"
                  aria-label="로그아웃"
                  title="로그아웃"
                  onClick={() => void handleLogout()}
                >
                  <LogOut size={16} />
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="prototype-badge">로컬 프로토타입</span>
              <label className="role-switcher">
                <ShieldCheck size={17} />
                <select
                  value={roleKey}
                  onChange={(event) => {
                    setRoleKey(event.target.value as RoleKey);
                    setInstructorFilter("all");
                    setIsBulkSelectionMode(false);
                    setBulkSelectedDates([]);
                    setBulkSelectedScheduleIds([]);
                  }}
                  aria-label="권한 미리보기"
                >
                  <option value="admin">전체 관리자</option>
                  <optgroup label="주강사">
                    {instructors.map((instructor) => (
                      <option key={instructor} value={`lead:${instructor}`}>
                        {instructor}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="보조강사">
                    {instructors.map((instructor) => (
                      <option key={instructor} value={`assistant:${instructor}`}>
                        {instructor}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
            </>
          )}
        </header>

        <div className="dashboard-strip">
          <div className="strip-heading">
            <p>통합 일정</p>
            <h1>{calendarTitle}</h1>
          </div>
          <button
            type="button"
            className="mini-stat"
            onClick={showCurrentWeek}
            title="현재 필터가 적용된 일요일~토요일 일정을 봅니다"
          >
            <span>이번 주</span>
            <b>{weekCount}</b>
            <small>개 일정</small>
          </button>
        </div>

        <div className="calendar-card">
          <div className="calendar-toolbar">
            <div className="calendar-nav">
              <button
                className="icon-button"
                aria-label="이전 기간"
                onClick={() => calendarRef.current?.getApi().prev()}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="today-button"
                onClick={showToday}
              >
                오늘
              </button>
              <button
                className="icon-button"
                aria-label="다음 기간"
                onClick={() => calendarRef.current?.getApi().next()}
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <div className="view-switch" aria-label="달력 보기 선택">
              {(
                [
                  ["dayGridMonth", "월"],
                  ["timeGridWeek", "주"],
                  ["timeGridDay", "일"],
                ] as [CalendarView, string][]
              ).map(([view, label]) => (
                <button
                  key={view}
                  className={calendarView === view ? "active" : ""}
                  onClick={() => changeView(view)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="toolbar-actions">
              {canRegister && (
                <button
                  className={`bulk-select-button ${
                    isBulkSelectionMode ? "active" : ""
                  }`}
                  aria-pressed={isBulkSelectionMode}
                  onClick={toggleBulkSelectionMode}
                >
                  <ListPlus size={17} />
                  {isBulkSelectionMode ? "선택 모드 종료" : "여러 항목 선택"}
                </button>
              )}
              <button
                className="excel-button"
                onClick={openImportModal}
                disabled={!isAdmin}
                title={isAdmin ? "엑셀 일정 가져오기" : "전체 관리자만 사용할 수 있습니다"}
              >
                <FileSpreadsheet size={17} />
                엑셀 가져오기
              </button>
            </div>
          </div>

          {isBulkSelectionMode && (
            <div className="bulk-selection-bar">
              <div>
                <ListPlus size={19} />
                <p>
                  <strong>
                    {bulkSelectedDates.length}개 날짜 ·{" "}
                    {bulkSelectedScheduleIds.length}개 본강의 선택
                  </strong>
                  <span>
                    빈 날짜는 일괄 등록, 본강의 일정은 보조 상태 변경에 사용합니다.
                  </span>
                </p>
              </div>
              <div className="bulk-selection-actions">
                <button
                  className="secondary-button"
                  disabled={
                    bulkSelectedDates.length === 0 &&
                    bulkSelectedScheduleIds.length === 0
                  }
                  onClick={() => {
                    setBulkSelectedDates([]);
                    setBulkSelectedScheduleIds([]);
                  }}
                >
                  선택 해제
                </button>
                <button
                  className="secondary-button"
                  disabled={bulkSelectedScheduleIds.length === 0}
                  onClick={() => void updateBulkAssistantRequirement(true)}
                >
                  보조 필요
                </button>
                <button
                  className="secondary-button"
                  disabled={bulkSelectedScheduleIds.length === 0}
                  onClick={() => void updateBulkAssistantRequirement(false)}
                >
                  보조 불필요
                </button>
                <button
                  className="primary-button"
                  disabled={bulkSelectedDates.length === 0}
                  onClick={openBulkScheduleEditor}
                >
                  {bulkSelectedDates.length > 0
                    ? `${bulkSelectedDates.length}개 날짜 일괄 등록`
                    : "날짜를 선택하세요"}
                </button>
              </div>
            </div>
          )}

          <div
            className="calendar-stage"
            onTouchStartCapture={handleCalendarTouchStart}
            onTouchMoveCapture={handleCalendarTouchMove}
            onTouchEndCapture={handleCalendarTouchEnd}
            onTouchCancelCapture={handleCalendarTouchEnd}
          >
            <FullCalendar
              ref={calendarRef}
              plugins={[
                dayGridPlugin,
                timeGridPlugin,
                listPlugin,
                interactionPlugin,
              ]}
              initialView="dayGridMonth"
              initialDate={TODAY}
              headerToolbar={false}
              locale="ko"
              noEventsContent="표시할 일정이 없습니다."
              firstDay={0}
              height={isMobileLayout ? "auto" : "100%"}
              expandRows={!isMobileLayout}
              showNonCurrentDates={false}
              nowIndicator
              navLinks={false}
              selectable={isBulkSelectionMode}
              longPressDelay={700}
              eventLongPressDelay={700}
              selectLongPressDelay={700}
              dayMaxEvents={isMobileLayout ? 4 : 3}
              moreLinkText={(count) => `+${count}개`}
              allDayText="시간 미정·종일"
              slotMinTime="08:00:00"
              slotMaxTime="23:30:00"
              slotDuration="00:30:00"
              slotLabelFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
              eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
              events={calendarEvents}
              eventOrder="offRank,start,instructorRank"
              eventOrderStrict
              dayCellClassNames={(info) => {
                const date = isoFromLocalDate(info.date);
                return [
                  ...(bulkSelectedDates.includes(date)
                    ? ["bulk-selected-day"]
                    : []),
                  ...(isMobileLayout &&
                  calendarView === "dayGridMonth" &&
                  !isBulkSelectionMode &&
                  mobileSelectedDate === date
                    ? ["mobile-selected-day"]
                    : []),
                ];
              }}
              dateClick={handleDateClick}
              eventClick={handleEventClick}
              datesSet={handleDatesSet}
              eventDrop={(info) => {
                const schedule = schedules.find((item) => item.id === info.event.id);
                if (!schedule || !canEdit(schedule) || !info.event.start) {
                  info.revert();
                  return;
                }
                const nextDate = isoFromLocalDate(info.event.start);
                const updated: Schedule = {
                  ...schedule,
                  date: nextDate,
                  startTime: info.event.allDay
                    ? undefined
                    : timeFromLocalDate(info.event.start),
                  endTime:
                    info.event.allDay || !info.event.end
                      ? undefined
                      : timeFromLocalDate(info.event.end),
                  modifiedAt: new Date().toISOString(),
                };
                if (isSupabaseConfigured) {
                  setIsSyncing(true);
                  void saveRemoteSchedules([updated])
                    .then(([saved]) => {
                      setSchedules((items) =>
                        items.map((item) =>
                          item.id === saved.id ? saved : item,
                        ),
                      );
                      setSyncMessage("이동한 일정이 서버에 저장되었습니다.");
                    })
                    .catch((error: unknown) => {
                      info.revert();
                      showSyncError(error, "일정 이동을 저장하지 못했습니다.");
                    })
                    .finally(() => setIsSyncing(false));
                } else {
                  setSchedules((items) =>
                    items.map((item) =>
                      item.id === schedule.id ? updated : item,
                    ),
                  );
                }
              }}
              eventContent={(content: EventContentArg) => {
                const schedule = content.event.extendedProps.schedule as Schedule;
                const courseColor = content.event.extendedProps
                  .courseColor as string;
                const assistantStatus = content.event.extendedProps
                  .assistantStatus as AssistantAssignmentStatus | null;
                const assistantNames = (content.event.extendedProps
                  .assistantNames || []) as string[];
                const meta = KIND_META[schedule.kind];
                const eventColor = instructorColor(
                  schedule.instructor,
                  instructorColors,
                );
                const isMonthView = content.view.type === "dayGridMonth";
                const eventTime =
                  schedule.startTime && schedule.endTime
                    ? `${schedule.startTime}~${schedule.endTime}`
                    : schedule.startTime ||
                      (schedule.kind === "off" ? "종일" : "시간 미정");
                const courseLabel = schedule.topic || meta.label;
                const eventPlace =
                  schedule.kind === "office" || schedule.kind === "off"
                    ? ""
                    : [schedule.region || "지역 미정", schedule.venue]
                        .filter(Boolean)
                        .join(" · ");
                const assistantSummary = assistantSummaryValue(
                  assistantStatus,
                  assistantNames,
                );
                const assistantSummaryColor = assistantStatus
                  ? ASSISTANT_ASSIGNMENT_META[assistantStatus].color
                  : undefined;

                if (isMonthView) {
                  return (
                    <div
                      className={`calendar-event-content month-event-content ${
                        assistantSummary ? "has-assistant-summary" : ""
                      }`}
                      style={
                        {
                          "--event-color": eventColor,
                          "--course-color": courseColor,
                        } as React.CSSProperties
                      }
                    >
                      <span className="month-event-topline">
                        <span className="month-event-time">{eventTime}</span>
                        <span className="month-event-course">{courseLabel}</span>
                      </span>
                      <strong className="month-event-instructor">
                        {schedule.instructor}
                      </strong>
                      {eventPlace && (
                        <span className="month-event-place">{eventPlace}</span>
                      )}
                      {assistantSummary && (
                        <span
                          className="event-assistant-summary month-event-assistant"
                          style={
                            {
                              "--assistant-color": assistantSummaryColor,
                            } as React.CSSProperties
                          }
                        >
                          <span className="event-assistant-label">보조강사:</span>
                          <strong>{assistantSummary}</strong>
                        </span>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    className={`calendar-event-content agenda-event-content ${
                      content.view.type === "listWeek"
                        ? "list-event-content"
                        : "time-event-content"
                    } ${content.event.allDay ? "all-day-event-content" : ""} ${
                      assistantSummary ? "has-assistant-summary" : ""
                    }`}
                    style={
                      {
                        "--event-color": eventColor,
                        "--course-color": courseColor,
                      } as React.CSSProperties
                    }
                  >
                    <span className="agenda-event-topline">
                      <span className="agenda-event-time">{eventTime}</span>
                      <span className="agenda-event-course">{courseLabel}</span>
                    </span>
                    <span className="agenda-event-mainline">
                      <strong className="agenda-event-instructor">
                        {schedule.instructor}
                      </strong>
                      <span className="agenda-event-flags">
                        {schedule.status !== "confirmed" && (
                          <span
                            className="agenda-event-flag"
                            style={
                              {
                                "--flag-color":
                                  STATUS_META[schedule.status].color,
                              } as React.CSSProperties
                            }
                          >
                            {STATUS_META[schedule.status].label}
                          </span>
                        )}
                      </span>
                    </span>
                    {eventPlace && (
                      <span className="agenda-event-place">{eventPlace}</span>
                    )}
                    {assistantSummary && (
                      <span
                        className="event-assistant-summary agenda-event-assistant"
                        style={
                          {
                            "--assistant-color": assistantSummaryColor,
                          } as React.CSSProperties
                        }
                      >
                        <span className="event-assistant-label">보조강사:</span>
                        <strong>{assistantSummary}</strong>
                      </span>
                    )}
                  </div>
                );
              }}
            />
          </div>

          {isMobileLayout &&
            calendarView === "dayGridMonth" &&
            !isBulkSelectionMode && (
            <section className="mobile-day-agenda" aria-live="polite">
              <div className="mobile-agenda-heading">
                <div>
                  <span>선택한 날짜</span>
                  <strong>
                    {new Intl.DateTimeFormat("ko-KR", {
                      month: "long",
                      day: "numeric",
                      weekday: "long",
                    }).format(new Date(`${mobileSelectedDate}T00:00:00`))}
                  </strong>
                </div>
                <b>{mobileSelectedSchedules.length}건</b>
              </div>

              <div className="mobile-agenda-list">
                {mobileSelectedSchedules.length ? (
                  mobileSelectedSchedules.map((schedule) => {
                    const assistantStatus = assistantAssignmentStatus(
                      schedule,
                      schedules,
                    );
                    const assistantSummary = assistantSummaryValue(
                      assistantStatus,
                      assignedAssistantNames(schedule, schedules),
                    );

                    return (
                      <button
                        type="button"
                        className={`mobile-agenda-event schedule-${schedule.status}`}
                        key={schedule.id}
                        style={
                          {
                            "--instructor-color": instructorColor(
                              schedule.instructor,
                              instructorColors,
                            ),
                          } as React.CSSProperties
                        }
                        onClick={() => handleScheduleClick(schedule)}
                      >
                        <span className="mobile-agenda-time">
                          {schedule.startTime ||
                            (schedule.kind === "off" ? "종일" : "미정")}
                        </span>
                        <span className="mobile-agenda-copy">
                          <strong>{schedule.instructor}</strong>
                          <span>
                            {schedule.topic || KIND_META[schedule.kind].label}
                          </span>
                          {regionText(schedule) && (
                            <small>{regionText(schedule)}</small>
                          )}
                          {assistantSummary && assistantStatus && (
                            <small
                              className="mobile-agenda-assistant"
                              style={{
                                color:
                                  ASSISTANT_ASSIGNMENT_META[assistantStatus]
                                    .color,
                              }}
                            >
                              보조강사: <b>{assistantSummary}</b>
                            </small>
                          )}
                        </span>
                        <span
                          className="mobile-agenda-kind"
                          style={{ background: kindColors[schedule.kind] }}
                        >
                          {KIND_META[schedule.kind].label}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <p className="mobile-agenda-empty">
                    현재 필터에 맞는 일정이 없습니다.
                  </p>
                )}
              </div>
            </section>
          )}
        </div>

        <nav
          className={`mobile-action-bar ${canRegister ? "" : "single-action"}`}
          aria-label="모바일 빠른 작업"
        >
          <button
            type="button"
            onClick={() => setMobileFiltersOpenWithMotion(true)}
          >
            <Filter size={19} />
            <span>필터</span>
          </button>
          {canRegister && (
            <button type="button" onClick={openScheduleForVisibleDate}>
              <Plus size={20} />
              <span>등록</span>
            </button>
          )}
          {canRegister && (
            <button
              type="button"
              className={isBulkSelectionMode ? "active" : ""}
              aria-pressed={isBulkSelectionMode}
              onClick={toggleBulkSelectionMode}
            >
              <ListPlus size={19} />
              <span>복수 선택</span>
            </button>
          )}
        </nav>
      </section>

      {dayAgenda && !detailSchedule && (
        <DayScheduleDrawer
          date={dayAgenda.date}
          schedules={dayAgendaSchedules}
          allSchedules={accessibleSchedules}
          instructorColors={instructorColors}
          kindColors={kindColors}
          onClose={() => setDayAgenda(null)}
          onCreate={() =>
            openNewSchedule(dayAgenda.date, dayAgenda.suggestedStartTime)
          }
          canCreate={canRegister}
          onSelect={(schedule) => setDetailScheduleId(schedule.id)}
        />
      )}

      {detailSchedule && (
        <ScheduleDetailDrawer
          schedule={detailSchedule}
          allSchedules={accessibleSchedules}
          instructorColors={instructorColors}
          kindColors={kindColors}
          canEdit={canEdit(detailSchedule)}
          canDuplicate={canCreateSchedule(
            access,
            duplicateScheduleDraft(detailSchedule),
            schedules,
          )}
          canGoBack={Boolean(dayAgenda)}
          onBack={() => setDetailScheduleId(null)}
          onClose={() => {
            setDetailScheduleId(null);
            setDayAgenda(null);
          }}
          onDuplicate={() => openDuplicateScheduleEditor(detailSchedule)}
          onDelete={() => void deleteSchedule(detailSchedule)}
          onEdit={() => openExistingScheduleEditor(detailSchedule)}
        />
      )}

      {isEditorOpen && editorSchedule && (
        <ScheduleEditor
          key={`${editorSchedule.id || "new"}-${editorSchedule.date}`}
          schedule={editorSchedule}
          instructors={visibleInstructors}
          mainLectures={manageableMainLectures}
          bulkDates={bulkEditorDates || undefined}
          kindColors={kindColors}
          isAdmin={isAdmin}
          role={appRole}
          coreEditable={canEditScheduleCore(access)}
          editable={canEdit(editorSchedule)}
          currentInstructor={activeInstructor}
          assistantStatus={assistantAssignmentStatus(
            { ...editorSchedule, assistantRequired: true },
            schedules,
          )}
          onClose={() => setIsEditorOpen(false)}
          onSave={saveSchedule}
          onBulkSave={saveBulkSchedules}
          onAddAssistant={openAssistantForLecture}
        />
      )}

      {isAccessManagerOpen && (
        <AccessManagerModal
          profiles={managedProfiles}
          instructors={instructors}
          error={accessManagerError}
          saving={isSavingAccess}
          onClose={() => setIsAccessManagerOpen(false)}
          onSave={saveProfileAccess}
        />
      )}

      {isImportOpen && (
        <div className="modal-layer" role="presentation">
          <button
            className="modal-backdrop"
            aria-label="엑셀 가져오기 닫기"
            onClick={() => setIsImportOpen(false)}
          />
          <section
            className="import-modal"
            role="dialog"
            aria-modal="true"
            aria-label={
              importMode === "assistant"
                ? "보조강사 배정 가져오기"
                : "엑셀 일정 가져오기"
            }
          >
            <div className="modal-header">
              <div className="modal-title-row">
                <div className="modal-icon excel">
                  <FileSpreadsheet size={21} />
                </div>
                <div>
                  <span>
                    {importMode === "assistant"
                      ? "보조강사 배정표"
                      : "표준 일정표"}
                  </span>
                  <h2>
                    {importMode === "assistant"
                      ? "보조강사 배정 가져오기"
                      : "엑셀 일정 가져오기"}
                  </h2>
                </div>
              </div>
              <button className="icon-button" aria-label="닫기" onClick={() => setIsImportOpen(false)}>
                <X size={19} />
              </button>
            </div>

            <div className="import-settings">
              <label>
                <span>기준 연도</span>
                <input
                  type="number"
                  value={importYear}
                  min={2020}
                  max={2100}
                  onChange={(event) => setImportYear(Number(event.target.value))}
                />
                <small>
                  엑셀 날짜에 연도가 없을 때만 사용합니다. 예: 08월 03일
                </small>
              </label>
              <div className="import-auto-rule">
                <span>
                  {importMode === "assistant" ? "변경 범위" : "자동 분류 규칙"}
                </span>
                <strong>
                  {importMode === "assistant"
                    ? "본강의 조회 전용 · 보조강의만 동기화"
                    : "유료 강의·항목 일치 → 본강의 · 나머지 → 기타"}
                </strong>
                <small>
                  {importMode === "assistant"
                    ? "강의 정보와 강사 명부는 수정하지 않습니다. 미정과 표기 누락은 기존 배정을 유지합니다."
                    : "비고에 연기 또는 취소가 있으면 일정 상태는 취소가 됩니다."}
                </small>
              </div>
              {importMode === "schedule" && (
                <div className="import-keyword-setting">
                <div className="import-keyword-heading">
                  <div>
                    <span>본강의 판별 항목</span>
                    <small>
                      행 전체에서 아래 항목을 찾습니다. 유료 강의 표기는 항상
                      본강의입니다.
                    </small>
                  </div>
                  <b>{lectureKeywords.length}개</b>
                </div>
                <div className="import-keyword-chips">
                  {lectureKeywords.length > 0 ? (
                    lectureKeywords.map((keyword) => (
                      <span key={keyword}>
                        <input
                          type="color"
                          value={
                            lectureKeywordColors[
                              lectureKeywordColorKey(keyword)
                            ]
                          }
                          aria-label={`${keyword} 판별 항목 색상 선택`}
                          title={`${keyword} 판별 항목 색상 선택`}
                          onChange={(event) =>
                            changeLectureKeywordColor(
                              keyword,
                              event.target.value,
                            )
                          }
                        />
                        <b>{keyword}</b>
                        <button
                          type="button"
                          aria-label={`${keyword} 항목 삭제`}
                          onClick={() => removeLectureKeyword(keyword)}
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))
                  ) : (
                    <small>등록된 항목이 없어 모든 행이 기타로 분류됩니다.</small>
                  )}
                </div>
                <form
                  className="import-keyword-entry"
                  onSubmit={(event) => {
                    event.preventDefault();
                    addLectureKeyword();
                  }}
                >
                  <input
                    value={lectureKeywordInput}
                    aria-label="추가할 본강의 판별 항목"
                    placeholder="추가할 항목 입력"
                    onChange={(event) =>
                      setLectureKeywordInput(event.target.value)
                    }
                  />
                  <button
                    type="submit"
                    className="secondary-button"
                    disabled={!lectureKeywordInput.trim()}
                  >
                    <Plus size={16} />
                    추가
                  </button>
                </form>
                </div>
              )}
            </div>

            <section className="import-archive-panel">
              <div className="import-archive-heading">
                <div>
                  <strong>최근 원본 엑셀</strong>
                  <small>
                    수정·대체본은 이전 원본을 정리하고 최신 파일만 유지합니다.
                  </small>
                </div>
                {isSupabaseConfigured && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={isImportArchiveLoading}
                    onClick={() => void refreshScheduleImportFiles()}
                  >
                    {isImportArchiveLoading ? "확인 중" : "새로고침"}
                  </button>
                )}
              </div>

              {!isSupabaseConfigured ? (
                <p className="import-archive-empty">
                  원본 파일 보관은 서버 연결 환경에서 사용할 수 있습니다.
                </p>
              ) : (
                <div className="import-archive-groups">
                  {(
                    [
                      ["강사별 최근 원본", latestImportByInstructor],
                      ["보조강사 일정별 최근 원본", latestAssistantImports],
                      [
                        "전체 보관 원본",
                        scheduleImportFiles.map((record) => ({
                          label: record.instructors.join(" · "),
                          record,
                        })),
                      ],
                    ] as const
                  ).map(([title, items]) => (
                    <article className="import-archive-group" key={title}>
                      <h3>{title}</h3>
                      <div className="import-archive-list">
                        {items.length > 0 ? (
                          items.map(({ label, record }) => (
                            <div
                              className="import-archive-row"
                              key={`${title}-${label}-${record.id}`}
                            >
                              <span className="import-archive-scope">
                                {label}
                              </span>
                              <span className="import-archive-file">
                                <strong title={record.originalName}>
                                  {record.originalName}
                                </strong>
                                <small>
                                  {formatImportedAt(record.uploadedAt)} ·{" "}
                                  {formatFileSize(record.fileSize)}
                                </small>
                              </span>
                              <span className="import-archive-actions">
                                <button
                                  type="button"
                                  aria-label={`${record.originalName} 다운로드`}
                                  title="원본 다운로드"
                                  disabled={isImportArchiveLoading}
                                  onClick={() =>
                                    void downloadImportedWorkbook(record)
                                  }
                                >
                                  <Download size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="danger"
                                  aria-label={`${record.originalName} 삭제`}
                                  title="원본만 삭제 (일정 유지)"
                                  disabled={isImportArchiveLoading}
                                  onClick={() =>
                                    void removeImportedWorkbook(record)
                                  }
                                >
                                  <Trash2 size={15} />
                                </button>
                              </span>
                            </div>
                          ))
                        ) : (
                          <p className="import-archive-empty">
                            아직 보관된 원본이 없습니다.
                          </p>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {importArchiveMessage && (
                <p className="import-archive-message">{importArchiveMessage}</p>
              )}
            </section>

            <label className={`upload-zone ${isParsing ? "is-loading" : ""}`}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm"
                disabled={isParsing}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void parseWorkbook(file);
                }}
              />
              <div className="upload-icon">
                <Upload size={22} />
              </div>
              <div>
                <strong>{isParsing ? "일정표 분석 중..." : importFileName || "엑셀 파일을 선택하세요"}</strong>
                <span>
                  {importMode === "assistant"
                    ? ".xlsx 달력형 배정표 · 적용 전 추가·유지·삭제를 확인합니다."
                    : ".xlsx 표준 일정표 또는 달력형 보조강사 배정표를 자동으로 구분합니다."}
                </span>
              </div>
              <em>파일 선택</em>
            </label>

            <div className="import-summary-line">
              <CircleAlert size={16} />
              <span>{importMessage}</span>
            </div>

            {importMode === "assistant" &&
              assistantImportOperations.length > 0 && (
                <>
                  <div className="import-scope-notice">
                    <ShieldCheck size={17} />
                    <span>
                      이 반영은 연결된 보조강의만 추가·삭제합니다. 본강의와
                      강사 명부는 변경하지 않습니다.
                    </span>
                  </div>
                  <div className="import-counts assistant-import-counts">
                    {(
                      [
                        ["add", "추가"],
                        ["keep", "유지"],
                        ["remove", "삭제"],
                        ["no_change", "변경 없음"],
                        ["review", "확인 필요"],
                      ] as [AssistantImportAction, string][]
                    ).map(([action, label]) => (
                      <div className={`import-count ${action}`} key={action}>
                        <span>{label}</span>
                        <b>
                          {
                            assistantImportOperations.filter(
                              (item) => item.action === action,
                            ).length
                          }
                        </b>
                      </div>
                    ))}
                  </div>
                  <div className="preview-table-wrap">
                    <table className="preview-table assistant-preview-table">
                      <thead>
                        <tr>
                          <th>결과</th>
                          <th>위치</th>
                          <th>날짜</th>
                          <th>본강의 원본</th>
                          <th>보조강사</th>
                          <th>처리 내용</th>
                        </tr>
                      </thead>
                      <tbody>
                        {assistantImportOperations
                          .slice(0, 120)
                          .map((item) => (
                            <tr key={item.key}>
                              <td>
                                <span className={`action-pill ${item.action}`}>
                                  {item.action === "add" && "추가"}
                                  {item.action === "keep" && "유지"}
                                  {item.action === "remove" && "삭제"}
                                  {item.action === "no_change" && "동일"}
                                  {item.action === "review" && "확인"}
                                </span>
                              </td>
                              <td>
                                {item.sheetName} {String.fromCharCode(64 + item.columnNumber)}
                                {item.rowNumber}
                              </td>
                              <td>{item.date}</td>
                              <td title={item.lectureText}>{item.lectureText}</td>
                              <td>
                                {item.assistantName ||
                                  (item.directiveState === "pending"
                                    ? "미정"
                                    : item.directiveState === "omitted"
                                      ? "표기 없음"
                                      : item.directiveState === "none"
                                        ? "없음"
                                        : "-")}
                              </td>
                              <td title={item.message}>{item.message}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

            {importMode === "schedule" && importCandidates.length > 0 && (
              <>
                <div className="import-counts">
                  {(
                    [
                      ["new", "신규"],
                      ["update", "수정"],
                      ["unchanged", "변경 없음"],
                      ["error", "확인 필요"],
                    ] as [ImportAction, string][]
                  ).map(([action, label]) => (
                    <div className={`import-count ${action}`} key={action}>
                      <span>{label}</span>
                      <b>{importCandidates.filter((item) => item.action === action).length}</b>
                    </div>
                  ))}
                </div>
                <div className="preview-table-wrap">
                  <table className="preview-table">
                    <thead>
                      <tr>
                        <th>결과</th>
                        <th>행</th>
                        <th>날짜</th>
                        <th>강사</th>
                        <th>종류</th>
                        <th>시간</th>
                        <th>지역·장소</th>
                        <th>설명</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importCandidates.slice(0, 80).map((candidate) => (
                        <tr key={candidate.key}>
                          <td>
                            <span className={`action-pill ${candidate.action}`}>
                              {candidate.action === "new" && "신규"}
                              {candidate.action === "update" && "수정"}
                              {candidate.action === "unchanged" && "동일"}
                              {candidate.action === "error" && "확인"}
                            </span>
                          </td>
                          <td>{candidate.rowNumber || "-"}</td>
                          <td>{candidate.schedule?.date || "-"}</td>
                          <td>{candidate.schedule?.instructor || "-"}</td>
                          <td>
                            {candidate.schedule
                              ? KIND_META[candidate.schedule.kind].label
                              : "-"}
                          </td>
                          <td>
                            {candidate.schedule?.startTime
                              ? `${candidate.schedule.startTime}–${candidate.schedule.endTime}`
                              : "-"}
                          </td>
                          <td>
                            {[candidate.schedule?.region, candidate.schedule?.venue]
                              .filter(Boolean)
                              .join(" · ") || "-"}
                          </td>
                          <td>{candidate.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="modal-footer">
              <button className="secondary-button" onClick={() => setIsImportOpen(false)}>
                닫기
              </button>
              <button
                className="primary-button"
                disabled={
                  isParsing ||
                  isSyncing ||
                  (importMode === "assistant"
                    ? !assistantImportOperations.some(
                        (item) =>
                          item.action === "add" || item.action === "remove",
                      )
                    : !importCandidates.some(
                        (item) => item.action !== "error" && item.schedule,
                      ))
                }
                onClick={applyImport}
              >
                <Check size={17} />
                {importMode === "assistant" ? "보조강사 반영" : "일정 반영"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function AuthScreen({
  ready,
  loginId,
  password,
  rememberLoginId,
  error,
  loading,
  onLoginIdChange,
  onPasswordChange,
  onRememberLoginIdChange,
  onSubmit,
}: {
  ready: boolean;
  loginId: string;
  password: string;
  rememberLoginId: boolean;
  error: string;
  loading: boolean;
  onLoginIdChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onRememberLoginIdChange: (value: boolean) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand-mark">
          <CalendarDays size={28} />
        </div>
        <div className="auth-heading">
          <span>사내 통합 스케줄</span>
          <h1>강사 일정 보드</h1>
          <p>회사에서 발급받은 아이디로 로그인하세요.</p>
        </div>

        {!ready ? (
          <div className="auth-loading">
            <LoaderCircle size={23} className="spin" />
            서버 연결을 확인하고 있습니다.
          </div>
        ) : (
          <form className="auth-form" onSubmit={onSubmit}>
            <label>
              <span>아이디</span>
              <input
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={loginId}
                placeholder="aileaders"
                required
                onChange={(event) => onLoginIdChange(event.target.value)}
              />
            </label>
            <label>
              <span>비밀번호</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                required
                minLength={6}
                onChange={(event) => onPasswordChange(event.target.value)}
              />
            </label>
            <label className="auth-remember">
              <input
                type="checkbox"
                checked={rememberLoginId}
                disabled={loading}
                onChange={(event) =>
                  onRememberLoginIdChange(event.target.checked)
                }
              />
              <span>아이디 기억하기</span>
            </label>
            {error && <div className="auth-error">{error}</div>}
            <button type="submit" disabled={loading}>
              {loading ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <ShieldCheck size={18} />
              )}
              {loading ? "로그인 중..." : "로그인"}
            </button>
            <small>
              회원가입은 열려 있지 않습니다. 계정 생성과 권한 설정은 전체
              관리자가 담당합니다.
            </small>
          </form>
        )}
      </section>
    </main>
  );
}

function AccessManagerModal({
  profiles,
  instructors,
  error,
  saving,
  onClose,
  onSave,
}: {
  profiles: UserProfile[];
  instructors: string[];
  error: string;
  saving: boolean;
  onClose: () => void;
  onSave: (
    profileId: string,
    role: StaffRole,
    instructorName: string,
  ) => void;
}) {
  const staffProfiles = profiles.filter((profile) => profile.role !== "admin");
  const [drafts, setDrafts] = useState<
    Record<string, { role: StaffRole; instructorName: string }>
  >(() =>
    Object.fromEntries(
      staffProfiles.map((profile) => [
        profile.id,
        {
          role: profile.role as StaffRole,
          instructorName: profile.instructorName || "",
        },
      ]),
    ),
  );

  function updateDraft(
    profileId: string,
    patch: Partial<{ role: StaffRole; instructorName: string }>,
  ) {
    setDrafts((current) => ({
      ...current,
      [profileId]: { ...current[profileId], ...patch },
    }));
  }

  return (
    <div className="modal-layer" role="presentation">
      <button
        className="modal-backdrop"
        aria-label="계정 권한 닫기"
        onClick={onClose}
      />
      <section
        className="access-manager-modal"
        role="dialog"
        aria-modal="true"
        aria-label="계정 권한 관리"
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <div className="modal-icon access">
              <ShieldCheck size={21} />
            </div>
            <div>
              <span>관리자 설정</span>
              <h2>계정 권한</h2>
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="닫기">
            <X size={19} />
          </button>
        </div>

        <div className="access-manager-body">
          {staffProfiles.length ? (
            <div className="access-profile-list">
              {staffProfiles.map((profile) => {
                const draft = drafts[profile.id] || {
                  role: "assistant" as const,
                  instructorName: "",
                };
                const accountName =
                  profile.displayName || profile.email?.split("@")[0] || "계정";
                return (
                  <div className="access-profile-row" key={profile.id}>
                    <div className="access-profile-identity">
                      <UserRound size={18} />
                      <span>
                        <strong>{accountName}</strong>
                        <small>{profile.email}</small>
                      </span>
                    </div>
                    <label>
                      <span>강사</span>
                      <select
                        value={draft.instructorName}
                        disabled={saving}
                        onChange={(event) =>
                          updateDraft(profile.id, {
                            instructorName: event.target.value,
                          })
                        }
                      >
                        <option value="">선택</option>
                        {instructors.map((instructor) => (
                          <option
                            key={instructor}
                            value={instructor}
                            disabled={profiles.some(
                              (candidate) =>
                                candidate.id !== profile.id &&
                                candidate.instructorName === instructor,
                            )}
                          >
                            {instructor}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>권한</span>
                      <select
                        value={draft.role}
                        disabled={saving}
                        onChange={(event) =>
                          updateDraft(profile.id, {
                            role: event.target.value as StaffRole,
                          })
                        }
                      >
                        <option value="lead">주강사</option>
                        <option value="assistant">보조강사</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="access-profile-save"
                      aria-label={`${accountName} 권한 저장`}
                      title="권한 저장"
                      disabled={saving || !draft.instructorName}
                      onClick={() =>
                        onSave(
                          profile.id,
                          draft.role,
                          draft.instructorName,
                        )
                      }
                    >
                      {saving ? (
                        <LoaderCircle className="spin" size={17} />
                      ) : (
                        <Check size={17} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="access-manager-empty">
              <UsersRound size={28} />
              <strong>등록된 강사 계정이 없습니다.</strong>
            </div>
          )}
          {error && (
            <p className="access-manager-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="modal-footer">
          <button className="secondary-button" onClick={onClose}>
            닫기
          </button>
        </div>
      </section>
    </div>
  );
}

function SortableInstructorColorRow({
  instructor,
  color,
  canChangeColor,
  canReorder,
  canDelete,
  onColorChange,
  onDelete,
}: {
  instructor: string;
  color: string;
  canChangeColor: boolean;
  canReorder: boolean;
  canDelete: boolean;
  onColorChange: (color: string) => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: instructor, disabled: !canReorder });

  return (
    <div
      ref={setNodeRef}
      className={`instructor-color-row ${
        canChangeColor ? "" : "is-locked"
      } ${canDelete ? "can-delete" : ""} ${
        isDragging ? "is-dragging" : ""
      }`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      <button
        type="button"
        className="drag-handle"
        disabled={!canReorder}
        aria-label={`${instructor} 강사 순서 이동`}
        title={canReorder ? "드래그해서 강사 순서 변경" : "전체 관리자만 변경 가능"}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={18} />
      </button>
      <span
        className="instructor-color-preview"
        style={{ background: color }}
      />
      <span className="instructor-name">{instructor}</span>
      <input
        type="color"
        value={color}
        disabled={!canChangeColor}
        aria-label={`${instructor} 강사 색상 선택`}
        title={
          canChangeColor
            ? `${instructor} 강사 색상 선택`
            : "본인 색상만 변경할 수 있습니다"
        }
        onChange={(event) => onColorChange(event.target.value)}
      />
      {canDelete && (
        <button
          type="button"
          className="instructor-delete-button"
          aria-label={`${instructor} 강사 삭제`}
          title={`${instructor} 강사와 관련 일정 삭제`}
          onClick={onDelete}
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}

function DayScheduleDrawer({
  date,
  schedules,
  allSchedules,
  instructorColors,
  kindColors,
  canCreate,
  onClose,
  onCreate,
  onSelect,
}: {
  date: string;
  schedules: Schedule[];
  allSchedules: Schedule[];
  instructorColors: Record<string, string>;
  kindColors: Record<ScheduleKind, string>;
  canCreate: boolean;
  onClose: () => void;
  onCreate: () => void;
  onSelect: (schedule: Schedule) => void;
}) {
  return (
    <div className="drawer-layer" role="presentation">
      <button
        className="drawer-backdrop"
        aria-label="일별 일정 닫기"
        onClick={onClose}
      />
      <section
        className="schedule-drawer day-agenda-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${koreanDateLabel(date)} 일정`}
      >
        <div className="drawer-header day-agenda-header">
          <div>
            <span>일별 일정</span>
            <h2>{koreanDateLabel(date)}</h2>
          </div>
          <strong className="day-agenda-count">{schedules.length}건</strong>
          <button className="icon-button" onClick={onClose} aria-label="닫기">
            <X size={19} />
          </button>
        </div>

        <div className="drawer-body day-agenda-body">
          {schedules.length ? (
            <div className="day-agenda-list">
              {schedules.map((schedule) => {
                const assistantStatus = assistantAssignmentStatus(
                  schedule,
                  allSchedules,
                );
                const assistantSummary = assistantSummaryValue(
                  assistantStatus,
                  assignedAssistantNames(schedule, allSchedules),
                );
                const place = [regionText(schedule), schedule.venue]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <button
                    type="button"
                    className={`day-agenda-item schedule-${schedule.status}`}
                    key={schedule.id}
                    style={
                      {
                        "--instructor-color": instructorColor(
                          schedule.instructor,
                          instructorColors,
                        ),
                      } as React.CSSProperties
                    }
                    aria-label={`${schedule.instructor} ${
                      schedule.topic || KIND_META[schedule.kind].label
                    } 일정 상세 보기`}
                    onClick={() => onSelect(schedule)}
                  >
                    <span className="day-agenda-item-time">
                      {scheduleTimeLabel(schedule)}
                    </span>
                    <span className="day-agenda-item-copy">
                      <span className="day-agenda-item-heading">
                        <strong>{schedule.instructor}</strong>
                        <span
                          className="day-agenda-kind"
                          style={{ color: kindColors[schedule.kind] }}
                        >
                          {KIND_META[schedule.kind].label}
                        </span>
                        {schedule.status !== "confirmed" && (
                          <span
                            className="day-agenda-status"
                            style={{ color: STATUS_META[schedule.status].color }}
                          >
                            {STATUS_META[schedule.status].label}
                          </span>
                        )}
                      </span>
                      <b>{schedule.topic || KIND_META[schedule.kind].label}</b>
                      {place && <small>{place}</small>}
                      {assistantSummary && assistantStatus && (
                        <small
                          className="day-agenda-assistant"
                          style={{
                            color:
                              ASSISTANT_ASSIGNMENT_META[assistantStatus].color,
                          }}
                        >
                          보조강사 {assistantSummary}
                        </small>
                      )}
                    </span>
                    <ChevronRight size={18} className="day-agenda-chevron" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="day-agenda-empty-state">
              <CalendarDays size={30} />
              <strong>예정된 일정이 없습니다.</strong>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <button className="secondary-button" onClick={onClose}>
            닫기
          </button>
          <div className="drawer-footer-spacer" />
          {canCreate && (
            <button className="primary-button" onClick={onCreate}>
              <Plus size={17} />
              등록
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function ScheduleDetailDrawer({
  schedule,
  allSchedules,
  instructorColors,
  kindColors,
  canEdit,
  canDuplicate,
  canGoBack,
  onBack,
  onClose,
  onDuplicate,
  onDelete,
  onEdit,
}: {
  schedule: Schedule;
  allSchedules: Schedule[];
  instructorColors: Record<string, string>;
  kindColors: Record<ScheduleKind, string>;
  canEdit: boolean;
  canDuplicate: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const assistantStatus = assistantAssignmentStatus(schedule, allSchedules);
  const assistantNames = assignedAssistantNames(schedule, allSchedules);
  const parentLecture = schedule.parentScheduleId
    ? allSchedules.find((item) => item.id === schedule.parentScheduleId)
    : undefined;
  const place = [schedule.region, schedule.venue].filter(Boolean).join(" · ");
  const arrivalTime = calculateArrival(
    schedule.startTime,
    schedule.arrivalMinutes,
  );

  return (
    <div className="drawer-layer" role="presentation">
      <button
        className="drawer-backdrop"
        aria-label="일정 상세 닫기"
        onClick={onClose}
      />
      <section
        className="schedule-drawer schedule-detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="일정 상세"
      >
        <div className="drawer-header schedule-detail-header">
          {canGoBack && (
            <button
              className="icon-button"
              onClick={onBack}
              aria-label="일별 일정으로 돌아가기"
              title="일별 일정으로 돌아가기"
            >
              <ChevronLeft size={19} />
            </button>
          )}
          <div>
            <span>일정 상세</span>
            <h2>{schedule.topic || KIND_META[schedule.kind].label}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="닫기">
            <X size={19} />
          </button>
        </div>

        {!canEdit && (
          <div className="permission-notice">
            <ShieldCheck size={17} />
            이 일정은 조회만 가능합니다.
          </div>
        )}

        <div className="drawer-body schedule-detail-body">
          <div
            className={`schedule-detail-summary schedule-${schedule.status}`}
            style={
              {
                "--instructor-color": instructorColor(
                  schedule.instructor,
                  instructorColors,
                ),
              } as React.CSSProperties
            }
          >
            <span
              className="schedule-detail-kind"
              style={{ color: kindColors[schedule.kind] }}
            >
              {KIND_META[schedule.kind].label}
            </span>
            <span
              className="schedule-detail-status"
              style={{ color: STATUS_META[schedule.status].color }}
            >
              {STATUS_META[schedule.status].label}
            </span>
            <strong>{schedule.instructor}</strong>
            <p>{schedule.topic || KIND_META[schedule.kind].label}</p>
          </div>

          <dl className="schedule-detail-list">
            <div>
              <dt>
                <CalendarDays size={17} />
                날짜
              </dt>
              <dd>{koreanDateLabel(schedule.date)}</dd>
            </div>
            <div>
              <dt>
                <Clock3 size={17} />
                시간
              </dt>
              <dd>
                {scheduleTimeLabel(schedule)}
                {schedule.session ? ` · ${schedule.session}` : ""}
              </dd>
            </div>
            <div>
              <dt>
                <UserRound size={17} />
                강사
              </dt>
              <dd>{schedule.instructor}</dd>
            </div>
            <div>
              <dt>
                <MapPin size={17} />
                장소
              </dt>
              <dd>{place || "미정"}</dd>
            </div>
            {arrivalTime && schedule.arrivalMinutes > 0 && (
              <div>
                <dt>
                  <Clock3 size={17} />
                  권장 집결
                </dt>
                <dd>
                  {arrivalTime} · 시작 {schedule.arrivalMinutes}분 전
                </dd>
              </div>
            )}
          </dl>

          {schedule.kind === "lecture" && assistantStatus && (
            <section className="schedule-detail-section">
              <span>보조강사</span>
              <strong
                style={{
                  color: ASSISTANT_ASSIGNMENT_META[assistantStatus].color,
                }}
              >
                {ASSISTANT_ASSIGNMENT_META[assistantStatus].label}
              </strong>
              <p>
                {assistantStatus === "assigned"
                  ? assistantNames.join(" · ")
                  : assistantStatus === "not_required"
                    ? "이 본강의에는 보조강사가 필요하지 않습니다."
                    : "아직 연결된 보조강의가 없습니다."}
              </p>
            </section>
          )}

          {schedule.kind === "assistant" && (
            <section className="schedule-detail-section">
              <span>연결 본강의</span>
              <strong>
                {parentLecture?.topic || schedule.topic || "배정된 본강의"}
              </strong>
              <p>
                {parentLecture ? (
                  <>
                  {parentLecture.instructor} · {scheduleTimeLabel(parentLecture)}
                  </>
                ) : (
                  scheduleTimeLabel(schedule)
                )}
              </p>
            </section>
          )}

          <section className="schedule-detail-section schedule-detail-note">
            <span>메모</span>
            <p>{schedule.note?.trim() || "등록된 메모가 없습니다."}</p>
          </section>

          <div className="source-line">
            <span>등록 경로</span>
            <b>{schedule.source === "excel" ? "엑셀 가져오기" : "직접 등록"}</b>
          </div>
        </div>

        <div className="drawer-footer">
          <button className="secondary-button" onClick={onClose}>
            닫기
          </button>
          <div className="drawer-footer-spacer" />
          {canDuplicate && (
            <button className="secondary-button" onClick={onDuplicate}>
              <Copy size={17} />
              복제
            </button>
          )}
          {canEdit && (
            <>
              <button className="danger-button" onClick={onDelete}>
                <Trash2 size={17} />
                삭제
              </button>
              <button className="primary-button" onClick={onEdit}>
                <Pencil size={17} />
                수정
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function ScheduleEditor({
  schedule,
  instructors,
  mainLectures,
  bulkDates,
  kindColors,
  isAdmin,
  role,
  coreEditable,
  editable,
  currentInstructor,
  assistantStatus,
  onClose,
  onSave,
  onBulkSave,
  onAddAssistant,
}: {
  schedule: Schedule;
  instructors: string[];
  mainLectures: Schedule[];
  bulkDates?: string[];
  kindColors: Record<ScheduleKind, string>;
  isAdmin: boolean;
  role: AppRole;
  coreEditable: boolean;
  editable: boolean;
  currentInstructor?: string;
  assistantStatus: AssistantAssignmentStatus | null;
  onClose: () => void;
  onSave: (schedule: Schedule) => void;
  onBulkSave: (
    schedule: Schedule,
    dates: string[],
    parentScheduleIds: Record<string, string>,
  ) => void;
  onAddAssistant: (lecture: Schedule) => void;
}) {
  const [form, setForm] = useState(schedule);
  const [bulkParentScheduleIds, setBulkParentScheduleIds] = useState<
    Record<string, string>
  >({});
  const isNew = !schedule.id;
  const isBulk = Boolean(bulkDates?.length);
  const [showDetails, setShowDetails] = useState(!isNew);
  const [attemptedSave, setAttemptedSave] = useState(false);
  const isOff = form.kind === "off";
  const isOffice = form.kind === "office";
  const isOther = form.kind === "other";
  const isAssistant = form.kind === "assistant";
  const isBulkAssistant = isBulk && isAssistant;
  const displayedAssistantStatus: AssistantAssignmentStatus =
    !form.assistantRequired
      ? "not_required"
      : assistantStatus === "assigned"
        ? "assigned"
        : "unassigned";
  const availableMainLectures = useMemo(
    () =>
      mainLectures.filter(
        (lecture) =>
          lecture.id !== schedule.id && lecture.date === form.date,
      ),
    [form.date, mainLectures, schedule.id],
  );
  const selectedMainLecture = availableMainLectures.find(
    (lecture) => lecture.id === form.parentScheduleId,
  );
  const currentParentAvailability = parentLectureAvailability(
    form.date,
    mainLectures,
    schedule.id,
  );
  const hasSelectableMainLectures = availableMainLectures.some(
    (lecture) =>
      lecture.status !== "cancelled" ||
      lecture.id === form.parentScheduleId,
  );
  const hasAllBulkParentLectures = Boolean(
    bulkDates?.every((date) => {
      const selectedId = bulkParentScheduleIds[date];
      return mainLectures.some(
        (lecture) =>
          lecture.id === selectedId &&
          lecture.date === date &&
          lecture.status !== "cancelled",
      );
    }),
  );
  const hasPartialTime = Boolean(form.startTime) !== Boolean(form.endTime);
  const hasInvalidTime = Boolean(
    form.startTime && form.endTime && form.endTime <= form.startTime,
  );
  const needsOtherDescription = isOther && !form.topic?.trim();
  const needsParentLecture =
    coreEditable &&
    isAssistant &&
    (isBulk ? !hasAllBulkParentLectures : !selectedMainLecture);
  const canSubmit = Boolean(
    form.date &&
      form.instructor &&
      !needsOtherDescription &&
      !needsParentLecture &&
      !hasPartialTime &&
      !hasInvalidTime,
  );
  const arrivalTime = calculateArrival(form.startTime, form.arrivalMinutes);
  const lockedInstructor =
    !isAdmin && !(role === "lead" && isAssistant)
      ? currentInstructor
      : undefined;

  function update<K extends keyof Schedule>(key: K, value: Schedule[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseKind(kind: ScheduleKind) {
    if (
      kind === "assistant" &&
      !isNew &&
      !isBulk &&
      schedule.kind === "lecture"
    ) {
      onAddAssistant(schedule);
      return;
    }
    if (kind === "assistant" && bulkDates) {
      const automaticParents = Object.fromEntries(
        bulkDates.flatMap((date) => {
          const candidates = mainLectures.filter(
            (lecture) =>
              lecture.date === date && lecture.status !== "cancelled",
          );
          return candidates.length === 1 ? [[date, candidates[0].id]] : [];
        }),
      );
      setBulkParentScheduleIds(automaticParents);
    } else if (kind !== "assistant") {
      setBulkParentScheduleIds({});
    }
    setForm((current) => ({
      ...current,
      kind,
      assistantRequired:
        kind === "lecture"
          ? current.kind === "lecture"
            ? current.assistantRequired
            : true
          : false,
      ...(kind !== "assistant" ? { parentScheduleId: undefined } : {}),
      ...(kind === "office" ? { region: undefined } : {}),
      ...(kind === "off"
        ? {
            startTime: undefined,
            endTime: undefined,
            region: undefined,
            venue: undefined,
            session: "종일",
            arrivalMinutes: 0,
          }
        : {}),
    }));
  }

  function chooseParentLecture(parentScheduleId: string) {
    const parentLecture = availableMainLectures.find(
      (lecture) => lecture.id === parentScheduleId,
    );
    if (!parentLecture) {
      update("parentScheduleId", undefined);
      return;
    }
    setForm((current) => ({
      ...current,
      parentScheduleId: parentLecture.id,
      date: parentLecture.date,
      startTime: parentLecture.startTime,
      endTime: parentLecture.endTime,
      region: parentLecture.region,
      venue: parentLecture.venue,
      session: parentLecture.session || deriveSession(parentLecture.startTime),
      topic: parentLecture.topic,
      status: parentLecture.status,
    }));
  }

  function submit() {
    setAttemptedSave(true);
    if (!canSubmit) return;
    const normalizedForm: Schedule = {
      ...form,
      assistantRequired:
        form.kind === "lecture" && form.assistantRequired,
      ...(form.kind === "office" || form.kind === "off"
        ? { region: undefined }
        : {}),
    };
    if (isBulk && bulkDates) {
      onBulkSave(normalizedForm, bulkDates, bulkParentScheduleIds);
      return;
    }
    onSave(normalizedForm);
  }

  return (
    <div className="drawer-layer" role="presentation">
      <button className="drawer-backdrop" aria-label="일정 닫기" onClick={onClose} />
      <section className="schedule-drawer" role="dialog" aria-modal="true" aria-label="일정 상세">
        <div className="drawer-header">
          <div>
            <span>{isBulk ? "여러 날짜 일정" : isNew ? "새로운 일정" : "일정 상세"}</span>
            <h2>
              {isBulk
                ? `${bulkDates?.length || 0}개 날짜 일괄 등록`
                : isNew
                  ? "일정 등록"
                  : form.topic || KIND_META[form.kind].label}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="닫기">
            <X size={19} />
          </button>
        </div>

        {role === "assistant" && editable ? (
          <div className="permission-notice">
            <ShieldCheck size={17} />
            배정 상태와 메모만 수정할 수 있습니다.
          </div>
        ) : !editable ? (
          <div className="permission-notice">
            <ShieldCheck size={17} />
            다른 강사의 일정은 조회만 가능합니다.
          </div>
        ) : null}

        <div className="drawer-body">
          <div className="form-section-heading">
            <div>
              <span>필수 정보</span>
              <strong>
                {isBulk
                  ? "선택한 날짜에 공통으로 적용할 내용을 입력하세요"
                  : "일정의 핵심 내용부터 입력하세요"}
              </strong>
            </div>
            <small>* 기타 일정 내용은 필수입니다.</small>
          </div>

          <div className="field full">
            <span>일정 종류</span>
            <div className="kind-choice-grid">
              {(Object.keys(KIND_META) as ScheduleKind[]).map((kind) => {
                const active = form.kind === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    disabled={!editable || !coreEditable}
                    className={active ? "active" : ""}
                    style={
                      {
                        "--choice-color": kindColors[kind],
                        borderColor: active ? kindColors[kind] : undefined,
                      } as React.CSSProperties
                    }
                    onClick={() => chooseKind(kind)}
                  >
                    <span style={{ background: kindColors[kind] }} />
                    {KIND_META[kind].label}
                  </button>
                );
              })}
            </div>
          </div>

          {form.kind === "lecture" && (
            <div className="assistant-requirement-panel">
              <div className="assistant-requirement-heading">
                <div>
                  <Link2 size={18} />
                  <span>
                    <strong>보조강사</strong>
                    <small>
                      필요로 설정하면 연결된 보조강의가 없을 때 미배정으로 표시됩니다.
                    </small>
                  </span>
                </div>
                <b
                  style={{
                    color:
                      ASSISTANT_ASSIGNMENT_META[displayedAssistantStatus].color,
                  }}
                >
                  {ASSISTANT_ASSIGNMENT_META[displayedAssistantStatus].label}
                </b>
              </div>
              <div className="assistant-requirement-actions">
                <button
                  type="button"
                  disabled={!editable || !coreEditable}
                  className={form.assistantRequired ? "active" : ""}
                  onClick={() => update("assistantRequired", true)}
                >
                  보조 필요
                </button>
                <button
                  type="button"
                  disabled={!editable || !coreEditable}
                  className={!form.assistantRequired ? "active" : ""}
                  onClick={() => update("assistantRequired", false)}
                >
                  보조 불필요
                </button>
              </div>
              {!isNew && schedule.kind === "lecture" && (
                <button
                  type="button"
                  className="secondary-button assistant-add-button"
                  disabled={!editable || !coreEditable}
                  onClick={() => onAddAssistant(schedule)}
                >
                  <Plus size={16} />
                  보조강의 추가
                </button>
              )}
            </div>
          )}

          <label className="field full">
            <span>담당 강사</span>
            <div className="field-with-icon">
              <UserRound size={16} />
              <select
                value={lockedInstructor || form.instructor}
                disabled={
                  !editable ||
                  !coreEditable ||
                  (!isAdmin && !(role === "lead" && isAssistant))
                }
                onChange={(event) => update("instructor", event.target.value)}
              >
                {instructors.map((instructor) => (
                  <option key={instructor} value={instructor}>
                    {instructor}
                  </option>
                ))}
              </select>
            </div>
          </label>

          {isBulk ? (
            <div className="bulk-date-summary">
              <div>
                <CalendarDays size={18} />
                <strong>선택한 날짜 {bulkDates?.length || 0}개</strong>
              </div>
              <div className="bulk-date-chips">
                {bulkDates?.map((date) => <span key={date}>{date}</span>)}
              </div>
            </div>
          ) : (
            <label className="field full">
              <span>날짜</span>
              <input
                type="date"
                value={form.date}
                disabled={!editable || !coreEditable}
                onChange={(event) => {
                  const date = event.target.value;
                  setForm((current) => {
                    const linkedLecture = mainLectures.find(
                      (lecture) => lecture.id === current.parentScheduleId,
                    );
                    return {
                      ...current,
                      date,
                      parentScheduleId:
                        linkedLecture && linkedLecture.date === date
                          ? current.parentScheduleId
                          : undefined,
                    };
                  });
                }}
              />
            </label>
          )}

          {isAssistant && coreEditable && (
            <div className="parent-lecture-panel">
              <div className="parent-lecture-heading">
                <div>
                  <Link2 size={17} />
                  <strong>{isBulk ? "날짜별 연결할 본강의" : "연결할 본강의"}</strong>
                </div>
                <span>필수</span>
              </div>
              {isBulk ? (
                <div className="bulk-parent-lecture-list">
                  {bulkDates?.map((date) => {
                    const candidates = mainLectures.filter(
                      (lecture) =>
                        lecture.date === date && lecture.status !== "cancelled",
                    );
                    const availability = parentLectureAvailability(
                      date,
                          mainLectures,
                      schedule.id,
                    );
                    return (
                      <label className="bulk-parent-lecture-row" key={date}>
                        <span>{date}</span>
                        <select
                          value={bulkParentScheduleIds[date] || ""}
                          disabled={
                            !editable || !coreEditable || candidates.length === 0
                          }
                          onChange={(event) =>
                            setBulkParentScheduleIds((current) => ({
                              ...current,
                              [date]: event.target.value,
                            }))
                          }
                        >
                          <option value="">
                            {candidates.length > 0
                              ? "본강의를 선택하세요"
                              : parentLectureAvailabilityOptionLabel(
                                  availability,
                                )}
                          </option>
                          {candidates.map((lecture) => (
                            <option key={lecture.id} value={lecture.id}>
                              {parentLectureLabel(lecture)}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <label className="field full">
                  <span>본강의 선택</span>
                  <select
                    value={selectedMainLecture?.id || ""}
                    disabled={
                      !editable || !coreEditable || !hasSelectableMainLectures
                    }
                    onChange={(event) => chooseParentLecture(event.target.value)}
                  >
                    <option value="">
                      {hasSelectableMainLectures
                        ? "본강의를 선택하세요"
                        : parentLectureAvailabilityOptionLabel(
                            currentParentAvailability,
                          )}
                    </option>
                    {availableMainLectures.map((lecture) => (
                      <option
                        key={lecture.id}
                        value={lecture.id}
                        disabled={
                          lecture.status === "cancelled" &&
                          lecture.id !== form.parentScheduleId
                        }
                      >
                        {parentLectureLabel(lecture)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!isBulk &&
                !selectedMainLecture &&
                currentParentAvailability !== "available" &&
                currentParentAvailability !== "empty" && (
                  <small className="parent-lecture-warning">
                    {parentLectureAvailabilityMessage(
                      currentParentAvailability,
                    )}
                  </small>
                )}
              <small>
                {isBulk
                  ? "후보가 하나뿐인 날짜는 자동 선택됩니다. 각 본강의의 시간, 지역, 장소, 강의명과 상태가 적용됩니다."
                  : "선택한 본강의의 날짜, 시간, 지역, 장소, 강의명과 상태를 가져옵니다. 가져온 내용은 아래에서 개별 수정할 수 있습니다."}
              </small>
              {!isBulk && selectedMainLecture && (
                <div className="parent-lecture-summary">
                  <span>연결됨</span>
                  <strong>{selectedMainLecture.topic || "본강의"}</strong>
                  <small>
                    {selectedMainLecture.instructor} · {selectedMainLecture.date} · {selectedMainLecture.startTime || "시간 미정"}
                  </small>
                </div>
              )}
              {attemptedSave && needsParentLecture && (
                <small className="field-error">연결할 본강의를 선택해주세요.</small>
              )}
            </div>
          )}

          {!isOff && !isBulkAssistant && (
            <>
              <div className="field-grid">
                <label className="field">
                  <span>시작 시간</span>
                  <input
                    type="time"
                    value={form.startTime || ""}
                    disabled={!editable || !coreEditable}
                    onChange={(event) => {
                      const startTime = event.target.value || undefined;
                      setForm((current) => ({
                        ...current,
                        startTime,
                        session: deriveSession(startTime),
                      }));
                    }}
                  />
                </label>
                <label className="field">
                  <span>종료 시간</span>
                  <input
                    type="time"
                    value={form.endTime || ""}
                    disabled={!editable || !coreEditable}
                    onChange={(event) =>
                      update("endTime", event.target.value || undefined)
                    }
                  />
                </label>
              </div>
              <small className="field-helper">
                시간을 모르면 시작·종료 시간을 모두 비워두세요.
              </small>
              {(hasPartialTime || hasInvalidTime) && (
                <small className="field-error">
                  {hasPartialTime
                    ? "시작 시간과 종료 시간을 모두 입력하거나 모두 비워주세요."
                    : "종료 시간은 시작 시간보다 늦어야 합니다."}
                </small>
              )}
            </>
          )}

          {!isOff && !isOffice && !isBulkAssistant && (
            <label className="field full">
              <span>지역</span>
              <input
                value={form.region || ""}
                disabled={!editable || !coreEditable}
                placeholder="비워두면 지역 미정으로 표시됩니다."
                onChange={(event) => update("region", event.target.value)}
              />
            </label>
          )}

          {!isBulkAssistant && (
            <>
              <label className="field full">
                <span>
                  {isOther
                    ? "기타 일정 내용 *"
                    : isOff
                      ? "휴무 사유"
                      : "강의명·업무명"}
                </span>
                <input
                  value={form.topic || ""}
                  disabled={!editable || !coreEditable}
                  placeholder={
                    isOther
                      ? "예: 팀 회의, 외부 행사, 장비 점검"
                      : isOff
                        ? "예: 연차, 대체 휴무"
                        : "예: 제미나이, 클로드, 교안 정리"
                  }
                  onChange={(event) => update("topic", event.target.value)}
                />
              </label>
              {attemptedSave && needsOtherDescription && (
                <small className="field-error">기타 일정 내용을 입력해주세요.</small>
              )}
            </>
          )}

          {!isBulkAssistant && (
            <>
              <button
                type="button"
                className="details-toggle"
                aria-expanded={showDetails}
                onClick={() => setShowDetails((current) => !current)}
              >
                <div>
                  <strong>상세 정보</strong>
                  <span>상태, 장소, 도착 준비 시간, 메모</span>
                </div>
                <ChevronRight
                  size={20}
                  className={showDetails ? "is-open" : ""}
                />
              </button>

              {showDetails && (
                <div className="optional-fields">
              <div className="status-choice">
                {(Object.keys(STATUS_META) as ScheduleStatus[]).map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={!editable}
                    className={form.status === status ? "active" : ""}
                    style={{
                      borderColor:
                        form.status === status
                          ? STATUS_META[status].color
                          : undefined,
                      color:
                        form.status === status
                          ? STATUS_META[status].color
                          : undefined,
                      background:
                        form.status === status
                          ? `${STATUS_META[status].color}12`
                          : undefined,
                    }}
                    onClick={() => update("status", status)}
                  >
                    <span style={{ background: STATUS_META[status].color }} />
                    {STATUS_META[status].label}
                  </button>
                ))}
              </div>

              {!isOff && (
                <>
                  <label className="field full">
                    <span>장소</span>
                    <div className="field-with-icon">
                      <MapPin size={18} />
                      <input
                        value={form.venue || ""}
                        disabled={!editable || !coreEditable}
                        placeholder="장소 또는 미정"
                        onChange={(event) => update("venue", event.target.value)}
                      />
                    </div>
                  </label>

                  <div className="field-grid">
                    <label className="field">
                      <span>시간대</span>
                      <select
                        value={form.session || deriveSession(form.startTime)}
                        disabled={!editable || !coreEditable}
                        onChange={(event) => update("session", event.target.value)}
                      >
                        <option value="종일">시간 미정</option>
                        <option value="오전">오전</option>
                        <option value="오후">오후</option>
                        <option value="야간">야간</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>도착 준비 시간</span>
                      <select
                        value={form.arrivalMinutes}
                        disabled={!editable || !coreEditable}
                        onChange={(event) =>
                          update("arrivalMinutes", Number(event.target.value))
                        }
                      >
                        <option value={0}>설정 안 함</option>
                        <option value={15}>15분 전</option>
                        <option value={30}>30분 전</option>
                        <option value={45}>45분 전</option>
                        <option value={60}>60분 전</option>
                      </select>
                    </label>
                  </div>

                  {arrivalTime && (
                    <div className="arrival-callout">
                      <Clock3 size={19} />
                      <div>
                        <span>권장 도착 시각</span>
                        <b>{arrivalTime}</b>
                        <small>시작 {form.arrivalMinutes}분 전</small>
                      </div>
                    </div>
                  )}
                </>
              )}

              <label className="field full">
                <span>메모</span>
                <textarea
                  value={form.note || ""}
                  disabled={!editable}
                  rows={4}
                  placeholder="담당자 전달사항을 입력하세요."
                  onChange={(event) => update("note", event.target.value)}
                />
              </label>
                </div>
              )}
            </>
          )}

          {isBulkAssistant && (
            <label className="field full bulk-common-note">
              <span>공통 메모</span>
              <textarea
                value={form.note || ""}
                disabled={!editable}
                rows={4}
                placeholder="선택한 모든 보조강의에 적용할 메모를 입력하세요."
                onChange={(event) => update("note", event.target.value)}
              />
              <small>
                시간, 지역, 장소, 강의명과 상태는 날짜별 본강의를 그대로 따릅니다.
              </small>
            </label>
          )}

          {!isNew && (
            <div className="source-line">
              <span>등록 경로</span>
              <b>{form.source === "excel" ? "엑셀 가져오기" : "직접 등록"}</b>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <div className="drawer-footer-spacer" />
          <button className="secondary-button" onClick={onClose}>
            닫기
          </button>
          {editable && (
            <button
              className="primary-button"
              disabled={!canSubmit}
              onClick={submit}
            >
              <Check size={17} />
              {isBulk
                ? `${bulkDates?.length || 0}개 등록`
                : isNew
                  ? "등록"
                  : "저장"}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
