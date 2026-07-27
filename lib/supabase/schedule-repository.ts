import type { RealtimeChannel } from "@supabase/supabase-js";
import type {
  AppRole,
  InstructorRecord,
  Schedule,
  ScheduleImportFileRecord,
  UserProfile,
  WorkspaceSettings,
} from "@/lib/schedule-types";
import { getSupabaseClient } from "@/lib/supabase/client";

const SCHEDULE_IMPORT_BUCKET = "schedule-imports";

type ScheduleRow = {
  id: string;
  schedule_date: string;
  start_time: string | null;
  end_time: string | null;
  instructor: string;
  region: string | null;
  venue: string | null;
  session: string | null;
  topic: string | null;
  kind: Schedule["kind"];
  status: Schedule["status"];
  note: string | null;
  parent_schedule_id: string | null;
  assistant_required: boolean;
  arrival_minutes: number;
  source: "manual" | "excel";
  modified_at: string;
};

type InstructorRow = {
  name: string;
  color: string;
  sort_order: number;
};

type ProfileRow = {
  id: string;
  email: string | null;
  display_name: string | null;
  role: AppRole;
  instructor_name: string | null;
};

type SettingsRow = {
  kind_colors: WorkspaceSettings["kindColors"];
  lecture_keywords: string[];
  lecture_keyword_colors: Record<string, string>;
};

type ScheduleImportFileRow = {
  id: string;
  storage_path: string;
  original_name: string;
  content_type: string;
  file_size: number;
  instructors: string[];
  schedule_kinds: Schedule["kind"][];
  uploaded_at: string;
};

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase 연결 정보가 설정되지 않았습니다.");
  return client;
}

function cleanTime(value: string | null) {
  return value ? value.slice(0, 5) : undefined;
}

function fromScheduleRow(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    date: row.schedule_date,
    startTime: cleanTime(row.start_time),
    endTime: cleanTime(row.end_time),
    instructor: row.instructor,
    region: row.region || undefined,
    venue: row.venue || undefined,
    session: row.session || undefined,
    topic: row.topic || undefined,
    kind: row.kind,
    status: row.status,
    note: row.note || undefined,
    parentScheduleId: row.parent_schedule_id || undefined,
    assistantRequired: row.kind === "lecture" && row.assistant_required,
    arrivalMinutes: row.arrival_minutes,
    source: row.source,
    modifiedAt: row.modified_at,
  };
}

function toScheduleRow(schedule: Schedule) {
  return {
    id: schedule.id || crypto.randomUUID(),
    schedule_date: schedule.date,
    start_time: schedule.startTime || null,
    end_time: schedule.endTime || null,
    instructor: schedule.instructor.trim(),
    region: schedule.region?.trim() || null,
    venue: schedule.venue?.trim() || null,
    session: schedule.session?.trim() || null,
    topic: schedule.topic?.trim() || null,
    kind: schedule.kind,
    status: schedule.status,
    note: schedule.note?.trim() || null,
    parent_schedule_id: schedule.parentScheduleId || null,
    assistant_required:
      schedule.kind === "lecture" && schedule.assistantRequired,
    arrival_minutes: schedule.arrivalMinutes,
    source: schedule.source === "excel" ? "excel" : "manual",
  };
}

function fromProfileRow(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    email: row.email || undefined,
    displayName: row.display_name || undefined,
    role: row.role,
    instructorName: row.instructor_name || undefined,
  };
}

function fromScheduleImportFileRow(
  row: ScheduleImportFileRow,
): ScheduleImportFileRecord {
  return {
    id: row.id,
    storagePath: row.storage_path,
    originalName: row.original_name,
    contentType: row.content_type,
    fileSize: Number(row.file_size),
    instructors: row.instructors || [],
    scheduleKinds: row.schedule_kinds || [],
    uploadedAt: row.uploaded_at,
  };
}

function replacementKey(fileName: string) {
  return fileName.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
}

function scheduleImportScope(schedules: Schedule[]) {
  const instructors = Array.from(
    new Set(
      schedules
        .map((schedule) => schedule.instructor.trim())
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "ko-KR"));
  const scheduleKinds = Array.from(
    new Set(schedules.map((schedule) => schedule.kind)),
  ).sort();

  return {
    instructors,
    scheduleKinds,
    signature: JSON.stringify({
      instructors: instructors.map((name) =>
        name.normalize("NFKC").toLocaleLowerCase("ko-KR"),
      ),
      scheduleKinds,
    }),
  };
}

function importObjectPath(file: File) {
  const extension = file.name.toLocaleLowerCase("en-US").endsWith(".xlsm")
    ? "xlsm"
    : "xlsx";
  const now = new Date();
  const folder = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0"),
  ].join("/");
  return `${folder}/${crypto.randomUUID()}.${extension}`;
}

export async function loadRemoteWorkspace() {
  const client = requireClient();
  const [scheduleResult, instructorResult, settingsResult] = await Promise.all([
    client.from("schedules").select("*").order("schedule_date"),
    client
      .from("instructors")
      .select("name,color,sort_order")
      .order("sort_order")
      .order("name"),
    client
      .from("workspace_settings")
      .select("kind_colors,lecture_keywords,lecture_keyword_colors")
      .eq("id", "default")
      .single(),
  ]);

  if (scheduleResult.error) throw scheduleResult.error;
  if (instructorResult.error) throw instructorResult.error;
  if (settingsResult.error) throw settingsResult.error;

  const settings = settingsResult.data as SettingsRow;
  return {
    schedules: (scheduleResult.data as ScheduleRow[]).map(fromScheduleRow),
    instructors: (instructorResult.data as InstructorRow[]).map((row) => ({
      name: row.name,
      color: row.color,
      sortOrder: row.sort_order,
    })),
    settings: {
      kindColors: settings.kind_colors || {},
      lectureKeywords: settings.lecture_keywords || [],
      lectureKeywordColors: settings.lecture_keyword_colors || {},
    } satisfies WorkspaceSettings,
  };
}

export async function loadCurrentProfile(userId: string) {
  const client = requireClient();
  const { data, error } = await client
    .from("profiles")
    .select("id,email,display_name,role,instructor_name")
    .eq("id", userId)
    .single();

  if (error) throw error;
  return fromProfileRow(data as ProfileRow);
}

export async function loadRemoteProfiles() {
  const client = requireClient();
  const { data, error } = await client
    .from("profiles")
    .select("id,email,display_name,role,instructor_name")
    .order("display_name")
    .order("email");

  if (error) throw error;
  return (data as ProfileRow[]).map(fromProfileRow);
}

export async function updateRemoteProfileAccess(
  profileId: string,
  role: Exclude<AppRole, "admin">,
  instructorName: string,
) {
  const client = requireClient();
  const { data, error } = await client
    .from("profiles")
    .update({ role, instructor_name: instructorName.trim() })
    .eq("id", profileId)
    .select("id,email,display_name,role,instructor_name")
    .single();

  if (error) throw error;
  return fromProfileRow(data as ProfileRow);
}

export async function saveRemoteSchedules(schedules: Schedule[]) {
  if (schedules.length === 0) return [];
  const client = requireClient();
  const rows = schedules.map(toScheduleRow);
  const { data, error } = await client
    .from("schedules")
    .upsert(rows, { onConflict: "id" })
    .select();

  if (error) throw error;
  return (data as ScheduleRow[]).map(fromScheduleRow);
}

export async function updateRemoteSchedule(schedule: Schedule) {
  const client = requireClient();
  const { id, ...row } = toScheduleRow(schedule);
  const { data, error } = await client
    .from("schedules")
    .update(row)
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return fromScheduleRow(data as ScheduleRow);
}

export async function deleteRemoteSchedule(scheduleId: string) {
  const client = requireClient();
  const { error } = await client.from("schedules").delete().eq("id", scheduleId);
  if (error) throw error;
}

export async function deleteRemoteInstructor(instructor: string) {
  const client = requireClient();
  const { error } = await client
    .from("instructors")
    .delete()
    .eq("name", instructor.trim());
  if (error) throw error;
}

export async function saveRemoteInstructors(instructors: InstructorRecord[]) {
  if (instructors.length === 0) return;
  const client = requireClient();
  const { error } = await client.from("instructors").upsert(
    instructors.map((instructor) => ({
      name: instructor.name.trim(),
      color: instructor.color,
      sort_order: instructor.sortOrder,
    })),
    { onConflict: "name" },
  );
  if (error) throw error;
}

export async function saveRemoteWorkspaceSettings(
  settings: WorkspaceSettings,
) {
  const client = requireClient();
  const { error } = await client
    .from("workspace_settings")
    .update({
      kind_colors: settings.kindColors,
      lecture_keywords: settings.lectureKeywords,
      lecture_keyword_colors: settings.lectureKeywordColors,
    })
    .eq("id", "default");
  if (error) throw error;
}

export async function loadScheduleImportFiles() {
  const client = requireClient();
  const { data, error } = await client
    .from("schedule_import_files")
    .select(
      "id,storage_path,original_name,content_type,file_size,instructors,schedule_kinds,uploaded_at",
    )
    .order("uploaded_at", { ascending: false })
    .limit(500);

  if (error) throw error;
  return (data as ScheduleImportFileRow[]).map(fromScheduleImportFileRow);
}

export async function archiveScheduleImportFile(
  file: File,
  importedSchedules: Schedule[],
) {
  const client = requireClient();
  const scope = scheduleImportScope(importedSchedules);
  if (scope.instructors.length === 0 || scope.scheduleKinds.length === 0) {
    throw new Error("원본 파일에 연결할 일정 범위를 찾지 못했습니다.");
  }
  if (file.size < 1 || file.size > 26_214_400) {
    throw new Error("원본 엑셀 파일은 25MB 이하만 보관할 수 있습니다.");
  }

  const objectPath = importObjectPath(file);
  const normalizedName = replacementKey(file.name);
  const contentType =
    file.type ||
    (file.name.toLocaleLowerCase("en-US").endsWith(".xlsm")
      ? "application/vnd.ms-excel.sheet.macroenabled.12"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

  const [sameNameResult, sameScopeResult] = await Promise.all([
    client
      .from("schedule_import_files")
      .select("id,storage_path")
      .eq("replacement_key", normalizedName),
    client
      .from("schedule_import_files")
      .select("id,storage_path")
      .eq("scope_signature", scope.signature),
  ]);
  if (sameNameResult.error) throw sameNameResult.error;
  if (sameScopeResult.error) throw sameScopeResult.error;

  const previousFiles = Array.from(
    new Map(
      [...sameNameResult.data, ...sameScopeResult.data].map((item) => [
        item.id,
        item as { id: string; storage_path: string },
      ]),
    ).values(),
  );

  const uploadResult = await client.storage
    .from(SCHEDULE_IMPORT_BUCKET)
    .upload(objectPath, file, {
      contentType,
      upsert: false,
    });
  if (uploadResult.error) throw uploadResult.error;

  const insertResult = await client
    .from("schedule_import_files")
    .insert({
      storage_path: objectPath,
      original_name: file.name,
      replacement_key: normalizedName,
      content_type: contentType,
      file_size: file.size,
      instructors: scope.instructors,
      schedule_kinds: scope.scheduleKinds,
      scope_signature: scope.signature,
    })
    .select(
      "id,storage_path,original_name,content_type,file_size,instructors,schedule_kinds,uploaded_at",
    )
    .single();

  if (insertResult.error) {
    await client.storage.from(SCHEDULE_IMPORT_BUCKET).remove([objectPath]);
    throw insertResult.error;
  }

  let cleanupWarning = "";
  if (previousFiles.length > 0) {
    const storageResult = await client.storage
      .from(SCHEDULE_IMPORT_BUCKET)
      .remove(previousFiles.map((item) => item.storage_path));

    if (storageResult.error) {
      cleanupWarning = `이전 원본 정리 실패: ${storageResult.error.message}`;
    } else {
      const deleteResult = await client
        .from("schedule_import_files")
        .delete()
        .in(
          "id",
          previousFiles.map((item) => item.id),
        );
      if (deleteResult.error) {
        cleanupWarning = `이전 원본 기록 정리 실패: ${deleteResult.error.message}`;
      }
    }
  }

  return {
    record: fromScheduleImportFileRow(
      insertResult.data as ScheduleImportFileRow,
    ),
    replacedCount: cleanupWarning ? 0 : previousFiles.length,
    cleanupWarning,
  };
}

export async function downloadScheduleImportFile(
  record: ScheduleImportFileRecord,
) {
  const client = requireClient();
  const { data, error } = await client.storage
    .from(SCHEDULE_IMPORT_BUCKET)
    .download(record.storagePath);
  if (error) throw error;
  return data;
}

export async function deleteScheduleImportFile(
  record: ScheduleImportFileRecord,
) {
  const client = requireClient();
  const storageResult = await client.storage
    .from(SCHEDULE_IMPORT_BUCKET)
    .remove([record.storagePath]);
  if (storageResult.error) throw storageResult.error;

  const { error } = await client
    .from("schedule_import_files")
    .delete()
    .eq("id", record.id);
  if (error) throw error;
}

export function subscribeToRemoteWorkspace(onChange: () => void) {
  const client = requireClient();
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(onChange, 120);
  };

  const channel: RealtimeChannel = client
    .channel("schedule-workspace")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "schedules" },
      refresh,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "instructors" },
      refresh,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "workspace_settings" },
      refresh,
    )
    .subscribe();

  return () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    void client.removeChannel(channel);
  };
}
