begin;
create function public.vektor_guard_cycle_count()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  before_rounds jsonb:=coalesce(old.snapshot->'cycleCounts','[]'::jsonb);
  after_rounds jsonb:=coalesce(new.snapshot->'cycleCounts','[]'::jsonb);
  prior jsonb; r jsonb; l jsonb; pl jsonb; p jsonb; np jsonb; movement jsonb;
  warehouse text; base numeric; actor text:=auth.uid()::text; manager boolean; actor_name text; n integer;
begin
  if before_rounds=after_rounds then return new; end if;
  select m.role='gerencia',m.display_name into manager,actor_name from public.vektor_pilot_members m where m.project_id=new.project_id and m.user_id=auth.uid();
  if manager is not true then raise insufficient_privilege using message='Sin autorización para conteo.'; end if;
  if (select count(*) <> count(distinct nullif(x->>'id','')) from jsonb_array_elements(after_rounds) x)
    or exists(select 1 from jsonb_array_elements(before_rounds) x where not exists(select 1 from jsonb_array_elements(after_rounds) y where y->>'id'=x->>'id')) then raise exception 'La ronda debe conservar su identidad.'; end if;
  for r in select value from jsonb_array_elements(after_rounds) loop
    select x into prior from jsonb_array_elements(before_rounds) x where x->>'id'=r->>'id';
    if prior=r then continue; end if;
    warehouse:=r->>'warehouse';
    if (r->>'projectId') is distinct from new.project_id or coalesce(btrim(warehouse),'')='' or jsonb_typeof(r->'lines') is distinct from 'array'
       or jsonb_array_length(r->'lines')=0 or (select count(*)<>count(distinct x->>'partId') from jsonb_array_elements(r->'lines') x) then raise exception 'Partidas o proyecto de conteo inválidos.'; end if;
    if prior is null then
      if r->>'status' is distinct from 'Conteo' or r->>'openedBy' is distinct from actor or nullif(r->>'openedAt','') is null then raise exception 'Apertura de ronda inválida.'; end if;
    else
      if (r - array['status','lines','countedBy','countedAt','recountedBy','recountedAt','approvedBy','approvedName','approvedAt'])
          is distinct from (prior - array['status','lines','countedBy','countedAt','recountedBy','recountedAt','approvedBy','approvedName','approvedAt'])
         or jsonb_array_length(r->'lines')<>jsonb_array_length(prior->'lines') then raise exception 'Cambió el alcance de la ronda.'; end if;
      case prior->>'status'
      when 'Conteo' then
        if r->>'countedBy' is distinct from actor or nullif(r->>'countedAt','') is null or r->>'status' is distinct from
          (case when exists(select 1 from jsonb_array_elements(r->'lines') x where x->'counted'<>x->'expected') then 'Reconteo' else 'Por aprobar' end) then raise exception 'Conteo incompleto.'; end if;
      when 'Reconteo' then
        if r->>'recountedBy' is distinct from actor or nullif(r->>'recountedAt','') is null or r->>'status' is distinct from 'Por aprobar' or
           prior->'countedBy' is distinct from r->'countedBy' or prior->'countedAt' is distinct from r->'countedAt' then raise exception 'Reconteo incompleto.'; end if;
      when 'Por aprobar' then
        if r->>'status' is distinct from 'Contabilizada' or r->>'approvedBy' is distinct from actor or
          r->>'approvedName' is distinct from actor_name or nullif(r->>'approvedAt','') is null or actor=prior->>'countedBy' or actor=prior->>'recountedBy' or
          r - array['status','approvedBy','approvedName','approvedAt'] is distinct from (prior - 'status') then raise exception 'Se requiere otra cuenta para contabilizar.'; end if;
      else raise exception 'Ronda cerrada.'; end case;
    end if;
    for l in select value from jsonb_array_elements(r->'lines') loop
      select x into strict p from jsonb_array_elements(old.snapshot->'parts') x where x->>'id'=l->>'partId';
      if coalesce(p->'warehouseStocks','{}'::jsonb)='{}'::jsonb then
        base:=case when warehouse=coalesce(nullif(btrim(split_part(p->>'location','·',1)),''),'Bodega TMF Panamá') then (p->>'quantityOnHand')::numeric else 0 end;
      else base:=coalesce((p->'warehouseStocks'->>warehouse)::numeric,0); end if;
      if prior is null then
        if (l->>'expected')::numeric is distinct from base or l ?| array['counted','recounted'] then raise exception 'Saldo inicial del conteo inválido.'; end if;
      else
        select x into strict pl from jsonb_array_elements(prior->'lines') x where x->>'partId'=l->>'partId';
        if pl->'expected' is distinct from l->'expected' or jsonb_typeof(l->'counted') is distinct from 'number' or (l->>'counted')::numeric<0 then raise exception 'Cantidad de conteo inválida.'; end if;
        if prior->>'status'='Reconteo' and (pl->'counted' is distinct from l->'counted' or
            (l->'counted'<>l->'expected' and l->'recounted' is distinct from l->'counted')) then raise exception 'La variación no fue reconfirmada.'; end if;
        if r->>'status'='Contabilizada' then
          if (l->>'expected')::numeric is distinct from base then raise exception 'Cambió el saldo inicial.'; end if;
          if l->'expected'<>l->'counted' then
            select x into strict np from jsonb_array_elements(new.snapshot->'parts') x where x->>'id'=l->>'partId';
            select x into strict movement from jsonb_array_elements(new.snapshot->'stockMovements') x where x->>'id'=(r->>'id')||'/'||(l->>'partId');
            if np->'warehouseStocks'->warehouse is distinct from l->'counted' or movement->>'referenceCode' is distinct from r->>'id' or
              movement->>'partId' is distinct from l->>'partId' or movement->>'warehouse' is distinct from warehouse or
              (movement->>'delta')::numeric is distinct from (l->>'counted')::numeric - base or movement->'resultingQty' is distinct from np->'quantityOnHand' or
              (np->>'quantityOnHand')::numeric is distinct from (p->>'quantityOnHand')::numeric+(l->>'counted')::numeric-base then raise exception 'El kardex no concuerda con el conteo.'; end if;
          end if;
        end if;
      end if;
    end loop;
  end loop;
  return new;
end; $$;
revoke all on function public.vektor_guard_cycle_count() from public;
create trigger vektor_cycle_count before update of snapshot on public.vektor_pilot_fleet for each row execute function public.vektor_guard_cycle_count();
commit;
