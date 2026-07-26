-- Limit authenticated users to the operations protected by administrator RLS.
revoke all privileges
  on table public.schedule_import_files
  from anon, authenticated;

grant select, insert, delete
  on table public.schedule_import_files
  to authenticated;
