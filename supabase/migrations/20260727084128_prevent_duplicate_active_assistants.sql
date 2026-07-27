with ranked_assignments as (
  select
    id,
    row_number() over (
      partition by parent_schedule_id, lower(btrim(instructor))
      order by created_at, id
    ) as duplicate_rank
  from public.schedules
  where kind = 'assistant'
    and status <> 'cancelled'
    and parent_schedule_id is not null
)
delete from public.schedules as schedule
using ranked_assignments as ranked
where schedule.id = ranked.id
  and ranked.duplicate_rank > 1;

create unique index schedules_unique_active_assistant_assignment_idx
  on public.schedules (parent_schedule_id, lower(btrim(instructor)))
  where kind = 'assistant'
    and status <> 'cancelled'
    and parent_schedule_id is not null;
