-- Staging only; all fixture data rolls back.
begin;
do $test$
declare
 oid uuid; sid uuid; d date:=timezone('America/Santo_Domingo',now())::date; s jsonb; saved jsonb; denied boolean;
begin
 select auth_user_id into oid from public.sellers where role='owner' and auth_user_id is not null limit 1;
 select auth_user_id into sid from public.sellers where role='seller' and auth_user_id is not null limit 1;
 if oid is null or sid is null then raise exception 'Faltan perfiles ficticios'; end if;
 -- Isolate fixture dates in staging; never run against production.
 d:=d-3650;
 delete from public.admin_cash_closings where closing_date in(d-1,d,d+1,d+2);
 if exists(select 1 from public.finance_movements where movement_date between d and d+2) or exists(select 1 from public.finance_closings where closing_date between d-1 and d+2) then raise exception 'Fechas de prueba ocupadas';end if;
 perform set_config('request.jwt.claim.sub',oid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',oid,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 s:=public.kodex_cash_preview_v7(d-1);
 saved:=public.kodex_cash_close_v7(d-1,1000,500,'fixture',s,null);
 if (saved->>'bank_dop')::numeric<>1000 then raise exception 'Saldo inicial incorrecto';end if;
 insert into public.finance_movements(movement_date,kind,account,amount_dop,description) values
 (d,'collection','bank',500,'fixture'),(d,'inventory','bank',250,'fixture'),(d,'withdrawal','cash',50,'fixture'),(d+1,'other_in','cash',10,'fixture'),(d+2,'expense','bank',100,'fixture');
 s:=public.kodex_cash_preview_v7(d);
 if (s#>>'{accounts,bank,opening}')::numeric<>1000 or (s#>>'{accounts,bank,expected}')::numeric<>1250 or (s#>>'{accounts,cash,expected}')::numeric<>450 then raise exception 'Cálculo diario incorrecto %',s;end if;
 saved:=public.kodex_cash_close_v7(d,1240,450,'fixture',s,null);
 if (saved->>'cash_dop')::numeric<>450 or (saved->>'bank_dop')::numeric<>1240 then raise exception 'Cierre no guardado';end if;
 if (select count(*) from public.finance_movements where movement_date between d and d+2)<>5 then raise exception 'Cierre agregó movimientos';end if;
 s:=public.kodex_cash_preview_v7(d+2);
 if (s#>>'{accounts,bank,opening}')::numeric<>1240 or (s#>>'{accounts,bank,expected}')::numeric<>1140 or (s#>>'{accounts,cash,opening}')::numeric<>460 then raise exception 'Saldo intermedio incorrecto %',s;end if;
 denied:=false;begin perform public.kodex_cash_close_v7(d+2,1140,460,'',s||'{"test":true}'::jsonb,null);exception when others then denied:=true;end;if not denied then raise exception 'Aceptó vista desactualizada';end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',sid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sid,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.admin_cash_closings) then raise exception 'Vendedor puede leer cierres';end if;
 denied:=false;begin perform public.kodex_cash_preview_v7(d);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'Vendedor puede calcular cierres';end if;
 denied:=false;begin perform public.kodex_cash_close_v7(d,100,100,'',null,null);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'Vendedor puede guardar cierres';end if;
 execute 'reset role';
 execute 'set local role anon';
 if has_table_privilege('anon','public.admin_cash_closings','select') or has_function_privilege('anon','public.kodex_cash_preview_v7(date)','execute') then raise exception 'Anon tiene acceso';end if;
 execute 'reset role';
end $test$;
rollback;
select 'PASS: saldos, pagos, brechas de fechas, instantánea y permisos' as resultado;
