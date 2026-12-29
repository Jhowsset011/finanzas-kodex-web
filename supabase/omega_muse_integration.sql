-- V6: one restricted inbound endpoint for Muse/Omega. Apply AFTER purchase_integration.sql.
-- No writes to legacy sales, sellers, products, or ad_spend; no credential in frontend.
begin;
create table if not exists public.admin_omega_config (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 key_hash bytea,
 start_date date not null,
 account_mode text not null check(account_mode in ('verified','bank')),
 updated_at timestamptz not null default now()
);
create table if not exists public.admin_omega_invoices (
 id uuid primary key default gen_random_uuid(),
 source_id text not null unique,
 invoice_number text not null,
 purchase_date date not null,
 items jsonb not null,
 total_dop numeric(14,2) not null check(total_dop>0),
 paid_dop numeric(14,2) not null default 0 check(paid_dop>=0 and paid_dop<=total_dop),
 receipt_date date,
 receipt_mode text check(receipt_mode in ('add','counted')),
 last_note text not null default '',
 last_sync timestamptz not null default now(),
 created_at timestamptz not null default now()
);
create unique index if not exists omega_invoice_number_unique on public.admin_omega_invoices(lower(trim(invoice_number)));
alter table public.admin_purchases add column if not exists omega_invoice_id uuid references public.admin_omega_invoices(id) on delete restrict;
alter table public.admin_purchases add column if not exists omega_line_no integer;
create unique index if not exists omega_purchase_line_unique on public.admin_purchases(omega_invoice_id,omega_line_no) where omega_invoice_id is not null;
alter table public.finance_movements add column if not exists omega_invoice_id uuid references public.admin_omega_invoices(id) on delete restrict;
create index if not exists omega_movement_invoice_idx on public.finance_movements(omega_invoice_id) where omega_invoice_id is not null;
create table if not exists public.admin_omega_payments (
 payment_id text primary key,
 invoice_id uuid not null references public.admin_omega_invoices(id) on delete restrict,
 movement_id uuid not null unique references public.finance_movements(id) on delete restrict,
 amount_dop numeric(14,2) not null check(amount_dop>0),
 payment_date date not null,
 account text not null check(account in ('bank','cash')),
 created_at timestamptz not null default now()
);
alter table public.admin_omega_config enable row level security;
alter table public.admin_omega_invoices enable row level security;
alter table public.admin_omega_payments enable row level security;
revoke all on public.admin_omega_config,public.admin_omega_invoices,public.admin_omega_payments from public,anon,authenticated;
-- No direct client access to the key hash or the source payload.

create or replace function public.kodex_omega_guard_v6()
returns trigger language plpgsql set search_path='' as $guard$
declare target uuid;
begin
 if TG_OP<>'INSERT' then target:=OLD.omega_invoice_id; end if;
 if TG_OP<>'DELETE' then target:=coalesce(target,NEW.omega_invoice_id); end if;
 if target is not null then
  if current_user in ('anon','authenticated') or current_setting('kodex.omega_write',true) is distinct from target::text then
   raise exception 'Registro sincronizado por Muse. Gestiona la corrección desde la integración.';
  end if;
  if TG_OP='DELETE' then raise exception 'No se elimina un registro sincronizado por Muse.'; end if;
  if TG_OP='UPDATE' and OLD.omega_invoice_id is distinct from NEW.omega_invoice_id then raise exception 'No se desvincula una factura de Omega.'; end if;
 end if;
 if TG_TABLE_NAME='admin_purchases' and TG_OP<>'DELETE' and target is null then
  if exists(select 1 from public.admin_purchases b where b.omega_invoice_id is not null and lower(trim(b.reference))=lower(trim(NEW.reference)) and lower(trim(b.product_ref))=lower(trim(NEW.product_ref))) then
   raise exception 'Esta factura y producto ya fueron sincronizados por Muse.';
  end if;
 end if;
 if TG_OP='DELETE' then return OLD; end if; return NEW;
end $guard$;
revoke all on function public.kodex_omega_guard_v6() from public,anon,authenticated;
drop trigger if exists kodex_omega_guard_v6 on public.admin_purchases;
create trigger kodex_omega_guard_v6 before insert or update or delete on public.admin_purchases for each row execute function public.kodex_omega_guard_v6();
drop trigger if exists kodex_omega_guard_v6 on public.finance_movements;
create trigger kodex_omega_guard_v6 before insert or update or delete on public.finance_movements for each row execute function public.kodex_omega_guard_v6();

-- Owner may create/rotate a restricted token. Plaintext returned ONLY at the time of issuance.
create or replace function public.kodex_omega_configure_v6(p_action text,p_start_date date,p_account_mode text)
returns jsonb language plpgsql security definer set search_path='' as $config$
declare token text; localday date:=timezone('America/Santo_Domingo',now())::date;
begin
 if not public.kodex_finance_is_owner() then raise exception 'Acceso exclusivo del propietario' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(592344,5);
 if p_action='disable' then
  update public.admin_omega_config set enabled=false,key_hash=null,updated_at=now() where singleton;
  return jsonb_build_object('enabled',false);
 end if;
 if p_action is distinct from 'rotate' or p_start_date is null or p_start_date>localday+1 or p_start_date<localday-366 or p_account_mode is null or p_account_mode not in ('verified','bank') then
  raise exception 'Configuración inválida';
 end if;
 token:='kodex_muse_'||replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.admin_omega_config(singleton,enabled,key_hash,start_date,account_mode)
 values(true,true,sha256(convert_to(token,'UTF8')),p_start_date,p_account_mode)
 on conflict(singleton) do update set enabled=true,key_hash=excluded.key_hash,start_date=excluded.start_date,account_mode=excluded.account_mode,updated_at=now();
 return jsonb_build_object('enabled',true,'api_key',token,'start_date',p_start_date,'account_mode',p_account_mode);
end $config$;
revoke all on function public.kodex_omega_configure_v6(text,date,text) from public,anon;
grant execute on function public.kodex_omega_configure_v6(text,date,text) to authenticated;

create or replace function public.kodex_omega_status_v6()
returns jsonb language plpgsql security definer set search_path='' as $status$
declare c public.admin_omega_config%rowtype; recent jsonb;
begin
 if not public.kodex_finance_is_owner() then raise exception 'Acceso exclusivo del propietario' using errcode='42501'; end if;
 select * into c from public.admin_omega_config where singleton;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.last_sync desc),'[]'::jsonb) into recent from (
  select invoice_number,purchase_date,total_dop,paid_dop,receipt_date,receipt_mode,last_note,last_sync
  from public.admin_omega_invoices order by last_sync desc limit 40
 ) t;
 return jsonb_build_object('enabled',coalesce(c.enabled,false),'start_date',c.start_date,'account_mode',coalesce(c.account_mode,'verified'),'recent',recent);
end $status$;
revoke all on function public.kodex_omega_status_v6() from public,anon;
grant execute on function public.kodex_omega_status_v6() to authenticated;

-- Input is a verified Omega invoice snapshot. Receipt and payments are independent;
-- the immutable invoice can later receive further payment confirmations or receipt confirmation.
-- Successful repeats never create duplicate purchases, receipts or movements.
create or replace function public.kodex_omega_sync_v6(p_api_key text,p_invoice jsonb)
returns jsonb language plpgsql security definer set search_path='' as $sync$
declare
 c public.admin_omega_config%rowtype; inv public.admin_omega_invoices%rowtype;
 item jsonb; items jsonb:='[]'::jsonb; canon jsonb; payment jsonb;
 source text; number text; day date; localday date:=timezone('America/Santo_Domingo',now())::date;
 invoice_total numeric; line_total numeric; sum_total numeric:=0; qty numeric;
 raw_ref text; pref text; pname text; catalog_id text; cat_count int; stock_count int;
 supplier uuid; stock public.admin_inventory%rowtype;
 line_no int:=0; cost numeric; extra numeric; ordered_line record; allocation numeric; remaining numeric;
 recdate date; recmode text; rec_error text; payment_error text;
 payment_ref text; payment_day date; amount numeric; acct text; old_payment public.admin_omega_payments%rowtype; movement uuid;
 warnings text[]:=array[]::text[]; paid_added numeric:=0; units_added bigint:=0;
begin
 -- Reject before parsing invoice; never reveal whether invoices or products exist with an invalid key.
 if p_api_key is null or length(p_api_key)<>75 then raise exception 'Credencial de integración inválida' using errcode='42501'; end if;
 select * into c from public.admin_omega_config where singleton;
 if not found or not c.enabled or c.key_hash is distinct from sha256(convert_to(p_api_key,'UTF8')) then
  raise exception 'Credencial de integración inválida o revocada' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(592344,5);
 -- Recheck after acquiring lock to make revocation atomic with incoming calls.
 select * into c from public.admin_omega_config where singleton;
 if not found or not c.enabled or c.key_hash is distinct from sha256(convert_to(p_api_key,'UTF8')) then
  raise exception 'Credencial de integración inválida o revocada' using errcode='42501';
 end if;
 if p_invoice is null or jsonb_typeof(p_invoice)<>'object' or length(p_invoice::text)>200000 then raise exception 'Factura inválida'; end if;
 source:=trim(p_invoice->>'invoice_id'); number:=trim(p_invoice->>'invoice_number'); day:=(p_invoice->>'purchase_date')::date;
 invoice_total:=(p_invoice->>'total_dop')::numeric;
 if source is null or length(source) not between 1 and 160 or number is null or length(number) not between 1 and 160 or day is null or day>localday
 or p_invoice->>'currency' is distinct from 'DOP' or invoice_total is null or invoice_total<=0 or invoice_total>=1000000000000 or invoice_total<>round(invoice_total,2) then
  raise exception 'Identificador, fecha, moneda DOP o total de factura inválidos';
 end if;
 if day<c.start_date then return jsonb_build_object('status','ignored','reason','Factura anterior a la fecha de inicio'); end if;
 if jsonb_typeof(p_invoice->'items') is distinct from 'array' then raise exception 'Se requieren partidas de factura'; end if;
 if jsonb_array_length(p_invoice->'items') not between 1 and 100 then raise exception 'Se requieren de 1 a 100 partidas'; end if;
 if p_invoice ? 'payments' and jsonb_typeof(p_invoice->'payments') is distinct from 'array' then raise exception 'Pagos inválidos'; end if;
 if jsonb_array_length(coalesce(p_invoice->'payments','[]'::jsonb))>50 then raise exception 'Demasiados pagos'; end if;
 if p_invoice ? 'receipt' and jsonb_typeof(p_invoice->'receipt') not in ('object','null') then raise exception 'Recepción inválida'; end if;
 -- Canonical immutable item data. A product reference is Omega's actual SKU, not an inferred name.
 for item in select value from jsonb_array_elements(p_invoice->'items') loop
  raw_ref:=trim(item->>'product_ref'); pname:=trim(item->>'product_name'); qty:=(item->>'quantity')::numeric; line_total:=(item->>'line_total_dop')::numeric;
  if raw_ref is null or length(raw_ref) not between 1 and 160 or pname is null or length(pname) not between 1 and 160
   or qty is null or qty<>trunc(qty) or qty<1 or qty>1000000 or line_total is null or line_total<0 or line_total>=1000000000000 or line_total<>round(line_total,2) then
   raise exception 'Partida inválida: referencia, nombre, unidades enteras y total DOP obligatorios';
  end if;
  items:=items||jsonb_build_array(jsonb_build_object('product_ref',raw_ref,'product_name',pname,'quantity',qty::int,'line_total_dop',line_total));
  sum_total:=sum_total+line_total;
 end loop;
 if sum_total<>invoice_total then raise exception 'La suma de partidas no coincide exactamente con el total de factura'; end if;
 if exists(select 1 from jsonb_array_elements(items) i group by lower(trim(i->>'product_ref')) having count(*)>1) then raise exception 'Agrupa las partidas repetidas de la misma referencia'; end if;
 select jsonb_agg(i order by lower(i->>'product_ref')) into items from jsonb_array_elements(items) i;
 select * into inv from public.admin_omega_invoices where source_id=source for update;
 if found then
  if inv.invoice_number<>number or inv.purchase_date<>day or inv.total_dop<>invoice_total or inv.items<>items then return jsonb_build_object('status','review','reason','Factura ya importada con datos distintos; no se modificó'); end if;
 else
  if exists(select 1 from public.admin_omega_invoices i where lower(trim(i.invoice_number))=lower(number)) then
   return jsonb_build_object('status','review','reason','Número de factura ya sincronizado con otro identificador');
  end if;
  -- Also protect the manual V5 purchase already entered (including historical Omega invoices).
  if exists(select 1 from public.admin_purchases b where lower(trim(b.reference))=lower(number) and b.status<>'cancelled') then
   return jsonb_build_object('status','review','reason','Ya existe una compra manual con este número de factura; no se duplicó');
  end if;
  select id into supplier from public.admin_suppliers where lower(trim(name))='omega' order by created_at limit 1;
  if supplier is null then insert into public.admin_suppliers(name,note) values('Omega','Proveedor de facturas sincronizadas por Muse') returning id into supplier; end if;
  insert into public.admin_omega_invoices(source_id,invoice_number,purchase_date,items,total_dop)
  values(source,number,day,items,invoice_total) returning * into inv;
  perform set_config('kodex.omega_write',inv.id::text,true);
  for item in select value from jsonb_array_elements(items) loop
   raw_ref:=item->>'product_ref'; pname:=item->>'product_name'; qty:=(item->>'quantity')::numeric; line_total:=(item->>'line_total_dop')::numeric;
   select count(*) into cat_count from public.products p where lower(trim(p.reference::text))=lower(raw_ref) or p.id::text=raw_ref;
   if cat_count>1 then raise exception 'Referencia ambigua en el catálogo; revisar'; end if;
   catalog_id:=null; pref:=null;
   if cat_count=1 then select p.id::text,coalesce(nullif(trim(p.reference::text),''),p.id::text) into catalog_id,pref from public.products p where lower(trim(p.reference::text))=lower(raw_ref) or p.id::text=raw_ref; end if;
   pref:=coalesce(pref,raw_ref);
   select count(*) into stock_count from public.admin_inventory s where lower(trim(s.product_ref))=lower(pref) or lower(trim(s.product_ref))=lower(raw_ref) or (catalog_id is not null and trim(s.product_ref)=catalog_id);
   if stock_count>1 then raise exception 'Referencia duplicada en inventario; unifica el conteo'; end if;
   if stock_count=1 then select s.product_ref into pref from public.admin_inventory s where lower(trim(s.product_ref))=lower(pref) or lower(trim(s.product_ref))=lower(raw_ref) or (catalog_id is not null and trim(s.product_ref)=catalog_id); end if;
   if exists(select 1 from public.admin_purchases b where b.omega_invoice_id=inv.id and lower(trim(b.product_ref))=lower(pref)) then raise exception 'Partidas corresponden al mismo producto; agrúpalas'; end if;
   line_no:=line_no+1; cost:=trunc(line_total/qty,2); extra:=line_total-cost*qty;
   insert into public.admin_purchases(supplier_id,purchase_date,reference,product_ref,quantity,unit_cost,extras,paid,status,note,omega_invoice_id,omega_line_no)
   values(supplier,day,number,pref,qty::int,cost,extra,0,'ordered','Sincronizada por Muse / Omega',inv.id,line_no);
  end loop;
 end if;
 perform set_config('kodex.omega_write',inv.id::text,true);

 -- Confirmed payments are handled individually, using globally unique payment IDs.
 -- Unknown/unconfirmed payments must be omitted; never infer a money outflow from invoice issuance.
 for payment in select value from jsonb_array_elements(coalesce(p_invoice->'payments','[]'::jsonb)) loop
  if payment->'confirmed' is distinct from 'true'::jsonb then warnings:=array_append(warnings,'Pago sin confirmar: omitido'); continue; end if;
  payment_ref:=trim(payment->>'payment_id'); payment_day:=(payment->>'payment_date')::date; amount:=(payment->>'amount_dop')::numeric;
  acct:=payment->>'account'; if acct is null and c.account_mode='bank' then acct:='bank'; end if;
  if payment_ref is null or length(payment_ref) not between 1 and 160 or payment_day is null or payment_day>localday or payment_day<c.start_date
   or amount is null or amount<=0 or amount>=1000000000000 or amount<>round(amount,2) or acct is null or acct not in ('bank','cash') then
   warnings:=array_append(warnings,'Pago pendiente de cuenta, fecha o comprobante válido'); continue;
  end if;
  select * into old_payment from public.admin_omega_payments p where p.payment_id=payment_ref;
  if found then
   if old_payment.invoice_id<>inv.id or old_payment.amount_dop<>amount or old_payment.payment_date<>payment_day or old_payment.account<>acct then
    warnings:=array_append(warnings,'Comprobante ya utilizado o cambiado: revisar');
   end if;
   continue;
  end if;
  if inv.paid_dop+amount>inv.total_dop then warnings:=array_append(warnings,'Pago supera el saldo de factura: revisar'); continue; end if;
  -- No guess/link for a possible manual payment, even if the amount matches exactly.
  if exists(select 1 from public.finance_movements m where m.kind='inventory' and m.account=acct and m.movement_date=payment_day and m.amount_dop=amount and m.omega_invoice_id is null) then
   warnings:=array_append(warnings,'Posible pago manual duplicado: revisar antes de descontar'); continue;
  end if;
  insert into public.finance_movements(movement_date,kind,account,amount_dop,description,omega_invoice_id)
   values(payment_day,'inventory',acct,amount,left('Omega / Muse · Factura '||number||' · Pago '||payment_ref,300),inv.id) returning id into movement;
  insert into public.admin_omega_payments(payment_id,invoice_id,movement_id,amount_dop,payment_date,account) values(payment_ref,inv.id,movement,amount,payment_day,acct);
  inv.paid_dop:=inv.paid_dop+amount; paid_added:=paid_added+amount;
 end loop;
 -- Persist cumulative payments at invoice level and allocate across lines without rounding drift.
 -- The allocation is only bookkeeping; there is one cash movement per actual payment.
 if paid_added>0 then
  remaining:=inv.paid_dop;
  for ordered_line in select id,quantity*unit_cost+extras as total from public.admin_purchases where omega_invoice_id=inv.id order by omega_line_no loop
   allocation:=least(remaining,ordered_line.total); remaining:=remaining-allocation;
   update public.admin_purchases set paid=allocation where id=ordered_line.id;
  end loop;
  update public.admin_omega_invoices set paid_dop=inv.paid_dop where id=inv.id;
 end if;

 -- Inventory updates only once and only for full receipt confirmed by Muse.
 if inv.receipt_date is null and p_invoice->'receipt'->'confirmed'='true'::jsonb then
  recdate:=(p_invoice->'receipt'->>'date')::date;
  recmode:=case when p_invoice->'receipt'->'already_counted'='true'::jsonb then 'counted'
                when p_invoice->'receipt'->'already_counted'='false'::jsonb then 'add' else null end;
  if recdate is null or recdate<day or recdate<c.start_date or recdate>localday or recmode is null then
   warnings:=array_append(warnings,'Recepción pendiente de fecha y confirmación de conteo');
  else
   -- Roll back only receipt operations if an older/manual count conflicts; keep the independent actual payments.
   begin
    for ordered_line in select b.*,i.value->>'product_name' as product_name from public.admin_purchases b
      join jsonb_array_elements(items) with ordinality i(value,n) on i.n=b.omega_line_no where b.omega_invoice_id=inv.id order by b.omega_line_no loop
     select count(*) into stock_count from public.admin_inventory s where lower(trim(s.product_ref))=lower(trim(ordered_line.product_ref));
     if stock_count>1 then raise exception 'Referencia duplicada en inventario'; end if;
     select * into stock from public.admin_inventory s where lower(trim(s.product_ref))=lower(trim(ordered_line.product_ref)) for update;
     line_total:=ordered_line.quantity*ordered_line.unit_cost+ordered_line.extras;
     if recmode='counted' then
      if not found then raise exception 'No existe conteo previo para una partida marcada como ya contada'; end if;
     elsif found then
      if recdate<stock.counted_date then raise exception 'Recepción anterior al conteo físico; confirmar si ya estaba incluida'; end if;
      update public.admin_inventory set unit_cost=round((stock.quantity*stock.unit_cost+line_total)/(stock.quantity+ordered_line.quantity),2),
       quantity=stock.quantity+ordered_line.quantity,oldest_date=case when stock.quantity=0 then recdate else least(stock.oldest_date,recdate) end,
       counted_date=greatest(stock.counted_date,recdate) where id=stock.id;
      units_added:=units_added+ordered_line.quantity;
     else
      insert into public.admin_inventory(product_ref,name,quantity,min_quantity,unit_cost,oldest_date,counted_date,note)
      values(ordered_line.product_ref,left(ordered_line.product_name,160),ordered_line.quantity,0,round(line_total/ordered_line.quantity,2),recdate,recdate,'Recepción sincronizada por Muse / Omega');
      units_added:=units_added+ordered_line.quantity;
     end if;
    end loop;
    update public.admin_purchases set status='received',receipt_processed=true,receipt_date=recdate,receipt_mode=recmode where omega_invoice_id=inv.id;
    update public.admin_omega_invoices set receipt_date=recdate,receipt_mode=recmode where id=inv.id;
    inv.receipt_date:=recdate; inv.receipt_mode:=recmode;
   exception when others then
    units_added:=0; warnings:=array_append(warnings,'Recepción pendiente de revisión: '||SQLERRM);
   end;
  end if;
 elsif inv.receipt_date is not null and p_invoice->'receipt'->'confirmed'='true'::jsonb and
  ((p_invoice->'receipt'->>'date')::date is distinct from inv.receipt_date or
   (case when p_invoice->'receipt'->'already_counted'='true'::jsonb then 'counted' when p_invoice->'receipt'->'already_counted'='false'::jsonb then 'add' else null end) is distinct from inv.receipt_mode) then
  warnings:=array_append(warnings,'Recepción ya aplicada con datos diferentes; no se repitió');
 end if;
 if inv.receipt_date is null then warnings:=array_append(warnings,'Recepción no confirmada'); end if;
 if inv.paid_dop<inv.total_dop then warnings:=array_append(warnings,'Saldo pendiente de pago confirmado'); end if;
 update public.admin_omega_invoices set last_note=array_to_string(warnings,' · '),last_sync=now() where id=inv.id;
 perform set_config('kodex.omega_write','',true);
 return jsonb_build_object('status',case when cardinality(warnings)>0 then 'pending' else 'synced' end,
  'invoice_number',number,'total_dop',inv.total_dop,'paid_dop',inv.paid_dop,'payment_added_dop',paid_added,
  'received',inv.receipt_date is not null,'inventory_units_added',units_added,'warnings',to_jsonb(warnings));
end $sync$;
revoke all on function public.kodex_omega_sync_v6(text,jsonb) from public,anon,authenticated;
grant execute on function public.kodex_omega_sync_v6(text,jsonb) to anon,authenticated;
commit;
