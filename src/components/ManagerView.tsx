import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Inbox, Loader2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { BatchEvent, ExpenseBatch, Profile } from '../types';
import {
  Avatar,
  CategorySubtotals,
  EmptyState,
  ErrorBanner,
  EventsTimeline,
  ItemsTable,
  Modal,
  Spinner,
  StatusChip,
  batchTotal,
  fmtCurrency,
  fmtDate,
} from './ui';

type Tab = 'pendientes' | 'historial';

export default function ManagerView({
  profile,
  refreshKey,
}: {
  profile: Profile;
  refreshKey: number;
}) {
  const [tab, setTab] = useState<Tab>('pendientes');
  const [batches, setBatches] = useState<ExpenseBatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [bump, setBump] = useState(0);

  const refresh = useCallback(() => setBump((b) => b + 1), []);

  useEffect(() => {
    let alive = true;
    const loadBatches = async () => {
      const { data, error } = await supabase
        .from('expense_batches')
        .select('*, items:expense_items(*), employee:profiles!expense_batches_employee_id_fkey(*)')
        .eq('manager_id', profile.id)
        .neq('status', 'borrador')
        .order('submitted_at', { ascending: false, nullsFirst: false });
      if (!alive) return;
      if (error) setError(error.message);
      else setBatches((data ?? []) as ExpenseBatch[]);
    };

    void loadBatches();

    // Realtime: recargar cuando cambie el estado de lotes para este manager
    const sub = supabase
      .channel(`manager-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'expense_batches',
          filter: `manager_id=eq.${profile.id}`,
        },
        () => void loadBatches(),
      )
      .subscribe();

    return () => {
      alive = false;
      void supabase.removeChannel(sub);
    };
  }, [profile.id, refreshKey, bump]);

  if (selected) {
    return (
      <ManagerBatchDetail
        batchId={selected}
        onBack={() => {
          setSelected(null);
          refresh();
        }}
        onDone={() => {
          setSelected(null);
          refresh();
        }}
      />
    );
  }

  const pendientes = (batches ?? []).filter((b) => b.status === 'pendiente');
  const historial = (batches ?? []).filter((b) => b.status !== 'pendiente');
  const shown = tab === 'pendientes' ? pendientes : historial;

  return (
    <div className="mx-auto max-w-3xl">
      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-slate-900">Aprobaciones</h2>
        <div className="flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <button
            onClick={() => setTab('pendientes')}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              tab === 'pendientes' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Pendientes
            {pendientes.length > 0 && (
              <span className={`ml-1.5 rounded-full px-1.5 text-xs ${tab === 'pendientes' ? 'bg-white/20' : 'bg-amber-100 text-amber-700'}`}>
                {pendientes.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('historial')}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              tab === 'historial' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Historial
          </button>
        </div>
      </div>

      {batches === null ? (
        <Spinner label="Cargando notas…" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={tab === 'pendientes' ? 'No tienes notas pendientes de aprobar' : 'Sin historial todavía'}
          subtitle={tab === 'pendientes' ? 'Cuando un empleado envíe una nota, aparecerá aquí.' : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {shown.map((b) => (
            <li key={b.id}>
              <button
                onClick={() => setSelected(b.id)}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-200 hover:shadow"
              >
                {b.employee && <Avatar profile={b.employee} className="h-10 w-10 text-sm" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">
                    {b.employee?.full_name ?? 'Empleado'}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {b.period}
                    {b.department ? ` · ${b.department}` : ''} · {b.items?.length ?? 0} gastos
                    {b.submitted_at ? ` · enviada el ${fmtDate(b.submitted_at)}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <StatusChip status={b.status} />
                  <span className="font-bold tabular-nums text-slate-900">
                    {fmtCurrency(batchTotal(b.items))}
                  </span>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detalle para aprobar / rechazar
// ---------------------------------------------------------------------------

function ManagerBatchDetail({
  batchId,
  onBack,
  onDone,
}: {
  batchId: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const [batch, setBatch] = useState<ExpenseBatch | null>(null);
  const [events, setEvents] = useState<BatchEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const [batchRes, eventsRes] = await Promise.all([
        supabase
          .from('expense_batches')
          .select('*, items:expense_items(*), employee:profiles!expense_batches_employee_id_fkey(*)')
          .eq('id', batchId)
          .single(),
        supabase
          .from('batch_events')
          .select('*, actor:profiles(*)')
          .eq('batch_id', batchId)
          .order('created_at', { ascending: true }),
      ]);
      if (!alive) return;
      if (batchRes.error) setError(batchRes.error.message);
      else setBatch(batchRes.data as ExpenseBatch);
      if (!eventsRes.error) setEvents((eventsRes.data ?? []) as BatchEvent[]);
    })();
    return () => {
      alive = false;
    };
  }, [batchId]);

  async function approve() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('approve_batch', { p_batch_id: batchId });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    onDone();
  }

  async function reject() {
    if (!reason.trim()) {
      setError('Indica el motivo del rechazo.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('reject_batch', {
      p_batch_id: batchId,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    setRejectOpen(false);
    onDone();
  }

  return (
    <div className="mx-auto max-w-3xl">
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ChevronLeft className="h-4 w-4" /> Volver a aprobaciones
      </button>

      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      {!batch ? (
        <Spinner label="Cargando nota…" />
      ) : (
        <div className="space-y-4">
          {/* Cabecera */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {batch.employee && <Avatar profile={batch.employee} className="h-12 w-12 text-base" />}
                <div>
                  <p className="font-bold text-slate-900">{batch.employee?.full_name ?? 'Empleado'}</p>
                  <p className="text-xs text-slate-400">
                    {batch.employee?.email}
                    {batch.department ? ` · ${batch.department}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <StatusChip status={batch.status} />
                <p className="text-sm font-medium text-slate-600">{batch.period}</p>
              </div>
            </div>
            {batch.status === 'rechazado' && batch.rejection_reason && (
              <p className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                <span className="font-semibold">Motivo del rechazo: </span>
                {batch.rejection_reason}
              </p>
            )}
          </div>

          {/* Tabla de gastos */}
          <ItemsTable items={batch.items ?? []} />

          <div className="grid gap-4 md:grid-cols-2">
            <CategorySubtotals items={batch.items ?? []} />
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h4 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-400">
                Actividad
              </h4>
              <EventsTimeline events={events} />
            </div>
          </div>

          {/* Acciones */}
          {batch.status === 'pendiente' && (
            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                onClick={() => void approve()}
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-medium text-white shadow-md shadow-green-200 transition hover:bg-green-700 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Aprobar
              </button>
              <button
                onClick={() => setRejectOpen(true)}
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-red-300 bg-white px-4 py-3 text-sm font-medium text-red-600 shadow-sm transition hover:bg-red-50 disabled:opacity-60"
              >
                <X className="h-4 w-4" />
                Rechazar
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal de rechazo */}
      {rejectOpen && batch && (
        <Modal title="Rechazar nota de gastos" onClose={() => setRejectOpen(false)}>
          <p className="text-sm text-slate-600">
            Explica a <span className="font-semibold">{batch.employee?.full_name}</span> por qué
            rechazas esta nota. Podrá corregirla y volver a enviarla.
          </p>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            placeholder="Motivo del rechazo (obligatorio)…"
            className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100"
          />
          <div className="mt-4 flex gap-3">
            <button
              onClick={() => setRejectOpen(false)}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              onClick={() => void reject()}
              disabled={busy || !reason.trim()}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar rechazo
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
