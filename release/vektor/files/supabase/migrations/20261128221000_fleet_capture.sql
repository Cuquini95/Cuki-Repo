-- Apply on the candidate project after its base fleet/member schema is present.
-- Provision each feed with a dedicated Auth user, immutable source ID and approved
-- external-equipment-to-vehicle-ID bindings. No source or grants are created by default.
create table public.vektor_telemetry_sources (
  project_id text not null references public.vektor_pilot_fleet(project_id),
  user_id uuid not null references auth.users(id),
  source_id text not null check (length(trim(source_id)) between 1 and 200),
  bindings jsonb not null check (jsonb_typeof(bindings)='object'),
  enabled boolean not null default false,
  primary key(project_id,user_id), unique(project_id,source_id)
);
alter table public.vektor_telemetry_sources enable row level security;
revoke all on public.vektor_telemetry_sources from public,anon,authenticated;
grant all on public.vektor_telemetry_sources to service_role;

create function public.vektor_commit_capture(p_project text,p_user uuid,p_kind text,p_source text,p_bindings jsonb,p_revision bigint,p_snapshot jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_kind='telemetry' then
    perform 1 from public.vektor_telemetry_sources where project_id=p_project and user_id=p_user and enabled and source_id=p_source and bindings=p_bindings for share;
  elsif p_kind='inspection' then
    perform 1 from public.vektor_pilot_members where project_id=p_project and user_id=p_user and role in ('gerencia','jefe_taller','coordinador','operador','supervisor') for share;
  else raise exception 'Invalid command'; end if;
  if not found then return false; end if;
  perform set_config('request.jwt.claim.sub',p_user::text,true);
  update public.vektor_pilot_fleet set snapshot=p_snapshot where project_id=p_project and revision=p_revision;
  return found;
end;
$$;
revoke all on function public.vektor_commit_capture(text,uuid,text,text,jsonb,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.vektor_commit_capture(text,uuid,text,text,jsonb,bigint,jsonb) to service_role;
-- To suspend ingestion, disable its source. Preserve its source ID, the snapshot
-- and receipts for reconciliation. Roll back code only after draining inspection outboxes.
