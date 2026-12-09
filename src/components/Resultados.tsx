import { useEffect, useMemo, useState } from 'react';
import { PlayerAvatar } from './PlayerAvatar';
import { PLAYERS_BY_ID } from '../data/players';
import {
  fetchResultados,
  updateMatchPoints,
  fetchMatchPlays,
  saveMatchPlays,
  type DbPlayRow,
  type PlayEdit,
  type DbHistoric,
  type DbMatchPlayer,
} from '../lib/queries';
import { SUPABASE_CONFIGURED } from '../lib/supabase';
import { DiarioModal } from './diario/DiarioModal';

function formatMatchDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

const MEDAL = ['🥇', '🥈', '🥉'];

/** Clave fija para corregir los puntos de un partido. */
const EDIT_PASSWORD = '654321';

export function Resultados() {
  const [matches, setMatches] = useState<DbHistoric[]>([]);
  const [matchPlayers, setMatchPlayers] = useState<DbMatchPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [diario, setDiario] = useState<string | null>(null);

  useEffect(() => {
    if (!SUPABASE_CONFIGURED) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchResultados()
      .then((d) => {
        if (cancelled) return;
        setMatches(d.matches);
        setMatchPlayers(d.matchPlayers);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Solo partidos con resultado real (no parciales del histórico viejo).
  const rows = useMemo(() => matches.filter((m) => !m.partial), [matches]);

  const playersByMatch = useMemo(() => {
    const map = new Map<string, DbMatchPlayer[]>();
    for (const mp of matchPlayers) {
      const arr = map.get(mp.match_id) ?? [];
      arr.push(mp);
      map.set(mp.match_id, arr);
    }
    return map;
  }, [matchPlayers]);

  return (
    <div className="resultados">
      <div className="section-head">
        <div>
          <h2 className="section-head__title">🏀 Resultados</h2>
          <p className="section-head__subtitle">
            Tocá un partido para ver el detalle y el podio.
          </p>
        </div>
      </div>

      {!SUPABASE_CONFIGURED && (
        <div className="warning-banner">
          Conectá Supabase para ver los resultados.
        </div>
      )}
      {error && <div className="warning-banner">No se pudo: {error}</div>}

      {loading ? (
        <div className="lb-loading">Cargando partidos…</div>
      ) : rows.length === 0 ? (
        <div className="lb-empty">Todavía no hay partidos jugados.</div>
      ) : (
        <div className="result-list">
          {rows.map((m) => {
            const aWin = m.winner === 'A';
            const bWin = m.winner === 'B';
            const isOpen = expanded === m.id;
            return (
              <article
                key={m.id}
                className={`result-card${isOpen ? ' result-card--open' : ''}`}
              >
                <div className="result-card__row">
                <button
                  type="button"
                  className="result-card__btn"
                  onClick={() => setExpanded((cur) => (cur === m.id ? null : m.id))}
                  aria-expanded={isOpen}
                >
                  <div className="result-card__date">
                    {formatMatchDate(m.played_at)}
                    <span className="result-card__caret" aria-hidden>
                      {isOpen ? '▾' : '▸'}
                    </span>
                  </div>
                  <div className="result-card__score">
                    <span
                      className={`result-card__team${aWin ? ' result-card__team--win' : ''}`}
                    >
                      <span className="result-card__name">{m.team_a_name}</span>
                      <span className="result-card__pts">{m.score_a ?? '—'}</span>
                    </span>
                    <span className="result-card__vs">vs</span>
                    <span
                      className={`result-card__team${bWin ? ' result-card__team--win' : ''}`}
                    >
                      <span className="result-card__pts">{m.score_b ?? '—'}</span>
                      <span className="result-card__name">{m.team_b_name}</span>
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  className="result-card__diario"
                  onClick={() => setDiario(m.id)}
                  aria-label={`Ver el diario del partido del ${formatMatchDate(m.played_at)}`}
                >
                  <span aria-hidden>📰</span>
                  <span className="result-card__diario-txt">Ver diario</span>
                </button>
                </div>

                {isOpen && (
                  <MatchDetail
                    match={m}
                    players={playersByMatch.get(m.id) ?? []}
                    onSaved={(score, updated) => {
                      setMatches((cur) =>
                        cur.map((x) => (x.id === m.id ? { ...x, ...score } : x)),
                      );
                      setMatchPlayers((cur) => [
                        ...cur.filter((x) => x.match_id !== m.id),
                        ...updated,
                      ]);
                    }}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
      {diario && <DiarioModal matchId={diario} onClose={() => setDiario(null)} />}
    </div>
  );
}

function playerName(id: number): string {
  return PLAYERS_BY_ID[id]?.name ?? `#${id}`;
}

function MatchDetail({
  match,
  players,
  onSaved,
}: {
  match: DbHistoric;
  players: DbMatchPlayer[];
  onSaved: (
    score: Pick<DbHistoric, 'score_a' | 'score_b' | 'winner'>,
    players: DbMatchPlayer[],
  ) => void;
}) {
  const [mode, setMode] = useState<'view' | 'auth' | 'edit'>('view');
  const podium = useMemo(
    () =>
      [...players]
        .filter((p) => (p.points ?? 0) > 0)
        .sort(
          (a, b) =>
            (b.points ?? 0) - (a.points ?? 0) ||
            playerName(a.player_id).localeCompare(playerName(b.player_id)),
        )
        .slice(0, 3),
    [players],
  );

  if (players.length === 0) {
    return (
      <div className="result-detail">
        <div className="lb-empty">Sin detalle de jugadores.</div>
      </div>
    );
  }

  if (mode === 'edit') {
    return (
      <div className="result-detail">
        <EditMatch
          match={match}
          players={players}
          onCancel={() => setMode('view')}
          onSaved={(score, updated) => {
            onSaved(score, updated);
            setMode('view');
          }}
        />
      </div>
    );
  }

  return (
    <div className="result-detail">
      {mode === 'auth' ? (
        <PasswordGate onOk={() => setMode('edit')} onCancel={() => setMode('view')} />
      ) : (
        <div className="result-edit__bar">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setMode('auth')}
          >
            ✏️ Editar partido
          </button>
        </div>
      )}
      {podium.length > 0 && (
        <section className="result-podium">
          <h4 className="result-podium__title">🏆 Podio del partido</h4>
          <div className="result-podium__list">
            {podium.map((p, idx) => (
              <div key={p.player_id} className="result-podium__row">
                <span className="result-podium__medal">{MEDAL[idx]}</span>
                <PlayerAvatar id={p.player_id} />
                <span className="result-podium__name">
                  {playerName(p.player_id)}
                </span>
                <span className="result-podium__pts">{p.points ?? 0} pts</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="result-teams">
        <TeamColumn
          title={match.team_a_name}
          side="A"
          players={players.filter((p) => p.team === 'A')}
        />
        <TeamColumn
          title={match.team_b_name}
          side="B"
          players={players.filter((p) => p.team === 'B')}
        />
      </div>
    </div>
  );
}

function TeamColumn({
  title,
  side,
  players,
}: {
  title: string;
  side: 'A' | 'B';
  players: DbMatchPlayer[];
}) {
  const sorted = useMemo(
    () =>
      [...players].sort(
        (a, b) =>
          (b.points ?? 0) - (a.points ?? 0) ||
          playerName(a.player_id).localeCompare(playerName(b.player_id)),
      ),
    [players],
  );

  return (
    <div className={`result-team result-team--${side}`}>
      <div className="result-team__head">
        <span className="result-team__badge">{side}</span>
        <span className="result-team__name">{title}</span>
      </div>
      {sorted.length === 0 ? (
        <div className="lb-empty">Sin jugadores.</div>
      ) : (
        <table className="result-team__table">
          <thead>
            <tr>
              <th>Jugador</th>
              <th>Pts</th>
              <th>1pt</th>
              <th>2pt</th>
              <th>3pt</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((p) => (
              <tr key={p.player_id}>
                <td className="result-team__player">
                  <PlayerAvatar id={p.player_id} />
                  {playerName(p.player_id)}
                </td>
                <td className="result-team__hl">{p.points ?? 0}</td>
                <td>{p.singles ?? 0}</td>
                <td>{p.doubles ?? 0}</td>
                <td>{p.triples ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function PasswordGate({ onOk, onCancel }: { onOk: () => void; onCancel: () => void }) {
  const [value, setValue] = useState('');
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="result-edit__auth"
      onSubmit={(e) => {
        e.preventDefault();
        if (value === EDIT_PASSWORD) onOk();
        else {
          setWrong(true);
          setValue('');
        }
      }}
    >
      <label className="result-edit__label" htmlFor="edit-pass">
        Contraseña para editar el partido
      </label>
      <div className="result-edit__auth-row">
        <input
          id="edit-pass"
          className="result-edit__pass"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setWrong(false);
          }}
        />
        <button type="submit" className="btn btn--primary btn--sm">
          Entrar
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>
          Cancelar
        </button>
      </div>
      {wrong && <div className="result-edit__err">Contraseña incorrecta.</div>}
    </form>
  );
}

type Counts = { singles: number; doubles: number; triples: number };

function EditPoints({
  match,
  players,
  onCancel,
  onSaved,
}: {
  match: DbHistoric;
  players: DbMatchPlayer[];
  onCancel: () => void;
  onSaved: (
    score: Pick<DbHistoric, 'score_a' | 'score_b' | 'winner'>,
    players: DbMatchPlayer[],
  ) => void;
}) {
  const editable = useMemo(
    () => players.filter((p): p is DbMatchPlayer & { team: 'A' | 'B' } => p.team === 'A' || p.team === 'B'),
    [players],
  );
  const [counts, setCounts] = useState<Record<number, Counts>>(() =>
    Object.fromEntries(
      editable.map((p) => [
        p.player_id,
        { singles: p.singles ?? 0, doubles: p.doubles ?? 0, triples: p.triples ?? 0 },
      ]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ptsOf = (c: Counts) => c.singles + c.doubles * 2 + c.triples * 3;
  const total = (team: 'A' | 'B') =>
    editable
      .filter((p) => p.team === team)
      .reduce((n, p) => n + ptsOf(counts[p.player_id]), 0);

  const setCount = (id: number, k: keyof Counts, v: string) => {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    setCounts((cur) => ({ ...cur, [id]: { ...cur[id], [k]: n } }));
  };

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const res = await updateMatchPoints(
        match.id,
        editable.map((p) => ({ player_id: p.player_id, team: p.team, ...counts[p.player_id] })),
      );
      onSaved(res.match, res.players);
    } catch (e) {
      setErr((e as Error).message ?? 'No se pudo guardar.');
      setSaving(false);
    }
  };

  return (
    <section className="result-edit">
      <h4 className="result-podium__title">✏️ Editar puntos</h4>
      <p className="result-edit__note">
        Este partido no tiene registro de jugadas: se corrigen los totales de
        cada jugador.
      </p>
      <div className="result-edit__score">
        {match.team_a_name} <b>{total('A')}</b> vs <b>{total('B')}</b> {match.team_b_name}
      </div>
      <div className="result-teams">
        {(['A', 'B'] as const).map((side) => (
          <div key={side} className={`result-team result-team--${side}`}>
            <div className="result-team__head">
              <span className="result-team__badge">{side}</span>
              <span className="result-team__name">
                {side === 'A' ? match.team_a_name : match.team_b_name}
              </span>
            </div>
            <table className="result-team__table">
              <thead>
                <tr>
                  <th>Jugador</th>
                  <th>1pt</th>
                  <th>2pt</th>
                  <th>3pt</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {editable
                  .filter((p) => p.team === side)
                  .sort((a, b) => playerName(a.player_id).localeCompare(playerName(b.player_id)))
                  .map((p) => {
                    const c = counts[p.player_id];
                    return (
                      <tr key={p.player_id}>
                        <td className="result-team__player">
                          <PlayerAvatar id={p.player_id} />
                          {playerName(p.player_id)}
                        </td>
                        {(['singles', 'doubles', 'triples'] as const).map((k) => (
                          <td key={k}>
                            <input
                              className="result-edit__num"
                              type="number"
                              inputMode="numeric"
                              min={0}
                              value={c[k]}
                              aria-label={`${playerName(p.player_id)} ${k === 'singles' ? 'libres' : k === 'doubles' ? 'dobles' : 'triples'}`}
                              onChange={(e) => setCount(p.player_id, k, e.target.value)}
                            />
                          </td>
                        ))}
                        <td className="result-team__hl">{ptsOf(c)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {err && <div className="result-edit__err">No se pudo guardar: {err}</div>}
      <div className="actions-row">
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={save} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </section>
  );
}

type SavedFn = (
  score: Pick<DbHistoric, 'score_a' | 'score_b' | 'winner'>,
  players: DbMatchPlayer[],
) => void;

/** Si el partido tiene registro de jugadas se corrige el registro (y de ahí
 *  salen los totales); si no, se corrigen los totales directamente. */
function EditMatch({
  match,
  players,
  onCancel,
  onSaved,
}: {
  match: DbHistoric;
  players: DbMatchPlayer[];
  onCancel: () => void;
  onSaved: SavedFn;
}) {
  const [plays, setPlays] = useState<DbPlayRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMatchPlays(match.id)
      .then((d) => !cancelled && setPlays(d))
      .catch((e: Error) => !cancelled && setErr(e.message));
    return () => {
      cancelled = true;
    };
  }, [match.id]);

  if (err) return <div className="result-edit__err">No se pudieron traer las jugadas: {err}</div>;
  if (!plays) return <div className="lb-loading">Cargando jugadas…</div>;
  if (plays.length === 0)
    return <EditPoints match={match} players={players} onCancel={onCancel} onSaved={onSaved} />;
  return (
    <EditPlays
      match={match}
      players={players}
      original={plays}
      onCancel={onCancel}
      onSaved={onSaved}
    />
  );
}

const SHOT_POINTS = { single: 1, double: 2, triple: 3 } as const;
const SHOT_LABEL = { single: 'Libre (1)', double: 'Doble (2)', triple: 'Triple (3)' } as const;

type Row = PlayEdit & { key: string };

function EditPlays({
  match,
  players,
  original,
  onCancel,
  onSaved,
}: {
  match: DbHistoric;
  players: DbMatchPlayer[];
  original: DbPlayRow[];
  onCancel: () => void;
  onSaved: SavedFn;
}) {
  const roster = useMemo(
    () =>
      players
        .filter((p): p is DbMatchPlayer & { team: 'A' | 'B' } => p.team === 'A' || p.team === 'B')
        .map((p) => ({ player_id: p.player_id, team: p.team }))
        .sort((a, b) => playerName(a.player_id).localeCompare(playerName(b.player_id))),
    [players],
  );
  const teamOf = useMemo(
    () => new Map(roster.map((r) => [r.player_id, r.team] as const)),
    [roster],
  );
  // Inicio del reloj: mismo criterio que el diario (ts - minuto).
  const start = useMemo(
    () => Math.min(...original.map((p) => Date.parse(p.ts) - p.minute * 60000)),
    [original],
  );

  const [rows, setRows] = useState<Row[]>(() =>
    original.map((p) => ({
      key: p.id,
      id: p.id,
      ts: p.ts,
      minute: p.minute,
      team: p.team,
      player_id: p.player_id,
      shot_type: p.shot_type,
      points: p.points,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ordered = useMemo(
    () => [...rows].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)),
    [rows],
  );
  // Marcador parcial después de cada jugada.
  const running = useMemo(() => {
    let a = 0;
    let b = 0;
    return ordered.map((r) => {
      if (r.team === 'A') a += r.points;
      else b += r.points;
      return { a, b };
    });
  }, [ordered]);
  const final = running.at(-1) ?? { a: 0, b: 0 };

  const patch = (key: string, f: (r: Row) => Row) =>
    setRows((cur) => cur.map((r) => (r.key === key ? f(r) : r)));

  const setPlayer = (key: string, id: number) =>
    patch(key, (r) => ({ ...r, player_id: id, team: teamOf.get(id) ?? r.team }));
  const setShot = (key: string, t: Row['shot_type']) =>
    patch(key, (r) => ({ ...r, shot_type: t, points: SHOT_POINTS[t] }));
  const setMinute = (key: string, v: string) =>
    patch(key, (r) => {
      const m = Math.max(0, Math.floor(Number(v) || 0));
      const ts = new Date(Date.parse(r.ts) + (m - r.minute) * 60000).toISOString();
      return { ...r, minute: m, ts };
    });
  const remove = (key: string) => setRows((cur) => cur.filter((r) => r.key !== key));
  const add = () => {
    const last = ordered.at(-1);
    const minute = last?.minute ?? 0;
    const ts = new Date(
      Math.max(start + minute * 60000 + 30000, last ? Date.parse(last.ts) + 1000 : 0),
    ).toISOString();
    const first = roster[0];
    if (!first) return;
    setRows((cur) => [
      ...cur,
      {
        key: `new-${Date.now()}-${cur.length}`,
        ts,
        minute,
        team: first.team,
        player_id: first.player_id,
        shot_type: 'double',
        points: 2,
      },
    ]);
  };

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const edited: PlayEdit[] = rows.map(({ key: _key, ...r }) => r);
      const res = await saveMatchPlays(match.id, original, edited, roster);
      onSaved(res.match, res.players);
    } catch (e) {
      setErr((e as Error).message ?? 'No se pudo guardar.');
      setSaving(false);
    }
  };

  const teamName = (t: 'A' | 'B') => (t === 'A' ? match.team_a_name : match.team_b_name);

  return (
    <section className="result-edit">
      <h4 className="result-podium__title">✏️ Editar registro de jugadas</h4>
      <p className="result-edit__note">
        Cambiá quién anotó, el tipo de tiro o el minuto; borrá o agregá
        jugadas. Al guardar se recalculan los totales, el marcador y el diario.
      </p>
      <div className="result-edit__score">
        {match.team_a_name} <b>{final.a}</b> vs <b>{final.b}</b> {match.team_b_name}
      </div>
      <div className="result-edit__plays">
        <table className="result-team__table result-edit__ptable">
          <thead>
            <tr>
              <th>Min</th>
              <th>Jugador</th>
              <th>Tiro</th>
              <th>Parcial</th>
              <th aria-label="Borrar" />
            </tr>
          </thead>
          <tbody>
            {ordered.map((r, i) => {
              const changed = !r.id || original.find((o) => o.id === r.id)?.player_id !== r.player_id ||
                original.find((o) => o.id === r.id)?.shot_type !== r.shot_type ||
                original.find((o) => o.id === r.id)?.minute !== r.minute;
              return (
                <tr key={r.key} className={changed ? 'result-edit__changed' : undefined}>
                  <td>
                    <input
                      className="result-edit__num"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={r.minute}
                      aria-label="Minuto"
                      onChange={(e) => setMinute(r.key, e.target.value)}
                    />
                  </td>
                  <td className="result-edit__who">
                    <span className={`result-edit__dot result-edit__dot--${r.team}`} aria-hidden />
                    <select
                      className="result-edit__sel"
                      value={r.player_id}
                      aria-label="Jugador"
                      onChange={(e) => setPlayer(r.key, Number(e.target.value))}
                    >
                      {(['A', 'B'] as const).map((t) => (
                        <optgroup key={t} label={teamName(t)}>
                          {roster
                            .filter((x) => x.team === t)
                            .map((x) => (
                              <option key={x.player_id} value={x.player_id}>
                                {playerName(x.player_id)}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                      {!teamOf.has(r.player_id) && (
                        <option value={r.player_id}>{playerName(r.player_id)}</option>
                      )}
                    </select>
                  </td>
                  <td>
                    <select
                      className="result-edit__sel"
                      value={r.shot_type}
                      aria-label="Tiro"
                      onChange={(e) => setShot(r.key, e.target.value as Row['shot_type'])}
                    >
                      {(['single', 'double', 'triple'] as const).map((t) => (
                        <option key={t} value={t}>
                          {SHOT_LABEL[t]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="result-edit__run">
                    {running[i].a}-{running[i].b}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="result-edit__del"
                      aria-label="Borrar jugada"
                      onClick={() => remove(r.key)}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn btn--ghost btn--sm" onClick={add}>
        + Agregar jugada
      </button>
      {err && <div className="result-edit__err">No se pudo guardar: {err}</div>}
      <div className="actions-row">
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={save} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </section>
  );
}
