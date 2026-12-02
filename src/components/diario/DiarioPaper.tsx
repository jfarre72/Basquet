import { forwardRef, useMemo } from 'react';
import type { DiarioData, DiarioReport } from '../../lib/diario';
import type { TeamId } from '../../types';
import { DiarioChart } from './DiarioChart';
import './diario.css';

const TZ = 'America/Argentina/Buenos_Aires';

function fechaLarga(iso: string, plusDays = 0): string {
  const d = new Date(Date.parse(iso) + plusDays * 86400000);
  const s = new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
  return s.replace(/,/g, '').replace(/^./, (c) => c.toUpperCase());
}

function fechaCorta(iso: string): string {
  const s = new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(iso));
  return s.replace(/,/g, '').replace(/^./, (c) => c.toUpperCase());
}

type Item =
  | { kind: 'p'; text: string; first?: boolean }
  | { kind: 'h3'; text: string }
  | { kind: 'quote'; text: string; by: string };

/** Reparte la crónica en 3 columnas parejas, respetando el orden de lectura. */
function balance(items: Item[], cols: number): Item[][] {
  const w = (it: Item) =>
    it.kind === 'p' ? it.text.length + 60 : it.kind === 'h3' ? 110 : it.text.length * 1.6 + 120;
  // Un intertítulo viaja siempre con el párrafo que lo sigue.
  const groups: Item[][] = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].kind === 'h3' && items[i + 1]) {
      groups.push([items[i], items[i + 1]]);
      i++;
    } else {
      groups.push([items[i]]);
    }
  }
  const gw = (g: Item[]) => g.reduce((n, it) => n + w(it), 0);
  const total = groups.reduce((n, g) => n + gw(g), 0);
  const out: Item[][] = [[]];
  let acc = 0;
  for (const g of groups) {
    const target = (total / cols) * out.length;
    // Pasar a la próxima columna si este bloque cae más allá de la mitad.
    if (out[out.length - 1].length && out.length < cols && acc + gw(g) / 2 > target) {
      out.push([]);
    }
    out[out.length - 1].push(...g);
    acc += gw(g);
  }
  return out;
}

interface Props {
  data: DiarioData;
  report: DiarioReport;
}

export const DiarioPaper = forwardRef<HTMLElement, Props>(function DiarioPaper(
  { data, report },
  ref,
) {
  const { winner, names } = data;
  const loser: TeamId | null = winner === 'A' ? 'B' : winner === 'B' ? 'A' : null;
  const nombre = (t: TeamId) => names[t];

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    const quote: Item | null = report.declaraciones?.length
      ? { kind: 'quote', text: report.declaraciones[0].texto, by: report.declaraciones[0].autor }
      : report.destacado
        ? { kind: 'quote', text: report.destacado, by: 'La Redacción' }
        : null;
    report.parrafos.forEach((p, i) => {
      if (i === report.subtitulo_idx && report.subtitulo) {
        list.push({ kind: 'h3', text: report.subtitulo });
      }
      list.push({ kind: 'p', text: p, first: i === 0 });
      if (quote && i === Math.min(report.subtitulo_idx, report.parrafos.length - 1)) {
        list.push(quote);
      }
    });
    return list;
  }, [report]);
  const columns = useMemo(() => balance(items, 3), [items]);

  const podio = data.players.slice(0, 3);
  const nums = numeros(data);

  return (
    <article className="dp" ref={ref}>
      <div className="dp-in">
        <header className="dp-mast dp-pad">
          <svg className="dp-ball" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="46" fill="#111" />
            <circle cx="50" cy="50" r="40" fill="#f26b1d" />
            <g fill="none" stroke="#111" strokeWidth="4">
              <path d="M10 50h80M50 10v80" />
              <path d="M22 20c14 14 14 46 0 60M78 20c-14 14-14 46 0 60" />
            </g>
          </svg>
          <div>
            <div className="dp-nm">EBDLM</div>
            <div className="dp-sub">El Básquet de los Martes</div>
          </div>
          {report.clima && (
            <div className="dp-ear">
              <b>Clima en la cancha</b>
              {report.clima}
            </div>
          )}
        </header>
        <div className="dp-strip dp-pad">
          <span>{fechaLarga(data.playedAt, 1)}</span>
          <span className="dp-strip__hl">Edición de la revancha</span>
          <span>Precio: una cuota de la cancha</span>
        </div>

        <div className="dp-pad">
          <div className="dp-board">
            <div className="dp-board__tm">
              <span className="dp-chip dp-chip--k" />
              Equipo {nombre('A')}
            </div>
            <div className="dp-board__sc">
              <span className={winner === 'A' ? 'win' : winner === 'B' ? 'los' : 'win'}>
                {data.scoreA}
              </span>
              <i>FINAL</i>
              <span className={winner === 'B' ? 'win' : winner === 'A' ? 'los' : 'win'}>
                {data.scoreB}
              </span>
            </div>
            <div className="dp-board__tm dp-board__tm--r">
              Equipo {nombre('B')}
              <span className="dp-chip dp-chip--w" />
            </div>
          </div>

          <p className="dp-kicker">
            <span className="dp-tag">{fechaCorta(data.playedAt)} · Crónica</span>
          </p>
          <h1 className="dp-h1">{report.titular}</h1>
          <p className="dp-deck">{report.bajada}</p>

          <section className="dp-top">
            <div className="dp-figcol">
              <h2 className="dp-h2">
                {winner === 'tie'
                  ? 'Así se jugó, punto por punto'
                  : `Así lo ganó el equipo ${nombre(winner).toLowerCase()}`}
              </h2>
              <DiarioChart data={data} />
              <p className="dp-cap">
                <b>Puntos acumulados por minuto.</b>{' '}
                {winner === 'tie'
                  ? `Línea naranja: equipo ${nombre('A').toLowerCase()}. Línea gris: equipo ${nombre('B').toLowerCase()}.`
                  : `Línea naranja: equipo ${nombre(winner).toLowerCase()}, el ganador. Línea gris: equipo ${nombre(loser!).toLowerCase()}.`}{' '}
                Abajo, la diferencia en el tablero minuto a minuto.
                {data.finalRun && data.finalRun.pts >= 4
                  ? ` La franja marca el ${data.finalRun.pts} a 0 final.`
                  : ''}
              </p>
            </div>
            <aside className="dp-side">
              <div>
                <h2 className="dp-h2">El podio</h2>
                <div className="dp-podium">
                  {[1, 0, 2].map((i) => {
                    const p = podio[i];
                    if (!p) return <div key={i} />;
                    return (
                      <div key={p.playerId} className={`dp-step${i === 0 ? ' dp-step--first' : ''}`}>
                        <div className="dp-step__who">{p.name}</div>
                        <div className="dp-step__tm">
                          <span className={`dp-dot dp-dot--${p.team === 'A' ? 'k' : 'w'}`} />
                          Eq. {nombre(p.team)}
                        </div>
                        <div className="dp-step__blk" style={{ height: [156, 122, 100][i] }}>
                          <span>{p.pts}</span>
                          <small>{i + 1}º puesto</small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div>
                <h2 className="dp-h2">Los números</h2>
                <div className="dp-nums">
                  {nums.map(([v, l]) => (
                    <div key={l}>
                      <b>{v}</b>
                      <span>{l}</span>
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          </section>

          <section className="dp-story">
            {columns.map((col, ci) => (
              <div key={ci} className="dp-col">
                {ci === 0 && <p className="dp-by">Por la Redacción de EBDLM</p>}
                {col.map((it, i) =>
                  it.kind === 'h3' ? (
                    <h3 key={i} className="dp-h3">
                      {it.text}
                    </h3>
                  ) : it.kind === 'quote' ? (
                    <div key={i} className="dp-pull">
                      <q>{it.text}</q>
                      <span>{it.by}</span>
                    </div>
                  ) : (
                    <p key={i}>
                      {it.first ? (
                        <>
                          <span className="dp-drop">{it.text.charAt(0)}</span>
                          {it.text.slice(1)}
                        </>
                      ) : (
                        it.text
                      )}
                    </p>
                  ),
                )}
              </div>
            ))}
          </section>

          <section className="dp-box">
            {(['A', 'B'] as const).map((t) => {
              const rows = data.players.filter((p) => p.team === t);
              const sum = (k: 'singles' | 'doubles' | 'triples' | 'pts') =>
                rows.reduce((n, p) => n + p[k], 0);
              return (
                <div key={t}>
                  <h2 className="dp-h2">
                    <span>
                      Equipo {nombre(t)} · {t === 'A' ? data.scoreA : data.scoreB}
                    </span>
                    {winner === t && <span className="dp-tag">Ganador</span>}
                  </h2>
                  <table className="dp-table">
                    <thead>
                      <tr>
                        <th>Jugador</th>
                        <th>L</th>
                        <th>D</th>
                        <th>T</th>
                        <th>Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((p) => (
                        <tr key={p.playerId}>
                          <td>{p.name}</td>
                          <td>{p.singles}</td>
                          <td>{p.doubles}</td>
                          <td>{p.triples}</td>
                          <td className="dp-table__p">{p.pts}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td>{sum('singles')}</td>
                        <td>{sum('doubles')}</td>
                        <td>{sum('triples')}</td>
                        <td>{sum('pts')}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })}
          </section>

          <div className="dp-foot">
            <span>Fuente: las jugadas cargadas en la app durante el partido.</span>
            <span>L libres · D dobles · T triples</span>
          </div>
        </div>
      </div>
    </article>
  );
});

/** Cuatro datos de color, elegidos según cómo fue el partido. */
function numeros(d: DiarioData): [string, string][] {
  const out: [string, string][] = [];
  const w = d.winner;
  const nm = (t: TeamId) => `del equipo ${d.names[t].toLowerCase()}`;
  if (w !== 'tie') {
    const l: TeamId = w === 'A' ? 'B' : 'A';
    if (d.finalRun && d.finalRun.pts >= 4) {
      out.push([
        `${d.finalRun.pts}-0`,
        `racha final ${nm(w)}, del minuto ${d.finalRun.desde} al ${d.finalRun.hasta}`,
      ]);
    } else if (d.bestRun[w]) {
      out.push([`${d.bestRun[w]!.pts}-0`, `mejor racha ${nm(w)}`]);
    }
    const ll = d.maxLead[l];
    if (ll) {
      out.push([
        `+${ll.d}`,
        `máxima ventaja ${nm(l)} (${Math.max(ll.a, ll.b)}-${Math.min(ll.a, ll.b)}, min ${ll.minute})`,
      ]);
    } else if (d.maxLead[w]) {
      out.push([`+${d.maxLead[w]!.d}`, `máxima ventaja ${nm(w)}, que nunca estuvo abajo`]);
    }
  } else {
    for (const t of ['A', 'B'] as const) {
      if (d.maxLead[t]) out.push([`+${d.maxLead[t]!.d}`, `máxima ventaja ${nm(t)}`]);
    }
  }
  out.push([String(d.leadChanges), `cambios de líder y ${d.ties} empates`]);
  if (w !== 'tie') {
    out.push([
      `${d.leadPlays[w]} de ${d.plays.length}`,
      `jugadas en las que ganaban los de ${d.names[w].toLowerCase()}`,
    ]);
  } else {
    const t = d.shots.A.triples + d.shots.B.triples;
    out.push([String(t), 'triples en todo el partido']);
  }
  return out.slice(0, 4);
}
