-- Phase 52b (§5) — crew no longer write product stock directly.
--
-- The spray-log deduction now goes through adjust_product_stock() (SECURITY
-- DEFINER, added in phase52), and every other stock edit is manager-only
-- ("products writable by managers"). Operators' Inventory view is read-only.
-- So the broad field-crew update policy is removed: no login can rewrite a
-- product row directly any more.
drop policy if exists "product stock updatable by field crew" on public.products;
