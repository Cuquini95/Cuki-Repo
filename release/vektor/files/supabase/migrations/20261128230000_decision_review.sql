begin;
create table public.vektor_decision_receipts (
  project_id text not null references public.vektor_pilot_fleet(project_id),
  audit_id text not null, actor_id uuid not null, actor_name text not null,
  decision_at timestamptz not null default now(), method text not null,
  issue_id text not null, work_order_id text not null,
  previous_priority text not null, new_priority text not null, reason text not null,
  primary key(project_id,audit_id)
);
alter table public.vektor_decision_receipts enable row level security;
revoke all on public.vektor_decision_receipts from public, anon, authenticated;
grant select on public.vektor_decision_receipts to authenticated;
create policy own_project_decision_receipts on public.vektor_decision_receipts for select to authenticated
using (exists(select 1 from public.vektor_pilot_members m where m.project_id=vektor_decision_receipts.project_id and m.user_id=auth.uid()));
create function public.vektor_record_decision_review() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  event jsonb; review jsonb; previous jsonb; changed jsonb; basis jsonb;
  manager text; authenticated_id uuid:=auth.uid();
begin
  for event in select e from jsonb_array_elements(coalesce(new.snapshot->'auditLogs','[]'::jsonb)) e
     where e ? 'decisionReview' and not exists(select 1 from jsonb_array_elements(coalesce(old.snapshot->'auditLogs','[]'::jsonb)) a where a->>'id'=e->>'id')
  loop
    review:=event->'decisionReview';
    select display_name into manager from public.vektor_pilot_members
      where project_id=new.project_id and user_id=authenticated_id and role='gerencia';
    if manager is null or review->>'reviewerId' is distinct from authenticated_id::text or
       review->>'method' is distinct from 'risk-1' or review->'confirmed' is distinct from 'true'::jsonb or
       length(trim(coalesce(review->>'reason','')))=0 or event->>'action' is distinct from 'issues:edit' or
       event->>'projectId' is distinct from new.project_id or event->>'actorRole' is distinct from 'gerencia' or
       event->>'actorName' is distinct from manager then
      raise exception 'La propuesta requiere confirmación e identidad de Gerencia.';
    end if;
    select i into previous from jsonb_array_elements(coalesce(old.snapshot->'issues','[]')) i where i->>'id'=event->>'targetId';
    select i into changed from jsonb_array_elements(coalesce(new.snapshot->'issues','[]')) i where i->>'id'=event->>'targetId';
    select w into basis from jsonb_array_elements(coalesce(old.snapshot->'workOrders','[]')) w where w->>'id'=review->>'workOrderId'
      and coalesce(w->>'projectId','tmf-panama')=new.project_id and w->>'vehicleId'=previous->>'vehicleId'
      and w->>'status' in ('Abierta','En progreso','Esperando repuestos') and w->>'priority'='Crítica'
      and w->'linkedIssueIds' ? (event->>'targetId');
    if previous is null or changed is null or basis is null or not exists (
       select 1 from jsonb_array_elements(coalesce(old.snapshot->'vehicles','[]')) v where v->>'id'=previous->>'vehicleId' and coalesce(v->>'projectId','tmf-panama')=new.project_id)
       or (previous->>'status' in ('Abierta','En atención')) is distinct from true or previous->>'priority'='Crítica'
       or previous->>'priority' is distinct from review->>'before' or changed->>'priority' is distinct from 'Crítica'
       or review->>'after' is distinct from 'Crítica' or (changed-'priority') is distinct from (previous-'priority') then
      raise exception 'La OT o la falla cambió. Revisa nuevamente la propuesta.';
    end if;
    insert into public.vektor_decision_receipts(project_id,audit_id,actor_id,actor_name,method,issue_id,work_order_id,previous_priority,new_priority,reason)
      values(new.project_id,event->>'id',authenticated_id,manager,review->>'method',event->>'targetId',review->>'workOrderId',previous->>'priority',changed->>'priority',review->>'reason');
  end loop;
  return new;
end;
$$;
revoke all on function public.vektor_record_decision_review() from public, anon, authenticated;
create trigger vektor_record_assisted_decision before update of snapshot on public.vektor_pilot_fleet
for each row execute function public.vektor_record_decision_review();
commit;
