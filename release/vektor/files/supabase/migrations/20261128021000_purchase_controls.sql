begin;

alter table public.vektor_pilot_members add column if not exists can_pay_purchases boolean not null default false;
grant select (can_pay_purchases) on public.vektor_pilot_members to authenticated;

-- Checks are based on the previously committed order and warehouse receipt quantities.
create or replace function public.vektor_invoice_matches(po jsonb, invoice jsonb, currency text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  line jsonb; item jsonb; q numeric; price numeric; subtotal numeric := 0; qty numeric := 0;
  net numeric; tax numeric; grand_total numeric; lines jsonb := invoice->'lines';
begin
  if jsonb_typeof(lines) is distinct from 'array' or coalesce(invoice->>'currency','') <> currency or
     coalesce(btrim(invoice->>'folio'),'') = '' or jsonb_typeof(invoice->'amount') is distinct from 'number' or
     jsonb_typeof(invoice->'tax') is distinct from 'number' then return false; end if;
  if (select count(*) <> count(distinct x->>'itemId') from jsonb_array_elements(lines) x) then return false; end if;
  for line in select value from jsonb_array_elements(lines) loop
    select x into item from jsonb_array_elements(po->'items') x where x->>'id' = line->>'itemId';
    if not found or jsonb_typeof(line->'invoicedQty') is distinct from 'number' or
       jsonb_typeof(line->'invoicedUnitCost') is distinct from 'number' then return false; end if;
    q := (line->>'invoicedQty')::numeric; price := round((line->>'invoicedUnitCost')::numeric,2);
    if q < 0 or price < 0 or q > (item->>'quantity')::numeric or q > coalesce((item->>'receivedQty')::numeric,0) or
       (q > 0 and price > round((item->>'unitCost')::numeric,2)) then return false; end if;
    qty := qty + q; subtotal := subtotal + round(q * price,2);
  end loop;
  net := greatest(0,subtotal - coalesce((po->>'discount')::numeric,0));
  tax := coalesce((po->>'taxAmountOverride')::numeric, round(net * coalesce((po->>'taxPercent')::numeric,0) / 100,2));
  grand_total := round(net + tax + coalesce((po->>'shipping')::numeric,0) + coalesce((po->>'otherCharges')::numeric,0),2);
  return qty > 0 and (invoice->>'amount')::numeric = grand_total and (invoice->>'tax')::numeric = tax;
end; $$;

create or replace function public.vektor_guard_purchase_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prior_orders jsonb := coalesce(old.snapshot->'purchaseOrders','[]'::jsonb);
  orders jsonb := coalesce(new.snapshot->'purchaseOrders','[]'::jsonb);
  a jsonb; b jsonb; pair record; actor uuid := auth.uid(); manager boolean; payer boolean; actor_name text; warehouse boolean;
  draft_states text[] := array['Requisición','Cotizada','Devuelta para ajuste','Rechazada'];
  old_status text; new_status text; requester text; matches integer; old_checks jsonb; checks jsonb; entry jsonb;
  old_line jsonb; new_line jsonb; previous_receipts jsonb; receipts jsonb; r jsonb; i integer; additional numeric;
  submitted jsonb; reconciled boolean; wanted boolean; protected_terms text[] := array['quantity','unitCost','id','description','partNumber'];
  approval_keys text[] := array['approvedBy','approvedById','approvedAt','approvalSignature','approvalReason'];
  invoice_keys text[] := array['invoiceNumber','invoiceAmount','invoiceCurrency','invoiceTax','invoiceBy','invoiceDueDate','invoiceReconciled'];
  pay_keys text[] := array['paymentRef','paymentAmount','paymentBy','paymentById','paidAt'];
begin
  if prior_orders = orders then return new; end if;
  if actor is null or new.project_id is distinct from old.project_id then raise insufficient_privilege using message='Se requiere identidad y proyecto para modificar compras.'; end if;
  select m.role='gerencia', m.can_pay_purchases, m.display_name into manager,payer,actor_name
    from public.vektor_pilot_members m where m.project_id=new.project_id and m.user_id=actor;
  select exists(select 1 from public.vektor_shift_assignments s where s.project_id=new.project_id and s.user_id=actor and s.role='almacen') into warehouse;
  if manager is not true and not warehouse then raise insufficient_privilege using message='Sin permiso de compras en este proyecto.'; end if;
  if jsonb_typeof(orders) is distinct from 'array' or
     (select count(*) <> count(distinct nullif(x->>'id','')) from jsonb_array_elements(orders) x) then raise exception 'OC sin identidad única.'; end if;

  for pair in select x as before_po,y as after_po from jsonb_array_elements(prior_orders) x
      full join jsonb_array_elements(orders) y on x->>'id'=y->>'id' where x is distinct from y loop
    a:=pair.before_po; b:=pair.after_po; old_status:=a->>'status'; new_status:=b->>'status';
    if b is null then
      if manager is not true or not (old_status=any(draft_states)) or a ? 'approvedAt' then raise exception 'No se puede borrar esta OC.'; end if;
      continue;
    end if;
    if b->>'projectId' is not null and b->>'projectId' <> new.project_id then raise exception 'OC de otro proyecto.'; end if;
    if a is null then
      if manager is not true or new_status is distinct from 'Requisición' or b->>'requestedById' is distinct from actor::text or
        b->>'requestedBy' is distinct from actor_name or b ?| (approval_keys || invoice_keys || pay_keys || array['invoiceChecks','approvalSignatureImage']) or
        exists(select 1 from jsonb_array_elements(b->'items') x where coalesce((x->>'receivedQty')::numeric,0) <> 0 or
          coalesce(x->'receipts','[]'::jsonb) <> '[]'::jsonb) then raise exception 'La solicitud requiere al solicitante autenticado.'; end if;
      continue;
    end if;
    if b->'requestedBy' is distinct from a->'requestedBy' or b->'requestedById' is distinct from a->'requestedById' or
       b->'projectId' is distinct from a->'projectId' then raise exception 'La identidad de la solicitud es inmutable.'; end if;
    if new_status is null or old_status is null then raise exception 'Estado de OC inválido.'; end if;
    if old_status=any(draft_states) and not(new_status=any(draft_states)) then
      requester:=a->>'requestedById';
      if requester is null then
        select count(*),min(user_id::text) into matches,requester from public.vektor_pilot_members where project_id=new.project_id
          and lower(btrim(display_name))=lower(btrim(a->>'requestedBy'));
        if matches<>1 then raise exception 'Concilia la identidad del solicitante histórico.'; end if;
      end if;
      if manager is not true or requester=actor::text or new_status<>'Aprobada' or old_status='Rechazada' or
         b->>'approvedById' is distinct from actor::text or b->>'approvedBy' is distinct from actor_name or
         coalesce(btrim(b->>'approvedAt'),'')='' or coalesce(b->>'vendorSource','')='manual' then raise insufficient_privilege using message='Se requiere una segunda cuenta autorizada.'; end if;
    elsif exists(select 1 from unnest(approval_keys) k where a->k is distinct from b->k) or
      (a->'approvalSignatureImage' is distinct from b->'approvalSignatureImage' and
       (manager is not true or a->>'approvedById' is distinct from actor::text)) then raise exception 'Autorización de OC inmutable.'; end if;
    if not(old_status=any(draft_states)) and new_status=any(draft_states) then raise exception 'Una OC autorizada no vuelve a borrador.'; end if;

    if old_status=any(draft_states) and new_status=any(draft_states) then
      if manager is not true or exists(select 1 from jsonb_array_elements(b->'items') x where
          coalesce((x->>'receivedQty')::numeric,0)<>0 or coalesce(x->'receipts','[]'::jsonb)<>'[]'::jsonb) then raise exception 'Borrador con recepción indebida.'; end if;
    else
      if exists(select 1 from unnest(array['issuer','vendorId','vendorName','taxPercent','discount','taxAmountOverride','shipping','otherCharges']) k where a->k is distinct from b->k)
         or jsonb_array_length(a->'items')<>jsonb_array_length(b->'items') then raise exception 'Los términos autorizados cambiaron.'; end if;
      for new_line in select value from jsonb_array_elements(b->'items') loop
        select x into strict old_line from jsonb_array_elements(a->'items') x where x->>'id'=new_line->>'id';
        if exists(select 1 from unnest(protected_terms) k where old_line->k is distinct from new_line->k) then raise exception 'La partida autorizada cambió.'; end if;
        previous_receipts:=coalesce(old_line->'receipts','[]'::jsonb); receipts:=coalesce(new_line->'receipts','[]'::jsonb);
        if receipts is distinct from previous_receipts or old_line->'receivedQty' is distinct from new_line->'receivedQty' then
          if old_status not in ('Aprobada','Recibida parcial') or new_status not in ('Recibida parcial','Recibida en Almacén') or
             jsonb_array_length(receipts)<=jsonb_array_length(previous_receipts) then raise exception 'Recepción fuera de etapa.'; end if;
          additional:=0;
          for i in 0..jsonb_array_length(receipts)-1 loop
            r:=receipts->i;
            if i<jsonb_array_length(previous_receipts) then
              if r is distinct from previous_receipts->i then raise exception 'La remisión histórica cambió.'; end if;
            else
              if coalesce(btrim(r->>'reference'),'')='' or coalesce((r->>'quantity')::numeric,0)<=0 or
                 (select count(*) from jsonb_array_elements(receipts) z where upper(btrim(z->>'reference'))=upper(btrim(r->>'reference')))<>1 then raise exception 'Remisión inválida o repetida.'; end if;
              additional:=additional+(r->>'quantity')::numeric;
            end if;
          end loop;
          if (new_line->>'receivedQty')::numeric is distinct from coalesce((old_line->>'receivedQty')::numeric,0)+additional or
             (new_line->>'receivedQty')::numeric > (old_line->>'quantity')::numeric then raise exception 'Saldo de recepción incorrecto.'; end if;
        end if;
      end loop;
    end if;

    old_checks:=coalesce(a->'invoiceChecks','[]'::jsonb); checks:=coalesce(b->'invoiceChecks','[]'::jsonb); entry:=checks->-1;
    if old_checks is distinct from checks then
      if manager is not true or old_status=any(draft_states) or old_status='Pagada' or jsonb_array_length(checks)<>jsonb_array_length(old_checks)+1 or
         (checks - (jsonb_array_length(checks)-1)) is distinct from old_checks or (jsonb_array_length(old_checks)>0 and a->>'invoiceReconciled'='true') or
         entry->>'actorId' is distinct from actor::text or entry->>'actorName' is distinct from actor_name or
         (jsonb_array_length(old_checks)>0 and lower(btrim(old_checks->-1->>'folio'))<>lower(btrim(entry->>'folio'))) or
         jsonb_typeof(entry->'issues') is distinct from 'array' or nullif(btrim(entry->>'at'),'') is null then raise exception 'Revisión de factura inválida.'; end if;
      reconciled:=public.vektor_invoice_matches(a,entry,coalesce(a->'issuer'->>'currency',old.snapshot->'settings'->>'currency','USD'));
      wanted:=(entry->'issues'='[]'::jsonb);
      if wanted is distinct from reconciled or (b->>'invoiceReconciled')::boolean is distinct from reconciled or
         b->'invoiceAmount' is distinct from entry->'amount' or b->'invoiceNumber' is distinct from entry->'folio' or
         b->'invoiceTax' is distinct from entry->'tax' or b->'invoiceCurrency' is distinct from entry->'currency' or
         b->'invoiceDueDate' is distinct from entry->'dueDate' or b->>'invoiceBy' is distinct from actor_name or
         ((new_status='Facturada / Por Pagar') is distinct from reconciled) then raise exception 'La factura no concuerda con la OC y las recepciones.'; end if;
    elsif exists(select 1 from unnest(invoice_keys) k where a->k is distinct from b->k) or
          (new_status='Facturada / Por Pagar' and old_status<>new_status) then raise exception 'Falta el cotejo documentado de factura.'; end if;
    if new_status='Pagada' and old_status<>'Pagada' then
      if payer is not true or manager is not true or old_status<>'Facturada / Por Pagar' or old_checks='[]'::jsonb or
         not public.vektor_invoice_matches(a,old_checks->-1,coalesce(a->'issuer'->>'currency',old.snapshot->'settings'->>'currency','USD')) or
         a->>'invoiceReconciled' is distinct from 'true' or b->>'paymentById' is distinct from actor::text or
         b->>'paymentBy' is distinct from actor_name or coalesce(btrim(b->>'paymentRef'),'')='' or
         coalesce(btrim(b->>'paidAt'),'')='' or b->'paymentAmount' is distinct from a->'invoiceAmount' then raise insufficient_privilege using message='Pago sin autorización de Tesorería o factura conciliada.'; end if;
    elsif exists(select 1 from unnest(pay_keys) k where a->k is distinct from b->k) or old_status='Pagada' and new_status<>'Pagada' then raise exception 'El pago es inmutable.'; end if;
    if not(manager is true) and (a - 'items' - 'status' - 'receivedAt' - 'notes') is distinct from (b - 'items' - 'status' - 'receivedAt' - 'notes') then raise exception 'Almacén solo puede recibir partidas.'; end if;
  end loop;
  return new;
end; $$;
revoke all on function public.vektor_guard_purchase_snapshot() from public;
create trigger vektor_purchase_controls before update of snapshot on public.vektor_pilot_fleet
for each row execute function public.vektor_guard_purchase_snapshot();
commit;
