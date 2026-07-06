import { useCallback, useEffect, useState } from 'react';
import {
  BadgeEuro,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Loader2,
  Wallet,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { BatchEvent, ExpenseBatch, Profile } from '../types';
import { CATEGORY_LABELS } from '../types';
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

type Tab = 'procesar' | 'historial';

function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function exportCsv(batch: ExpenseBatch) {
  const items = [...(batch.items ?? [])].sort((a, b) =>
    a.expense_date.localeCompare(b.expense_date),
  );
  const num = (n: number) => n.toFixed(2).replace('.', ',');
  const esc = (s: string) => (s.includes(';') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s);

  const lines: string[] = ['fecha;comercio;categoria;importe'];
  for (const it of items) {
    lines.push(
      `${it.expense_date};${esc(it.merchant)};${CATEGORY_LABELS[it.category]};${num(Number(it.amount))}`,
    );
  }
  // Subtotales por categoría
  const totals = new Map<string, number>();
  for (const it of items) {
    const label = CATEGORY_LABELS[it.category];
    totals.set(label, (totals.get(label) ?? 0) + Number(it.amount));
  }
  lines.push('');
  for (const [label, total] of totals) {
    lines.push(`;;Subtotal ${label};${num(total)}`);
  }
  lines.push(`;;TOTAL;${num(batchTotal(items))}`);

  const employeeName = batch.employee?.full_name ?? 'empleado';
  const filename = `gastos_${slug(batch.period)}_${slug(employeeName)}.csv`;

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function FinanceView({
  refreshKey,
}: {
  profile: Profile;
  refreshKey: number;
}) {
  const [tab, setTab] = useState<Tab>('procesar');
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
        .in('status', ['aprobado_manager', 'pagado'])
        .order('approved_at', { ascending: false, nullsFirst: false });
      if (!alive) return;
      if (error) setError(error.message);
      else setBatches((data ?? []) as ExpenseBatch[]);
    };

    void loadBatches();

    // Realtime: recargar cuando cambien lotes con estado aprobado o pagado
    const sub = supabase
      .channel('finance-batches')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'expense_batches',
        },
        () => void loadBatches(),
      )
      .subscribe();

    return () => {
      alive = false;
      void supabase.removeChannel(sub);
    };
  }, [refreshKey, bump]);

  if (selected) {
    return (
      <FinanceBatchDetail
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

  const procesar = (batches ?? []).filter((b) => b.status === 'aprobado_manager');
  const historial = (batches ?? []).filter((b) => b.status === 'pagado');
  const shown = tab === 'procesar' ? procesar : historial;

  return (
    <div className="mx-auto max-w-3xl">
      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-slate-900">Finanzas</h2>
        <div className="flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <button
            onClick={() => setTab('procesar')}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              tab === 'procesar' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Por pagar
            {procesar.length > 0 && (
              <span className={`ml-1.5 rounded-full px-1.5 text-xs ${tab === 'procesar' ? 'bg-white/20' : 'bg-blue-100 text-blue-700'}`}>
                {procesar.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('historial')}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              tab === 'historial' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Pagadas
          </button>
        </div>
      </div>

      {batches === null ? (
        <Spinner label="Cargando notas…" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={tab === 'procesar' ? 'No hay notas pendientes de pago' : 'Todavía no hay notas pagadas'}
          subtitle={tab === 'procesar' ? 'Las notas aprobadas por los managers aparecerán aquí.' : undefined}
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
                    {b.status === 'pagado' && b.paid_at
                      ? ` · pagada el ${fmtDate(b.paid_at)}`
                      : b.approved_at
                        ? ` · aprobada el ${fmtDate(b.approved_at)}`
                        : ''}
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
// Detalle finanzas: marcar pagado + exportar CSV
// ---------------------------------------------------------------------------

function FinanceBatchDetail({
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
  const [confirmPay, setConfirmPay] = useState(false);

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

  async function pay() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('pay_batch', { p_batch_id: batchId });
    setBusy(false);
    setConfirmPay(false);
    if (error) {
      setError(error.message);
      return;
    }
    onDone();
  }

  return (
    <div className="mx-auto max-w-3xl">
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ChevronLeft className="h-4 w-4" /> Volver a finanzas
      </button>

      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      {!batch ? (
        <Spinner label="Cargando nota…" />
      ) : (
        <div className="space-y-4">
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
          </div>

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

          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              onClick={() => exportCsv(batch)}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-3 text-sm font-medium text-indigo-700 shadow-sm transition hover:bg-indigo-50"
            >
              <FileDown className="h-4 w-4" />
              Exportar CSV
            </button>
            {batch.status === 'aprobado_manager' && (
              <button
                onClick={() => setConfirmPay(true)}
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-medium text-white shadow-md shadow-green-200 transition hover:bg-green-700 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeEuro className="h-4 w-4" />}
                Marcar como pagado
              </button>
            )}
          </div>
        </div>
      )}

      {confirmPay && batch && (
        <Modal title="Marcar como pagado" onClose={() => setConfirmPay(false)}>
          <p className="text-sm text-slate-600">
            Vas a marcar como pagada la nota de{' '}
            <span className="font-semibold">{batch.employee?.full_name}</span> (
            {batch.period}) por un total de{' '}
            <span className="font-semibold">{fmtCurrency(batchTotal(batch.items))}</span>. Esta
            acción cierra el ciclo de la nota.
          </p>
          <div className="mt-5 flex gap-3">
            <button
              onClick={() => setConfirmPay(false)}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              onClick={() => void pay()}
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-green-700 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar pago
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
