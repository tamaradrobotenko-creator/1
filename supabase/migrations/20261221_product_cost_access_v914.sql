-- V9.1.4. Run after the V9 migration and deploy the staff API first.
-- No changes to products, stock, AR or the public catalog view.
begin;
set local lock_timeout = '2s';
-- Both tables may contain nested cost fields. Staff use the verified server API.
revoke all privileges on table public.product_studio_private,
  public.product_draft_revisions from public, anon, authenticated;
grant select, insert, update, delete on public.product_studio_private,
  public.product_draft_revisions to service_role;
-- Fail closed even if a later script restores direct table grants.
do $$
declare t text;
begin
  foreach t in array array['product_studio_private','product_draft_revisions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists cost_admin_guard on public.%I', t);
    execute format('create policy cost_admin_guard on public.%I as restrictive for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
