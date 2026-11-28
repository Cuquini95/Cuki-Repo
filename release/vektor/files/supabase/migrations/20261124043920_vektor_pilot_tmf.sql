begin;

create table public.vektor_pilot_fleet (
  project_id text primary key,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

create table public.vektor_pilot_members (
  project_id text not null references public.vektor_pilot_fleet(project_id),
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) > 0),
  position_code text not null,
  role text not null check (role in ('gerencia', 'readonly')),
  primary key (project_id, user_id)
);

alter table public.vektor_pilot_fleet enable row level security;
alter table public.vektor_pilot_members enable row level security;
revoke all on public.vektor_pilot_fleet, public.vektor_pilot_members from public, anon, authenticated;
grant select on public.vektor_pilot_fleet, public.vektor_pilot_members to authenticated;
grant update (snapshot) on public.vektor_pilot_fleet to authenticated;

create policy vektor_pilot_own_membership on public.vektor_pilot_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy vektor_pilot_member_read on public.vektor_pilot_fleet
  for select to authenticated
  using (exists (
    select 1 from public.vektor_pilot_members as member
    where member.project_id = vektor_pilot_fleet.project_id
      and member.user_id = (select auth.uid())
  ));

create policy vektor_pilot_management_update on public.vektor_pilot_fleet
  for update to authenticated
  using (exists (
    select 1 from public.vektor_pilot_members as member
    where member.project_id = vektor_pilot_fleet.project_id
      and member.user_id = (select auth.uid()) and member.role = 'gerencia'
  ))
  with check (exists (
    select 1 from public.vektor_pilot_members as member
    where member.project_id = vektor_pilot_fleet.project_id
      and member.user_id = (select auth.uid()) and member.role = 'gerencia'
  ));

create function public.vektor_pilot_stamp_update() returns trigger
  language plpgsql security invoker set search_path = ''
  as $$
  begin
    new.revision := old.revision + 1;
    new.updated_at := now();
    new.updated_by := auth.uid();
    return new;
  end;
  $$;

revoke all on function public.vektor_pilot_stamp_update() from public, anon, authenticated;
create trigger vektor_pilot_stamp_update before update on public.vektor_pilot_fleet
  for each row execute function public.vektor_pilot_stamp_update();

commit;

