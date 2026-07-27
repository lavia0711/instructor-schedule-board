alter type public.app_role rename value 'instructor' to 'lead';

alter table public.profiles
  alter column role set default 'assistant';

create unique index profiles_unique_instructor_account_idx
  on public.profiles (instructor_name)
  where instructor_name is not null;

create or replace function private.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.profiles
  where id = (select auth.uid());
$$;

create or replace function private.can_create_schedule(
  schedule_instructor text,
  schedule_kind public.schedule_kind,
  schedule_parent_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with actor as (
    select role, instructor_name
    from public.profiles
    where id = (select auth.uid())
  )
  select coalesce((
    select case
      when actor.role = 'admin' then true
      when actor.role <> 'lead' or actor.instructor_name is null then false
      when schedule_kind <> 'assistant' then
        schedule_instructor = actor.instructor_name
      else exists (
        select 1
        from public.schedules as parent
        where parent.id = schedule_parent_id
          and parent.kind = 'lecture'
          and parent.instructor = actor.instructor_name
      )
    end
    from actor
  ), false);
$$;

create or replace function private.can_manage_schedule(
  schedule_instructor text,
  schedule_kind public.schedule_kind,
  schedule_parent_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with actor as (
    select role, instructor_name
    from public.profiles
    where id = (select auth.uid())
  )
  select coalesce((
    select case
      when actor.role = 'admin' then true
      when actor.role = 'lead' and actor.instructor_name is not null then
        case
          when schedule_kind <> 'assistant' then
            schedule_instructor = actor.instructor_name
          else exists (
            select 1
            from public.schedules as parent
            where parent.id = schedule_parent_id
              and parent.kind = 'lecture'
              and parent.instructor = actor.instructor_name
          )
        end
      when actor.role = 'assistant' and actor.instructor_name is not null then
        schedule_kind = 'assistant'
        and schedule_instructor = actor.instructor_name
      else false
    end
    from actor
  ), false);
$$;

revoke all on function private.current_app_role() from public, anon;
revoke all on function private.can_create_schedule(text, public.schedule_kind, uuid)
  from public, anon;
revoke all on function private.can_manage_schedule(text, public.schedule_kind, uuid)
  from public, anon;
grant execute on function private.current_app_role() to authenticated;
grant execute on function private.can_create_schedule(text, public.schedule_kind, uuid)
  to authenticated;
grant execute on function private.can_manage_schedule(text, public.schedule_kind, uuid)
  to authenticated;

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
      raise exception '보조강사는 자신에게 배정된 보조강의만 수정할 수 있습니다.'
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
      old.source,
      old.created_by,
      old.created_at
    ) then
      raise exception '보조강사는 배정 정보와 본강의 연결을 변경할 수 없습니다.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_assistant_schedule_update()
  from public, anon, authenticated, service_role;

create trigger schedules_enforce_assistant_update
before update on public.schedules
for each row execute function private.enforce_assistant_schedule_update();

drop policy "staff can read instructors" on public.instructors;
create policy "staff can read permitted instructors"
on public.instructors for select
to authenticated
using (
  (select private.current_app_role()) in ('admin', 'lead')
  or name = (select private.current_instructor_name())
);

drop policy "staff can read schedules" on public.schedules;
drop policy "admins and owners can insert schedules" on public.schedules;
drop policy "admins and owners can update schedules" on public.schedules;
drop policy "admins can delete schedules" on public.schedules;

create policy "staff can read permitted schedules"
on public.schedules for select
to authenticated
using (
  (select private.current_app_role()) in ('admin', 'lead')
  or (
    (select private.current_app_role()) = 'assistant'
    and kind = 'assistant'
    and instructor = (select private.current_instructor_name())
  )
);

create policy "staff can insert permitted schedules"
on public.schedules for insert
to authenticated
with check (
  (select private.can_create_schedule(instructor, kind, parent_schedule_id))
);

create policy "staff can update permitted schedules"
on public.schedules for update
to authenticated
using (
  (select private.can_manage_schedule(instructor, kind, parent_schedule_id))
)
with check (
  (select private.can_manage_schedule(instructor, kind, parent_schedule_id))
);

create policy "staff can delete permitted schedules"
on public.schedules for delete
to authenticated
using (
  (select private.can_manage_schedule(instructor, kind, parent_schedule_id))
);
