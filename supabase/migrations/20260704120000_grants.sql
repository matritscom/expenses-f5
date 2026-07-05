-- Permisos base para el rol authenticated (RLS sigue aplicando por encima).
-- El CLI moderno ya no expone automáticamente las tablas nuevas del schema public.

grant usage on schema public to anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.expense_batches to authenticated;
grant select, insert, update, delete on public.expense_items to authenticated;
grant select on public.batch_events to authenticated;
