#!/bin/zsh
# Arranca todo el stack de Expenses-v2 en local:
#   ./start.sh          → Colima (Docker) + Supabase + Edge Functions + Vite
#   ./start.sh stop     → para todo
set -e

export PATH="$HOME/.local/share/supabase:$HOME/.local/bin:$HOME/.local/opt/lima/bin:$PATH"
cd "$(dirname "$0")"

if [[ "$1" == "stop" ]]; then
  pkill -f "functions serve" 2>/dev/null || true
  supabase stop
  colima stop
  echo "✅ Todo parado."
  exit 0
fi

# 1. Docker (Colima)
if ! docker info >/dev/null 2>&1; then
  echo "▶ Arrancando Colima (Docker)…"
  colima start --vm-type vz --cpu 2 --memory 4 --disk 30
fi

# 2. Supabase local
if ! curl -s http://127.0.0.1:54321/rest/v1/ >/dev/null 2>&1; then
  echo "▶ Arrancando Supabase local…"
  supabase start
fi

# 3. Edge Functions (OCR) — TMPDIR dentro de $HOME para que Colima pueda montarlo
if ! pgrep -f "functions serve" >/dev/null; then
  echo "▶ Sirviendo Edge Functions (ocr-receipt)…"
  mkdir -p "$HOME/.cache/supatmp"
  (TMPDIR="$HOME/.cache/supatmp" supabase functions serve --env-file .env > /tmp/expenses-functions.log 2>&1 &)
  sleep 5
fi

# 4. Frontend
echo "▶ Arrancando la app en http://localhost:5173"
npm run dev
