// Contrato de datos compartido — refleja el schema de Supabase (supabase/migrations)

export type UserRole = 'empleado' | 'manager' | 'finanzas' | 'admin';

export type BatchStatus =
  | 'borrador'
  | 'pendiente'          // enviado al manager
  | 'rechazado'          // rechazado por manager, vuelve al empleado
  | 'aprobado_manager'   // aprobado, pendiente de finanzas
  | 'pagado';            // procesado por finanzas

export const STATUS_LABELS: Record<BatchStatus, string> = {
  borrador: 'Borrador',
  pendiente: 'Pendiente de aprobación',
  rechazado: 'Rechazado',
  aprobado_manager: 'Aprobado por Manager',
  pagado: 'Procesado / Pagado',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  empleado: 'Empleado',
  manager: 'Manager',
  finanzas: 'Finanzas',
  admin: 'Admin',
};

export type ExpenseCategory =
  | 'alojamiento'
  | 'viaje'
  | 'gasolina'
  | 'desayuno'
  | 'almuerzo'
  | 'cena'
  | 'taxis'
  | 'varios';

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  alojamiento: 'Alojamiento',
  viaje: 'Viaje (avión/tren/rent a car)',
  gasolina: 'Gasolina',
  desayuno: 'Desayuno',
  almuerzo: 'Almuerzo',
  cena: 'Cena',
  taxis: 'Taxis / Transporte',
  varios: 'Varios',
};

// Tabla: profiles (1:1 con auth.users, creada por trigger al registrarse)
export interface Profile {
  id: string;               // uuid = auth.users.id
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: UserRole;
  manager_id: string | null; // uuid del manager asignado (profiles.id)
  department: string | null;
  created_at: string;
}

// Tabla: expense_batches
export interface ExpenseBatch {
  id: string;
  employee_id: string;       // profiles.id
  manager_id: string | null; // manager que debe aprobar (copiado del perfil al enviar)
  department: string | null;
  period: string;            // p.ej. "Julio 2026"
  status: BatchStatus;
  rejection_reason: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  // joins opcionales
  employee?: Profile;
  manager?: Profile;
  items?: ExpenseItem[];
}

// Tabla: expense_items (una línea = un gasto/ticket)
export interface ExpenseItem {
  id: string;
  batch_id: string;
  expense_date: string;      // YYYY-MM-DD
  merchant: string;          // comercio / descripción
  category: ExpenseCategory;
  amount: number;            // EUR
  receipt_path: string | null; // ruta en el bucket 'receipts' de Supabase Storage
  ocr_source: boolean;       // true si lo extrajo el OCR
  created_at: string;
}

// Tabla: batch_events (auditoría del workflow)
export interface BatchEvent {
  id: string;
  batch_id: string;
  actor_id: string | null;
  action: 'created' | 'submitted' | 'approved' | 'rejected' | 'paid' | 'reopened';
  detail: string | null;
  created_at: string;
  actor?: Profile;
}

// Respuesta de la Edge Function ocr-receipt
export interface OcrResult {
  fecha: string;             // YYYY-MM-DD
  comercio: string;
  categoria: ExpenseCategory;
  importe: number;
  simulated: boolean;        // true si no hay GEMINI_API_KEY
}
