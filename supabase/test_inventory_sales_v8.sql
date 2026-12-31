-- Staging only. All test rows and changes roll back.
begin;
do $test$
declare
 oid uuid; sid uuid; os uuid; ss uuid; prod bigint; sale bigint; stock uuid; purchase uuid:=gen_random_uuid();
 sku text:='STOCK-V8-'||gen_random_uuid()::text; d date:=timezone('America/Santo_Domingo',now())::date;
 cutoff timestamptz; r jsonb; s jsonb; before_sales text; denied boolean;
begin
 select id,auth_user_id into os,oid from public.sellers where role='owner' and auth_user_id is not null limit 1;
 select id,auth_user_id into ss,sid from public.sellers where role='seller' and auth_user_id is not null limit 1;
 if oid is null or sid is null then raise exception 'Faltan perfiles ficticios';end if;
 insert into public.products(id,name,reference,cost_dop) overriding system value values((select coalesce(max(id),0)+1 from public.products),'Fixture inventario V8',sku,1000) returning id into prod;
 insert into public.admin_inventory(product_ref,name,quantity,min_quantity,unit_cost,oldest_date,counted_date,note)
 values(sku,'Fixture V8',5,0,1000,d,d,'fixture') returning id into stock;
 select counted_at into cutoff from public.admin_inventory_sales_base_v8 where inventory_id=stock;
 insert into public.sales(id,seller_id,product_id,quantity,unit_sale_price_dop,sale_date,created_at,unit_cost_dop,formula_version)
 overriding system value values((select coalesce(max(id),0)+1 from public.sales),os,prod,4,1500,d,cutoff-interval '1 second',1000,2);
 insert into public.sales(id,seller_id,product_id,quantity,unit_sale_price_dop,sale_date,created_at,unit_cost_dop,formula_version,paid)
 overriding system value values((select coalesce(max(id),0)+1 from public.sales),ss,prod,2,1500,d,clock_timestamp(),1000,2,false) returning id into sale;
 select md5(coalesce(string_agg(to_jsonb(x)::text,',' order by x.id),'')) into before_sales from public.sales x;
 perform set_config('request.jwt.claim.sub',oid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',oid,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=public.kodex_inventory_snapshot_v8();
 select x into r from jsonb_array_elements(s->'rows') x where x->>'id'=stock::text;
 if (r->>'quantity')::int<>3 or (r->>'sales_deducted')::int<>2 or r->>'match_status'<>'linked' then raise exception 'Venta nueva / anterior incorrecta: %',r;end if;
 perform public.kodex_save_purchase_v5(purchase,null,null,
 jsonb_build_object('purchase_date',d,'reference',sku,'product_ref',sku,'quantity',2,'unit_cost',2000,'extras',0,'paid',4000,'status','received'),
 'bank',d,null,'add',d,'Fixture V8',true);
 s:=public.kodex_inventory_snapshot_v8();
 select x into r from jsonb_array_elements(s->'rows') x where x->>'id'=stock::text;
 if (r->>'quantity')::int<>5 or (r->>'sales_deducted')::int<>2 or (r->>'unit_cost')::numeric<>1400 then raise exception 'Recepción o costo incorrecto: %',r;end if;
 if (select count(*) from public.finance_movements where purchase_id=purchase and kind='inventory' and account='bank' and amount_dop=4000)<>1 then raise exception 'Salida de banco incorrecta';end if;
 execute 'reset role';
 if before_sales<>(select md5(coalesce(string_agg(to_jsonb(x)::text,',' order by x.id),'')) from public.sales x) then raise exception 'El módulo cambió ventas';end if;
 update public.sales set quantity=1 where id=sale;
 if public.kodex_inventory_available_v8(stock)<>6 then raise exception 'Corrección venta no reflejada';end if;
 delete from public.sales where id=sale;
 if public.kodex_inventory_available_v8(stock)<>7 then raise exception 'Eliminación venta no reflejada';end if;
 update public.admin_inventory set quantity=4,counted_date=d where id=stock;
 if public.kodex_inventory_available_v8(stock)<>4 then raise exception 'Conteo no estableció nuevo inicio';end if;
 insert into public.sales(id,seller_id,product_id,quantity,unit_sale_price_dop,sale_date,created_at,unit_cost_dop,formula_version)
 overriding system value values((select coalesce(max(id),0)+1 from public.sales),os,prod,5,1500,d,clock_timestamp(),1000,2);
 if public.kodex_inventory_available_v8(stock)<>0 or (select available from public.kodex_inventory_rows_v8() where row_data->>'id'=stock::text)<>-1 then raise exception 'Faltante no detectado';end if;
 perform set_config('request.jwt.claim.sub',sid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sid,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 denied:=false;begin perform public.kodex_inventory_snapshot_v8();exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Vendedor pudo leer inventario administrativo';end if;
 execute 'reset role';
 if has_function_privilege('anon','public.kodex_inventory_snapshot_v8()','execute') then raise exception 'Anon puede consultar inventario';end if;
end $test$;
rollback;
select 'PASS: venta nueva, conteo, compra, costo, faltante, correcciones, permisos y ventas intactas' as resultado;
