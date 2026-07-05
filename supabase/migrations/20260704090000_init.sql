-- ============================================================================
-- Migración inicial — App de gestión de gastos
-- Contrato de datos: src/types.ts (debe mantenerse sincronizado)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ENUMS
-- ----------------------------------------------------------------------------

create type public.user_role as enum ('empleado', 'manager', 'finanzas', 'admin');

create type public.batch_status as enum (
  'borrador',          -- el empleado está editando
  'pendiente',         -- enviado al manager
  'rechazado',         -- rechazado por manager, vuelve al empleado
  'aprobado_manager',  -- aprobado, pendiente de finanzas
  'pagado'             -- procesado por finanzas
);

create type public.expense_category as enum (
  'alojamiento', 'viaje', 'gasolina', 'desayuno',
  'almuerzo', 'cena', 'taxis', 'varios'
);

-- ----------------------------------------------------------------------------
-- 2. TABLA profiles (1:1 con auth.users, creada por trigger al registrarse)
-- ----------------------------------------------------------------------------

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text unique not null,
  full_name  text not null default '',
  avatar_url text,
  role       public.user_role not null default 'empleado',
  manager_id uuid references public.profiles(id),
  department text,
  created_at timestamptz default now()
);

comment on table public.profiles is 'Perfil de usuario, 1:1 con auth.users. Se crea automáticamente al registrarse.';

-- Trigger: crea el perfil al registrarse un usuario.
-- Regla de negocio: matritscom@gmail.com o el PRIMER usuario del sistema es admin.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.user_role := 'empleado';
begin
  -- Admin si es el correo del propietario o si aún no existe ningún perfil
  if new.email = 'matritscom@gmail.com'
     or not exists (select 1 from public.profiles) then
    v_role := 'admin';
  end if;

  insert into public.profiles (id, email, full_name, avatar_url, role)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      new.email
    ),
    coalesce(
      new.raw_user_meta_data ->> 'avatar_url',
      new.raw_user_meta_data ->> 'picture'
    ),
    v_role
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. TABLA expense_batches (lote/hoja de gastos por periodo)
-- ----------------------------------------------------------------------------

create table public.expense_batches (
  id               uuid primary key default gen_random_uuid(),
  employee_id      uuid not null references public.profiles(id),
  manager_id       uuid references public.profiles(id),
  department       text,
  period           text not null,  -- p.ej. "Julio 2026"
  status           public.batch_status not null default 'borrador',
  rejection_reason text,
  submitted_at     timestamptz,
  approved_at      timestamptz,
  paid_at          timestamptz,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

-- Mantener updated_at al día en cada modificación
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_batches_updated_at
  before update on public.expense_batches
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. TABLA expense_items (una línea = un gasto/ticket)
-- ----------------------------------------------------------------------------

create table public.expense_items (
  id           uuid primary key default gen_random_uuid(),
  batch_id     uuid not null references public.expense_batches(id) on delete cascade,
  expense_date date not null,
  merchant     text not null,
  category     public.expense_category not null,
  -- Regla de negocio: importe entre 0 y 10.000 EUR por línea
  amount       numeric(10,2) not null check (amount >= 0 and amount <= 10000),
  receipt_path text,  -- ruta en el bucket 'receipts' de Storage
  ocr_source   boolean not null default false,  -- true si lo extrajo el OCR
  created_at   timestamptz default now()
);

create index idx_expense_items_batch on public.expense_items (batch_id);

-- ----------------------------------------------------------------------------
-- 5. TABLA batch_events (auditoría del workflow)
-- ----------------------------------------------------------------------------

create table public.batch_events (
  id         uuid primary key default gen_random_uuid(),
  batch_id   uuid not null references public.expense_batches(id) on delete cascade,
  actor_id   uuid references public.profiles(id),
  action     text not null check (action in ('created','submitted','approved','rejected','paid','reopened')),
  detail     text,
  created_at timestamptz default now()
);

create index idx_batch_events_batch on public.batch_events (batch_id);

-- ----------------------------------------------------------------------------
-- 6. HELPER get_my_role() — evita recursión RLS al consultar profiles
-- ----------------------------------------------------------------------------

create or replace function public.get_my_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

grant execute on function public.get_my_role() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. RLS — profiles
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;

-- Organización pequeña: todos los usuarios autenticados ven todos los perfiles
-- (necesario para selector de manager y panel de admin)
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (true);

-- Cada usuario puede actualizar su propia fila; admin puede actualizar cualquiera.
-- Los campos protegidos (role, manager_id) se vigilan con un trigger BEFORE UPDATE.
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.get_my_role() = 'admin')
  with check (id = auth.uid() or public.get_my_role() = 'admin');

-- Sin INSERT/DELETE desde cliente: los perfiles solo los crea el trigger de auth.

-- Regla de negocio: solo un admin puede cambiar role o manager_id de un perfil
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.role is distinct from old.role
      or new.manager_id is distinct from old.manager_id)
     and public.get_my_role() is distinct from 'admin' then
    raise exception 'Solo un administrador puede cambiar el rol o el manager de un perfil.';
  end if;
  -- id y email tampoco se tocan desde cliente
  new.id := old.id;
  new.email := old.email;
  return new;
end;
$$;

create trigger trg_protect_profile_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ----------------------------------------------------------------------------
-- 8. RLS — expense_batches
-- ----------------------------------------------------------------------------

alter table public.expense_batches enable row level security;

-- Visibilidad según el flujo de aprobación:
--   * el empleado ve sus propios lotes
--   * el manager ve los lotes que le asignaron (excepto borradores)
--   * finanzas ve solo lo aprobado o pagado
--   * admin ve todo
create policy "batches_select"
  on public.expense_batches for select
  to authenticated
  using (
    employee_id = auth.uid()
    or (manager_id = auth.uid() and status <> 'borrador')
    or (public.get_my_role() = 'finanzas' and status in ('aprobado_manager', 'pagado'))
    or public.get_my_role() = 'admin'
  );

-- Solo el propio empleado crea sus lotes, y siempre como borrador
create policy "batches_insert_own_draft"
  on public.expense_batches for insert
  to authenticated
  with check (
    employee_id = auth.uid()
    and status = 'borrador'
  );

-- El empleado edita sus lotes solo en borrador o rechazado.
-- Los cambios de estado y timestamps pasan por los RPCs (security definer).
create policy "batches_update_own_editable"
  on public.expense_batches for update
  to authenticated
  using (
    employee_id = auth.uid()
    and status in ('borrador', 'rechazado')
  )
  with check (
    employee_id = auth.uid()
    and status in ('borrador', 'rechazado')
  );

-- Trigger: desde cliente solo se pueden editar period, department y manager_id.
-- (Los RPCs son SECURITY DEFINER y saltan RLS, no este trigger; por eso se
--  comprueba el rol del flujo: si no hay cambio de campos protegidos, pasa.)
create or replace function public.protect_batch_fields()
returns trigger
language plpgsql
as $$
begin
  -- Los RPCs actualizan como definer pero cambian status/timestamps a propósito;
  -- se identifican mediante una variable de sesión local.
  if current_setting('app.workflow_rpc', true) = 'on' then
    return new;
  end if;
  if new.status is distinct from old.status
     or new.employee_id is distinct from old.employee_id
     or new.rejection_reason is distinct from old.rejection_reason
     or new.submitted_at is distinct from old.submitted_at
     or new.approved_at is distinct from old.approved_at
     or new.paid_at is distinct from old.paid_at then
    raise exception 'Este campo solo puede cambiar mediante el flujo de aprobación (RPC).';
  end if;
  return new;
end;
$$;

create trigger trg_protect_batch_fields
  before update on public.expense_batches
  for each row execute function public.protect_batch_fields();

-- El empleado puede borrar sus lotes solo en borrador
create policy "batches_delete_own_draft"
  on public.expense_batches for delete
  to authenticated
  using (
    employee_id = auth.uid()
    and status = 'borrador'
  );

-- ----------------------------------------------------------------------------
-- 9. RLS — expense_items
-- ----------------------------------------------------------------------------

alter table public.expense_items enable row level security;

-- Se ven las líneas si el lote padre es visible (RLS del padre aplica en el EXISTS)
create policy "items_select_via_batch"
  on public.expense_items for select
  to authenticated
  using (
    exists (
      select 1 from public.expense_batches b
      where b.id = expense_items.batch_id
    )
  );

-- Solo el dueño del lote edita líneas, y solo mientras el lote sea editable
create policy "items_insert_own_editable"
  on public.expense_items for insert
  to authenticated
  with check (
    exists (
      select 1 from public.expense_batches b
      where b.id = expense_items.batch_id
        and b.employee_id = auth.uid()
        and b.status in ('borrador', 'rechazado')
    )
  );

create policy "items_update_own_editable"
  on public.expense_items for update
  to authenticated
  using (
    exists (
      select 1 from public.expense_batches b
      where b.id = expense_items.batch_id
        and b.employee_id = auth.uid()
        and b.status in ('borrador', 'rechazado')
    )
  )
  with check (
    exists (
      select 1 from public.expense_batches b
      where b.id = expense_items.batch_id
        and b.employee_id = auth.uid()
        and b.status in ('borrador', 'rechazado')
    )
  );

create policy "items_delete_own_editable"
  on public.expense_items for delete
  to authenticated
  using (
    exists (
      select 1 from public.expense_batches b
      where b.id = expense_items.batch_id
        and b.employee_id = auth.uid()
        and b.status in ('borrador', 'rechazado')
    )
  );

-- ----------------------------------------------------------------------------
-- 10. RLS — batch_events
-- ----------------------------------------------------------------------------

alter table public.batch_events enable row level security;

-- Auditoría visible si el lote padre es visible. Sin INSERT desde cliente:
-- los eventos se insertan dentro de los RPCs (security definer).
create policy "events_select_via_batch"
  on public.batch_events for select
  to authenticated
  using (
    exists (
      select 1 from public.expense_batches b
      where b.id = batch_events.batch_id
    )
  );

-- ----------------------------------------------------------------------------
-- 11. RPCs del workflow (SECURITY DEFINER)
--     Validan reglas de negocio, actualizan el lote y registran el evento.
-- ----------------------------------------------------------------------------

-- submit_batch: el empleado envía el lote a su manager
create or replace function public.submit_batch(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.expense_batches%rowtype;
begin
  select * into v_batch from public.expense_batches where id = p_batch_id for update;

  if not found then
    raise exception 'Lote de gastos no encontrado.';
  end if;
  if v_batch.employee_id <> auth.uid() then
    raise exception 'Solo el propietario del lote puede enviarlo.';
  end if;
  if v_batch.status not in ('borrador', 'rechazado') then
    raise exception 'Solo se pueden enviar lotes en estado borrador o rechazado.';
  end if;
  if v_batch.manager_id is null then
    raise exception 'El lote debe tener un manager asignado antes de enviarse.';
  end if;
  if not exists (select 1 from public.expense_items where batch_id = p_batch_id) then
    raise exception 'El lote debe contener al menos un gasto antes de enviarse.';
  end if;

  perform set_config('app.workflow_rpc', 'on', true);
  update public.expense_batches
     set status = 'pendiente',
         submitted_at = now(),
         rejection_reason = null
   where id = p_batch_id;

  insert into public.batch_events (batch_id, actor_id, action)
  values (p_batch_id, auth.uid(), 'submitted');
end;
$$;

-- approve_batch: el manager asignado aprueba
create or replace function public.approve_batch(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.expense_batches%rowtype;
  v_role  public.user_role := public.get_my_role();
begin
  select * into v_batch from public.expense_batches where id = p_batch_id for update;

  if not found then
    raise exception 'Lote de gastos no encontrado.';
  end if;
  if v_batch.manager_id is distinct from auth.uid() or v_role not in ('manager', 'admin') then
    raise exception 'Solo el manager asignado puede aprobar este lote.';
  end if;
  if v_batch.status <> 'pendiente' then
    raise exception 'Solo se pueden aprobar lotes pendientes.';
  end if;

  perform set_config('app.workflow_rpc', 'on', true);
  update public.expense_batches
     set status = 'aprobado_manager',
         approved_at = now()
   where id = p_batch_id;

  insert into public.batch_events (batch_id, actor_id, action)
  values (p_batch_id, auth.uid(), 'approved');
end;
$$;

-- reject_batch: el manager asignado rechaza con motivo obligatorio
create or replace function public.reject_batch(p_batch_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.expense_batches%rowtype;
  v_role  public.user_role := public.get_my_role();
begin
  select * into v_batch from public.expense_batches where id = p_batch_id for update;

  if not found then
    raise exception 'Lote de gastos no encontrado.';
  end if;
  if v_batch.manager_id is distinct from auth.uid() or v_role not in ('manager', 'admin') then
    raise exception 'Solo el manager asignado puede rechazar este lote.';
  end if;
  if v_batch.status <> 'pendiente' then
    raise exception 'Solo se pueden rechazar lotes pendientes.';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Debe indicar un motivo de rechazo.';
  end if;

  perform set_config('app.workflow_rpc', 'on', true);
  update public.expense_batches
     set status = 'rechazado',
         rejection_reason = p_reason
   where id = p_batch_id;

  insert into public.batch_events (batch_id, actor_id, action, detail)
  values (p_batch_id, auth.uid(), 'rejected', p_reason);
end;
$$;

-- pay_batch: finanzas (o admin) marca como pagado
create or replace function public.pay_batch(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.expense_batches%rowtype;
  v_role  public.user_role := public.get_my_role();
begin
  select * into v_batch from public.expense_batches where id = p_batch_id for update;

  if not found then
    raise exception 'Lote de gastos no encontrado.';
  end if;
  if v_role not in ('finanzas', 'admin') then
    raise exception 'Solo finanzas o un administrador pueden marcar un lote como pagado.';
  end if;
  if v_batch.status <> 'aprobado_manager' then
    raise exception 'Solo se pueden pagar lotes aprobados por el manager.';
  end if;

  perform set_config('app.workflow_rpc', 'on', true);
  update public.expense_batches
     set status = 'pagado',
         paid_at = now()
   where id = p_batch_id;

  insert into public.batch_events (batch_id, actor_id, action)
  values (p_batch_id, auth.uid(), 'paid');
end;
$$;

-- reopen_batch: el empleado reabre un lote rechazado para editarlo
create or replace function public.reopen_batch(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.expense_batches%rowtype;
begin
  select * into v_batch from public.expense_batches where id = p_batch_id for update;

  if not found then
    raise exception 'Lote de gastos no encontrado.';
  end if;
  if v_batch.employee_id <> auth.uid() then
    raise exception 'Solo el propietario del lote puede reabrirlo.';
  end if;
  if v_batch.status <> 'rechazado' then
    raise exception 'Solo se pueden reabrir lotes rechazados.';
  end if;

  perform set_config('app.workflow_rpc', 'on', true);
  update public.expense_batches
     set status = 'borrador'
   where id = p_batch_id;

  insert into public.batch_events (batch_id, actor_id, action)
  values (p_batch_id, auth.uid(), 'reopened');
end;
$$;

-- admin_set_role: solo admin cambia roles
create or replace function public.admin_set_role(p_user_id uuid, p_role public.user_role)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'Solo un administrador puede cambiar roles.';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
  if not found then
    raise exception 'Usuario no encontrado.';
  end if;
end;
$$;

-- admin_set_manager: solo admin asigna managers
create or replace function public.admin_set_manager(p_user_id uuid, p_manager_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'Solo un administrador puede asignar managers.';
  end if;
  if p_manager_id is not null and p_manager_id = p_user_id then
    raise exception 'Un usuario no puede ser su propio manager.';
  end if;
  update public.profiles set manager_id = p_manager_id where id = p_user_id;
  if not found then
    raise exception 'Usuario no encontrado.';
  end if;
end;
$$;

grant execute on function public.submit_batch(uuid) to authenticated;
grant execute on function public.approve_batch(uuid) to authenticated;
grant execute on function public.reject_batch(uuid, text) to authenticated;
grant execute on function public.pay_batch(uuid) to authenticated;
grant execute on function public.reopen_batch(uuid) to authenticated;
grant execute on function public.admin_set_role(uuid, public.user_role) to authenticated;
grant execute on function public.admin_set_manager(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. STORAGE — bucket privado 'receipts' para tickets/recibos
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  10485760,  -- 10 MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
on conflict (id) do nothing;

-- Cada usuario sube solo a su carpeta: <uid>/archivo.ext
create policy "receipts_insert_own_folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'receipts'
    and name like auth.uid()::text || '/%'
  );

-- Lectura: dueño de la carpeta, o roles con permiso de revisión
create policy "receipts_select_own_or_reviewer"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'receipts'
    and (
      name like auth.uid()::text || '/%'
      or public.get_my_role() in ('manager', 'finanzas', 'admin')
    )
  );

-- Borrado: solo la propia carpeta
create policy "receipts_delete_own_folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'receipts'
    and name like auth.uid()::text || '/%'
  );

-- ----------------------------------------------------------------------------
-- 13. REALTIME — cambios de estado de lotes en vivo
-- ----------------------------------------------------------------------------

alter publication supabase_realtime add table public.expense_batches;
