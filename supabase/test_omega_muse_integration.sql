-- Execute ONLY on a separate staging database, after V6. All fixture changes roll back.
begin;
do $test$
declare
 owner_id uuid; seller_id uuid; token text; config jsonb; response jsonb; f jsonb; p1 jsonb; p2 jsonb;
 localday date:=timezone('America/Santo_Domingo',now())::date;
 nonce text:='TEST-OMEGA-'||gen_random_uuid()::text; sku1 text; sku2 text; imported uuid; before_sales text; before_products text; before_sellers text; before_ads text; denied boolean;
begin
 sku1:=nonce||'-A'; sku2:=nonce||'-B';
 select auth_user_id into owner_id from public.sellers where role='owner' and auth_user_id is not null limit 1;
 select auth_user_id into seller_id from public.sellers where role='seller' and auth_user_id is not null limit 1;
 if owner_id is null or seller_id is null then raise exception 'Se necesitan perfiles ficticios de propietario y vendedor'; end if;
 select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) into before_sales from public.sales s;
 select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) into before_products from public.products s;
 select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) into before_sellers from public.sellers s;
 select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) into before_ads from public.ad_spend s;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 config:=public.kodex_omega_configure_v6('rotate',localday,'verified');
 token:=config->>'api_key'; if length(token)<>75 then raise exception 'Token inválido'; end if;
 if public.kodex_omega_status_v6() ? 'api_key' then raise exception 'Se expone la clave de conexión'; end if;
 insert into public.admin_inventory(product_ref,name,quantity,min_quantity,unit_cost,oldest_date,counted_date,note) values(sku1,'Test A',5,0,1000,localday-1,localday-1,'fixture');
 execute 'reset role';
 f:=jsonb_build_object('invoice_id',nonce,'invoice_number',nonce,'purchase_date',localday,'currency','DOP','total_dop',4500,
 'items',jsonb_build_array(jsonb_build_object('product_ref',sku1,'product_name','Test A','quantity',2,'line_total_dop',3000),
 jsonb_build_object('product_ref',sku2,'product_name','Test B','quantity',1,'line_total_dop',1500)));
 p1:=jsonb_build_object('payment_id',nonce||'-P1','confirmed',true,'payment_date',localday,'account','bank','amount_dop',1234.56);
 p2:=jsonb_build_object('payment_id',nonce||'-P2','confirmed',true,'payment_date',localday,'account','cash','amount_dop',3265.44);
 execute 'set local role anon';
 denied:=false;begin perform public.kodex_omega_sync_v6('invalid',f);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Acceso sin clave permitido'; end if;
 response:=public.kodex_omega_sync_v6(token,f||jsonb_build_object('payments',jsonb_build_array(p1)));
 if response->>'status'<>'pending' or (response->>'payment_added_dop')::numeric<>1234.56 or (response->>'inventory_units_added')::numeric<>0 then raise exception 'Primer pago o recepción no confirmada incorrectos: %',response;end if;
 execute 'reset role';
 select id into imported from public.admin_omega_invoices where source_id=nonce;
 if imported is null or (select count(*) from public.admin_purchases where omega_invoice_id=imported)<>2 or (select quantity from public.admin_inventory where product_ref=sku1)<>5 then raise exception 'Factura multilínea incorrecta';end if;
 execute 'set local role anon';
 response:=public.kodex_omega_sync_v6(token,f||jsonb_build_object('payments',jsonb_build_array(p1,p2),'receipt',jsonb_build_object('confirmed',true,'date',localday,'already_counted',false)));
 if response->>'status'<>'synced' or (response->>'payment_added_dop')::numeric<>3265.44 or (response->>'inventory_units_added')::numeric<>3 then raise exception 'Abono o recepción incorrectos: %',response;end if;
 response:=public.kodex_omega_sync_v6(token,f||jsonb_build_object('payments',jsonb_build_array(p1,p2),'receipt',jsonb_build_object('confirmed',true,'date',localday,'already_counted',false)));
 if (response->>'payment_added_dop')::numeric<>0 or (response->>'inventory_units_added')::numeric<>0 then raise exception 'Reintento duplicado';end if;
 response:=public.kodex_omega_sync_v6(token,f||jsonb_build_object('invoice_id',nonce||'-DUP'));
 if response->>'status'<>'review' then raise exception 'Número de factura duplicado';end if;
 response:=public.kodex_omega_sync_v6(token,f||jsonb_build_object('purchase_date',localday-1));
 if response->>'status'<>'ignored' then raise exception 'Fecha anterior al inicio no bloqueada';end if;
 execute 'reset role';
 if (select count(*) from public.finance_movements where omega_invoice_id=imported)<>2 or (select sum(amount_dop) from public.finance_movements where omega_invoice_id=imported)<>4500 or
 not exists(select 1 from public.admin_inventory where product_ref=sku1 and quantity=7 and unit_cost=1142.86) or not exists(select 1 from public.admin_inventory where product_ref=sku2 and quantity=1 and unit_cost=1500) or
 (select sum(paid) from public.admin_purchases where omega_invoice_id=imported)<>4500 then raise exception 'Importe o inventario incorrecto';end if;
 execute 'set local role authenticated';
 denied:=false;begin update public.admin_purchases set note='Modificado' where omega_invoice_id=imported;exception when others then denied:=true;end;if not denied then raise exception 'Compra automatizada editable';end if;
 denied:=false;begin delete from public.finance_movements where omega_invoice_id=imported;exception when others then denied:=true;end;if not denied then raise exception 'Pago automatizado eliminable';end if;
 insert into public.admin_purchases(purchase_date,reference,product_ref,quantity,unit_cost,extras,paid,status) values(localday,nonce||'-manual',sku1,1,100,0,0,'ordered');
 execute 'reset role';
 execute 'set local role anon';
 response:=public.kodex_omega_sync_v6(token,f||jsonb_build_object('invoice_id',nonce||'-m','invoice_number',nonce||'-manual'));
 if response->>'status'<>'review' then raise exception 'Compra manual duplicada';end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',seller_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller_id,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 denied:=false;begin perform public.kodex_omega_configure_v6('rotate',localday,'bank');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Vendedor puede crear clave';end if;
 execute 'reset role';
 if has_table_privilege('anon','public.admin_omega_config','select') or has_table_privilege('authenticated','public.admin_omega_config','select') then raise exception 'Config accesible directamente';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 perform public.kodex_omega_configure_v6('disable',null,null);
 execute 'reset role';execute 'set local role anon';
 denied:=false;begin perform public.kodex_omega_sync_v6(token,f);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'Clave revocada sigue funcionando';end if;
 execute 'reset role';
 if (select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) from public.sales s)<>before_sales or
 (select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) from public.products s)<>before_products or
 (select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) from public.sellers s)<>before_sellers or
 (select md5(coalesce(string_agg(to_jsonb(s)::text,',' order by to_jsonb(s)::text),'')) from public.ad_spend s)<>before_ads then raise exception 'Datos originales cambiaron';end if;
end $test$;
rollback;
select 'PASS: token exclusivo, abonos, factura multirenglón, inventario, deduplicación, seguridad y tablas originales intactas' as result;
