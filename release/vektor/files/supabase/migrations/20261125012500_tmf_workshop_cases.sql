-- Input is the published A4:H register, including its header. Invoked only by the server-side importer.
create or replace function public.vektor_workshop_time(raw text) returns timestamp
language plpgsql immutable strict set search_path = '' as $$
declare
  parts text[] := regexp_match(lower(trim(raw)), '^([0-9]{1,2})-([a-z]{3})-([0-9]{4}) ([0-9]{1,2}):([0-9]{2})$');
  month_no integer;
begin
  month_no := array_position(array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'],parts[2]);
  if month_no is null or parts[4]::int > 23 or parts[5]::int > 59 then raise exception 'Invalid workshop timestamp'; end if;
  return make_timestamp(parts[3]::int,month_no,parts[1]::int,parts[4]::int,parts[5]::int,0);
end $$;
revoke all on function public.vektor_workshop_time(text) from public, anon, authenticated;

create or replace function public.vektor_sync_workshop_cases(sheet_rows jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  fleet jsonb; records jsonb; original jsonb; row_data jsonb; issue jsonb; patched jsonb;
  case_id text; vehicle_id text; first_at timestamp; last_at timestamp; stamp text;
  idx int; matches int; next_code int; inserted int := 0; changed int := 0;
  seen text[] := '{}'; prior text; detail text; oldlabels jsonb; labels jsonb;
begin
  if jsonb_typeof(sheet_rows) is distinct from 'array' or jsonb_array_length(sheet_rows)<2 or
     sheet_rows->0 is distinct from '["CASO","EQUIPO","FALLA REPORTADA","ESTADO","PRIMER REPORTE","ÚLTIMO REPORTE","UBICACIÓN","AVISOS"]'::jsonb
     then raise exception 'Unexpected workshop header or empty register'; end if;
  select snapshot into strict fleet from public.vektor_pilot_fleet where project_id='tmf-panama' for update;
  original := fleet->'issues'; records := original;
  select coalesce(max(substring(e->>'code' from '^TMF-([0-9]+)$')::int),0) into next_code from jsonb_array_elements(records) e;
  for row_data in select value from jsonb_array_elements(sheet_rows) with ordinality as r(value,n) where n>1 loop
    if row_data='[]'::jsonb then continue; end if;
    case_id := row_data->>0;
    if coalesce(case_id,'') !~ '^TMF-[0-9]{8}-[A-Z0-9]+-[0-9]+$' or case_id = any(seen) or
       nullif(row_data->>2,'') is null or nullif(row_data->>3,'') is null or
       coalesce(row_data->>7,'') !~ '^[0-9]+$' then raise exception 'Invalid or duplicate workshop case: %',case_id; end if;
    seen := array_append(seen,case_id);
    first_at := public.vektor_workshop_time(row_data->>4); last_at := public.vektor_workshop_time(row_data->>5);
    if first_at is null or last_at is null or last_at < first_at then raise exception 'Invalid report chronology: %',case_id; end if;
    stamp := to_char(last_at,'YYYY-MM-DD HH24:MI');
    select v->>'id' into strict vehicle_id from jsonb_array_elements(fleet->'vehicles') v where v->>'code'=row_data->>1;
    select count(*),min(n)::int-1 into matches,idx from jsonb_array_elements(records) with ordinality as r(e,n)
     where e->>'tmfCaseId'=case_id or (not (e ? 'tmfCaseId') and e->>'id' ~ '^iss-tmf-[0-9]+$'
       and e->>'vehicleId'=vehicle_id and e->>'reportedAt'=to_char(first_at,'YYYY-MM-DD') and e->>'reportedTime'=to_char(first_at,'HH24:MI'));
    if matches>1 then raise exception 'Ambiguous case: %',case_id; end if;
    if matches=0 then
      next_code := next_code+1;
      issue := jsonb_build_object('id','iss-'||lower(case_id),'code','TMF-'||lpad(next_code::text,greatest(4,length(next_code::text)),'0'),
       'title',row_data->>2,'vehicleId',vehicle_id,'reportedAt',to_char(first_at,'YYYY-MM-DD'),'reportedTime',to_char(first_at,'HH24:MI'),
       'priority','Sin clasificar','status','Abierta','source','Parte de Turno','reportedBy','Operaciones TMF (MPSA)');
    else issue := records->idx; end if;
    if issue->>'lastWorkshopReport' > stamp then continue; end if;
    prior := issue->>'description';
    detail := format('Estado TMF: %s · Avisos: %s · Primer reporte: %s · Último reporte: %s',row_data->>3,row_data->>7,to_char(first_at,'YYYY-MM-DD HH24:MI'),stamp)
              ||case when nullif(row_data->>6,'') is null then '' else ' · Ubicación: '||(row_data->>6) end;
    patched := issue || jsonb_build_object('tmfCaseId',case_id,'lastWorkshopReport',stamp,'workshopState',row_data->>3,'workshopNotices',(row_data->>7)::int,
                                            'workshopLocation',row_data->>6,'workshopTitle',row_data->>2);
    if matches=0 or prior ~ '^Estado TMF: [^·]+ · Avisos: [0-9]+ · Primer reporte: [0-9: -]+ · Último reporte: [0-9: -]+( · Ubicación: [^·\n]+)?$'
       then patched := patched || jsonb_build_object('description',detail); end if;
    if issue->>'title'=issue->>'workshopTitle' then patched := patched || jsonb_build_object('title',row_data->>2); end if;
    labels := to_jsonb(array_remove(array[row_data->>3,nullif(row_data->>6,'')],null));
    oldlabels := to_jsonb(array_remove(array[coalesce(issue->>'workshopState',substring(prior from '^Estado TMF: (.*?) · Avisos:')),coalesce(issue->>'workshopLocation',substring(prior from ' · Ubicación: (.*)$'))],null));
    if matches=0 or issue->'labels'=oldlabels then patched := patched || jsonb_build_object('labels',labels); end if;
    if matches=0 then records := records || jsonb_build_array(patched); inserted := inserted+1;
    elsif patched is distinct from issue then records := jsonb_set(records,array[idx::text],patched); changed := changed+1; end if;
  end loop;
  if records is distinct from original then
    update public.vektor_pilot_fleet set snapshot=jsonb_set(snapshot,'{issues}',records) where project_id='tmf-panama';
  end if;
  return jsonb_build_object('read',cardinality(seen),'added',inserted,'updated',changed,'total',jsonb_array_length(records));
end $$;
revoke all on function public.vektor_sync_workshop_cases(jsonb) from public, anon, authenticated;
