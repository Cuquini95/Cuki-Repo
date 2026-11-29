begin;
create function public.vektor_commit_project_shift(p_project text,p_user uuid,p_request uuid,p_role text,p_action text,p_target text,p_hash text,p_revision bigint,p_snapshot jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare
  allowed boolean; old_revision bigint; previous_hash text;
begin
  select case p_action when 'complete' then role='taller' when 'receive' then role='almacen'
    when 'release' then role='despacho' when 'accept' then role='despacho' when 'close' then role='costos' and can_close else false end
    into allowed from public.vektor_shift_assignments where project_id=p_project and user_id=p_user and role=p_role for share;
  if allowed is distinct from true then raise exception 'Unauthorized'; end if;
  select revision into old_revision from public.vektor_pilot_fleet where project_id=p_project for update;
  select payload_hash into previous_hash from public.vektor_shift_receipts
    where project_id=p_project and user_id=p_user and request_id=p_request;
  if found then return case when previous_hash=p_hash then 'confirmed' else 'conflict' end; end if;
  if old_revision is distinct from p_revision then return 'conflict'; end if;
  perform set_config('request.jwt.claim.sub',p_user::text,true);
  update public.vektor_pilot_fleet set snapshot=p_snapshot where project_id=p_project;
  insert into public.vektor_shift_receipts(project_id,user_id,request_id,action,target,payload_hash) values(p_project,p_user,p_request,p_action,p_target,p_hash);
  return 'confirmed';
end;
$$;
revoke all on function public.vektor_commit_project_shift(text,uuid,uuid,text,text,text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.vektor_commit_project_shift(text,uuid,uuid,text,text,text,text,bigint,jsonb) to service_role;
alter table public.vektor_pilot_vehicle_documents drop constraint if exists vektor_pilot_vehicle_documents_project_id_check;
alter table public.vektor_pilot_vehicle_documents add constraint vektor_vehicle_documents_project_fk foreign key (project_id) references public.vektor_pilot_fleet(project_id);
drop policy acknowledge_own_reminders on public.vektor_reminder_reads;
create policy acknowledge_own_reminders on public.vektor_reminder_reads for insert to authenticated
with check (user_id=(select auth.uid()) and exists(select 1 from public.vektor_pilot_members m where m.user_id=(select auth.uid()) and m.project_id=vektor_reminder_reads.project_id));
commit;
