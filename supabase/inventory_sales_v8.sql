-- V8: stock projection from read-only sales, without any trigger or write on sales/products/sellers.
-- Existing counted quantities are the opening baseline at activation, not retrospectively altered.
begin;
create table if not exists public.admin_inventory_sales_settings_v8 (
 singleton boolean primary key default true check(singleton),
 activated_at timestamptz not null default clock_timestamp()
);
create table if not exists public.admin_inventory_sales_base_v8 (
 inventory_id uuid primary key references public.admin_inventory(id) on delete cascade,
 counted_at timestamptz not null,
 origin text not null check(origin in ('activation','count','receipt'))
);
alter table public.admin_inventory_sales_settings_v8 enable row level security;
alter table public.admin_inventory_sales_base_v8 enable row level security;
revoke all on public.admin_inventory_sales_settings_v8,public.admin_inventory_sales_base_v8 from public,anon,authenticated;
insert into public.admin_inventory_sales_settings_v8(singleton) values(true) on conflict do nothing;
insert into public.admin_inventory_sales_base_v8(inventory_id,counted_at,origin)
 select i.id,s.activated_at,'activation' from public.admin_inventory i cross join public.admin_inventory_sales_settings_v8 s where s.singleton
 on conflict(inventory_id) do nothing;

-- Only the inventory table has this trigger. Integrated purchases explicitly mark their receipt.
-- All manual inventory saves are physical recounts, resetting the relevant reference's baseline.
create or replace function public.kodex_inventory_baseline_v8()
returns trigger language plpgsql security definer set search_path='' as $base$
declare receipt boolean:=coalesce(current_setting('kodex.inventory_receipt_v8',true),'')='yes'; start_at timestamptz;
begin
 if receipt and TG_OP='UPDATE' then return new;end if;
 if receipt then select activated_at into start_at from public.admin_inventory_sales_settings_v8 where singleton;
 else start_at:=clock_timestamp();end if;
 insert into public.admin_inventory_sales_base_v8(inventory_id,counted_at,origin)
 values(new.id,start_at,case when receipt then 'receipt' else 'count' end)
 on conflict(inventory_id) do update set counted_at=excluded.counted_at,origin=excluded.origin;
 return new;
end $base$;
revoke all on function public.kodex_inventory_baseline_v8() from public,anon,authenticated;
drop trigger if exists kodex_inventory_baseline_v8 on public.admin_inventory;
create trigger kodex_inventory_baseline_v8 after insert or update on public.admin_inventory for each row execute function public.kodex_inventory_baseline_v8();

-- Exact product ID/reference matching only. Ambiguous catalog or inventory aliases are surfaced, never guessed.
create or replace function public.kodex_inventory_rows_v8()
returns table(row_data jsonb,product_key text,match_status text,sold bigint,available bigint)
language sql stable security definer set search_path='' as $rows$
 with resolved as (
  select i.id,to_jsonb(i) raw,i.quantity::bigint quantity,b.counted_at,
    (select count(*) from public.products p where p.id::text=trim(i.product_ref) or (nullif(trim(p.reference::text),'') is not null and lower(trim(p.reference::text))=lower(trim(i.product_ref)))) matches,
    (select min(p.id::text) from public.products p where p.id::text=trim(i.product_ref) or (nullif(trim(p.reference::text),'') is not null and lower(trim(p.reference::text))=lower(trim(i.product_ref)))) key
  from public.admin_inventory i left join public.admin_inventory_sales_base_v8 b on b.inventory_id=i.id
 ), classified as (
  select r.*,case when r.counted_at is null then 'no_baseline' when r.matches=0 then 'unmatched'
    when r.matches>1 then 'ambiguous_catalog' when (select count(*) from resolved x where x.matches=1 and x.key=r.key)>1 then 'duplicate_inventory' else 'linked' end state
  from resolved r
 ), deductions as (
  select c.*,case when c.state='linked' then coalesce((select sum(s.quantity)::bigint from public.sales s where s.product_id::text=c.key and s.created_at>=c.counted_at),0) else 0 end units_sold
  from classified c
 )
 select raw||jsonb_build_object('quantity',case when state='linked' then greatest(0,quantity-units_sold) else quantity end,
 'raw_available',quantity-units_sold,'sales_deducted',units_sold,'baseline_at',counted_at,'match_status',state,'product_key',key),
 key,state,units_sold,quantity-units_sold from deductions;
$rows$;
revoke all on function public.kodex_inventory_rows_v8() from public,anon,authenticated;

-- Receipt costing uses actual available stock immediately before adding units.
create or replace function public.kodex_inventory_available_v8(p_id uuid)
returns bigint language sql stable security definer set search_path='' as $available$
 select greatest(0,available) from public.kodex_inventory_rows_v8() where row_data->>'id'=p_id::text;
$available$;
revoke all on function public.kodex_inventory_available_v8(uuid) from public,anon,authenticated;

-- Owner only. Returns current quantities and products sold without a uniquely linked inventory record.
create or replace function public.kodex_inventory_snapshot_v8()
returns jsonb language plpgsql stable security definer set search_path='' as $snapshot$
declare start_at timestamptz; stock jsonb; untracked jsonb;
begin
 if not public.kodex_finance_is_owner() then raise exception 'Acceso exclusivo del propietario' using errcode='42501';end if;
 select activated_at into start_at from public.admin_inventory_sales_settings_v8 where singleton;
 with r as (select * from public.kodex_inventory_rows_v8())
 select coalesce(jsonb_agg(row_data order by row_data->>'id'),'[]'::jsonb) into stock from r;
 with r as (select * from public.kodex_inventory_rows_v8()), sold as (
  select s.product_id,sum(s.quantity)::bigint units from public.sales s where s.created_at>=start_at group by s.product_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('product_key',sold.product_id::text,'reference',coalesce(nullif(p.reference::text,''),sold.product_id::text),'name',coalesce(p.name,'Producto sin catálogo'),'sold',sold.units) order by sold.product_id),'[]'::jsonb)
 into untracked from sold left join public.products p on p.id=sold.product_id
 where not exists(select 1 from r where r.match_status='linked' and r.product_key=sold.product_id::text);
 return jsonb_build_object('activated_at',start_at,'rows',stock,'untracked',untracked);
end $snapshot$;
revoke all on function public.kodex_inventory_snapshot_v8() from public,anon,authenticated;
grant execute on function public.kodex_inventory_snapshot_v8() to authenticated;

-- The two existing purchase/receipt operations retain their validation, finance and receipt semantics.
-- Only average costing and the inventory baseline marker are integrated below.
create or replace function public.kodex_save_purchase_v5(
 p_id uuid,p_expected_paid numeric,p_expected_status text,p_row jsonb,
 p_account text,p_payment_date date,p_existing_movement uuid,
 p_receipt_mode text,p_receipt_date date,p_product_name text,p_confirm_distinct boolean
) returns uuid language plpgsql security definer set search_path='' as $body$
declare
 old_buy public.admin_purchases%rowtype;
 new_buy public.admin_purchases%rowtype;
 stock public.admin_inventory%rowtype;
 existing_move public.finance_movements%rowtype;
 existed boolean; already_received boolean; additional numeric; total numeric;
 received_unit_cost numeric; matched_stock integer; available_before bigint; description_text text;
begin
 if not public.kodex_finance_is_owner() then raise exception 'Acceso exclusivo del propietario' using errcode='42501'; end if;
 if p_id is null or p_row is null then raise exception 'Compra inválida'; end if;
 -- Serializa compras integradas (incluidos reintentos y facturas coincidentes).
 perform pg_advisory_xact_lock(592344,5);
 select * into old_buy from public.admin_purchases where id=p_id for update;
 existed := found;
 if existed then
  if p_expected_paid is null or old_buy.paid is distinct from p_expected_paid or old_buy.status is distinct from p_expected_status then
   raise exception 'La compra ya se guardó o cambió; actualiza antes de editar.';
  end if;
 elsif p_expected_paid is not null then raise exception 'La compra ya no existe'; end if;
 select * into new_buy from jsonb_populate_record(null::public.admin_purchases,p_row);
 new_buy.reference:=trim(new_buy.reference); new_buy.product_ref:=trim(new_buy.product_ref);
 new_buy.note:=coalesce(new_buy.note,'');
 if new_buy.reference is null or new_buy.reference='' or new_buy.product_ref is null or new_buy.product_ref='' then raise exception 'Indica factura y referencia del producto'; end if;
 if new_buy.quantity is null or new_buy.quantity<=0 or new_buy.unit_cost is null or new_buy.unit_cost<0 or new_buy.extras is null or new_buy.extras<0 or new_buy.paid is null or new_buy.paid<0 then raise exception 'Revisa cantidades y montos'; end if;
 if new_buy.purchase_date is null or new_buy.purchase_date>current_date then raise exception 'Fecha de compra inválida'; end if;
 if new_buy.status is null or new_buy.status not in ('planned','ordered','received','cancelled') then raise exception 'Estado inválido'; end if;
 total:=new_buy.quantity*new_buy.unit_cost+new_buy.extras;
 if new_buy.paid>total then raise exception 'El pago supera el total'; end if;
 additional:=new_buy.paid-coalesce(old_buy.paid,0);
 if additional<0 then raise exception 'No disminuyas pagos históricos; registra una devolución o corrección por separado.'; end if;
 already_received:=coalesce(old_buy.receipt_processed,false);
 if new_buy.status='cancelled' and (already_received or new_buy.paid>0 or (existed and old_buy.status='received')) then raise exception 'No se cancela una compra pagada o recibida sin conciliar devoluciones.'; end if;
 if already_received and (new_buy.status<>'received' or new_buy.quantity is distinct from old_buy.quantity or new_buy.product_ref is distinct from old_buy.product_ref or new_buy.unit_cost is distinct from old_buy.unit_cost or new_buy.extras is distinct from old_buy.extras) then
  raise exception 'Recepción ya procesada: no cambies producto, cantidad, costo ni estado. Ajusta el conteo físico si hace falta.';
 end if;
 if exists(select 1 from public.admin_purchases b where b.id<>p_id and b.status<>'cancelled' and lower(trim(b.reference))=lower(new_buy.reference)
   and lower(trim(b.product_ref))=lower(new_buy.product_ref) and b.supplier_id is not distinct from new_buy.supplier_id) then raise exception 'Ya existe esa factura y producto; edita la compra existente.'; end if;
 if additional>0 then
  if p_account is null or p_account not in ('bank','cash') or p_payment_date is null or p_payment_date>current_date then raise exception 'Indica la cuenta y fecha del pago real'; end if;
  if p_existing_movement is not null then
   select * into existing_move from public.finance_movements where id=p_existing_movement for update;
   if not found or existing_move.purchase_id is not null or existing_move.kind<>'inventory' or existing_move.amount_dop<>additional or existing_move.account<>p_account or existing_move.movement_date<>p_payment_date then
    raise exception 'El movimiento elegido ya está vinculado o no coincide exactamente con el pago.';
   end if;
  elsif not coalesce(p_confirm_distinct,false) and exists(select 1 from public.finance_movements m where m.purchase_id is null and m.kind='inventory' and m.account=p_account and m.movement_date=p_payment_date and m.amount_dop=additional) then
   raise exception 'Ya hay una salida igual sin vincular. Selecciónala o confirma que es otro pago distinto.';
  end if;
 elsif p_existing_movement is not null then raise exception 'No hay un pago nuevo que vincular'; end if;

 if existed then
  update public.admin_purchases set supplier_id=new_buy.supplier_id,purchase_date=new_buy.purchase_date,reference=new_buy.reference,
   product_ref=new_buy.product_ref,quantity=new_buy.quantity,unit_cost=new_buy.unit_cost,extras=new_buy.extras,
   paid=new_buy.paid,due_date=new_buy.due_date,status=new_buy.status,note=new_buy.note where id=p_id;
 else
  insert into public.admin_purchases(id,supplier_id,purchase_date,reference,product_ref,quantity,unit_cost,extras,paid,due_date,status,note)
  values(p_id,new_buy.supplier_id,new_buy.purchase_date,new_buy.reference,new_buy.product_ref,new_buy.quantity,new_buy.unit_cost,new_buy.extras,new_buy.paid,new_buy.due_date,new_buy.status,new_buy.note);
 end if;
 if additional>0 then
  if p_existing_movement is not null then
   update public.finance_movements set purchase_id=p_id where id=p_existing_movement;
  else
   description_text:=left('Compra '||new_buy.reference||' · '||new_buy.product_ref,300);
   insert into public.finance_movements(movement_date,kind,account,amount_dop,description,purchase_id)
    values(p_payment_date,'inventory',p_account,additional,description_text,p_id);
  end if;
 end if;
 if new_buy.status='received' and not already_received then
  if p_receipt_mode is null or p_receipt_mode not in ('add','counted') or p_receipt_date is null or p_receipt_date>current_date or p_receipt_date<new_buy.purchase_date then raise exception 'Confirma fecha de recepción y si las unidades ya estaban contadas'; end if;
  if p_receipt_mode='add' then
   perform set_config('kodex.inventory_receipt_v8','yes',true);
   select count(*) into matched_stock from public.admin_inventory where lower(trim(product_ref))=lower(new_buy.product_ref);
   if matched_stock>1 then raise exception 'Hay referencias duplicadas en inventario. Unifica el conteo antes de recibir.'; end if;
   select * into stock from public.admin_inventory where lower(trim(product_ref))=lower(new_buy.product_ref) for update;
   if found then
    if p_receipt_date<stock.counted_date then raise exception 'La recepción es anterior al último conteo; confirma si las unidades ya estaban incluidas.'; end if;
    available_before:=coalesce(public.kodex_inventory_available_v8(stock.id),stock.quantity);
    update public.admin_inventory set
     unit_cost=round((available_before*stock.unit_cost+total)/(available_before+new_buy.quantity),2),
     quantity=stock.quantity+new_buy.quantity,
     oldest_date=case when available_before=0 then p_receipt_date else least(stock.oldest_date,p_receipt_date) end,
     counted_date=greatest(stock.counted_date,p_receipt_date)
    where id=stock.id;
   else
    received_unit_cost:=round(total/new_buy.quantity,2);
    insert into public.admin_inventory(product_ref,name,quantity,min_quantity,unit_cost,oldest_date,counted_date,note)
     values(new_buy.product_ref,left(coalesce(nullif(trim(p_product_name),''),new_buy.product_ref),160),new_buy.quantity,0,received_unit_cost,p_receipt_date,p_receipt_date,'Recepción de compra integrada');
   end if;
   perform set_config('kodex.inventory_receipt_v8','',true);
  end if;
  update public.admin_purchases set receipt_processed=true,receipt_date=p_receipt_date,receipt_mode=p_receipt_mode where id=p_id;
 end if;
 return p_id;
end $body$;
revoke all on function public.kodex_save_purchase_v5(uuid,numeric,text,jsonb,text,date,uuid,text,date,text,boolean) from public,anon;
grant execute on function public.kodex_save_purchase_v5(uuid,numeric,text,jsonb,text,date,uuid,text,date,text,boolean) to authenticated;

create or replace function public.kodex_omega_sync_v6(p_api_key text,p_invoice jsonb)
returns jsonb language plpgsql security definer set search_path='' as $sync$
declare
 c public.admin_omega_config%rowtype; inv public.admin_omega_invoices%rowtype;
 item jsonb; items jsonb:='[]'::jsonb; canon jsonb; payment jsonb;
 source text; number text; day date; localday date:=timezone('America/Santo_Domingo',now())::date;
 invoice_total numeric; line_total numeric; sum_total numeric:=0; qty numeric;
 raw_ref text; pref text; pname text; catalog_id text; cat_count int; stock_count int;
 supplier uuid; stock public.admin_inventory%rowtype; available_before bigint;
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
    perform set_config('kodex.inventory_receipt_v8','yes',true);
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
      available_before:=coalesce(public.kodex_inventory_available_v8(stock.id),stock.quantity);
      update public.admin_inventory set unit_cost=round((available_before*stock.unit_cost+line_total)/(available_before+ordered_line.quantity),2),
       quantity=stock.quantity+ordered_line.quantity,oldest_date=case when available_before=0 then recdate else least(stock.oldest_date,recdate) end,
       counted_date=greatest(stock.counted_date,recdate) where id=stock.id;
      units_added:=units_added+ordered_line.quantity;
     else
      insert into public.admin_inventory(product_ref,name,quantity,min_quantity,unit_cost,oldest_date,counted_date,note)
      values(ordered_line.product_ref,left(ordered_line.product_name,160),ordered_line.quantity,0,round(line_total/ordered_line.quantity,2),recdate,recdate,'Recepción sincronizada por Muse / Omega');
      units_added:=units_added+ordered_line.quantity;
     end if;
    end loop;
    perform set_config('kodex.inventory_receipt_v8','',true);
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
