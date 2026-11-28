begin;
create table public.vektor_release_register (
  project_id text not null references public.vektor_pilot_fleet(project_id),
  event_id text not null,
  vehicle_id text not null,
  work_order_id text,
  actor_id uuid not null,
  recorded_at timestamptz not null default now(),
  verification jsonb not null,
  primary key(project_id,event_id)
);
alter table public.vektor_release_register enable row level security;
grant select on public.vektor_release_register to authenticated;
create policy read_release_register on public.vektor_release_register for select to authenticated
using (exists(select 1 from public.vektor_pilot_members m where m.project_id=vektor_release_register.project_id and m.user_id=(select auth.uid())));

create function public.vektor_guard_workshop_release() returns trigger language plpgsql
security definer set search_path='' as $$
declare
  v jsonb; w jsonb; previous jsonb; event jsonb; verification jsonb; signed_order text;
  actor uuid := auth.uid(); manager text; dispatcher text; approved_position text;
  downtime_ids text[] := '{}'; release_ids text[] := '{}'; vehicle_ids text[] := '{}'; closing_ids text[];
begin
  if new.snapshot->'vehicles' is not distinct from old.snapshot->'vehicles' and
     new.snapshot->'workOrders' is not distinct from old.snapshot->'workOrders' and
     new.snapshot->'downtimeEvents' is not distinct from old.snapshot->'downtimeEvents' and
     new.snapshot->'auditLogs' is not distinct from old.snapshot->'auditLogs' then return new; end if;

  select m.display_name,m.position_code into manager,approved_position from public.vektor_pilot_members m
    where m.project_id=new.project_id and m.user_id=actor and m.role='gerencia';
  select a.display_name into dispatcher from public.vektor_shift_assignments a
    where a.project_id=new.project_id and a.user_id=actor and a.role='despacho';

  for event in select e from jsonb_array_elements(coalesce(new.snapshot->'auditLogs','[]')) e
    where e->>'action'='vehicle:release' and not exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'auditLogs','[]')) a where a->>'id'=e->>'id')
  loop
    verification:=event->'releaseVerification';
    if actor is null or (manager is null and dispatcher is null) or
       (verification->'checklistPassed') is distinct from '{"operationalTest":true,"safetyGuardsAndHse":true,"fluidAndLeakCheck":true}'::jsonb or
       not coalesce((verification->>'releasedBy'=manager and verification->>'releaseRole'='gerencia' and verification->>'releasePositionCode'=approved_position) or
                    (verification->>'releasedBy'=dispatcher and verification->>'releaseRole'='coordinador' and verification->>'releasePositionCode'='despacho'),false) or
       verification->>'releasedBy' is distinct from event->>'actorName' or
       event->>'timestamp' is distinct from verification->>'releasedAt' or nullif(verification->>'releasedAt','') is null or
       nullif(event->>'id','') is null or event->>'projectId' is distinct from new.project_id then
      raise exception 'La liberación requiere una firma autorizada con las tres verificaciones.'; end if;

    select a into previous from jsonb_array_elements(coalesce(old.snapshot->'vehicles','[]')) a where a->>'id'=event->>'targetId';
    select a into v from jsonb_array_elements(coalesce(new.snapshot->'vehicles','[]')) a where a->>'id'=event->>'targetId';
    if previous->>'status' is distinct from 'Pendiente de liberación' or v is null or
       coalesce(v->>'projectId',new.project_id)<>new.project_id or v->>'status' not in ('Activo','Pendiente de liberación') or
       exists(select 1 from jsonb_array_elements(coalesce(new.snapshot->'issues','[]')) i where i->>'vehicleId'=event->>'targetId' and i->>'priority'='Crítica' and i->>'status' in ('Abierta','En atención')) or
       exists(select 1 from jsonb_array_elements(coalesce(new.snapshot->'workOrders','[]')) o where o->>'vehicleId'=event->>'targetId' and o->>'status' not in ('Completada','Cancelada')) or
       exists(select 1 from jsonb_array_elements(coalesce(new.snapshot->'downtimeEvents','[]')) d where d->>'vehicleId'=event->>'targetId' and
         (d->>'status'='Activo' or (v->>'status'='Activo' and d->>'status'='Pendiente de liberación'))) then
       raise exception 'El equipo conserva un bloqueo o no espera liberación.'; end if;

    select o->>'id' into signed_order from jsonb_array_elements(coalesce(new.snapshot->'workOrders','[]')) o
      where o->>'vehicleId'=event->>'targetId' and o->>'status'='Completada' and o->'releaseVerification'=verification
        and not exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'workOrders','[]')) a where a->>'id'=o->>'id' and a->'releaseVerification'=verification);
    if signed_order is distinct from event->>'releaseWorkOrderId' or jsonb_typeof(event->'releaseDowntimeIds') is distinct from 'array' then
      raise exception 'Verifica las referencias de la OT y la parada liberadas.'; end if;
    if exists(select 1 from jsonb_array_elements_text(event->'releaseDowntimeIds') chosen(id)
       where not exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'downtimeEvents','[]')) d
         join jsonb_array_elements(coalesce(new.snapshot->'downtimeEvents','[]')) n on d->>'id'=n->>'id'
         where d->>'id'=chosen.id and d->>'vehicleId'=event->>'targetId' and d->>'workOrderId' is not distinct from signed_order
           and d->>'status'='Pendiente de liberación' and n->>'status'='Cerrado')) then
      raise exception 'La parada no corresponde al expediente firmado.'; end if;
    downtime_ids:=downtime_ids || array(select jsonb_array_elements_text(event->'releaseDowntimeIds'));
    insert into public.vektor_release_register(project_id,event_id,vehicle_id,work_order_id,actor_id,verification)
      values(new.project_id,event->>'id',event->>'targetId',signed_order,actor,verification);
    release_ids:=array_append(release_ids,signed_order);
    vehicle_ids:=array_append(vehicle_ids,event->>'targetId');
  end loop;

  if exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'downtimeEvents','[]')) d
    where d->>'status'='Pendiente de liberación' and not ((d->>'id')=any(downtime_ids)) and
    not exists(select 1 from jsonb_array_elements(coalesce(new.snapshot->'downtimeEvents','[]')) n
      where n->>'id'=d->>'id' and n->>'status'='Pendiente de liberación'))
    then raise exception 'La parada pendiente requiere su propia firma.'; end if;

  for w in select o from jsonb_array_elements(coalesce(old.snapshot->'workOrders','[]')) o where o ? 'releaseVerification' loop
    select n into previous from jsonb_array_elements(coalesce(new.snapshot->'workOrders','[]')) n where n->>'id'=w->>'id';
    if previous->'releaseVerification' is distinct from w->'releaseVerification' and
       not coalesce(manager is not null and previous->>'status'='En progreso' and w->>'status'='Completada' and not (previous ? 'releaseVerification'),false)
      then raise exception 'La firma de liberación se conserva en su OT.'; end if;
  end loop;
  for w in select o from jsonb_array_elements(coalesce(new.snapshot->'workOrders','[]')) o where o ? 'releaseVerification' loop
    if not exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'workOrders','[]')) a where a->>'id'=w->>'id' and a->'releaseVerification'=w->'releaseVerification') and
       not coalesce((w->>'id')=any(release_ids),false) then raise exception 'Falta el acto de liberación autorizado para la OT.'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(coalesce(new.snapshot->'vehicles','[]')) a
    join jsonb_array_elements(coalesce(old.snapshot->'vehicles','[]')) b on a->>'id'=b->>'id'
    where a->>'status'='Activo' and b->>'status' in ('En taller','Fuera de servicio','Pendiente de liberación')
      and not ((a->>'id')=any(vehicle_ids))) then raise exception 'El activo requiere liberación independiente.'; end if;
  select array_agg(n->>'id') into closing_ids from jsonb_array_elements(coalesce(new.snapshot->'workOrders','[]')) n
    join jsonb_array_elements(coalesce(old.snapshot->'workOrders','[]')) o on o->>'id'=n->>'id'
    where o->>'status'<>'Completada' and n->>'status'='Completada';
  if closing_ids is not null and exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'downtimeEvents','[]')) d
    where d->>'status'='Activo' and d->>'workOrderId' is not null and not ((d->>'workOrderId')=any(closing_ids)) and
      not exists(select 1 from jsonb_array_elements(coalesce(new.snapshot->'downtimeEvents','[]')) n
        where n->>'id'=d->>'id' and n->>'workOrderId'=d->>'workOrderId' and n->>'status'='Activo'))
    then raise exception 'Cerrar la OT no libera una parada de otra orden.'; end if;
  return new;
end; $$;
revoke all on function public.vektor_guard_workshop_release() from public,anon,authenticated;
create trigger vektor_workshop_release before update of snapshot on public.vektor_pilot_fleet
for each row execute function public.vektor_guard_workshop_release();
commit;
