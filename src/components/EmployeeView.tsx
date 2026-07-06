import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import type {
  ExpenseBatch,
  ExpenseCategory,
  ExpenseItem,
  OcrResult,
  Profile,
} from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  CategoryIcon,
  EmptyState,
  ErrorBanner,
  EventsTimeline,
  Modal,
  ReceiptThumb,
  Spinner,
  StatusChip,
  batchTotal,
  currentPeriod,
  fmtCurrency,
  fmtDate,
  periodOptions,
} from './ui';
import type { BatchEvent } from '../types';

// ---------------------------------------------------------------------------

type View = { kind: 'list' } | { kind: 'new' } | { kind: 'detail'; batchId: string };

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      if (base64) resolve(base64);
      else reject(new Error('No se pudo leer la imagen'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Error leyendo el archivo'));
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------
// Vista principal del empleado
// ---------------------------------------------------------------------------

export default function EmployeeView({
  profile,
  refreshKey,
}: {
  profile: Profile;
  refreshKey: number;
}) {
  const [batches, setBatches] = useState<ExpenseBatch[] | null>(null);
  const [managers, setManagers] = useState<Profile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [bump, setBump] = useState(0);

  const refresh = useCallback(() => setBump((b) => b + 1), []);

  useEffect(() => {
    let alive = true;
    const loadBatches = async () => {
      const { data, error } = await supabase
        .from('expense_batches')
        .select('*, items:expense_items(*)')
        .eq('employee_id', profile.id)
        .order('created_at', { ascending: false });
      if (!alive) return;
      if (error) setError(error.message);
      else setBatches((data ?? []) as ExpenseBatch[]);
    };

    void loadBatches();

    // Realtime: recargar cuando cambien los lotes del empleado
    const sub = supabase
      .channel(`employee-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'expense_batches',
          filter: `employee_id=eq.${profile.id}`,
        },
        () => void loadBatches(),
      )
      .subscribe();

    return () => {
      alive = false;
      void supabase.removeChannel(sub);
    };
  }, [profile.id, refreshKey, bump]);

  useEffect(() => {
    let alive = true;
    supabase
      .from('profiles')
      .select('*')
      .eq('role', 'manager')
      .order('full_name')
      .then(({ data }) => {
        if (alive) setManagers((data ?? []) as Profile[]);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function reopen(batchId: string) {
    setError(null);
    const { error } = await supabase.rpc('reopen_batch', { p_batch_id: batchId });
    if (error) {
      setError(error.message);
      return;
    }
    refresh();
    setView({ kind: 'detail', batchId });
  }

  // ---- Sub-vistas -----------------------------------------------------------

  if (view.kind === 'new') {
    return (
      <div className="mx-auto max-w-xl">
        {error && <ErrorBanner message={error} onClose={() => setError(null)} />}
        <NewBatchForm
          profile={profile}
          managers={managers}
          onCancel={() => setView({ kind: 'list' })}
          onCreated={(id) => {
            refresh();
            setView({ kind: 'detail', batchId: id });
          }}
          onError={setError}
        />
      </div>
    );
  }

  if (view.kind === 'detail') {
    return (
      <div className="mx-auto max-w-xl">
        <BatchDetail
          batchId={view.batchId}
          profile={profile}
          onBack={() => {
            refresh();
            setView({ kind: 'list' });
          }}
          onChanged={refresh}
        />
      </div>
    );
  }

  // ---- Lista ---------------------------------------------------------------

  return (
    <div className="mx-auto max-w-xl">
      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}
      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice(null)} className="text-green-500 hover:text-green-700">
            ✕
          </button>
        </div>
      )}

      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-slate-900">Mis notas de gastos</h2>
        <button
          onClick={() => setView({ kind: 'new' })}
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          Nueva nota
        </button>
      </div>

      {batches === null ? (
        <Spinner label="Cargando notas…" />
      ) : batches.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="Todavía no tienes notas de gastos"
          subtitle='Pulsa "Nueva nota" para crear tu primera nota y añadir tickets.'
        />
      ) : (
        <ul className="space-y-3">
          {batches.map((b) => {
            const total = batchTotal(b.items);
            const count = b.items?.length ?? 0;
            return (
              <li key={b.id}>
                <button
                  onClick={() => setView({ kind: 'detail', batchId: b.id })}
                  className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-200 hover:shadow"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{b.period}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {count} {count === 1 ? 'gasto' : 'gastos'}
                        {b.department ? ` · ${b.department}` : ''} · {fmtDate(b.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <StatusChip status={b.status} />
                      <span className="text-base font-bold tabular-nums text-slate-900">
                        {fmtCurrency(total)}
                      </span>
                    </div>
                  </div>

                  {b.status === 'rechazado' && (
                    <div className="mt-3 rounded-lg border border-red-100 bg-red-50 p-3">
                      <p className="flex items-start gap-1.5 text-xs text-red-700">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <span className="font-semibold">Motivo del rechazo: </span>
                          {b.rejection_reason ?? 'Sin motivo indicado'}
                        </span>
                      </p>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          void reopen(b.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            void reopen(b.id);
                          }
                        }}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Corregir y reenviar
                      </span>
                    </div>
                  )}
                  <div className="mt-2 flex items-center justify-end text-xs text-indigo-500">
                    Ver detalle <ChevronRight className="h-3.5 w-3.5" />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formulario de nueva nota
// ---------------------------------------------------------------------------

function NewBatchForm({
  profile,
  managers,
  onCancel,
  onCreated,
  onError,
}: {
  profile: Profile;
  managers: Profile[];
  onCancel: () => void;
  onCreated: (batchId: string) => void;
  onError: (msg: string) => void;
}) {
  const [period, setPeriod] = useState(currentPeriod());
  const [department, setDepartment] = useState(profile.department ?? '');
  const [managerId, setManagerId] = useState<string>(profile.manager_id ?? '');
  const [saving, setSaving] = useState(false);

  const lockedManager = profile.manager_id !== null;
  const assignedManager = managers.find((m) => m.id === profile.manager_id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const { data, error } = await supabase
      .from('expense_batches')
      .insert({
        employee_id: profile.id,
        manager_id: managerId || null,
        department: department.trim() || null,
        period,
      })
      .select('*')
      .single();
    setSaving(false);
    if (error) {
      onError(error.message);
      return;
    }
    onCreated((data as ExpenseBatch).id);
  }

  return (
    <div>
      <button
        onClick={onCancel}
        className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ChevronLeft className="h-4 w-4" /> Volver
      </button>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">Nueva nota de gastos</h2>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-600">Periodo</label>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            >
              {periodOptions().map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-600">Departamento</label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="p. ej. Ventas"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-600">Manager</label>
            {lockedManager ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
                {assignedManager?.full_name ?? 'Manager asignado por administración'}
              </p>
            ) : (
              <>
                <select
                  value={managerId}
                  onChange={(e) => setManagerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                >
                  <option value="">— Selecciona manager —</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name}
                    </option>
                  ))}
                </select>
                {managers.length === 0 && (
                  <p className="mt-1 text-xs text-amber-600">
                    No hay managers disponibles todavía. Podrás crear la nota, pero no enviarla.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Crear borrador
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detalle de una nota (edición si es borrador)
// ---------------------------------------------------------------------------

interface ItemForm {
  id?: string;
  expense_date: string;
  merchant: string;
  category: ExpenseCategory;
  amount: string;
  receipt_path: string | null;
  ocr_source: boolean;
  simulated: boolean;
}

function blankItemForm(): ItemForm {
  return {
    expense_date: new Date().toISOString().slice(0, 10),
    merchant: '',
    category: 'varios',
    amount: '',
    receipt_path: null,
    ocr_source: false,
    simulated: false,
  };
}

function BatchDetail({
  batchId,
  profile,
  onBack,
  onChanged,
}: {
  batchId: string;
  profile: Profile;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [batch, setBatch] = useState<ExpenseBatch | null>(null);
  const [events, setEvents] = useState<BatchEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<ItemForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [batchRes, eventsRes] = await Promise.all([
      supabase
        .from('expense_batches')
        .select('*, items:expense_items(*)')
        .eq('id', batchId)
        .single(),
      supabase
        .from('batch_events')
        .select('*, actor:profiles(*)')
        .eq('batch_id', batchId)
        .order('created_at', { ascending: true }),
    ]);
    if (batchRes.error) setError(batchRes.error.message);
    else setBatch(batchRes.data as ExpenseBatch);
    if (!eventsRes.error) setEvents((eventsRes.data ?? []) as BatchEvent[]);
  }, [batchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = batch?.items ?? [];
  const editable = batch?.status === 'borrador';
  const total = batchTotal(items);

  // ---- Subida de ticket + OCR ----------------------------------------------

  async function handleFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const extRaw = file.name.includes('.') ? file.name.split('.').pop() : null;
      const ext = (extRaw || file.type.split('/')[1] || 'jpg').toLowerCase();
      const path = `${profile.id}/${crypto.randomUUID()}.${ext}`;

      const { error: upErr } = await supabase.storage.from('receipts').upload(path, file);
      if (upErr) throw new Error(`Error subiendo el ticket: ${upErr.message}`);

      const imageBase64 = await fileToBase64(file);
      const { data, error: fnErr } = await supabase.functions.invoke('ocr-receipt', {
        body: { imageBase64, mimeType: file.type || 'image/jpeg' },
      });

      const ocr = !fnErr && data ? (data as OcrResult) : null;
      setForm({
        expense_date: ocr?.fecha || new Date().toISOString().slice(0, 10),
        merchant: ocr?.comercio ?? '',
        category: ocr?.categoria ?? 'varios',
        amount: ocr != null ? String(ocr.importe) : '',
        receipt_path: path,
        ocr_source: ocr !== null,
        simulated: ocr?.simulated ?? false,
      });
      if (fnErr) {
        setError('El OCR no está disponible ahora mismo. Rellena los datos manualmente.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al procesar el ticket');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  // ---- Guardar / borrar item ------------------------------------------------

  async function saveItem(f: ItemForm) {
    const amount = parseFloat(f.amount.replace(',', '.'));
    if (!f.merchant.trim()) {
      setError('Indica el comercio o descripción del gasto.');
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      setError('El importe debe ser un número mayor que cero.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      batch_id: batchId,
      expense_date: f.expense_date,
      merchant: f.merchant.trim(),
      category: f.category,
      amount,
      receipt_path: f.receipt_path,
      ocr_source: f.ocr_source,
    };
    const { error } = f.id
      ? await supabase.from('expense_items').update(payload).eq('id', f.id)
      : await supabase.from('expense_items').insert(payload);
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    setForm(null);
    await load();
    onChanged();
  }

  async function deleteItem(item: ExpenseItem) {
    if (!window.confirm(`¿Eliminar el gasto "${item.merchant}" (${fmtCurrency(Number(item.amount))})?`)) {
      return;
    }
    setError(null);
    const { error } = await supabase.from('expense_items').delete().eq('id', item.id);
    if (error) {
      setError(error.message);
      return;
    }
    await load();
    onChanged();
  }

  // ---- Enviar a aprobación ---------------------------------------------------

  async function submitBatch() {
    setSaving(true);
    setError(null);
    const { error } = await supabase.rpc('submit_batch', { p_batch_id: batchId });
    setSaving(false);
    setConfirmSubmit(false);
    if (error) {
      setError(error.message);
      return;
    }
    setSubmitted(true);
    onChanged();
  }

  async function reopenBatch() {
    setError(null);
    const { error } = await supabase.rpc('reopen_batch', { p_batch_id: batchId });
    if (error) {
      setError(error.message);
      return;
    }
    await load();
    onChanged();
  }

  // ---- Renders ----------------------------------------------------------------

  if (submitted) {
    return (
      <div className="flex flex-col items-center rounded-xl border border-green-200 bg-white p-10 text-center shadow-sm">
        <CheckCircle2 className="mb-3 h-14 w-14 text-green-500" />
        <h2 className="text-lg font-bold text-slate-900">¡Nota enviada!</h2>
        <p className="mt-1 text-sm text-slate-500">
          Tu nota de gastos de <span className="font-medium">{batch?.period}</span> por{' '}
          <span className="font-medium">{fmtCurrency(total)}</span> está pendiente de aprobación
          por tu manager.
        </p>
        <button
          onClick={onBack}
          className="mt-6 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700"
        >
          Volver a mis notas
        </button>
      </div>
    );
  }

  if (!batch) {
    return (
      <div>
        <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ChevronLeft className="h-4 w-4" /> Volver
        </button>
        {error ? <ErrorBanner message={error} onClose={() => setError(null)} /> : <Spinner label="Cargando nota…" />}
      </div>
    );
  }

  const noManager = !batch.manager_id;
  const submitDisabledReason =
    items.length === 0
      ? 'Añade al menos un gasto antes de enviar.'
      : noManager
        ? 'No hay manager asignado a esta nota. Un admin debe asignarte manager.'
        : null;

  return (
    <div>
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ChevronLeft className="h-4 w-4" /> Volver
      </button>

      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      {/* Cabecera de la nota */}
      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{batch.period}</h2>
            <p className="text-xs text-slate-400">
              {batch.department ?? 'Sin departamento'} · creada el {fmtDate(batch.created_at)}
            </p>
          </div>
          <StatusChip status={batch.status} />
        </div>
        <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-3">
          <span className="text-sm text-slate-500">
            {items.length} {items.length === 1 ? 'gasto' : 'gastos'}
          </span>
          <span className="text-xl font-bold tabular-nums text-indigo-700">{fmtCurrency(total)}</span>
        </div>
      </div>

      {batch.status === 'rechazado' && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="flex items-start gap-2 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">Rechazada: </span>
              {batch.rejection_reason ?? 'Sin motivo indicado'}
            </span>
          </p>
          <button
            onClick={() => void reopenBatch()}
            className="mt-3 flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-700"
          >
            <RotateCcw className="h-4 w-4" />
            Corregir y reenviar
          </button>
        </div>
      )}

      {/* Acciones de captura (solo en borrador) */}
      {editable && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="flex items-center justify-center gap-2.5 rounded-xl bg-indigo-600 px-4 py-4 text-base font-medium text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60"
          >
            {uploading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> Procesando ticket…
              </>
            ) : (
              <>
                <Camera className="h-5 w-5" /> 📷 Foto / subir ticket
              </>
            )}
          </button>
          <button
            onClick={() => setForm(blankItemForm())}
            disabled={uploading}
            className="flex items-center justify-center gap-2.5 rounded-xl border border-indigo-200 bg-white px-4 py-4 text-base font-medium text-indigo-700 shadow-sm transition hover:bg-indigo-50 active:scale-[0.99] disabled:opacity-60"
          >
            <Plus className="h-5 w-5" /> Añadir gasto manual
          </button>
        </div>
      )}

      {/* Lista de gastos */}
      {items.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="Sin gastos todavía"
          subtitle={editable ? 'Haz una foto a tu primer ticket o añade un gasto manual.' : undefined}
        />
      ) : (
        <ul className="space-y-2.5">
          {[...items]
            .sort((a, b) => a.expense_date.localeCompare(b.expense_date))
            .map((it) => (
              <li
                key={it.id}
                className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
              >
                {it.receipt_path ? (
                  <ReceiptThumb path={it.receipt_path} className="h-12 w-12" />
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-500">
                    <CategoryIcon category={it.category} className="h-5 w-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{it.merchant}</p>
                  <p className="flex items-center gap-1.5 text-xs text-slate-400">
                    <CategoryIcon category={it.category} className="h-3.5 w-3.5" />
                    {CATEGORY_LABELS[it.category]} · {fmtDate(it.expense_date)}
                    {it.ocr_source && (
                      <span title="Extraído por OCR">
                        <Sparkles className="h-3 w-3 text-indigo-400" />
                      </span>
                    )}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
                  {fmtCurrency(Number(it.amount))}
                </span>
                {editable && (
                  <div className="flex shrink-0 flex-col gap-1">
                    <button
                      onClick={() =>
                        setForm({
                          id: it.id,
                          expense_date: it.expense_date,
                          merchant: it.merchant,
                          category: it.category,
                          amount: String(it.amount),
                          receipt_path: it.receipt_path,
                          ocr_source: it.ocr_source,
                          simulated: false,
                        })
                      }
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
                      title="Editar"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => void deleteItem(it)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                      title="Eliminar"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </li>
            ))}
        </ul>
      )}

      {/* Enviar a aprobación */}
      {editable && (
        <div className="mt-5">
          <button
            onClick={() => setConfirmSubmit(true)}
            disabled={submitDisabledReason !== null || saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3.5 text-base font-medium text-white shadow-md shadow-green-200 transition hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
          >
            <Send className="h-5 w-5" />
            Enviar a aprobación
          </button>
          {submitDisabledReason && (
            <p className="mt-2 text-center text-xs text-slate-400">{submitDisabledReason}</p>
          )}
        </div>
      )}

      {/* Historial */}
      {events.length > 0 && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-400">Historial</h3>
          <EventsTimeline events={events} />
        </div>
      )}

      {/* Modal formulario de gasto */}
      {form && (
        <Modal
          title={form.id ? 'Editar gasto' : form.receipt_path ? 'Revisar ticket' : 'Nuevo gasto'}
          onClose={() => setForm(null)}
        >
          <div className="space-y-4">
            {form.simulated && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                OCR simulado (sin API key)
              </span>
            )}
            {form.receipt_path && (
              <div className="flex justify-center">
                <ReceiptThumb path={form.receipt_path} className="h-32 w-32" />
              </div>
            )}
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">Fecha</label>
              <input
                type="date"
                value={form.expense_date}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">Comercio</label>
              <input
                type="text"
                value={form.merchant}
                onChange={(e) => setForm({ ...form, merchant: e.target.value })}
                placeholder="p. ej. Restaurante La Plaza"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">Categoría</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              >
                {(Object.entries(CATEGORY_LABELS) as [ExpenseCategory, string][]).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-600">Importe (€)</label>
              <input
                type="text"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="0,00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setForm(null)}
                className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                onClick={() => void saveItem(form)}
                disabled={saving}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar gasto
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal confirmar envío */}
      {confirmSubmit && (
        <Modal title="Enviar a aprobación" onClose={() => setConfirmSubmit(false)}>
          <p className="text-sm text-slate-600">
            Vas a enviar la nota de <span className="font-semibold">{batch.period}</span> con{' '}
            <span className="font-semibold">{items.length}</span>{' '}
            {items.length === 1 ? 'gasto' : 'gastos'} por un total de{' '}
            <span className="font-semibold">{fmtCurrency(total)}</span>. Una vez enviada no podrás
            editarla hasta que sea aprobada o rechazada.
          </p>
          <div className="mt-5 flex gap-3">
            <button
              onClick={() => setConfirmSubmit(false)}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              onClick={() => void submitBatch()}
              disabled={saving}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-green-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Confirmar envío
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
