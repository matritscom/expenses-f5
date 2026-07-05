# Expenses v2 — Gestión de notas de gastos

Reescritura completa del sistema [matritscom/Expenses](https://github.com/matritscom/Expenses) con base de datos real, seguridad por roles y experiencia móvil para subir tickets.

## Qué hace

- **Empleado (móvil)**: fotografía o sube el ticket → el OCR (Gemini) extrae fecha, comercio, categoría e importe → revisa, guarda y envía la nota a su manager.
- **Manager (web)**: bandeja de pendientes, detalle con tickets y subtotales, aprueba o rechaza con comentario obligatorio.
- **Finanzas (web)**: procesa las notas aprobadas, marca como pagadas y exporta CSV.
- **Admin (web)**: panel de control con métricas, gestión de usuarios (roles y asignación de manager) y registro de actividad.

Flujo: `Borrador → Pendiente → Aprobado por Manager → Pagado` (con rechazo → corrección → reenvío). Cada transición queda auditada en `batch_events`.

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19 + Vite + Tailwind CSS 4 + TypeScript |
| Backend | Supabase (Postgres + RLS, Auth, Storage, Realtime, Edge Functions) |
| OCR | Edge Function `ocr-receipt` con Gemini 2.5 Flash (simulado si no hay API key) |
| Auth | Google OAuth vía Supabase Auth (magic link como acceso de desarrollo) |
| Docker local | Colima (sin Docker Desktop) |

## Arrancar en local

```bash
./start.sh        # levanta Docker, Supabase, Edge Functions y la app
./start.sh stop   # para todo
```

App: http://localhost:5173 · Supabase Studio: http://localhost:54323 · Mailpit (emails de dev): http://localhost:54324

### Acceso en desarrollo (sin credenciales de Google)

En la pantalla de login abre **"Acceso de desarrollo"**, escribe un email y pulsa enviar: el enlace mágico aparece en Mailpit (http://localhost:54324). El **primer usuario registrado** (y `matritscom@gmail.com`) entra como **Admin**; el resto como Empleado hasta que el admin les asigne rol y manager.

Usuarios de prueba ya creados (contraseña `test1234`, login vía consola o Studio):
`matritscom@gmail.com` (admin) · `manager@test.com` · `finanzas@test.com` · `empleado@test.com`

### Activar login real con Google

1. En [Google Cloud Console](https://console.cloud.google.com/apis/credentials) crea un **OAuth Client ID** (tipo Web).
2. Authorized redirect URI: `http://127.0.0.1:54321/auth/v1/callback`
3. Copia el Client ID y el Secret en `.env`:
   ```
   SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=xxx.apps.googleusercontent.com
   SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=GOCSPX-...
   ```
4. `supabase stop && supabase start` para recargar la config.

### Activar OCR real (Gemini)

Añade tu key a `.env` (`GEMINI_API_KEY=...`) y reinicia las Edge Functions (`./start.sh`). Sin key, el OCR devuelve resultados simulados marcados con el badge ámbar "OCR simulado".

## Seguridad (mejoras sobre la versión original)

- Sin contraseñas propias: solo Google OAuth (y magic link en dev). La versión original guardaba contraseñas en texto plano.
- **Row Level Security** en todas las tablas: cada rol solo ve lo que le corresponde; probado que un no-manager no puede aprobar.
- Transiciones de estado solo vía **RPCs SECURITY DEFINER** con validación de rol, propiedad y estado actual (+ `FOR UPDATE` contra race conditions).
- Campos sensibles (`role`, `manager_id`, `status`) protegidos por triggers: ni siquiera el dueño puede tocarlos directamente.
- Tickets en bucket **privado** de Storage con acceso por carpeta de usuario y URLs firmadas temporales.
- Auditoría completa de cada acción del workflow con autor y timestamp.
- Realtime en lugar de polling cada 6 segundos.

## Estructura

```
supabase/
  migrations/           # schema, RLS, RPCs, storage, grants
  functions/ocr-receipt # Edge Function OCR (Gemini / simulado)
  config.toml           # config local (Google OAuth, analytics off)
src/
  App.tsx               # sesión, navegación por rol, realtime
  types.ts              # contrato de datos (refleja el schema)
  components/           # LoginView, EmployeeView (móvil), ManagerView,
                        # FinanceView, AdminView, Header, ui
```

## Notas de entorno (este Mac)

- Docker corre con **Colima** (`~/.local/bin/colima`), no Docker Desktop.
- CLI de Supabase en `~/.local/share/supabase/` (los dos binarios deben ir juntos).
- `supabase functions serve` necesita `TMPDIR` dentro de `$HOME` (Colima no monta `/var/folders`); `start.sh` ya lo hace.
