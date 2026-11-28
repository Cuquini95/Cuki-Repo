create table public.vektor_reminder_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  notice_key text not null check (length(notice_key) between 1 and 1024),
  read_at timestamptz not null default now(),
  primary key (user_id, project_id, notice_key)
);
alter table public.vektor_reminder_reads enable row level security;
revoke all on public.vektor_reminder_reads from public, anon, authenticated;
grant select, insert on public.vektor_reminder_reads to authenticated;
create policy read_own_reminders on public.vektor_reminder_reads for select to authenticated
  using (user_id = (select auth.uid()));
create policy acknowledge_own_reminders on public.vektor_reminder_reads for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.vektor_pilot_members m where m.user_id = (select auth.uid())
      and m.project_id = 'tmf-panama'
  ));
