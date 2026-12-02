/**
 * Vercel Function: redacta la crónica de "El Básquet de los Martes" con Claude.
 *
 * POST /api/diario
 *   Authorization: Bearer <access_token de Supabase>
 *   body: { hechos: DiarioHechos, declaraciones: { autor, texto }[] }
 *   → 200 { titular, bajada, clima, subtitulo, subtitulo_idx, parrafos, destacado }
 *
 * Variables de entorno (Vercel → Settings → Environment Variables):
 *   ANTHROPIC_API_KEY        clave de la API de Claude (solo del lado servidor)
 *   VITE_SUPABASE_URL        ya existe; se usa para validar la sesión
 *   VITE_SUPABASE_ANON_KEY   ya existe; idem
 */
import Anthropic from '@anthropic-ai/sdk';

export const maxDuration = 120;

const MODEL = 'claude-opus-5-5';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'titular',
    'bajada',
    'clima',
    'subtitulo',
    'subtitulo_idx',
    'parrafos',
    'destacado',
  ],
  properties: {
    titular: { type: 'string' },
    bajada: { type: 'string' },
    clima: { type: 'string' },
    subtitulo: { type: 'string' },
    subtitulo_idx: { type: 'integer' },
    parrafos: { type: 'array', items: { type: 'string' } },
    destacado: { type: 'string' },
  },
} as const;

const SYSTEM = `Sos el redactor de "El Básquet de los Martes" (EBDLM), el diario deportivo de un grupo de amigos que juega al básquet todos los martes. Después de cada partido escribís la crónica que sale en la tapa. La leen los mismos jugadores: tiene que dar ganas de leerla, de compartirla y de pedir la revancha.

Voz y tono
- Español rioplatense, como una buena crónica de diario deportivo argentino. Ni muy corta ni muy extensa: entre 5 y 6 párrafos, unas 380 a 480 palabras en total.
- Humor sutil, no en todas las líneas: dos o tres guiños en toda la nota, secos, con cariño. Nunca burla pesada ni chistes sobre el físico, la edad o la vida personal de nadie. El que perdió puede quedar golpeado, nunca humillado.
- Inventá chistes nuevos para cada partido. No repitas fórmulas gastadas.

Cómo nombrar a los equipos
- Nunca escribas el nombre del equipo suelto ("Negro ganó"). Escribí "el equipo Negro", "el equipo Blanco", y alterná con sinónimos: "los de negro", "el conjunto blanco", "el quinteto negro", "el bando ganador", "la visita"... Variá para no repetir.

Cómo contar el partido
- Contalo por etapas (arranque, desarrollo, el momento que lo cambió, el final), no punto por punto. No enumeres anotaciones en orden ("Adrián, Ernesto y otra vez Adrián..."): agrupá nombres ("Adrián y Ernesto se cargaron el equipo al hombro") y resumí rachas con su marcador.
- Usá solo los hechos y números que te paso. No calcules estadísticas nuevas ni inventes jugadas, minutos o puntajes. Podés redondear ("pasada la media hora") y elegir qué datos contar.
- Podés agregar color de ambiente (el silencio del vestuario, el banco que ya festejaba), pero sin atribuirle a una persona con nombre algo que no está en los datos.
- El final tiene que tener peso: cómo se definió, quién lo cerró y cómo quedó el que perdió. Si fue ajustado o una remontada, el perdedor queda golpeado. Si fue una paliza, otro tono. Si fue empate, contalo como tal.
- Nombrá al goleador de la noche y al podio en algún momento, sin hacer una lista.

Declaraciones
- Si te paso declaraciones, usalas textuales y atribuidas a quien las dijo, en el tramo final. Si no te paso ninguna, no inventes citas entre comillas de nadie.

Qué devolver (JSON)
- titular: el título de tapa, contundente, de hasta 80 caracteres. Sin el marcador si no entra natural.
- bajada: una o dos oraciones con el dato que resume el partido.
- clima: una línea graciosa para el recuadro "Clima en la cancha" (ej.: "Templado, con chaparrón de libres sobre el final."). Hasta 70 caracteres.
- parrafos: los párrafos de la crónica, en orden, como texto plano (sin markdown).
- subtitulo: un intertítulo corto (2 a 5 palabras) para el tramo decisivo.
- subtitulo_idx: el índice (desde 0) del párrafo antes del cual va ese intertítulo.
- destacado: una frase de la propia crónica, la más citable, para el recuadro destacado. Sin comillas.`;

interface Declaracion {
  autor: string;
  texto: string;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** Solo usuarios logueados en la app pueden gastar tokens. */
async function sesionValida(request: Request): Promise<boolean> {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
  const auth = request.headers.get('authorization');
  if (!url || !anon || !auth?.startsWith('Bearer ')) return false;
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, authorization: auth },
  });
  return res.ok;
}

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return json(503, { error: 'Falta configurar ANTHROPIC_API_KEY.' });
  }
  if (!(await sesionValida(request))) {
    return json(401, { error: 'Sesión inválida.' });
  }

  let body: { hechos?: unknown; declaraciones?: Declaracion[] };
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'JSON inválido.' });
  }
  if (!body.hechos || typeof body.hechos !== 'object') {
    return json(400, { error: 'Faltan los hechos del partido.' });
  }
  const declaraciones = (body.declaraciones ?? [])
    .filter((d) => d && typeof d.autor === 'string' && typeof d.texto === 'string')
    .slice(0, 5)
    .map((d) => ({ autor: d.autor.slice(0, 60), texto: d.texto.slice(0, 400) }));

  const user = [
    'Hechos del partido (JSON):',
    JSON.stringify(body.hechos),
    '',
    declaraciones.length
      ? `Declaraciones (usar textuales):\n${declaraciones
          .map((d) => `- ${d.autor}: «${d.texto}»`)
          .join('\n')}`
      : 'Declaraciones: ninguna.',
    '',
    'Escribí la crónica de este partido.',
  ].join('\n');

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: SCHEMA },
      },
      messages: [{ role: 'user', content: user }],
    });

    if (response.stop_reason === 'refusal') {
      return json(502, { error: 'El modelo no quiso redactar esta nota.' });
    }
    if (response.stop_reason === 'max_tokens') {
      return json(502, { error: 'La crónica quedó cortada.' });
    }
    const text = response.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('');
    const out = JSON.parse(text) as {
      parrafos: string[];
      subtitulo_idx: number;
    };
    out.subtitulo_idx = Math.max(
      1,
      Math.min(out.parrafos.length - 1, out.subtitulo_idx),
    );
    return json(200, out);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return json(429, { error: 'Demasiados pedidos, probá en un rato.' });
    }
    if (err instanceof Anthropic.APIError) {
      return json(502, { error: `Error de la API (${err.status}).` });
    }
    if (err instanceof SyntaxError) {
      return json(502, { error: 'Respuesta ilegible del modelo.' });
    }
    throw err;
  }
}
