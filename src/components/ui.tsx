import { useEffect, useState, type ReactNode } from 'react';
import {
  BedDouble,
  Plane,
  Fuel,
  Coffee,
  UtensilsCrossed,
  Utensils,
  CarTaxiFront,
  Package,
  Loader2,
  X,
  FileImage,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { BatchEvent, BatchStatus, ExpenseCategory, ExpenseItem, Profile } from '../types';
import { CATEGORY_LABELS, STATUS_LABELS } from '../types';

// ---------------------------------------------------------------------------
// Formateadores
// ---------------------------------------------------------------------------

const eurFmt = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

export function fmtCurrency(n: number): string {
  return eurFmt.format(n);
}

function parseDateish(iso: string): Date {
  // Las fechas YYYY-MM-DD se interpretan en local para evitar saltos de día
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return new Date(`${iso}T00:00:00`);
  return new Date(iso);
}

export function fmtDate(iso: string): string {
  return parseDateish(iso).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function fmtDateTime(iso: string): string {
  return parseDateish(iso).toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ---------------------------------------------------------------------------
// Periodos (meses en español, p.ej. "Julio 2026")
// ---------------------------------------------------------------------------

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export function currentPeriod(): string {
  const now = new Date();
  return `${MESES[now.getMonth()]} ${now.getFullYear()}`;
}

export function periodOptions(): string[] {
  const now = new Date();
  const opts: string[] = [];
  for (let off = 1; off >= -4; off--) {
    const d = new Date(now.getFullYear(), now.getMonth() + off, 1);
    opts.push(`${MESES[d.getMonth()]} ${d.getFullYear()}`);
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Iconos por categoría
// ---------------------------------------------------------------------------

export const CATEGORY_ICONS: Record<ExpenseCategory, LucideIcon> = {
  alojamiento: BedDouble,
  viaje: Plane,
  gasolina: Fuel,
  desayuno: Coffee,
  almuerzo: UtensilsCrossed,
  cena: Utensils,
  taxis: CarTaxiFront,
  varios: Package,
};

export function CategoryIcon({
  category,
  className = 'h-4 w-4',
}: {
  category: ExpenseCategory;
  className?: string;
}) {
  const Icon = CATEGORY_ICONS[category];
  return <Icon className={className} />;
}

// ---------------------------------------------------------------------------
// StatusChip
// ---------------------------------------------------------------------------

const STATUS_STYLES: Record<BatchStatus, string> = {
  borrador: 'bg-slate-100 text-slate-600 ring-slate-300',
  pendiente: 'bg-amber-100 text-amber-800 ring-amber-300',
  rechazado: 'bg-red-100 text-red-700 ring-red-300',
  aprobado_manager: 'bg-blue-100 text-blue-700 ring-blue-300',
  pagado: 'bg-green-100 text-green-700 ring-green-300',
};

export function StatusChip({ status }: { status: BatchStatus }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Spinner / EmptyState / ErrorBanner
// ---------------------------------------------------------------------------

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
      <Loader2 className="h-5 w-5 animate-spin" />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}

export function EmptyState({
  icon: Icon = FileImage,
  title,
  subtitle,
}: {
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/60 px-6 py-12 text-center">
      <Icon className="h-8 w-8 text-slate-300" />
      <p className="text-sm font-medium text-slate-600">{title}</p>
      {subtitle && <p className="text-xs text-slate-400">{subtitle}</p>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onClose,
}: {
  message: string;
  onClose?: () => void;
}) {
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 shadow-sm">
      <span className="min-w-0 flex-1 break-words">{message}</span>
      {onClose && (
        <button
          onClick={onClose}
          className="shrink-0 rounded-md p-0.5 text-red-400 hover:bg-red-100 hover:text-red-600"
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Avatar
// ---------------------------------------------------------------------------

export function Avatar({
  profile,
  className = 'h-8 w-8 text-xs',
}: {
  profile: Pick<Profile, 'full_name' | 'avatar_url'>;
  className?: string;
}) {
  const initials = (profile.full_name || '?')
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  if (profile.avatar_url) {
    return (
      <img
        src={profile.avatar_url}
        alt={profile.full_name}
        referrerPolicy="no-referrer"
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-indigo-100 font-semibold text-indigo-700 ${className}`}
    >
      {initials}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Miniatura de ticket (signed URL del bucket privado 'receipts')
// ---------------------------------------------------------------------------

export function ReceiptThumb({
  path,
  className = 'h-12 w-12',
}: {
  path: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    supabase.storage
      .from('receipts')
      .createSignedUrl(path, 3600)
      .then(({ data }) => {
        if (alive && data?.signedUrl) setUrl(data.signedUrl);
      });
    return () => {
      alive = false;
    };
  }, [path]);

  if (!url) {
    return (
      <div
        className={`flex shrink-0 animate-pulse items-center justify-center rounded-lg bg-slate-100 ${className}`}
      >
        <FileImage className="h-4 w-4 text-slate-300" />
      </div>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      title="Ver ticket completo"
      className="shrink-0"
    >
      <img
        src={url}
        alt="Ticket"
        className={`rounded-lg border border-slate-200 object-cover transition hover:opacity-80 ${className}`}
      />
    </a>
  );
}

// ---------------------------------------------------------------------------
// Tabla de gastos + subtotales por categoría (compartido manager/finanzas)
// ---------------------------------------------------------------------------

export function batchTotal(items: ExpenseItem[] | undefined): number {
  return (items ?? []).reduce((sum, it) => sum + Number(it.amount), 0);
}

export function ItemsTable({ items }: { items: ExpenseItem[] }) {
  if (items.length === 0) {
    return <EmptyState title="Sin gastos" subtitle="Esta nota no tiene líneas de gasto." />;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
            <th className="px-4 py-3 font-medium">Fecha</th>
            <th className="px-4 py-3 font-medium">Comercio</th>
            <th className="px-4 py-3 font-medium">Categoría</th>
            <th className="px-4 py-3 text-right font-medium">Importe</th>
            <th className="px-4 py-3 font-medium">Ticket</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {items.map((it) => (
            <tr key={it.id} className="hover:bg-slate-50/60">
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">{fmtDate(it.expense_date)}</td>
              <td className="max-w-[16rem] truncate px-4 py-3 font-medium text-slate-800">{it.merchant}</td>
              <td className="whitespace-nowrap px-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <CategoryIcon category={it.category} className="h-4 w-4 text-indigo-500" />
                  {CATEGORY_LABELS[it.category]}
                </span>
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                {fmtCurrency(Number(it.amount))}
              </td>
              <td className="px-4 py-2">
                {it.receipt_path ? (
                  <ReceiptThumb path={it.receipt_path} className="h-10 w-10" />
                ) : (
                  <span className="text-xs text-slate-300">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-slate-50">
            <td colSpan={3} className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-slate-500">
              Total
            </td>
            <td className="px-4 py-3 text-right text-base font-bold tabular-nums text-indigo-700">
              {fmtCurrency(batchTotal(items))}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function CategorySubtotals({ items }: { items: ExpenseItem[] }) {
  const totals = new Map<ExpenseCategory, number>();
  for (const it of items) {
    totals.set(it.category, (totals.get(it.category) ?? 0) + Number(it.amount));
  }
  if (totals.size === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h4 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-400">
        Subtotales por categoría
      </h4>
      <ul className="space-y-1.5">
        {[...totals.entries()].map(([cat, total]) => (
          <li key={cat} className="flex items-center justify-between text-sm">
            <span className="inline-flex items-center gap-2 text-slate-600">
              <CategoryIcon category={cat} className="h-4 w-4 text-indigo-500" />
              {CATEGORY_LABELS[cat]}
            </span>
            <span className="font-semibold tabular-nums text-slate-800">{fmtCurrency(total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Timeline de eventos del workflow
// ---------------------------------------------------------------------------

export const ACTION_LABELS: Record<BatchEvent['action'], string> = {
  created: 'Nota creada',
  submitted: 'Enviada a aprobación',
  approved: 'Aprobada por el manager',
  rejected: 'Rechazada',
  paid: 'Marcada como pagada',
  reopened: 'Reabierta para corrección',
};

const ACTION_DOT: Record<BatchEvent['action'], string> = {
  created: 'bg-slate-400',
  submitted: 'bg-amber-400',
  approved: 'bg-blue-500',
  rejected: 'bg-red-500',
  paid: 'bg-green-500',
  reopened: 'bg-slate-400',
};

export function EventsTimeline({ events }: { events: BatchEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-slate-400">Sin actividad registrada.</p>;
  }
  return (
    <ol className="space-y-0">
      {events.map((ev, i) => (
        <li key={ev.id} className="relative flex gap-3 pb-4 last:pb-0">
          {i < events.length - 1 && (
            <span className="absolute left-[5px] top-4 h-full w-px bg-slate-200" aria-hidden />
          )}
          <span className={`mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full ring-2 ring-white ${ACTION_DOT[ev.action]}`} />
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-700">
              {ACTION_LABELS[ev.action]}
              {ev.actor && <span className="font-normal text-slate-500"> — {ev.actor.full_name}</span>}
            </p>
            {ev.detail && <p className="break-words text-xs text-slate-500">{ev.detail}</p>}
            <p className="text-xs text-slate-400">{fmtDateTime(ev.created_at)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
