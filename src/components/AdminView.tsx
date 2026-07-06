import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BadgeEuro,
  Clock,
  FileStack,
  Loader2,
  Search,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import type {
  BatchEvent,
  BatchStatus,
  ExpenseBatch,
  Profile,
  UserRole,
} from '../types';
import { ROLE_LABELS, STATUS_LABELS } from '../types';
import {
  ACTION_LABELS,
  Avatar,
  EmptyState,
  ErrorBanner,
  Spinner,
  StatusChip,
  batchTotal,
  fmtCurrency,
  fmtDate,
  fmtDateTime,
} from './ui';

type AdminEvent = BatchEvent & { batch?: ExpenseBatch };

const ALL_STATUSES: BatchStatus[] = [
  'borrador',
  'pendiente',
  'rechazado',
  'aprobado_manager',
  'pagado',
];

const ALL_ROLES: UserRole[] = ['empleado', 'manager', 'finanzas', 'admin'];

export default function AdminView({
  profile,
  refreshKey,
}: {
  profile: Profile;
  refreshKey: number;
}) {
  const [batches, setBatches] = useState<ExpenseBatch[] | null>(null);
  const [users, setUsers] = useState<Profile[] | null>(null);
  const [events, setEvents] = useState<AdminEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [bump, setBump] = useState(0);

  const loadUsers = useCallback(async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) setError(error.message);
    else setUsers((data ?? []) as Profile[]);
  }, []);

  useEffect(() => {
    let alive = true;
    const loadData = async () => {
      const [batchesRes, eventsRes] = await Promise.all([
        supabase.from('expense_batches').select('*, items:expense_items(*)'),
        supabase
          .from('batch_events')
          .select(
            '*, actor:profiles(*), batch:expense_batches(*, employee:profiles!expense_batches_employee_id_fkey(*))',
          )
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      if (!alive) return;
      if (batchesRes.error) setError(batchesRes.error.message);
      else setBatches((batchesRes.data ?? []) as ExpenseBatch[]);
      if (eventsRes.error) setError(eventsRes.error.message);
      else setEvents((eventsRes.data ?? []) as AdminEvent[]);
    };

    // Carga inicial
    void loadData();
    void loadUsers();

    // Realtime: recargar cuando cambie cualquier lote o evento
    const batchSub = supabase
      .channel('admin-batches')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_batches' }, () =>
        void loadData(),
      )
      .subscribe();

    const eventSub = supabase
      .channel('admin-events')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'batch_events' }, () =>
        void loadData(),
      )
      .subscribe();

    return () => {
      alive = false;
      void supabase.removeChannel(batchSub);
      void supabase.removeChannel(eventSub);
    };
  }, [refreshKey, bump, loadUsers]);

  // ---- Métricas -------------------------------------------------------------

  const metrics = useMemo(() => {
    const counts: Record<BatchStatus, number> = {
      borrador: 0,
      pendiente: 0,
      rechazado: 0,
      aprobado_manager: 0,
      pagado: 0,
    };
    let pendingAmount = 0;
    let paidAmount = 0;
    for (const b of batches ?? []) {
      counts[b.status] += 1;
      const total = batchTotal(b.items);
      if (b.status === 'aprobado_manager') pendingAmount += total;
      if (b.status === 'pagado') paidAmount += total;
    }
    return { counts, pendingAmount, paidAmount };
  }, [batches]);

  // ---- Cambios de rol / manager ----------------------------------------------

  const managers = useMemo(
    () => (users ?? []).filter((u) => u.role === 'manager'),
    [users],
  );

  async function setRole(user: Profile, role: UserRole) {
    setBusyUser(user.id);
    setError(null);
    const { error } = await supabase.rpc('admin_set_role', {
      p_user_id: user.id,
      p_role: role,
    });
    setBusyUser(null);
    if (error) {
      setError(error.message);
      await loadUsers();
      return;
    }
    setUsers((prev) => prev?.map((u) => (u.id === user.id ? { ...u, role } : u)) ?? prev);
  }

  async function setManager(user: Profile, managerId: string | null) {
    setBusyUser(user.id);
    setError(null);
    const { error } = await supabase.rpc('admin_set_manager', {
      p_user_id: user.id,
      p_manager_id: managerId,
    });
    setBusyUser(null);
    if (error) {
      setError(error.message);
      await loadUsers();
      return;
    }
    setUsers(
      (prev) => prev?.map((u) => (u.id === user.id ? { ...u, manager_id: managerId } : u)) ?? prev,
    );
  }

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users ?? [];
    return (users ?? []).filter(
      (u) => u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [users, search]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-slate-900">Panel de control</h2>
        <button
          onClick={() => setBump((b) => b + 1)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 shadow-sm transition hover:bg-slate-50"
        >
          Actualizar
        </button>
      </div>

      {/* Métricas */}
      {batches === null ? (
        <Spinner label="Calculando métricas…" />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
          {ALL_STATUSES.map((s) => (
            <div key={s} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-2xl font-bold tabular-nums text-slate-900">{metrics.counts[s]}</p>
              <div className="mt-1">
                <StatusChip status={s} />
              </div>
            </div>
          ))}
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 shadow-sm">
            <p className="flex items-center gap-1 text-xs font-medium text-blue-600">
              <Clock className="h-3.5 w-3.5" /> Pendiente de pago
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-blue-800">
              {fmtCurrency(metrics.pendingAmount)}
            </p>
          </div>
          <div className="rounded-xl border border-green-200 bg-green-50 p-4 shadow-sm">
            <p className="flex items-center gap-1 text-xs font-medium text-green-600">
              <BadgeEuro className="h-3.5 w-3.5" /> Total pagado
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-green-800">
              {fmtCurrency(metrics.paidAmount)}
            </p>
          </div>
        </div>
      )}

      {/* Usuarios */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h3 className="flex items-center gap-2 font-semibold text-slate-800">
            <Users className="h-4 w-4 text-indigo-500" /> Usuarios
            {users && <span className="text-xs font-normal text-slate-400">({users.length})</span>}
          </h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-300" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o email…"
              className="w-56 rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 sm:w-72"
            />
          </div>
        </div>

        {users === null ? (
          <Spinner label="Cargando usuarios…" />
        ) : filteredUsers.length === 0 ? (
          <div className="p-5">
            <EmptyState icon={Users} title="Sin resultados" subtitle="Prueba con otra búsqueda." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-5 py-3 font-medium">Usuario</th>
                  <th className="px-5 py-3 font-medium">Rol</th>
                  <th className="px-5 py-3 font-medium">Manager</th>
                  <th className="px-5 py-3 font-medium">Departamento</th>
                  <th className="px-5 py-3 font-medium">Alta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className={`hover:bg-slate-50/60 ${busyUser === u.id ? 'opacity-60' : ''}`}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar profile={u} className="h-9 w-9 text-xs" />
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate font-medium text-slate-800">
                            {u.full_name}
                            {u.id === profile.id && (
                              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600">
                                tú
                              </span>
                            )}
                            {busyUser === u.id && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
                          </p>
                          <p className="truncate text-xs text-slate-400">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <select
                        value={u.role}
                        disabled={busyUser === u.id}
                        onChange={(e) => void setRole(u, e.target.value as UserRole)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-indigo-500"
                      >
                        {ALL_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-5 py-3">
                      <select
                        value={u.manager_id ?? ''}
                        disabled={busyUser === u.id}
                        onChange={(e) => void setManager(u, e.target.value || null)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-indigo-500"
                      >
                        <option value="">— Sin manager —</option>
                        {managers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-slate-500">
                      {u.department ?? <span className="text-slate-300">—</span>}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-slate-500">{fmtDate(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Actividad reciente */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="flex items-center gap-2 font-semibold text-slate-800">
            <Activity className="h-4 w-4 text-indigo-500" /> Actividad reciente
          </h3>
        </div>
        <div className="p-5">
          {events === null ? (
            <Spinner label="Cargando actividad…" />
          ) : events.length === 0 ? (
            <EmptyState icon={FileStack} title="Sin actividad todavía" />
          ) : (
            <ol className="space-y-0">
              {events.map((ev, i) => (
                <li key={ev.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < events.length - 1 && (
                    <span className="absolute left-[15px] top-9 h-full w-px bg-slate-100" aria-hidden />
                  )}
                  {ev.actor ? (
                    <Avatar profile={ev.actor} className="h-8 w-8 text-xs" />
                  ) : (
                    <span className="h-8 w-8 shrink-0 rounded-full bg-slate-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-700">
                      <span className="font-semibold">{ev.actor?.full_name ?? 'Sistema'}</span>{' '}
                      <span className="text-slate-500">— {ACTION_LABELS[ev.action]}</span>
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      Nota de {ev.batch?.employee?.full_name ?? 'empleado'}
                      {ev.batch ? ` · ${ev.batch.period}` : ''}
                      {ev.batch ? (
                        <>
                          {' · '}
                          {STATUS_LABELS[ev.batch.status]}
                        </>
                      ) : null}
                    </p>
                    {ev.detail && <p className="break-words text-xs text-slate-400">{ev.detail}</p>}
                    <p className="text-xs text-slate-300">{fmtDateTime(ev.created_at)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
