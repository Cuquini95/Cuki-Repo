begin;

alter table public.vektor_pilot_fleet
  add column if not exists compact_history jsonb not null default '[]'::jsonb;
grant select (compact_history), update (compact_history) on public.vektor_pilot_fleet to authenticated;

-- The original stamp trigger increments revision for every write, including older clients.
-- A missing revision therefore forces a fresh read before any changes can be combined.
create or replace function public.vektor_write_change(
  p_project text, p_revision bigint, p_change jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  current_revision bigint;
  current_state jsonb;
  history jsonb;
  intervening jsonb;
  entry jsonb;
  prior jsonb;
  kind text := p_change->>'kind';
  item jsonb := p_change->'row';
  original jsonb := p_change->'before';
  movement jsonb := p_change->'movement';
  idx integer;
  prior_kind text;
  fields text[] := array['status','reviewedAt','reviewedBy','supervisorNote','acceptedRateUsd'];
begin
  if not exists (select 1 from public.vektor_pilot_members
     where project_id = p_project and user_id = (select auth.uid()) and role = 'gerencia') then
    raise insufficient_privilege using message = 'Se requiere Gerencia para registrar este cambio.';
  end if;
  if p_revision is null or p_revision < 0 or kind is null or kind not in ('expense','stock','shift','order')
     or jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'id','') = ''
     or octet_length(p_change::text) > 32768 then
    return '{"status":"legacy"}'::jsonb;
  end if;

  select revision,snapshot,compact_history into strict current_revision,current_state,history
    from public.vektor_pilot_fleet where project_id = p_project for update;
  select coalesce(jsonb_agg(e order by (e->>'revision')::bigint), '[]'::jsonb) into intervening
    from jsonb_array_elements(history) e where (e->>'revision')::bigint > p_revision;
  if current_revision - p_revision <> jsonb_array_length(intervening) then
    return '{"status":"refresh"}'::jsonb;
  end if;

  -- Replaying a request after a lost acknowledgement must not register it a second time.
  if exists (select 1 from jsonb_array_elements(intervening) e
             where e->'change' = p_change and (e->>'base')::bigint = p_revision) then
    return jsonb_build_object('status','saved','revision',current_revision,'entries',intervening);
  end if;
  for entry in select value from jsonb_array_elements(intervening) loop
    prior := entry->'change';
    prior_kind := prior->>'kind';
    if (kind = 'order' or prior_kind = 'order') and (
      (kind = 'order' and prior_kind = 'order') or
      (prior->'row'->>'vehicleId' = item->>'vehicleId')
    ) then return '{"status":"refresh"}'::jsonb; end if;
    if prior_kind = kind and (
      kind = 'stock' or
      (kind = 'expense' and (prior->'row'->>'id' = item->>'id' or
        upper(btrim(prior->'row'->>'reference')) = upper(btrim(item->>'reference')))) or
      (kind = 'shift' and prior->'row'->>'vehicleId' = item->>'vehicleId' and prior->'row'->>'date' = item->>'date')
    ) then return '{"status":"refresh"}'::jsonb; end if;
  end loop;

  if kind = 'expense' then
    if jsonb_typeof(current_state->'expenses') is distinct from 'array' or
       coalesce(btrim(item->>'reference'),'') = '' or
       coalesce(item->>'vehicleId','') = '' or jsonb_typeof(item->'amount') is distinct from 'number' or
       coalesce(item->'attachments','[]'::jsonb) <> '[]'::jsonb then
      return '{"status":"legacy"}'::jsonb;
    end if;
    if exists (select 1 from jsonb_array_elements(current_state->'expenses') e
       where e->>'id' = item->>'id' or
             (current_revision <> p_revision and upper(btrim(e->>'reference')) = upper(btrim(item->>'reference')))) then
      return '{"status":"refresh"}'::jsonb;
    end if;
    current_state := jsonb_set(current_state,'{expenses}',jsonb_build_array(item) || (current_state->'expenses'));
  elsif kind = 'order' then
    if coalesce(p_change->>'index','') !~ '^[0-9]{1,8}$' then return '{"status":"legacy"}'::jsonb; end if;
    idx := (p_change->>'index')::integer;
    if not (current_state ? 'workOrders') and p_change->'previousOrders' = '0'::jsonb then
      current_state := jsonb_set(current_state,'{workOrders}','[]'::jsonb);
    end if;
    if jsonb_typeof(current_state->'workOrders') is distinct from 'array' or
       coalesce(item->>'code','') = '' or coalesce(item->>'vehicleId','') = '' or
       (current_state->'vehicles'->idx->>'id') is distinct from item->>'vehicleId' or
       (current_state->'vehicles'->idx->>'status') is distinct from p_change->>'vehicleStatus' or
       coalesce(p_change->>'vehicleStatus','') not in ('Activo','Fuera de servicio') or
       item->>'status' is distinct from 'Abierta' or
       item->'partItems' is distinct from '[]'::jsonb or item->'laborItems' is distinct from '[]'::jsonb or
       item->'linkedReminderIds' is distinct from '[]'::jsonb or item->'linkedIssueIds' is distinct from '[]'::jsonb or
       coalesce(item->'attachments','[]'::jsonb) <> '[]'::jsonb or item ? 'releaseVerification' then
      return '{"status":"legacy"}'::jsonb;
    end if;
    if exists (select 1 from jsonb_array_elements(current_state->'workOrders') e
       where e->>'id' = item->>'id' or e->>'code' = item->>'code') then return '{"status":"refresh"}'::jsonb; end if;
    current_state := jsonb_set(current_state,'{workOrders}',jsonb_build_array(item) || (current_state->'workOrders'));
    current_state := jsonb_set(current_state,array['vehicles',idx::text,'status'],to_jsonb('En taller'::text),false);
  else
    if coalesce(p_change->>'index','') !~ '^[0-9]{1,8}$' or item->>'id' is distinct from original->>'id' then
      return '{"status":"legacy"}'::jsonb;
    end if;
    idx := (p_change->>'index')::integer;
    if kind = 'shift' then
      if (current_state->'shiftDispatches'->idx) is distinct from original or
         item - fields is distinct from original - fields or coalesce(item->>'status','') not in ('Aceptado','Observado') or
         coalesce(item->>'reviewedBy','') = '' or coalesce(item->>'reviewedAt','') = '' then
        return '{"status":"legacy"}'::jsonb;
      end if;
      current_state := jsonb_set(current_state,array['shiftDispatches',idx::text],item,false);
    else
      -- Older fleets omit the ledger until the first movement.
      if not (current_state ? 'stockMovements') and p_change->'previousMovements' = '0'::jsonb then
        current_state := jsonb_set(current_state,'{stockMovements}','[]'::jsonb);
      end if;
      if (current_state->'parts'->idx) is distinct from original or
         (item - 'quantityOnHand' - 'warehouseStocks') is distinct from (original - 'quantityOnHand' - 'warehouseStocks') or
         jsonb_typeof(current_state->'stockMovements') is distinct from 'array' or
         coalesce(movement->>'id','') = '' or movement->>'partId' is distinct from item->>'id' or
         jsonb_typeof(movement->'delta') is distinct from 'number' or
         item->'quantityOnHand' is distinct from movement->'resultingQty' or
         (original->>'quantityOnHand')::numeric + (movement->>'delta')::numeric is distinct from (item->>'quantityOnHand')::numeric then
        return '{"status":"legacy"}'::jsonb;
      end if;
      current_state := jsonb_set(current_state,array['parts',idx::text],item,false);
      current_state := jsonb_set(current_state,'{stockMovements}',jsonb_build_array(movement) || (current_state->'stockMovements'));
    end if;
  end if;
  entry := jsonb_build_object('base',p_revision,'revision',current_revision + 1,'change',p_change);
  history := history || jsonb_build_array(entry);
  select jsonb_agg(e order by (e->>'revision')::bigint) into history from jsonb_array_elements(history) e
    where (e->>'revision')::bigint > current_revision + 1 - 16;
  update public.vektor_pilot_fleet set snapshot=current_state,compact_history=history
    where project_id=p_project returning revision into strict current_revision;
  return jsonb_build_object('status','saved','revision',current_revision,'entries',intervening || jsonb_build_array(entry));
end;
$$;
revoke all on function public.vektor_write_change(text,bigint,jsonb) from public,anon;
grant execute on function public.vektor_write_change(text,bigint,jsonb) to authenticated;
commit;
