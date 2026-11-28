create table public.vektor_shift_assignments (
 project_id text not null references public.vektor_pilot_fleet(project_id),
 user_id uuid not null references auth.users(id),
 display_name text not null check (length(trim(display_name))>0),
 role text not null check (role in ('taller','almacen','despacho','costos')),
 can_close boolean not null default false check (not can_close or role='costos'),
 primary key(project_id,user_id)
);
create table public.vektor_shift_receipts (
 project_id text not null, user_id uuid not null, request_id uuid not null,
 action text not null, target text not null, payload_hash text not null, occurred_at timestamptz not null default now(),
 primary key(project_id,user_id,request_id)
);
alter table public.vektor_shift_assignments enable row level security;
alter table public.vektor_shift_receipts enable row level security;
revoke all on public.vektor_shift_assignments,public.vektor_shift_receipts from public, anon, authenticated;
grant select on public.vektor_shift_assignments to authenticated;
create policy own_shift_assignment on public.vektor_shift_assignments for select to authenticated using(user_id=(select auth.uid()));
grant all on public.vektor_shift_assignments,public.vektor_shift_receipts to service_role;

create function public.vektor_commit_shift_command(p_user uuid,p_request uuid,p_role text,p_action text,p_target text,p_hash text,p_revision bigint,p_snapshot jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare
  allowed boolean; old_revision bigint; previous_hash text;
begin
  select case p_action when 'complete' then role='taller' when 'receive' then role='almacen'
    when 'release' then role='despacho' when 'accept' then role='despacho' when 'close' then role='costos' and can_close else false end
    into allowed from public.vektor_shift_assignments where project_id='tmf-panama' and user_id=p_user and role=p_role for share;
  if allowed is distinct from true then raise exception 'Unauthorized'; end if;
  select revision into old_revision from public.vektor_pilot_fleet where project_id='tmf-panama' for update;
  select payload_hash into previous_hash from public.vektor_shift_receipts
    where project_id='tmf-panama' and user_id=p_user and request_id=p_request;
  if found then return case when previous_hash=p_hash then 'confirmed' else 'conflict' end; end if;
  if old_revision is distinct from p_revision then return 'conflict'; end if;
  perform set_config('request.jwt.claim.sub',p_user::text,true);
  update public.vektor_pilot_fleet set snapshot=p_snapshot where project_id='tmf-panama';
  insert into public.vektor_shift_receipts(project_id,user_id,request_id,action,target,payload_hash) values('tmf-panama',p_user,p_request,p_action,p_target,p_hash);
  return 'confirmed';
end;
$$;
revoke all on function public.vektor_commit_shift_command(uuid,uuid,text,text,text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.vektor_commit_shift_command(uuid,uuid,text,text,text,text,bigint,jsonb) to service_role;
