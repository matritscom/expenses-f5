import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ClipboardCheck,
  Landmark,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { supabase } from './lib/supabase';
import type { Profile } from './types';
import Header from './components/Header';
import LoginView from './components/LoginView';
import EmployeeView from './components/EmployeeView';
import ManagerView from './components/ManagerView';
import FinanceView from './components/FinanceView';
import AdminView from './components/AdminView';
import { Spinner } from './components/ui';

type Tab = 'gastos' | 'aprobaciones' | 'finanzas' | 'admin';

const TAB_CONFIG: Record<Tab, { label: string; icon: typeof ReceiptText }> = {
  admin: { label: 'Admin', icon: ShieldCheck },
  aprobaciones: { label: 'Aprobaciones', icon: ClipboardCheck },
  finanzas: { label: 'Finanzas', icon: Landmark },
  gastos: { label: 'Mis gastos', icon: ReceiptText },
};

function tabsForRole(role: Profile['role']): Tab[] {
  switch (role) {
    case 'admin':
      return ['admin', 'aprobaciones', 'finanzas', 'gastos'];
    case 'manager':
      return ['aprobaciones', 'gastos'];
    case 'finanzas':
      return ['finanzas', 'gastos'];
    default:
      return ['gastos'];
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Sesión de Supabase Auth
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setSessionReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Cargar el perfil propio (el trigger de la BD lo crea al registrarse;
  // reintentamos unas veces por si aún no existe justo tras el alta)
  const loadProfile = useCallback(async (userId: string) => {
    setProfileError(null);
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (error) {
        setProfileError(error.message);
        return;
      }
      if (data) {
        setProfile(data as Profile);
        return;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    setProfileError(
      'No se pudo cargar tu perfil. Recarga la página o contacta con el administrador.',
    );
  }, []);

  useEffect(() => {
    if (session?.user) {
      void loadProfile(session.user.id);
    } else {
      setProfile(null);
      setTab(null);
    }
  }, [session?.user?.id, loadProfile]);

  // Pestaña inicial según rol
  useEffect(() => {
    if (profile && !tab) setTab(tabsForRole(profile.role)[0]);
  }, [profile, tab]);

  // Realtime: cualquier cambio en expense_batches refresca las vistas
  useEffect(() => {
    if (!session) return;
    const channel = supabase
      .channel('batches-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_batches' },
        () => setRefreshKey((k) => k + 1),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  const handleLogout = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Cargando…" />
      </div>
    );
  }

  if (!session) return <LoginView />;

  if (profileError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <TriangleAlert className="mx-auto mb-3 h-8 w-8 text-red-500" />
          <p className="text-sm text-red-700">{profileError}</p>
          <button
            onClick={handleLogout}
            className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  if (!profile || !tab) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Cargando tu perfil…" />
      </div>
    );
  }

  const tabs = tabsForRole(profile.role);
  const needsManager = profile.role === 'empleado' && !profile.manager_id;

  return (
    <div className="min-h-screen bg-slate-100 pb-16">
      <Header profile={profile} onLogout={handleLogout} />

      {tabs.length > 1 && (
        <nav className="sticky top-14 z-30 border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
            {tabs.map((t) => {
              const { label, icon: Icon } = TAB_CONFIG[t];
              const active = t === tab;
              return (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <main className="mx-auto max-w-6xl px-4 py-5">
        {needsManager && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Aún no tienes un <strong>manager asignado</strong>. Puedes preparar
              tus notas de gastos, pero un administrador debe asignarte manager
              antes de poder enviarlas a aprobación.
            </p>
          </div>
        )}

        {tab === 'gastos' && (
          <EmployeeView profile={profile} refreshKey={refreshKey} />
        )}
        {tab === 'aprobaciones' && (
          <ManagerView profile={profile} refreshKey={refreshKey} />
        )}
        {tab === 'finanzas' && (
          <FinanceView profile={profile} refreshKey={refreshKey} />
        )}
        {tab === 'admin' && (
          <AdminView profile={profile} refreshKey={refreshKey} />
        )}
      </main>
    </div>
  );
}
