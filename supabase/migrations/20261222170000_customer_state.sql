create table public.ll_customer_state (
 uid text primary key, profile jsonb not null check(jsonb_typeof(profile)='object' and profile->>'userId'=uid),
 cart jsonb not null check(jsonb_typeof(cart)='array' and jsonb_array_length(cart)<=500),
 revision integer not null default 1, updated_at timestamptz not null default now());
create table public.ll_storefront (
 id text primary key check(id='main'), config jsonb not null check(jsonb_typeof(config)='object'), updated_at timestamptz not null default now());
alter table public.ll_customer_state enable row level security;
alter table public.ll_storefront enable row level security;
revoke all on public.ll_customer_state,public.ll_storefront from public,anon,authenticated;
grant select,insert,update on public.ll_customer_state,public.ll_storefront to service_role;
