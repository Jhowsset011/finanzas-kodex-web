-- KODEX V5. Únicamente tablas administrativas; no cambia ventas, vendedores, productos, publicidad ni sus permisos.
begin;
alter table public.admin_purchases
  add column if not exists receipt_processed boolean not null default false,
  add column if not exists receipt_date date,
  add column if not exists receipt_mode text;
alter table public.finance_movements
  add column if not exists purchase_id uuid references public.admin_purchases(id) on delete restrict;
create index if not exists finance_movements_purchase_idx on public.finance_movements(purchase_id) where purchase_id is not null;

-- Impide editar/eliminar manualmente una salida vinculada, o cambiar por fuera
-- de la operación atómica una compra que ya afectó caja o inventario.
create or replace function public.kodex_guard_linked_purchase_v5()
returns trigger language plpgsql set search_path='' as $guard$
begin
 if current_user in ('authenticated','anon') then
  if TG_TABLE_NAME='finance_movements' then
   if TG_OP<>'INSERT' and OLD.purchase_id is not null then raise exception 'Movimiento vinculado a una compra: gestiónalo desde Compras.'; end if;
   if TG_OP<>'DELETE' and NEW.purchase_id is not null then raise exception 'Usa el registro integrado de Compras.'; end if;
  elsif TG_TABLE_NAME='admin_purchases' then
   if TG_OP<>'INSERT' and (OLD.receipt_processed or exists(select 1 from public.finance_movements m where m.purchase_id=OLD.id)) then
    raise exception 'Compra integrada: usa el registro integrado; no elimines una compra que afectó caja o inventario.';
   end if;
   if TG_OP<>'DELETE' and (NEW.receipt_processed or NEW.receipt_date is not null or NEW.receipt_mode is not null) then raise exception 'Usa el registro integrado de Compras.'; end if;
  end if;
 end if;
 if TG_OP='DELETE' then return OLD; end if; return NEW;
end $guard$;
revoke all on function public.kodex_guard_linked_purchase_v5() from public,anon,authenticated;
drop trigger if exists kodex_guard_linked_purchase_v5 on public.finance_movements;
create trigger kodex_guard_linked_purchase_v5 before insert or update or delete on public.finance_movements for each row execute function public.kodex_guard_linked_purchase_v5();
drop trigger if exists kodex_guard_linked_purchase_v5 on public.admin_purchases;
create trigger kodex_guard_linked_purchase_v5 before insert or update or delete on public.admin_purchases for each row execute function public.kodex_guard_linked_purchase_v5();

-- El usuario autenticado solo puede llamar esta operación si es propietario.
-- Una operación completa falla o se confirma en conjunto.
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
 received_unit_cost numeric; matched_stock integer; description_text text;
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
   select count(*) into matched_stock from public.admin_inventory where lower(trim(product_ref))=lower(new_buy.product_ref);
   if matched_stock>1 then raise exception 'Hay referencias duplicadas en inventario. Unifica el conteo antes de recibir.'; end if;
   select * into stock from public.admin_inventory where lower(trim(product_ref))=lower(new_buy.product_ref) for update;
   if found then
    if p_receipt_date<stock.counted_date then raise exception 'La recepción es anterior al último conteo; confirma si las unidades ya estaban incluidas.'; end if;
    update public.admin_inventory set
     unit_cost=round((stock.quantity*stock.unit_cost+total)/(stock.quantity+new_buy.quantity),2),
     quantity=stock.quantity+new_buy.quantity,
     oldest_date=case when stock.quantity=0 then p_receipt_date else least(stock.oldest_date,p_receipt_date) end,
     counted_date=greatest(stock.counted_date,p_receipt_date)
    where id=stock.id;
   else
    received_unit_cost:=round(total/new_buy.quantity,2);
    insert into public.admin_inventory(product_ref,name,quantity,min_quantity,unit_cost,oldest_date,counted_date,note)
     values(new_buy.product_ref,left(coalesce(nullif(trim(p_product_name),''),new_buy.product_ref),160),new_buy.quantity,0,received_unit_cost,p_receipt_date,p_receipt_date,'Recepción de compra integrada');
   end if;
  end if;
  update public.admin_purchases set receipt_processed=true,receipt_date=p_receipt_date,receipt_mode=p_receipt_mode where id=p_id;
 end if;
 return p_id;
end $body$;
revoke all on function public.kodex_save_purchase_v5(uuid,numeric,text,jsonb,text,date,uuid,text,date,text,boolean) from public,anon;
grant execute on function public.kodex_save_purchase_v5(uuid,numeric,text,jsonb,text,date,uuid,text,date,text,boolean) to authenticated;
commit;
