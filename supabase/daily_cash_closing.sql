-- V7: independent daily cash reconciliation. No changes to existing tables or sales.
begin;
create table if not exists public.admin_cash_closings (
 closing_date date primary key,
 bank_dop numeric(14,2) not null check(bank_dop>=0),
 cash_dop numeric(14,2) not null check(cash_dop>=0),
 snapshot jsonb not null,
 note text not null default '' check(length(note)<=300),
 updated_at timestamptz not null default now()
);
alter table public.admin_cash_closings enable row level security;
revoke all on public.admin_cash_closings from public,anon,authenticated;
grant select on public.admin_cash_closings to authenticated;
drop policy if exists cash_closings_owner_read on public.admin_cash_closings;
create policy cash_closings_owner_read on public.admin_cash_closings for select to authenticated using(public.kodex_finance_is_owner());

-- All expectations are based exclusively on real recorded money movements, never sales.
create or replace function public.kodex_cash_preview_v7(p_date date)
returns jsonb language plpgsql stable security definer set search_path='' as $preview$
declare
 base_date date; base_bank numeric; base_cash numeric; base_kind text;
 a jsonb; localday date:=timezone('America/Santo_Domingo',now())::date;
begin
 if not public.kodex_finance_is_owner() then raise exception 'Acceso exclusivo del propietario' using errcode='42501'; end if;
 if p_date is null or p_date>localday then raise exception 'Fecha inválida'; end if;
 select d,b,c,k into base_date,base_bank,base_cash,base_kind from (
   select closing_date d,bank_dop b,cash_dop c,'daily'::text k,1 priority from public.admin_cash_closings where closing_date<p_date
   union all select closing_date,bank_dop,cash_dop,'capital'::text,0 from public.finance_closings where closing_date<p_date
 ) x order by d desc,priority desc limit 1;
 with accounts as (select 'bank'::text account,base_bank amount union all select 'cash'::text,base_cash),
 movement as (
   select account,movement_date,amount_dop,
   case when kind in ('contribution','collection','debt_in','other_in') then 1
        when kind in ('expense','withdrawal','inventory','seller_payment','ads_payment','debt_out','other_out') then -1
        else 0 end as direction
   from public.finance_movements
   where movement_date>=coalesce(base_date+1,p_date) and movement_date<=p_date
 ), summary as (
   select ac.account,ac.amount,
   coalesce(sum(m.amount_dop*m.direction) filter(where m.movement_date<p_date),0) carry,
   coalesce(sum(m.amount_dop) filter(where m.movement_date=p_date and m.direction=1),0) inflow,
   coalesce(sum(m.amount_dop) filter(where m.movement_date=p_date and m.direction=-1),0) outflow,
   count(*) filter(where m.direction=0) unknown,
   count(*) filter(where m.movement_date=p_date) day_count
   from accounts ac left join movement m on m.account=ac.account group by ac.account,ac.amount
 )
 select jsonb_object_agg(account,jsonb_build_object('opening',case when base_date is not null and unknown=0 then amount+carry end,
 'inflow',inflow,'outflow',outflow,'expected',case when base_date is not null and unknown=0 then amount+carry+inflow-outflow end,
 'unknown',unknown,'movement_count',day_count)) into a from summary;
 return jsonb_build_object('date',p_date,'base_date',base_date,'base_kind',base_kind,'accounts',a);
end $preview$;
revoke all on function public.kodex_cash_preview_v7(date) from public,anon,authenticated;
grant execute on function public.kodex_cash_preview_v7(date) to authenticated;

-- Snapshot computed on the server. No guessed opening balance, no financial movement created.
create or replace function public.kodex_cash_close_v7(p_date date,p_bank numeric,p_cash numeric,p_note text,p_preview jsonb,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $close$
declare
 current_snapshot jsonb; existing public.admin_cash_closings%rowtype; saved public.admin_cash_closings%rowtype;
begin
 if not public.kodex_finance_is_owner() then raise exception 'Acceso exclusivo del propietario' using errcode='42501'; end if;
 if p_bank is null or p_cash is null or p_bank<0 or p_cash<0 or p_bank>=1e12 or p_cash>=1e12 or p_bank<>round(p_bank,2) or p_cash<>round(p_cash,2) or length(coalesce(p_note,''))>300 then raise exception 'Revisa los importes y la nota'; end if;
 perform pg_advisory_xact_lock(592344,7);
 -- A short shared lock ensures no other transaction changes the cash inputs during the save.
 lock table public.finance_movements,public.finance_closings in share mode;
 current_snapshot:=public.kodex_cash_preview_v7(p_date);
 if current_snapshot is distinct from p_preview then raise exception 'Los movimientos o el saldo inicial cambiaron. Actualiza antes de guardar.'; end if;
 select * into existing from public.admin_cash_closings where closing_date=p_date;
 if existing.updated_at is distinct from p_expected_updated_at then raise exception 'Este cierre cambió. Actualiza antes de guardar.'; end if;
 insert into public.admin_cash_closings(closing_date,bank_dop,cash_dop,snapshot,note,updated_at)
 values(p_date,p_bank,p_cash,current_snapshot,coalesce(trim(p_note),''),clock_timestamp())
 on conflict(closing_date) do update set bank_dop=excluded.bank_dop,cash_dop=excluded.cash_dop,snapshot=excluded.snapshot,note=excluded.note,updated_at=excluded.updated_at
 returning * into saved;
 return to_jsonb(saved);
end $close$;
revoke all on function public.kodex_cash_close_v7(date,numeric,numeric,text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.kodex_cash_close_v7(date,numeric,numeric,text,jsonb,timestamptz) to authenticated;
commit;
