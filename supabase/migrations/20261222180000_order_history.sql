create table public.ll_order_history (
 id uuid primary key default gen_random_uuid(),
 owner_uid text not null,
 source_number text not null unique,
 snapshot jsonb not null check (jsonb_typeof(snapshot)='object' and snapshot ? 'userId' and snapshot->>'userId'=owner_uid and snapshot ? 'orderNumber' and snapshot->>'orderNumber'=source_number),
 revision integer not null default 1);
create index ll_order_history_owner on public.ll_order_history(owner_uid);
alter table public.ll_order_history enable row level security;
revoke all on public.ll_order_history from public,anon,authenticated;
grant select,update(snapshot,revision) on public.ll_order_history to service_role;
