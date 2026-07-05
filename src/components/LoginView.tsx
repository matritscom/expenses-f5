import { useState, type FormEvent } from 'react';
import { ChevronDown, Loader2, MailCheck, Receipt } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ErrorBanner } from './ui';

function GoogleLogo() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export default function LoginView() {
  const [error, setError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function signInWithGoogle() {
    setError(null);
    setGoogleLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      setError(error.message);
      setGoogleLoading(false);
    }
  }

  async function sendMagicLink(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    setSending(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setSending(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="rounded-2xl bg-white p-8 shadow-lg shadow-slate-200/60 ring-1 ring-slate-100">
          <div className="mb-6 flex flex-col items-center text-center">
            <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-200">
              <Receipt className="h-7 w-7" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Expenses</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              Gestión de notas de gastos para tu empresa: fotografía tus tickets, el OCR extrae los
              datos, tu manager aprueba y finanzas paga. Todo en un solo sitio.
            </p>
          </div>

          {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

          <button
            onClick={signInWithGoogle}
            disabled={googleLoading}
            className="flex w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          >
            {googleLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleLogo />}
            Continuar con Google
          </button>

          <div className="mt-6 border-t border-slate-100 pt-4">
            <button
              onClick={() => setDevOpen((o) => !o)}
              className="flex w-full items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-400 hover:text-slate-600"
            >
              Acceso de desarrollo
              <ChevronDown
                className={`h-4 w-4 transition-transform ${devOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {devOpen && (
              <div className="mt-4">
                {sent ? (
                  <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
                    <MailCheck className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-medium">Enlace enviado a {email}</p>
                      <p className="mt-1 text-xs text-green-600">
                        Revisa tu bandeja de entrada y haz clic en el enlace mágico.
                      </p>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={sendMagicLink} className="space-y-3">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="tu@email.com"
                      className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                    />
                    <button
                      type="submit"
                      disabled={sending}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {sending && <Loader2 className="h-4 w-4 animate-spin" />}
                      Enviar enlace mágico
                    </button>
                  </form>
                )}
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  En desarrollo local el email aparece en Mailpit:{' '}
                  <a
                    href="http://localhost:54324"
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-500 underline hover:text-indigo-700"
                  >
                    http://localhost:54324
                  </a>
                </p>
              </div>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-slate-400">
          Los nuevos usuarios entran como Empleado. El primer usuario registrado es Admin.
        </p>
      </div>
    </div>
  );
}
