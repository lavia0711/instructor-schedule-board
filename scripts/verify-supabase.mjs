import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.API_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey =
  process.env.PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secretKey = process.env.SECRET_KEY || process.env.SUPABASE_SECRET_KEY;

assert.ok(url, "API_URL is required");
assert.ok(publishableKey, "PUBLISHABLE_KEY is required");
assert.ok(secretKey, "SECRET_KEY is required");

const clientOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

const service = createClient(url, secretKey, clientOptions);
const adminClient = createClient(url, publishableKey, clientOptions);
const instructorClient = createClient(url, publishableKey, clientOptions);
const assistantClient = createClient(url, publishableKey, clientOptions);
const anonymousClient = createClient(url, publishableKey, clientOptions);

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const password = `Verify-${randomUUID()}!`;
const adminEmail = `admin-${suffix}@example.test`;
const instructorEmail = `instructor-${suffix}@example.test`;
const assistantEmail = `assistant-${suffix}@example.test`;
const instructorName = `검증강사-${suffix}`;
const assistantName = `검증보조-${suffix}`;
const otherInstructorName = `다른강사-${suffix}`;
let adminUserId;
let instructorUserId;
let assistantUserId;
const createdScheduleIds = [];
let importFileId;
let importObjectPath;

function ensure(result, label) {
  if (result.error) {
    throw new Error(`${label}: ${result.error.message}`);
  }
  return result.data;
}

try {
  const adminUser = ensure(
    await service.auth.admin.createUser({
      email: adminEmail,
      password,
      email_confirm: true,
      user_metadata: { display_name: "검증 관리자" },
    }),
    "create admin user",
  );
  adminUserId = adminUser.user.id;

  const instructorUser = ensure(
    await service.auth.admin.createUser({
      email: instructorEmail,
      password,
      email_confirm: true,
      user_metadata: { display_name: "검증 강사" },
    }),
    "create instructor user",
  );
  instructorUserId = instructorUser.user.id;

  const assistantUser = ensure(
    await service.auth.admin.createUser({
      email: assistantEmail,
      password,
      email_confirm: true,
      user_metadata: { display_name: "검증 보조강사" },
    }),
    "create assistant user",
  );
  assistantUserId = assistantUser.user.id;

  ensure(
    await service.from("instructors").upsert([
      { name: instructorName, color: "#2563eb", sort_order: 0 },
      { name: assistantName, color: "#0f9f88", sort_order: 1 },
      { name: otherInstructorName, color: "#7c3aed", sort_order: 2 },
    ]),
    "create instructors",
  );
  ensure(
    await service
      .from("profiles")
      .update({ role: "admin", instructor_name: null })
      .eq("id", adminUserId),
    "promote admin",
  );
  ensure(
    await service
      .from("profiles")
      .update({ role: "lead", instructor_name: instructorName })
      .eq("id", instructorUserId),
    "connect instructor profile",
  );
  ensure(
    await service
      .from("profiles")
      .update({ role: "assistant", instructor_name: assistantName })
      .eq("id", assistantUserId),
    "connect assistant profile",
  );

  ensure(
    await adminClient.auth.signInWithPassword({ email: adminEmail, password }),
    "admin sign in",
  );
  ensure(
    await instructorClient.auth.signInWithPassword({
      email: instructorEmail,
      password,
    }),
    "instructor sign in",
  );
  ensure(
    await assistantClient.auth.signInWithPassword({
      email: assistantEmail,
      password,
    }),
    "assistant sign in",
  );

  importObjectPath = `verification/${randomUUID()}.xlsx`;
  ensure(
    await adminClient.storage
      .from("schedule-imports")
      .upload(importObjectPath, new Blob(["verification"]), {
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    "admin import file upload",
  );

  const importFile = ensure(
    await adminClient
      .from("schedule_import_files")
      .insert({
        storage_path: importObjectPath,
        original_name: "verification.xlsx",
        replacement_key: `verification-${suffix}.xlsx`,
        content_type:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        file_size: 12,
        instructors: [instructorName],
        schedule_kinds: ["lecture"],
        scope_signature: `verification-${suffix}`,
      })
      .select("id")
      .single(),
    "admin import metadata insert",
  );
  importFileId = importFile.id;

  const instructorImportRows = ensure(
    await instructorClient.from("schedule_import_files").select("id"),
    "instructor import metadata read",
  );
  assert.equal(
    instructorImportRows.length,
    0,
    "instructors must not read archived import metadata",
  );

  const instructorImportUpload = await instructorClient.storage
    .from("schedule-imports")
    .upload(`verification/${randomUUID()}.xlsx`, new Blob(["forbidden"]), {
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  assert.ok(
    instructorImportUpload.error,
    "instructors must not upload archived import files",
  );

  const downloadedImport = ensure(
    await adminClient.storage
      .from("schedule-imports")
      .download(importObjectPath),
    "admin import file download",
  );
  assert.equal(
    await downloadedImport.text(),
    "verification",
    "admin should download the exact archived file",
  );

  const ownScheduleId = randomUUID();
  const otherScheduleId = randomUUID();
  const assistantScheduleId = randomUUID();
  createdScheduleIds.push(
    ownScheduleId,
    otherScheduleId,
    assistantScheduleId,
  );
  ensure(
    await adminClient.from("schedules").insert([
      {
        id: ownScheduleId,
        schedule_date: "2026-07-17",
        start_time: "10:00",
        end_time: "11:00",
        instructor: instructorName,
        kind: "lecture",
        status: "confirmed",
        assistant_required: true,
        source: "manual",
      },
      {
        id: otherScheduleId,
        schedule_date: "2026-07-18",
        start_time: "14:00",
        end_time: "15:00",
        instructor: otherInstructorName,
        kind: "lecture",
        status: "confirmed",
        assistant_required: true,
        source: "manual",
      },
      {
        id: assistantScheduleId,
        schedule_date: "2026-07-17",
        start_time: "10:00",
        end_time: "11:00",
        instructor: otherInstructorName,
        kind: "assistant",
        status: "confirmed",
        parent_schedule_id: ownScheduleId,
        assistant_required: false,
        source: "manual",
      },
    ]),
    "admin schedule insert",
  );

  const visibleSchedules = ensure(
    await instructorClient.from("schedules").select("id"),
    "instructor schedule read",
  );
  assert.equal(visibleSchedules.length, 3, "staff should read all schedules");

  const assistantVisibleSchedules = ensure(
    await assistantClient.from("schedules").select("id,kind,instructor"),
    "assistant schedule read",
  );
  assert.deepEqual(
    assistantVisibleSchedules,
    [
      {
        id: assistantScheduleId,
        kind: "assistant",
        instructor: assistantName,
      },
    ],
    "assistant should see only their assigned assistant schedule",
  );

  const assistantVisibleInstructors = ensure(
    await assistantClient.from("instructors").select("name"),
    "assistant instructor read",
  );
  assert.deepEqual(
    assistantVisibleInstructors,
    [{ name: assistantName }],
    "assistant should not receive other instructor names",
  );

  const forbiddenAssistantInsert = await assistantClient.from("schedules").insert({
    schedule_date: "2026-07-17",
    instructor: assistantName,
    kind: "assistant",
    status: "confirmed",
    parent_schedule_id: ownScheduleId,
    source: "manual",
  });
  assert.ok(
    forbiddenAssistantInsert.error,
    "assistant must not register an assistant schedule",
  );

  const forbiddenAssistantCoreUpdate = await assistantClient
    .from("schedules")
    .update({ schedule_date: "2026-07-18" })
    .eq("id", assistantScheduleId);
  assert.ok(
    forbiddenAssistantCoreUpdate.error,
    "assistant must not change assignment details",
  );

  const forbiddenAssistantArrivalUpdate = await assistantClient
    .from("schedules")
    .update({ arrival_minutes: 45 })
    .eq("id", assistantScheduleId);
  assert.ok(
    forbiddenAssistantArrivalUpdate.error,
    "assistant must not change arrival time",
  );

  const assistantNoteUpdate = ensure(
    await assistantClient
      .from("schedules")
      .update({ note: "보조강사 확인" })
      .eq("id", assistantScheduleId)
      .select("id"),
    "assistant note update",
  );
  assert.equal(
    assistantNoteUpdate.length,
    1,
    "assistant should update their assigned schedule note",
  );

  const invalidAssistantRequirement = await adminClient
    .from("schedules")
    .insert({
      schedule_date: "2026-07-20",
      instructor: instructorName,
      kind: "office",
      status: "confirmed",
      assistant_required: true,
      source: "manual",
    });
  assert.ok(
    invalidAssistantRequirement.error,
    "non-lecture schedules must not require an assistant",
  );

  const ownUpdate = ensure(
    await instructorClient
      .from("schedules")
      .update({ topic: "본인 일정 수정", assistant_required: false })
      .eq("id", ownScheduleId)
      .select("id"),
    "own schedule update",
  );
  assert.equal(ownUpdate.length, 1, "instructor should update own schedule");

  const updatedRequirement = ensure(
    await instructorClient
      .from("schedules")
      .select("assistant_required")
      .eq("id", ownScheduleId)
      .single(),
    "read updated assistant requirement",
  );
  assert.equal(
    updatedRequirement.assistant_required,
    false,
    "assistant requirement should persist",
  );

  const otherUpdate = ensure(
    await instructorClient
      .from("schedules")
      .update({ topic: "수정되면 안 됨" })
      .eq("id", otherScheduleId)
      .select("id"),
    "other schedule update",
  );
  assert.equal(
    otherUpdate.length,
    0,
    "instructor must not update another instructor's schedule",
  );

  const cancelledLecture = ensure(
    await instructorClient
      .from("schedules")
      .update({ status: "cancelled" })
      .eq("id", ownScheduleId)
      .select("id"),
    "cancel own lecture",
  );
  assert.equal(cancelledLecture.length, 1, "instructor should cancel own lecture");

  const cascadedAssistant = ensure(
    await instructorClient
      .from("schedules")
      .select("status")
      .eq("id", assistantScheduleId)
      .single(),
    "read cascaded assistant status",
  );
  assert.equal(
    cascadedAssistant.status,
    "cancelled",
    "cancelling a lecture should cancel its linked assistant across RLS ownership",
  );

  const forbiddenInsert = await instructorClient.from("schedules").insert({
    schedule_date: "2026-07-19",
        instructor: assistantName,
    kind: "office",
    status: "confirmed",
    source: "manual",
  });
  assert.ok(forbiddenInsert.error, "instructor must not insert another schedule");

  const anonymousRead = await anonymousClient.from("schedules").select("id");
  assert.ok(anonymousRead.error, "anonymous users must not read schedules");

  const settingsUpdate = ensure(
    await instructorClient
      .from("workspace_settings")
      .update({ lecture_keywords: ["권한 검증"] })
      .eq("id", "default")
      .select("id"),
    "instructor settings update",
  );
  assert.equal(settingsUpdate.length, 0, "only admins may update settings");

  const adminSettingsUpdate = ensure(
    await adminClient
      .from("workspace_settings")
      .update({ lecture_keywords: ["제미나이", "클로드"] })
      .eq("id", "default")
      .select("id"),
    "admin settings update",
  );
  assert.equal(adminSettingsUpdate.length, 1, "admin should update settings");

  ensure(
    await adminClient.storage
      .from("schedule-imports")
      .remove([importObjectPath]),
    "admin import file delete",
  );
  importObjectPath = undefined;
  const deletedImportRows = ensure(
    await adminClient
      .from("schedule_import_files")
      .delete()
      .eq("id", importFileId)
      .select("id"),
    "admin import metadata delete",
  );
  assert.equal(
    deletedImportRows.length,
    1,
    "admin should delete archived import metadata",
  );
  importFileId = undefined;

  console.log("Supabase schema, grants, and RLS verification passed.");
} finally {
  if (importFileId) {
    await service
      .from("schedule_import_files")
      .delete()
      .eq("id", importFileId);
  }
  if (importObjectPath) {
    await service.storage.from("schedule-imports").remove([importObjectPath]);
  }
  if (createdScheduleIds.length > 0) {
    await service.from("schedules").delete().in("id", createdScheduleIds);
  }
  if (adminUserId) await service.auth.admin.deleteUser(adminUserId);
  if (instructorUserId) await service.auth.admin.deleteUser(instructorUserId);
  if (assistantUserId) await service.auth.admin.deleteUser(assistantUserId);
  await service
    .from("instructors")
    .delete()
    .in("name", [instructorName, assistantName, otherInstructorName]);
}
