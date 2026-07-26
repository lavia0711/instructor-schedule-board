-- Archive imported Excel sources for administrator-only retrieval.
create table public.schedule_import_files (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique
    check (length(storage_path) between 1 and 500),
  original_name text not null
    check (length(trim(original_name)) between 1 and 255),
  replacement_key text not null
    check (length(replacement_key) between 1 and 255),
  content_type text not null
    check (length(content_type) between 1 and 120),
  file_size bigint not null
    check (file_size between 1 and 26214400),
  instructors text[] not null
    check (cardinality(instructors) > 0),
  schedule_kinds public.schedule_kind[] not null
    check (cardinality(schedule_kinds) > 0),
  scope_signature text not null
    check (length(scope_signature) between 1 and 10000),
  uploaded_by uuid references auth.users(id) on delete set null
    default auth.uid(),
  uploaded_at timestamptz not null default now()
);

create index schedule_import_files_uploaded_at_idx
  on public.schedule_import_files (uploaded_at desc);
create index schedule_import_files_replacement_key_uploaded_at_idx
  on public.schedule_import_files (replacement_key, uploaded_at desc);
create index schedule_import_files_scope_uploaded_at_idx
  on public.schedule_import_files (scope_signature, uploaded_at desc);

alter table public.schedule_import_files enable row level security;

create policy "admins can read schedule import files"
on public.schedule_import_files for select
to authenticated
using ((select private.is_admin()));

create policy "admins can insert schedule import files"
on public.schedule_import_files for insert
to authenticated
with check ((select private.is_admin()));

create policy "admins can delete schedule import files"
on public.schedule_import_files for delete
to authenticated
using ((select private.is_admin()));

revoke all on table public.schedule_import_files from anon;
grant select, insert, delete
  on table public.schedule_import_files to authenticated;
grant select, insert, update, delete
  on table public.schedule_import_files to service_role;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'schedule-imports',
  'schedule-imports',
  false,
  26214400,
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel.sheet.macroenabled.12',
    'application/octet-stream'
  ]::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "admins can upload schedule import objects"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'schedule-imports'
  and (select private.is_admin())
  and lower(storage.extension(name)) in ('xlsx', 'xlsm')
);

-- Storage uploads return the inserted object row, so SELECT is required as
-- well as INSERT for a successful authenticated upload.
create policy "admins can read schedule import objects"
on storage.objects for select
to authenticated
using (
  bucket_id = 'schedule-imports'
  and (select private.is_admin())
);

create policy "admins can delete schedule import objects"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'schedule-imports'
  and (select private.is_admin())
);
