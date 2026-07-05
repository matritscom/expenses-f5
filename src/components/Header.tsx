import { LogOut, Receipt } from 'lucide-react';
import type { Profile, UserRole } from '../types';
import { ROLE_LABELS } from '../types';
import { Avatar } from './ui';

const ROLE_STYLES: Record<UserRole, string> = {
  empleado: 'bg-slate-100 text-slate-600 ring-slate-300',
  manager: 'bg-indigo-100 text-indigo-700 ring-indigo-300',
  finanzas: 'bg-emerald-100 text-emerald-700 ring-emerald-300',
  admin: 'bg-purple-100 text-purple-700 ring-purple-300',
};

export default function Header({
  profile,
  onLogout,
}: {
  profile: Profile;
  onLogout: () => void;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Receipt className="h-4.5 w-4.5" />
          </span>
          <span className="truncate text-lg font-bold tracking-tight text-slate-900">Expenses</span>
        </div>

        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span
            className={`hidden rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset sm:inline-flex ${ROLE_STYLES[profile.role]}`}
          >
            {ROLE_LABELS[profile.role]}
          </span>
          <div className="flex min-w-0 items-center gap-2">
            <Avatar profile={profile} className="h-8 w-8 text-xs" />
            <div className="hidden min-w-0 sm:block">
              <p className="truncate text-sm font-medium leading-tight text-slate-800">
                {profile.full_name}
              </p>
              <p className="truncate text-xs leading-tight text-slate-400">{profile.email}</p>
            </div>
          </div>
          <button
            onClick={onLogout}
            title="Cerrar sesión"
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">Salir</span>
          </button>
        </div>
      </div>
    </header>
  );
}
