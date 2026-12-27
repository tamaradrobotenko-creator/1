create table public.ll_store_contacts(
 id text primary key check(id='main'),
 settings jsonb not null,
 revision integer not null default 1
);
alter table public.ll_store_contacts enable row level security;
revoke all on public.ll_store_contacts from public,anon,authenticated;
grant select,update on public.ll_store_contacts to service_role;
insert into public.ll_store_contacts(id,settings) values ('main',
'{"telegram":{"enabled":false,"value":""},"instagram":{"enabled":false,"value":""},"phone":{"enabled":false,"value":""},"viber":{"enabled":true,"value":"+380955021170"}}');
