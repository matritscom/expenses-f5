// Edge Function: ocr-receipt
// Extrae datos de un ticket/recibo (fecha, comercio, categoría, importe).
// - Con GEMINI_API_KEY: usa Gemini 2.5 Flash (visión) y devuelve simulated: false.
// - Sin la key: devuelve un resultado simulado plausible con simulated: true.
// Contrato de respuesta: OcrResult en src/types.ts.

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const CATEGORIES = [
  "alojamiento",
  "viaje",
  "gasolina",
  "desayuno",
  "almuerzo",
  "cena",
  "taxis",
  "varios",
] as const;

type Categoria = (typeof CATEGORIES)[number];

interface OcrResult {
  fecha: string;
  comercio: string;
  categoria: Categoria;
  importe: number;
  simulated: boolean;
}

// Límite de payload: ~8 MB de base64
const MAX_BASE64_LENGTH = 8 * 1024 * 1024;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

// Resultado simulado cuando no hay GEMINI_API_KEY configurada
const SIMULATED_MERCHANTS: Array<{
  comercio: string;
  categoria: Categoria;
  min: number;
  max: number;
}> = [
  { comercio: "Restaurante Casa Pepe", categoria: "almuerzo", min: 12, max: 45 },
  { comercio: "Hotel NH Madrid Centro", categoria: "alojamiento", min: 80, max: 180 },
  { comercio: "Repsol A-2 Km 34", categoria: "gasolina", min: 40, max: 90 },
  { comercio: "Taxi Radio Teléfono BCN", categoria: "taxis", min: 8, max: 35 },
  { comercio: "Cafetería El Andén", categoria: "desayuno", min: 3, max: 12 },
];

function simulatedResult(): OcrResult {
  const pick =
    SIMULATED_MERCHANTS[Math.floor(Math.random() * SIMULATED_MERCHANTS.length)];
  const importe =
    Math.round((pick.min + Math.random() * (pick.max - pick.min)) * 100) / 100;
  return {
    fecha: today(),
    comercio: pick.comercio,
    categoria: pick.categoria,
    importe,
    simulated: true,
  };
}

const GEMINI_PROMPT = `Eres un auditor de gastos corporativos en España. Analiza la imagen de este ticket o recibo y extrae:
- fecha: fecha del ticket en formato YYYY-MM-DD.
- comercio: nombre del comercio o establecimiento.
- categoria: EXACTAMENTE uno de estos valores: alojamiento, viaje, gasolina, desayuno, almuerzo, cena, taxis, varios. Si dudas, usa "varios".
- importe: importe total en EUR como número (usa punto decimal).
Responde SOLO con el JSON.`;

async function callGemini(
  apiKey: string,
  base64Data: string,
  mimeType: string,
): Promise<Response> {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  return await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: GEMINI_PROMPT },
            { inline_data: { mime_type: mimeType, data: base64Data } },
          ],
        },
      ],
      generationConfig: {
        response_mime_type: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            fecha: { type: "STRING" },
            comercio: { type: "STRING" },
            categoria: { type: "STRING", enum: [...CATEGORIES] },
            importe: { type: "NUMBER" },
          },
          required: ["fecha", "comercio", "categoria", "importe"],
        },
      },
    }),
  });
}

// Valida y normaliza la respuesta de Gemini al contrato OcrResult
function validateExtraction(raw: unknown): OcrResult {
  const obj = (typeof raw === "object" && raw !== null)
    ? raw as Record<string, unknown>
    : {};

  const categoria: Categoria = CATEGORIES.includes(obj.categoria as Categoria)
    ? obj.categoria as Categoria
    : "varios";

  const importeRaw = Number(obj.importe);
  const importe = Number.isFinite(importeRaw) && importeRaw >= 0
    ? Math.round(importeRaw * 100) / 100
    : 0;

  const fecha = typeof obj.fecha === "string" && DATE_RE.test(obj.fecha)
    ? obj.fecha
    : today();

  const comercio =
    typeof obj.comercio === "string" && obj.comercio.trim().length > 0
      ? obj.comercio.trim()
      : "Comercio desconocido";

  return { fecha, comercio, categoria, importe, simulated: false };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Método no permitido. Usa POST." }, 405);
  }

  let payload: { imageBase64?: string; mimeType?: string };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "Body JSON inválido." }, 400);
  }

  const { imageBase64, mimeType } = payload;
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return jsonResponse({ error: "Falta el campo imageBase64." }, 400);
  }
  if (!mimeType || typeof mimeType !== "string") {
    return jsonResponse({ error: "Falta el campo mimeType." }, 400);
  }

  // Quitar prefijo data:...;base64, si viene incluido
  const base64Data = imageBase64.includes(",")
    ? imageBase64.slice(imageBase64.indexOf(",") + 1)
    : imageBase64;

  if (base64Data.length > MAX_BASE64_LENGTH) {
    return jsonResponse(
      { error: "La imagen supera el tamaño máximo permitido (8 MB)." },
      413,
    );
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  if (!apiKey) {
    // Modo demo: sin API key devolvemos un resultado simulado
    return jsonResponse(simulatedResult());
  }

  // Llamada a Gemini con un reintento
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await callGemini(apiKey, base64Data, mimeType);
      if (!res.ok) {
        lastError = `Gemini respondió ${res.status}: ${await res.text()}`;
        continue;
      }
      const data = await res.json();
      const text: string | undefined =
        data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastError = "Gemini no devolvió contenido.";
        continue;
      }
      const extracted = JSON.parse(text);
      return jsonResponse(validateExtraction(extracted));
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return jsonResponse(
    { error: `No se pudo procesar el ticket: ${lastError}` },
    502,
  );
});
