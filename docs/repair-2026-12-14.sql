-- Applied 2026-12-14 (repair: login / inventory / checkout).
-- 1) Profile lookup must not depend on email case (mixed-case sign-ins
--    landed as customer with no profile).
-- 2) A signed-in user must not escalate their own role via profile update.
-- 3) Shopify-synced products are uncounted until staff count them:
--    track_stock=false so zero unknown stock does not block ordering;
--    submit-count sets track_stock=true per counted item.
alter policy fm_users_read on public.feedmanager_users
  using (feedmanager_is_staff() or lower(email)=lower(coalesce(auth.jwt()->>'email','')));
alter policy fm_users_insert on public.feedmanager_users
  with check ((lower(email)=lower(coalesce(auth.jwt()->>'email',''))
    and coalesce(role,'customer')='customer') or feedmanager_is_staff());
alter policy fm_users_update on public.feedmanager_users
  using (feedmanager_is_staff() or lower(email)=lower(coalesce(auth.jwt()->>'email','')))
  with check (feedmanager_is_staff() or
    (lower(email)=lower(coalesce(auth.jwt()->>'email',''))
     and coalesce(role,'customer')=feedmanager_role()));
update public.feedmanager_products
  set track_stock='false', updated_date=now()::text
  where shopify_variant_id is not null;
