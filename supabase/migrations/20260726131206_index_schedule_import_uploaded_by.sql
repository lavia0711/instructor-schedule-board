-- Cover the uploaded_by foreign key used when an auth user is removed.
create index schedule_import_files_uploaded_by_idx
  on public.schedule_import_files (uploaded_by);
