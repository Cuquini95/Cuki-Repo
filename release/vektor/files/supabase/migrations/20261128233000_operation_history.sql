begin;
create table public.vektor_operation_history (
  event_id bigint generated always as identity primary key,
  project_id text not null references public.vektor_pilot_fleet(project_id),
  revision bigint not null,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid, actor_name text not null,
  collection text not null, action text not null, object_id text not null, folio text not null
);
create index vektor_operation_history_project on public.vektor_operation_history(project_id,event_id desc);
create index vektor_operation_history_folio on public.vektor_operation_history(project_id,folio,event_id desc);
alter table public.vektor_operation_history enable row level security;
revoke all on public.vektor_operation_history from public, anon, authenticated;
grant select on public.vektor_operation_history to authenticated;
create policy member_history on public.vektor_operation_history for select to authenticated
using(exists(select 1 from public.vektor_pilot_members m where m.user_id=(select auth.uid()) and m.project_id=vektor_operation_history.project_id));

create function public.vektor_record_operations() returns trigger language plpgsql security definer set search_path='' as $$
declare domain text; actor uuid := auth.uid(); actor_label text;
begin
  select display_name into actor_label from public.vektor_pilot_members where project_id=new.project_id and user_id=actor;
  if actor_label is null then
    select display_name into actor_label from public.vektor_shift_assignments where project_id=new.project_id and user_id=actor;
  end if;
  foreach domain in array array['vehicles','issues','workOrders','purchaseOrders','parts','stockMovements','expenses','serviceReminders','meterReadings','shiftDispatches','inspections','downtimeEvents','fuelEntries'] loop
    if new.snapshot->domain is not distinct from old.snapshot->domain then continue; end if;
    insert into public.vektor_operation_history(project_id,revision,actor_id,actor_name,collection,action,object_id,folio)
    select new.project_id,new.revision,actor,coalesce(actor_label,actor::text,'Servicio de importación'),domain,
      case when n.item is null then 'Retiro' when o.item is not null then 'Edición'
           when domain='stockMovements' and n.item->>'reason' like 'Devolución desde %' then 'Devolución'
           else 'Alta' end,
      coalesce(n.id,o.id),coalesce(n.item->>'code',o.item->>'code',n.item->>'referenceCode',n.item->>'reference',n.id,o.id)
    from (select x->>'id' id,x item from jsonb_array_elements(case when jsonb_typeof(old.snapshot->domain)='array' then old.snapshot->domain else '[]'::jsonb end) x) o
    full join (select x->>'id' id,x item from jsonb_array_elements(case when jsonb_typeof(new.snapshot->domain)='array' then new.snapshot->domain else '[]'::jsonb end) x) n using(id)
    where n.item is distinct from o.item and coalesce(n.id,o.id) is not null;
  end loop;
  return new;
end $$;
revoke all on function public.vektor_record_operations() from public,anon,authenticated;
create trigger vektor_operation_history after update of snapshot on public.vektor_pilot_fleet for each row execute function public.vektor_record_operations();
commit;
