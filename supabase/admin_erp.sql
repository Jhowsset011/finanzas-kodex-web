-- ERP administrativo independiente. Ejecutar DESPUÉS de finance_control.sql.
-- No modifica tablas, políticas ni triggers de ventas, productos o vendedores.
begin;
create table if not exists public.admin_suppliers (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 160),
 contact text not null default '', phone text not null default '', terms text not null default '', note text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.admin_inventory (
 id uuid primary key default gen_random_uuid(), product_ref text not null unique check(length(trim(product_ref)) between 1 and 160),
 name text not null check(length(trim(name)) between 1 and 160),
 quantity integer not null check(quantity>=0), min_quantity integer not null default 0 check(min_quantity>=0),
 unit_cost numeric(14,2) not null check(unit_cost>=0), oldest_date date not null, counted_date date not null,
 note text not null default '', created_at timestamptz not null default now(),
 check(oldest_date<=counted_date)
);
create table if not exists public.admin_purchases (
 id uuid primary key default gen_random_uuid(), supplier_id uuid references public.admin_suppliers(id) on delete restrict,
 purchase_date date not null, reference text not null, product_ref text not null, quantity integer not null check(quantity>0),
 unit_cost numeric(14,2) not null check(unit_cost>=0), extras numeric(14,2) not null default 0 check(extras>=0),
 paid numeric(14,2) not null default 0 check(paid>=0), due_date date,
 status text not null check(status in ('planned','ordered','received','cancelled')), note text not null default '',
 created_at timestamptz not null default now(), check(paid<=quantity*unit_cost+extras)
);
create table if not exists public.admin_customers (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 160),
 phone text not null default '', email text not null default '', stage text not null check(stage in ('lead','contacted','quoted','customer','lost')),
 next_contact date, note text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.admin_warranties (
 id uuid primary key default gen_random_uuid(), customer_id uuid references public.admin_customers(id) on delete restrict,
 reference text not null, product_ref text not null, opened_date date not null, expiration_date date,
 status text not null check(status in ('open','diagnosis','supplier','resolved','rejected')), note text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.admin_campaigns (
 id uuid primary key default gen_random_uuid(), campaign_date date not null, name text not null, spend numeric(14,2) not null check(spend>=0),
 messages integer not null default 0 check(messages>=0), attributed_sales integer not null default 0 check(attributed_sales>=0),
 revenue numeric(14,2) not null default 0 check(revenue>=0), commercial_margin numeric(14,2) not null default 0,
 note text not null default '', created_at timestamptz not null default now(),
 unique(campaign_date,name)
);
create table if not exists public.admin_competition (
 id uuid primary key default gen_random_uuid(), observed_date date not null, product_ref text not null, competitor text not null,
 channel text not null, price numeric(14,2) not null check(price>0), source_url text not null default '', note text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.admin_goals (
 id uuid primary key default gen_random_uuid(), month date not null check(extract(day from month)=1),
 metric text not null check(metric in ('sales','net','capital_growth','withdrawals_max')), target numeric(14,2) not null check(target>=0),
 created_at timestamptz not null default now(), unique(month,metric)
);
create table if not exists public.admin_documents (
 id uuid primary key default gen_random_uuid(), document_date date not null, kind text not null check(kind in ('quote','internal_invoice','return','internal_credit')),
 reference text not null unique, customer_id uuid references public.admin_customers(id) on delete restrict,
 product_ref text not null, quantity integer not null check(quantity>0), unit_price numeric(14,2) not null check(unit_price>=0),
 status text not null check(status in ('draft','issued','cancelled')), note text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.admin_audit (
 id bigint generated always as identity primary key, happened_at timestamptz not null default now(),
 actor uuid, table_name text not null, operation text not null, record_key text,
 before_data jsonb, after_data jsonb
);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from public,anon,authenticated;
grant select on public.admin_audit to authenticated;
drop policy if exists admin_audit_read on public.admin_audit;
create policy admin_audit_read on public.admin_audit for select to authenticated using (public.kodex_finance_is_owner());
create or replace function public.kodex_admin_audit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare b jsonb; a jsonb;
begin
 if TG_OP <> 'INSERT' then b := to_jsonb(OLD); end if;
 if TG_OP <> 'DELETE' then a := to_jsonb(NEW); end if;
 insert into public.admin_audit(actor,table_name,operation,record_key,before_data,after_data)
 values(auth.uid(),TG_TABLE_NAME,TG_OP,coalesce(a->>'id',b->>'id',a->>'closing_date',b->>'closing_date',a->>'month',b->>'month'),b,a);
 if TG_OP='DELETE' then return OLD; end if; return NEW;
end $$;
revoke all on function public.kodex_admin_audit() from public,anon,authenticated;
do $$
declare t text;
begin
 foreach t in array array['admin_suppliers','admin_inventory','admin_purchases','admin_customers','admin_warranties','admin_campaigns','admin_competition','admin_goals','admin_documents'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('drop policy if exists admin_owner_only on public.%I',t);
  execute format('create policy admin_owner_only on public.%I for all to authenticated using (public.kodex_finance_is_owner()) with check (public.kodex_finance_is_owner())',t);
 end loop;
 foreach t in array array['admin_suppliers','admin_inventory','admin_purchases','admin_customers','admin_warranties','admin_campaigns','admin_competition','admin_goals','admin_documents','finance_movements','finance_closings','finance_budgets'] loop
  execute format('drop trigger if exists kodex_admin_audit_trigger on public.%I',t);
  execute format('create trigger kodex_admin_audit_trigger after insert or update or delete on public.%I for each row execute function public.kodex_admin_audit()',t);
 end loop;
end $$;
create index if not exists admin_audit_time_idx on public.admin_audit(happened_at desc);
commit;
