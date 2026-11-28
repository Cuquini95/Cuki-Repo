-- PDFs use separate rows so fleet snapshot revisions never carry new file contents.
begin;
create table public.vektor_pilot_vehicle_documents (
  id uuid primary key default gen_random_uuid(),
  project_id text not null check (project_id = 'tmf-panama'),
  vehicle_id text not null,
  file_name text not null check (
    length(btrim(file_name)) between 5 and 255 and lower(right(file_name, 4)) = '.pdf'
  ),
  created_at timestamptz not null default now(),
  uploaded_by uuid not null default auth.uid(),
  uploaded_name text not null,
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  content_sha256 text not null,
  content_base64 text not null,
  unique (project_id, vehicle_id, content_sha256)
);
create index vektor_pilot_vehicle_documents_activity
  on public.vektor_pilot_vehicle_documents (project_id, vehicle_id, created_at desc, id);

alter table public.vektor_pilot_vehicle_documents enable row level security;
revoke all privileges on table public.vektor_pilot_vehicle_documents from public, anon, authenticated;
grant select on table public.vektor_pilot_vehicle_documents to authenticated;
grant insert (project_id, vehicle_id, file_name, content_base64)
  on public.vektor_pilot_vehicle_documents to authenticated;

create policy vektor_docs_read on public.vektor_pilot_vehicle_documents
  for select to authenticated using (exists (
    select 1 from public.vektor_pilot_members m
    where m.user_id = (select auth.uid()) and m.project_id = vektor_pilot_vehicle_documents.project_id
  ));
create policy vektor_docs_insert on public.vektor_pilot_vehicle_documents
  for insert to authenticated with check (
    uploaded_by = (select auth.uid()) and exists (
      select 1 from public.vektor_pilot_members m
      where m.user_id = (select auth.uid()) and m.project_id = vektor_pilot_vehicle_documents.project_id
        and m.role = 'gerencia'
    )
  );

create function public.vektor_pilot_prepare_vehicle_document() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  content bytea;
begin
  select m.display_name into new.uploaded_name
  from public.vektor_pilot_members m
  where m.user_id = auth.uid() and m.project_id = new.project_id and m.role = 'gerencia';
  if not found then
    raise exception 'Permiso insuficiente para adjuntar documentos.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.vektor_pilot_fleet f
    cross join lateral jsonb_array_elements(f.snapshot::jsonb -> 'vehicles') as v(item)
    where f.project_id = new.project_id and v.item ->> 'id' = new.vehicle_id
      and coalesce(v.item ->> 'projectId', new.project_id) = new.project_id
  ) then
    raise exception 'El activo debe estar sincronizado en el proyecto.' using errcode = '23514';
  end if;
  if length(new.content_base64) > 6990508 then
    raise exception 'El PDF excede 5 MiB.' using errcode = '23514';
  end if;
  content := decode(new.content_base64, 'base64');
  new.size_bytes := octet_length(content);
  if new.size_bytes not between 1 and 5242880
    or substring(content from 1 for 5) <> decode('255044462d', 'hex')
    or position(decode('2525454f46', 'hex') in substring(content from greatest(1, new.size_bytes - 2047))) = 0 then
    raise exception 'El archivo no es un PDF completo de hasta 5 MiB.' using errcode = '23514';
  end if;
  new.content_sha256 := encode(sha256(content), 'hex');
  return new;
end
$$;
revoke all on function public.vektor_pilot_prepare_vehicle_document() from public, anon, authenticated;
create trigger vektor_pilot_validate_document before insert on public.vektor_pilot_vehicle_documents
  for each row execute function public.vektor_pilot_prepare_vehicle_document();
commit;
