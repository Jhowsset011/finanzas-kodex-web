-- Ejecutar primero en SQL Editor de Supabase, con respaldo previo.
-- No altera ventas, productos, publicidad ni pagos existentes.
begin;
create table if not exists public.finance_movements (
  id uuid primary key default gen_random_uuid(),
  movement_date date not null,
  kind text not null check (kind in ('expense','withdrawal','contribution','collection','inventory','seller_payment','ads_payment','debt_in','debt_out','other_in','other_out')),
  account text not null check (account in ('bank','cash')),
  amount_dop numeric(14,2) not null check (amount_dop > 0 and amount_dop < 1000000000000),
  description text not null check (char_length(description) between 1 and 300),
  created_at timestamptz not null default now()
);
create table if not exists public.finance_closings (
  closing_date date primary key,
  bank_dop numeric(14,2) not null check (bank_dop >= 0),
  cash_dop numeric(14,2) not null check (cash_dop >= 0),
  inventory_dop numeric(14,2) not null check (inventory_dop >= 0),
  receivable_dop numeric(14,2) not null check (receivable_dop >= 0),
  other_assets_dop numeric(14,2) not null check (other_assets_dop >= 0),
  liabilities_dop numeric(14,2) not null check (liabilities_dop >= 0),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create table if not exists public.finance_budgets (
  month date primary key check (extract(day from month)=1),
  personal_limit_dop numeric(14,2) not null check (personal_limit_dop >= 0)
);
-- Usa el vínculo de autenticación y rol ya utilizados por la aplicación.
create or replace function public.kodex_finance_is_owner()
returns boolean language sql stable security definer
set search_path = ''
as $$ select exists(select 1 from public.sellers s where s.auth_user_id = auth.uid() and s.role = 'owner') $$;
revoke all on function public.kodex_finance_is_owner() from public, anon;
grant execute on function public.kodex_finance_is_owner() to authenticated;
alter table public.finance_movements enable row level security;
alter table public.finance_closings enable row level security;
alter table public.finance_budgets enable row level security;
do $$
declare t text;
begin
  foreach t in array array['finance_movements','finance_closings','finance_budgets'] loop
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on public.%I to authenticated',t);
    execute format('drop policy if exists finance_owner_only on public.%I',t);
    execute format('create policy finance_owner_only on public.%I for all to authenticated using (public.kodex_finance_is_owner()) with check (public.kodex_finance_is_owner())',t);
  end loop;
end $$;
create index if not exists finance_movements_date_idx on public.finance_movements(movement_date,id);
commit;
