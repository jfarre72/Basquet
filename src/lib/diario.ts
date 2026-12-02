/**
 * "El Básquet de los Martes" — el diario de cada partido.
 *
 * - Los números (gráfico, podio, planillas, datos de color) se calculan
 *   siempre desde las jugadas guardadas: no cuestan nada y nunca se
 *   desactualizan.
 * - El texto (titular, crónica) lo redacta Claude vía /api/diario y se guarda
 *   en `match_reports`. Si la API no está disponible, se usa una crónica de
 *   plantilla para que el diario salga igual.
 */
import { PLAYERS_BY_ID } from '../data/players';
import type { TeamId } from '../types';
import type { DbHistoric, DbPlay } from './queries';
import { supabase } from './supabase';

export type Winner = TeamId | 'tie';

export interface DiarioPlay {
  /** Minuto con decimales (para el gráfico). */
  t: number;
  /** Minuto entero, tal como lo registró la app. */
  minute: number;
  team: TeamId;
  playerId: number;
  name: string;
  pts: 1 | 2 | 3;
  /** Marcador acumulado después de la jugada. */
  a: number;
  b: number;
}

export interface DiarioPlayer {
  playerId: number;
  name: string;
  team: TeamId;
  singles: number;
  doubles: number;
  triples: number;
  pts: number;
}

export interface Racha {
  team: TeamId;
  pts: number;
  desde: number;
  hasta: number;
  /** Marcador cuando arrancó la racha (A-B). */
  inicio: [number, number];
  fin: [number, number];
}

export interface DiarioData {
  matchId: string;
  playedAt: string;
  names: Record<TeamId, string>;
  scoreA: number;
  scoreB: number;
  winner: Winner;
  plays: DiarioPlay[];
  players: DiarioPlayer[];
  leadChanges: number;
  ties: number;
  /** Jugadas en las que iba ganando cada equipo. */
  leadPlays: Record<TeamId, number>;
  maxLead: Record<TeamId, { d: number; a: number; b: number; minute: number } | null>;
  /** Mejor racha sin respuesta de cada equipo. */
  bestRun: Record<TeamId, Racha | null>;
  /** Racha final del ganador (desde el último punto del perdedor). */
  finalRun: Racha | null;
  shots: Record<TeamId, { singles: number; doubles: number; triples: number }>;
  /** Jugada que dejó al ganador arriba para siempre. */
  decisive: DiarioPlay | null;
  duration: number;
}

export interface DiarioTexto {
  titular: string;
  bajada: string;
  clima: string;
  subtitulo: string;
  subtitulo_idx: number;
  parrafos: string[];
  destacado: string;
}

export interface Declaracion {
  autor: string;
  texto: string;
}

export interface DiarioReport extends DiarioTexto {
  match_id: string;
  declaraciones: Declaracion[];
  origen: 'ia' | 'plantilla';
}

const other = (t: TeamId): TeamId => (t === 'A' ? 'B' : 'A');

/* ------------------------------------------------------------------ */
/* Cálculos                                                            */
/* ------------------------------------------------------------------ */

export function buildDiarioData(match: DbHistoric, rawPlays: DbPlay[]): DiarioData {
  const sorted = [...rawPlays].sort(
    (x, y) => Date.parse(x.ts) - Date.parse(y.ts),
  );
  // Inicio del reloj de la app: el `minute` de cada jugada es
  // floor((ts - inicio) / 60s), así que el inicio es ≤ ts - minute·60s.
  const start = sorted.length
    ? Math.min(...sorted.map((p) => Date.parse(p.ts) - p.minute * 60000))
    : 0;

  let a = 0;
  let b = 0;
  const plays: DiarioPlay[] = sorted.map((p) => {
    const pts = p.points as 1 | 2 | 3;
    if (p.team === 'A') a += pts;
    else b += pts;
    return {
      t: Math.max(p.minute, (Date.parse(p.ts) - start) / 60000),
      minute: p.minute,
      team: p.team,
      playerId: p.player_id,
      name: PLAYERS_BY_ID[p.player_id]?.name ?? `#${p.player_id}`,
      pts,
      a,
      b,
    };
  });

  const scoreA = plays.length ? a : (match.score_a ?? 0);
  const scoreB = plays.length ? b : (match.score_b ?? 0);
  const winner: Winner = scoreA > scoreB ? 'A' : scoreB > scoreA ? 'B' : 'tie';

  // Jugadores
  const byId = new Map<number, DiarioPlayer>();
  for (const p of plays) {
    const s =
      byId.get(p.playerId) ??
      ({
        playerId: p.playerId,
        name: p.name,
        team: p.team,
        singles: 0,
        doubles: 0,
        triples: 0,
        pts: 0,
      } satisfies DiarioPlayer);
    if (p.pts === 1) s.singles++;
    else if (p.pts === 2) s.doubles++;
    else s.triples++;
    s.pts += p.pts;
    byId.set(p.playerId, s);
  }
  const players = [...byId.values()].sort(
    (x, y) => y.pts - x.pts || x.name.localeCompare(y.name),
  );

  // Liderazgo
  let prev = 0;
  let leadChanges = 0;
  let ties = 0;
  const leadPlays = { A: 0, B: 0 };
  const maxLead: DiarioData['maxLead'] = { A: null, B: null };
  for (const p of plays) {
    const d = p.a - p.b;
    if (d === 0) ties++;
    if (prev && d && d > 0 !== prev > 0) leadChanges++;
    if (d) prev = d;
    if (d > 0) leadPlays.A++;
    if (d < 0) leadPlays.B++;
    const team: TeamId = d > 0 ? 'A' : 'B';
    const abs = Math.abs(d);
    if (abs > 0 && abs > (maxLead[team]?.d ?? 0)) {
      maxLead[team] = { d: abs, a: p.a, b: p.b, minute: p.minute };
    }
  }

  // Rachas sin respuesta
  const runs: Racha[] = [];
  let cur: Racha | null = null;
  let before: [number, number] = [0, 0];
  for (const p of plays) {
    if (cur && cur.team === p.team) {
      cur.pts += p.pts;
      cur.hasta = p.minute;
      cur.fin = [p.a, p.b];
    } else {
      if (cur) runs.push(cur);
      cur = {
        team: p.team,
        pts: p.pts,
        desde: p.minute,
        hasta: p.minute,
        inicio: before,
        fin: [p.a, p.b],
      };
    }
    before = [p.a, p.b];
  }
  if (cur) runs.push(cur);
  const best = (t: TeamId) =>
    runs.filter((r) => r.team === t).sort((x, y) => y.pts - x.pts)[0] ?? null;
  const finalRun =
    winner !== 'tie' && runs.length && runs[runs.length - 1].team === winner
      ? runs[runs.length - 1]
      : null;

  const shots = {
    A: { singles: 0, doubles: 0, triples: 0 },
    B: { singles: 0, doubles: 0, triples: 0 },
  };
  for (const p of players) {
    shots[p.team].singles += p.singles;
    shots[p.team].doubles += p.doubles;
    shots[p.team].triples += p.triples;
  }

  // Jugada decisiva: la última que puso al ganador adelante.
  let decisive: DiarioPlay | null = null;
  if (winner !== 'tie') {
    for (let i = plays.length - 1; i >= 0; i--) {
      const p = plays[i];
      const prevD = i ? plays[i - 1].a - plays[i - 1].b : 0;
      const lead = (d: number) => (winner === 'A' ? d > 0 : d < 0);
      if (lead(p.a - p.b) && !lead(prevD)) {
        decisive = p;
        break;
      }
    }
  }

  return {
    matchId: match.id,
    playedAt: match.played_at,
    names: { A: match.team_a_name, B: match.team_b_name },
    scoreA,
    scoreB,
    winner,
    plays,
    players,
    leadChanges,
    ties,
    leadPlays,
    maxLead,
    bestRun: { A: best('A'), B: best('B') },
    finalRun,
    shots,
    decisive,
    duration: plays.length ? Math.ceil(plays[plays.length - 1].t) : 0,
  };
}

/** Resumen compacto para el prompt: solo hechos, nada para interpretar. */
export function hechosParaPrompt(d: DiarioData) {
  const nm = (t: TeamId) => `equipo ${d.names[t]}`;
  return {
    fecha: d.playedAt.slice(0, 10),
    equipos: { A: nm('A'), B: nm('B') },
    resultado: {
      [nm('A')]: d.scoreA,
      [nm('B')]: d.scoreB,
      ganador: d.winner === 'tie' ? 'empate' : nm(d.winner),
    },
    duracion_min: d.duration,
    cambios_de_lider: d.leadChanges,
    empates_en_el_partido: d.ties,
    jugadas_totales: d.plays.length,
    jugadas_arriba: { [nm('A')]: d.leadPlays.A, [nm('B')]: d.leadPlays.B },
    maxima_ventaja: (['A', 'B'] as const).map((t) => ({
      equipo: nm(t),
      ventaja: d.maxLead[t]?.d ?? 0,
      marcador: d.maxLead[t] ? `${d.maxLead[t]!.a}-${d.maxLead[t]!.b}` : null,
      minuto: d.maxLead[t]?.minute ?? null,
    })),
    mejor_racha: (['A', 'B'] as const)
      .map((t) => d.bestRun[t])
      .filter(Boolean)
      .map((r) => ({
        equipo: nm(r!.team),
        parcial: `${r!.pts}-0`,
        minutos: `${r!.desde} a ${r!.hasta}`,
        marcador: `de ${r!.inicio.join('-')} a ${r!.fin.join('-')}`,
      })),
    racha_final_del_ganador: d.finalRun
      ? {
          parcial: `${d.finalRun.pts}-0`,
          minutos: `${d.finalRun.desde} a ${d.finalRun.hasta}`,
          marcador: `de ${d.finalRun.inicio.join('-')} a ${d.finalRun.fin.join('-')}`,
        }
      : null,
    jugada_decisiva: d.decisive
      ? {
          minuto: d.decisive.minute,
          jugador: d.decisive.name,
          tipo: tipo(d.decisive.pts),
          marcador: `${d.decisive.a}-${d.decisive.b}`,
        }
      : null,
    tiros_por_equipo: (['A', 'B'] as const).map((t) => ({
      equipo: nm(t),
      libres: d.shots[t].singles,
      dobles: d.shots[t].doubles,
      triples: d.shots[t].triples,
    })),
    jugadores: d.players.map((p) => ({
      nombre: p.name,
      equipo: nm(p.team),
      puntos: p.pts,
      libres: p.singles,
      dobles: p.doubles,
      triples: p.triples,
    })),
    jugada_a_jugada: d.plays.map(
      (p) => `${p.minute}' ${p.name} (${d.names[p.team]}) ${tipo(p.pts)} → ${p.a}-${p.b}`,
    ),
  };
}

const tipo = (pts: number) => (pts === 1 ? 'libre' : pts === 2 ? 'doble' : 'triple');

/* ------------------------------------------------------------------ */
/* Crónica de respaldo (sin IA)                                        */
/* ------------------------------------------------------------------ */

export function cronicaPlantilla(d: DiarioData): DiarioTexto {
  const nm = (t: TeamId) => `el equipo ${d.names[t]}`;
  const top = d.players[0];
  const podio = d.players.slice(0, 3);
  if (d.winner === 'tie') {
    return {
      titular: `Nadie se fue conforme: empate ${d.scoreA} a ${d.scoreB}`,
      bajada: `${cap(nm('A'))} y ${nm('B')} igualaron en un partido con ${d.leadChanges} cambios de líder.`,
      clima: 'Nublado, con reparto de puntos.',
      subtitulo: 'Todo igual',
      subtitulo_idx: 1,
      parrafos: [
        `${cap(nm('A'))} y ${nm('B')} terminaron ${d.scoreA} a ${d.scoreB} después de ${d.duration} minutos de juego.`,
        top
          ? `${top.name} fue el goleador de la noche con ${top.pts} puntos.`
          : 'No hubo goleador destacado.',
        'El martes que viene se desempata.',
      ],
      destacado: 'El martes que viene se desempata.',
    };
  }
  const w = d.winner;
  const l = other(w);
  const ws = w === 'A' ? d.scoreA : d.scoreB;
  const ls = w === 'A' ? d.scoreB : d.scoreA;
  const remontada = (d.maxLead[l]?.d ?? 0) >= 6;
  const parrafos = [
    `${cap(nm(w))} le ganó ${ws} a ${ls} a ${nm(l)} en un partido que duró ${d.duration} minutos y tuvo ${d.leadChanges} cambios de líder.`,
    remontada
      ? `Los de ${d.names[l].toLowerCase()} llegaron a sacar ${d.maxLead[l]!.d} de ventaja (${d.maxLead[l]!.a}-${d.maxLead[l]!.b}, minuto ${d.maxLead[l]!.minute}), pero no les alcanzó.`
      : `${cap(nm(w))} manejó el trámite y llegó a estar ${d.maxLead[w]?.d ?? 0} arriba.`,
    d.finalRun
      ? `El cierre fue un ${d.finalRun.pts} a 0 de los de ${d.names[w].toLowerCase()}, que terminaron de definir el partido.`
      : `El partido se definió en los últimos minutos.`,
    `Podio de la noche: ${podio.map((p) => `${p.name} (${p.pts})`).join(', ')}.`,
  ];
  return {
    titular: `${cap(nm(w))} se quedó con el martes: ${ws} a ${ls}`,
    bajada: `${cap(nm(w))} venció a ${nm(l)}${top ? ` y ${top.name} fue el goleador con ${top.pts} puntos` : ''}.`,
    clima: 'Templado, con lluvia de dobles.',
    subtitulo: 'El cierre',
    subtitulo_idx: 2,
    parrafos,
    destacado: parrafos[2],
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ------------------------------------------------------------------ */
/* Supabase + API                                                      */
/* ------------------------------------------------------------------ */

export async function fetchDiarioSource(
  matchId: string,
): Promise<{ match: DbHistoric; plays: DbPlay[] }> {
  if (!supabase) throw new Error('La app no está conectada a Supabase.');
  const [mRes, pRes] = await Promise.all([
    supabase
      .from('matches')
      .select(
        'id, played_at, finished_at, team_a_name, team_b_name, score_a, score_b, winner, partial',
      )
      .eq('id', matchId)
      .single(),
    supabase
      .from('plays')
      .select('match_id, ts, minute, team, player_id, shot_type, points')
      .eq('match_id', matchId)
      .order('ts', { ascending: true }),
  ]);
  if (mRes.error) throw mRes.error;
  if (pRes.error) throw pRes.error;
  return { match: mRes.data as DbHistoric, plays: (pRes.data ?? []) as DbPlay[] };
}

export async function fetchReport(matchId: string): Promise<DiarioReport | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('match_reports')
    .select(
      'match_id, titular, bajada, clima, subtitulo, subtitulo_idx, parrafos, destacado, declaraciones, origen',
    )
    .eq('match_id', matchId)
    .maybeSingle();
  if (error) {
    // Tabla todavía no creada (falta correr supabase/match-reports.sql).
    if (error.code === '42P01' || error.code === 'PGRST205') return null;
    throw error;
  }
  return (data as DiarioReport | null) ?? null;
}

async function saveReport(report: DiarioReport): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('match_reports')
    .upsert({ ...report, updated_at: new Date().toISOString() });
  if (error && error.code !== '42P01' && error.code !== 'PGRST205') throw error;
}

/** Pide la crónica a /api/diario; si falla, devuelve la de plantilla. */
async function redactar(
  data: DiarioData,
  declaraciones: Declaracion[],
): Promise<{ texto: DiarioTexto; origen: DiarioReport['origen'] }> {
  try {
    const token = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token
      : undefined;
    const res = await fetch('/api/diario', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ hechos: hechosParaPrompt(data), declaraciones }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const texto = (await res.json()) as DiarioTexto;
    if (!texto?.titular || !Array.isArray(texto.parrafos)) {
      throw new Error('Respuesta incompleta');
    }
    return { texto, origen: 'ia' };
  } catch (e) {
    console.warn('No se pudo redactar con IA, uso plantilla:', e);
    return { texto: cronicaPlantilla(data), origen: 'plantilla' };
  }
}

/** Genera (o regenera) la crónica de un partido y la guarda. */
export async function generarDiario(
  data: DiarioData,
  declaraciones: Declaracion[] = [],
): Promise<DiarioReport> {
  const { texto, origen } = await redactar(data, declaraciones);
  const report: DiarioReport = {
    ...texto,
    match_id: data.matchId,
    declaraciones,
    origen,
  };
  await saveReport(report);
  return report;
}

/** Para llamar al finalizar un partido: genera el diario si todavía no existe. */
export async function ensureDiario(matchId: string): Promise<void> {
  if (await fetchReport(matchId)) return;
  const { match, plays } = await fetchDiarioSource(matchId);
  if (plays.length === 0) return;
  await generarDiario(buildDiarioData(match, plays));
}
