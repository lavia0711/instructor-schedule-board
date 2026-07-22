create or replace function private.enforce_assistant_schedule_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select private.current_app_role()) = 'assistant' then
    if old.kind <> 'assistant'
      or old.instructor <> (select private.current_instructor_name())
    then
      raise exception 'Assistants may only update their assigned assistant schedules.'
        using errcode = '42501';
    end if;

    if row(
      new.schedule_date,
      new.start_time,
      new.end_time,
      new.instructor,
      new.region,
      new.venue,
      new.session,
      new.topic,
      new.kind,
      new.parent_schedule_id,
      new.assistant_required,
      new.arrival_minutes,
      new.source,
      new.created_by,
      new.created_at
    ) is distinct from row(
      old.schedule_date,
      old.start_time,
      old.end_time,
      old.instructor,
      old.region,
      old.venue,
      old.session,
      old.topic,
      old.kind,
      old.parent_schedule_id,
      old.assistant_required,
      old.arrival_minutes,
      old.source,
      old.created_by,
      old.created_at
    ) then
      raise exception 'Assistants may only update schedule status and notes.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_assistant_schedule_update()
  from public, anon, authenticated, service_role;
