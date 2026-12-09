import { supabase } from './supabase';

const PAGE_SIZE = 1000;

/** Supabase devuelve como máximo 1000 filas por consulta: pagina hasta traer
 *  todas para que las estadísticas no queden cortadas. */
async function fetchAllRows<T>(
  table: string,
  columns: string,
  order: { column: string; ascending?: boolean }[] = [
    { column: 'match_id' },
    { column: 'player_id' },
  ],
): Promise<T[]> {
  if (!supabase) return [];
  const out: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase.from(table).select(columns);
    for (const o of order) {
      query = query.order(o.column, { ascending: o.ascending ?? true });
    }
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
  }
}

/** Trae match_players con dobles/triples/libres. Si la base todavía no tiene
 *  la columna `singles` (falta correr supabase/singles.sql), reintenta sin ella
 *  para que la app siga funcionando. */
async function fetchMatchPlayers(baseColumns: string): Promise<DbMatchPlayer[]> {
  try {
    return await fetchAllRows<DbMatchPlayer>(
      'match_players',
      `${baseColumns}, singles, doubles, triples`,
    );
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code !== '42703' && code !== 'PGRST204') throw err;
    return fetchAllRows<DbMatchPlayer>(
      'match_players',
      `${baseColumns}, doubles, triples`,
    );
  }
}

export interface DbMatch {
  id: string;
  played_at: string;
  team_a_name?: string | null;
  team_b_name?: string | null;
  score_a?: number | null;
  score_b?: number | null;
  winner?: 'A' | 'B' | 'tie' | null;
  partial?: boolean | null;
}

export interface DbMatchPlayer {
  match_id: string;
  player_id: number;
  team?: 'A' | 'B' | null;
  outcome: 'Gana' | 'Pierde' | 'Empate' | null;
  points: number | null;
  /** Libres (1 punto). null en filas viejas / si la columna no existe. */
  singles?: number | null;
  doubles: number | null;
  triples: number | null;
}

export interface DbPlay {
  match_id: string;
  ts: string;
  minute: number;
  team: 'A' | 'B';
  player_id: number;
  shot_type: 'single' | 'double' | 'triple';
  points: number;
}

export async function fetchSeasonData(): Promise<{
  matches: DbMatch[];
  matchPlayers: DbMatchPlayer[];
}> {
  if (!supabase) {
    return { matches: [], matchPlayers: [] };
  }
  const [matchesRes, mpRes] = await Promise.all([
    supabase.from('matches').select('id, played_at'),
    fetchMatchPlayers('match_id, player_id, outcome, points'),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  return {
    matches: (matchesRes.data ?? []) as DbMatch[],
    matchPlayers: mpRes,
  };
}

export interface DbDraft {
  id: string;
  name: string | null;
  team_a_name: string;
  team_b_name: string;
  team_a_ids: number[];
  team_b_ids: number[];
  play_date: string | null;
  created_at: string;
}

export interface DraftInput {
  name: string | null;
  team_a_name: string;
  team_b_name: string;
  team_a_ids: number[];
  team_b_ids: number[];
  play_date: string | null;
}

export async function fetchDrafts(): Promise<DbDraft[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('match_drafts')
    .select('id, name, team_a_name, team_b_name, team_a_ids, team_b_ids, play_date, created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as DbDraft[];
}

export async function createDraft(input: DraftInput): Promise<DbDraft> {
  if (!supabase) throw new Error('Sin conexión a Supabase.');
  const { data, error } = await supabase
    .from('match_drafts')
    .insert(input)
    .select('id, name, team_a_name, team_b_name, team_a_ids, team_b_ids, play_date, created_at')
    .single();
  if (error) throw error;
  return data as DbDraft;
}

export async function updateDraft(
  id: string,
  input: DraftInput,
): Promise<DbDraft> {
  if (!supabase) throw new Error('Sin conexión a Supabase.');
  const { data, error } = await supabase
    .from('match_drafts')
    .update(input)
    .eq('id', id)
    .select('id, name, team_a_name, team_b_name, team_a_ids, team_b_ids, play_date, created_at')
    .single();
  if (error) throw error;
  return data as DbDraft;
}

export async function deleteDraft(id: string): Promise<void> {
  if (!supabase) throw new Error('Sin conexión a Supabase.');
  const { error } = await supabase.from('match_drafts').delete().eq('id', id);
  if (error) throw error;
}

export interface DbHistoric {
  id: string;
  played_at: string;
  finished_at: string | null;
  team_a_name: string;
  team_b_name: string;
  score_a: number | null;
  score_b: number | null;
  winner: 'A' | 'B' | 'tie' | null;
  partial: boolean;
}

export async function fetchAllPlays(): Promise<{
  plays: DbPlay[];
  matches: DbMatch[];
}> {
  if (!supabase) return { plays: [], matches: [] };
  const [pRes, mRes] = await Promise.all([
    fetchAllRows<DbPlay>(
      'plays',
      'match_id, ts, minute, team, player_id, shot_type, points',
      [{ column: 'ts', ascending: false }, { column: 'id' }],
    ),
    supabase
      .from('matches')
      .select('id, played_at, team_a_name, team_b_name'),
  ]);
  if (mRes.error) throw mRes.error;
  return {
    plays: pRes,
    matches: (mRes.data ?? []) as DbMatch[],
  };
}

export async function fetchResultados(): Promise<{
  matches: DbHistoric[];
  matchPlayers: DbMatchPlayer[];
}> {
  if (!supabase) return { matches: [], matchPlayers: [] };
  const [mRes, mpRes] = await Promise.all([
    supabase
      .from('matches')
      .select(
        'id, played_at, finished_at, team_a_name, team_b_name, score_a, score_b, winner, partial',
      )
      .order('played_at', { ascending: false }),
    fetchMatchPlayers('match_id, player_id, team, outcome, points'),
  ]);
  if (mRes.error) throw mRes.error;
  return {
    matches: (mRes.data ?? []) as DbHistoric[],
    matchPlayers: mpRes,
  };
}

export async function fetchHistoricos(): Promise<DbHistoric[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('matches')
    .select(
      'id, played_at, finished_at, team_a_name, team_b_name, score_a, score_b, winner, partial',
    )
    .order('played_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as DbHistoric[];
}

// ===== Caja (movimientos de plata) =====

export interface DbCajaMovimiento {
  id: string;
  fecha: string;
  jugadores: number;
  precio: number;
  recaudado: number;
  pagado: number;
  created_at: string;
}

export interface CajaMovimientoInput {
  fecha: string;
  jugadores: number;
  precio: number;
  recaudado: number;
  pagado: number;
}

/** Saldo inicial seteado desde la base (por defecto $15000). */
export async function fetchSaldoInicial(): Promise<number> {
  if (!supabase) return 15000;
  const { data, error } = await supabase
    .from('caja_config')
    .select('saldo_inicial')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  return Number(data?.saldo_inicial ?? 15000);
}

export async function fetchCajaMovimientos(): Promise<DbCajaMovimiento[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('caja_movimientos')
    .select('id, fecha, jugadores, precio, recaudado, pagado, created_at')
    .order('fecha', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((m) => {
    const row = m as DbCajaMovimiento;
    return {
      ...row,
      jugadores: Number(row.jugadores),
      precio: Number(row.precio),
      recaudado: Number(row.recaudado),
      pagado: Number(row.pagado),
    };
  });
}

export async function addCajaMovimiento(
  input: CajaMovimientoInput,
): Promise<DbCajaMovimiento> {
  if (!supabase) throw new Error('Sin conexión a Supabase.');
  const { data, error } = await supabase
    .from('caja_movimientos')
    .insert(input)
    .select('id, fecha, jugadores, precio, recaudado, pagado, created_at')
    .single();
  if (error) throw error;
  const row = data as DbCajaMovimiento;
  return {
    ...row,
    jugadores: Number(row.jugadores),
    precio: Number(row.precio),
    recaudado: Number(row.recaudado),
    pagado: Number(row.pagado),
  };
}

export async function deleteCajaMovimiento(id: string): Promise<void> {
  if (!supabase) throw new Error('Sin conexión a Supabase.');
  const { error } = await supabase.from('caja_movimientos').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchIndicadoresData(): Promise<{
  matches: DbMatch[];
  matchPlayers: DbMatchPlayer[];
  plays: DbPlay[];
}> {
  if (!supabase) return { matches: [], matchPlayers: [], plays: [] };
  const [matchesRes, mpRes, playsRes] = await Promise.all([
    supabase
      .from('matches')
      .select('id, played_at, team_a_name, team_b_name, score_a, score_b, winner, partial'),
    fetchMatchPlayers('match_id, player_id, team, outcome, points'),
    fetchAllRows<DbPlay>(
      'plays',
      'match_id, ts, minute, team, player_id, shot_type, points',
      [{ column: 'id' }],
    ),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  return {
    matches: (matchesRes.data ?? []) as DbMatch[],
    matchPlayers: mpRes,
    plays: playsRes,
  };
}

export interface MatchPointsEdit {
  player_id: number;
  team: 'A' | 'B';
  singles: number;
  doubles: number;
  triples: number;
}

/** Corrige a mano los puntos de un partido ya jugado: actualiza libres,
 *  dobles y triples de cada jugador, recalcula sus puntos y su resultado
 *  (Gana/Pierde/Empate), y el marcador y ganador del partido. */
export async function updateMatchPoints(
  matchId: string,
  edits: MatchPointsEdit[],
): Promise<{ match: Pick<DbHistoric, 'score_a' | 'score_b' | 'winner'>; players: DbMatchPlayer[] }> {
  if (!supabase) throw new Error('La app no está conectada a Supabase.');
  const db = supabase;

  const pts = (e: MatchPointsEdit) => e.singles + e.doubles * 2 + e.triples * 3;
  const score_a = edits.filter((e) => e.team === 'A').reduce((n, e) => n + pts(e), 0);
  const score_b = edits.filter((e) => e.team === 'B').reduce((n, e) => n + pts(e), 0);
  const winner: 'A' | 'B' | 'tie' =
    score_a > score_b ? 'A' : score_b > score_a ? 'B' : 'tie';
  const outcomeOf = (team: 'A' | 'B') =>
    winner === 'tie' ? 'Empate' : winner === team ? 'Gana' : 'Pierde';

  const players: DbMatchPlayer[] = edits.map((e) => ({
    match_id: matchId,
    player_id: e.player_id,
    team: e.team,
    outcome: outcomeOf(e.team),
    points: pts(e),
    singles: e.singles,
    doubles: e.doubles,
    triples: e.triples,
  }));

  const updateRows = async (withSingles: boolean) => {
    const results = await Promise.all(
      players.map((p) =>
        db
          .from('match_players')
          .update({
            outcome: p.outcome,
            points: p.points,
            doubles: p.doubles,
            triples: p.triples,
            ...(withSingles ? { singles: p.singles } : {}),
          })
          .eq('match_id', matchId)
          .eq('player_id', p.player_id),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw failed.error;
  };

  try {
    await updateRows(true);
  } catch (err) {
    // Base sin la columna `singles` (falta correr supabase/singles.sql).
    const code = (err as { code?: string } | null)?.code;
    if (code !== '42703' && code !== 'PGRST204') throw err;
    await updateRows(false);
  }

  const { error } = await db
    .from('matches')
    .update({ score_a, score_b, winner })
    .eq('id', matchId);
  if (error) throw error;

  return { match: { score_a, score_b, winner }, players };
}

export interface DbPlayRow extends DbPlay {
  id: string;
}

/** Jugadas de un partido, con id, en orden cronológico. */
export async function fetchMatchPlays(matchId: string): Promise<DbPlayRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('plays')
    .select('id, match_id, ts, minute, team, player_id, shot_type, points')
    .eq('match_id', matchId)
    .order('ts', { ascending: true });
  if (error) throw error;
  return (data ?? []) as DbPlayRow[];
}

/** Jugada editada: sin id si es nueva. */
export type PlayEdit = Omit<DbPlayRow, 'id' | 'match_id'> & { id?: string };

/** Guarda las correcciones al registro de jugadas de un partido (cambios,
 *  bajas y altas) y después recalcula, a partir de las jugadas, los totales
 *  de cada jugador y el marcador. Borra la crónica guardada del diario para
 *  que se vuelva a escribir con los datos corregidos. */
export async function saveMatchPlays(
  matchId: string,
  original: DbPlayRow[],
  edited: PlayEdit[],
  roster: { player_id: number; team: 'A' | 'B' }[],
): ReturnType<typeof updateMatchPoints> {
  if (!supabase) throw new Error('La app no está conectada a Supabase.');
  const db = supabase;

  const keptIds = new Set(edited.map((p) => p.id).filter(Boolean));
  const removed = original.filter((p) => !keptIds.has(p.id)).map((p) => p.id);
  const byId = new Map(original.map((p) => [p.id, p]));
  const changed = edited.filter((p) => {
    if (!p.id) return false;
    const o = byId.get(p.id);
    return (
      !!o &&
      (o.player_id !== p.player_id ||
        o.team !== p.team ||
        o.shot_type !== p.shot_type ||
        o.minute !== p.minute ||
        o.ts !== p.ts)
    );
  });
  const added = edited.filter((p) => !p.id);

  if (removed.length > 0) {
    const { error } = await db.from('plays').delete().in('id', removed);
    if (error) throw error;
  }
  const results = await Promise.all(
    changed.map((p) =>
      db
        .from('plays')
        .update({
          ts: p.ts,
          minute: p.minute,
          team: p.team,
          player_id: p.player_id,
          shot_type: p.shot_type,
          points: p.points,
        })
        .eq('id', p.id!),
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw failed.error;
  if (added.length > 0) {
    const { error } = await db.from('plays').insert(
      added.map((p) => ({
        match_id: matchId,
        ts: p.ts,
        minute: p.minute,
        team: p.team,
        player_id: p.player_id,
        shot_type: p.shot_type,
        points: p.points,
      })),
    );
    if (error) throw error;
  }

  // La crónica guardada quedó vieja: se borra para que se reescriba.
  const rep = await db.from('match_reports').delete().eq('match_id', matchId);
  if (rep.error && rep.error.code !== '42P01' && rep.error.code !== 'PGRST205') {
    throw rep.error;
  }

  const totals = roster.map((r) => {
    const mine = edited.filter((p) => p.player_id === r.player_id);
    const n = (t: DbPlay['shot_type']) => mine.filter((p) => p.shot_type === t).length;
    return {
      player_id: r.player_id,
      team: r.team,
      singles: n('single'),
      doubles: n('double'),
      triples: n('triple'),
    };
  });
  return updateMatchPoints(matchId, totals);
}
