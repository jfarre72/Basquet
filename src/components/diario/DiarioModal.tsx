import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildDiarioData,
  fetchDiarioSource,
  fetchReport,
  generarDiario,
  type DiarioData,
  type DiarioReport,
  type Declaracion,
} from '../../lib/diario';
import { exportDiarioPdf } from '../../utils/exportDiarioPdf';
import { DiarioPaper } from './DiarioPaper';
import './diario.css';

interface Props {
  matchId: string;
  onClose: () => void;
}

type Status = 'loading' | 'writing' | 'ready' | 'empty' | 'error';

export function DiarioModal({ matchId, onClose }: Props) {
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DiarioData | null>(null);
  const [report, setReport] = useState<DiarioReport | null>(null);
  const [showDecl, setShowDecl] = useState(false);
  const [decls, setDecls] = useState<Declaracion[]>([]);
  const [autor, setAutor] = useState('');
  const [texto, setTexto] = useState('');
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<HTMLElement>(null);

  const escribir = useCallback(async (d: DiarioData, ds: Declaracion[]) => {
    setStatus('writing');
    try {
      const r = await generarDiario(d, ds);
      setReport(r);
      setDecls(r.declaraciones ?? []);
      setStatus('ready');
    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ match, plays }, saved] = await Promise.all([
          fetchDiarioSource(matchId),
          fetchReport(matchId),
        ]);
        if (cancelled) return;
        if (plays.length === 0) {
          setStatus('empty');
          return;
        }
        const d = buildDiarioData(match, plays);
        setData(d);
        if (saved) {
          setReport(saved);
          setDecls(saved.declaraciones ?? []);
          setStatus('ready');
        } else {
          await escribir(d, []);
        }
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId, escribir]);

  // Cerrar con Escape y bloquear el scroll de fondo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const descargarPdf = async () => {
    if (!data) return;
    setExporting(true);
    setError(null);
    try {
      // Esperamos a que se monte la copia de 1180px y se dibuje el gráfico.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await document.fonts?.ready;
      await new Promise((r) => setTimeout(r, 150));
      if (!exportRef.current) throw new Error('No se pudo preparar el diario.');
      await exportDiarioPdf(exportRef.current, `EBDLM-${data.playedAt.slice(0, 10)}.pdf`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const agregarDecl = () => {
    if (!autor.trim() || !texto.trim()) return;
    setDecls((ds) => [...ds, { autor: autor.trim(), texto: texto.trim() }]);
    setAutor('');
    setTexto('');
  };

  const busy = status === 'loading' || status === 'writing';

  return createPortal(
    <div className="diario-modal" role="dialog" aria-modal="true" aria-label="Diario del partido">
      <div className="diario-modal__bar">
        <span className="diario-modal__title">📰 El Básquet de los Martes</span>
        {status === 'ready' && (
          <>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setShowDecl((v) => !v)}
            >
              🎙️ Declaraciones
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void descargarPdf()}
              disabled={exporting}
            >
              {exporting ? 'Generando PDF…' : '⬇️ Descargar PDF'}
            </button>
          </>
        )}
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          ✕ Cerrar
        </button>
      </div>

      <div className="diario-modal__body">
        {busy && (
          <div className="diario-modal__state">
            <svg className="diario-modal__ball" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="46" fill="#111" />
              <circle cx="50" cy="50" r="40" fill="#f26b1d" />
              <g fill="none" stroke="#111" strokeWidth="4">
                <path d="M10 50h80M50 10v80" />
                <path d="M22 20c14 14 14 46 0 60M78 20c-14 14-14 46 0 60" />
              </g>
            </svg>
            {status === 'loading'
              ? 'Buscando las jugadas del partido…'
              : 'La Redacción está escribiendo la crónica. Puede tardar hasta un minuto…'}
          </div>
        )}
        {status === 'empty' && (
          <div className="diario-modal__state">
            Este partido no tiene jugadas registradas, así que no hay diario para armar.
          </div>
        )}
        {status === 'error' && (
          <div className="diario-modal__state">No se pudo armar el diario: {error}</div>
        )}

        {status === 'ready' && data && report && (
          <>
            {error && <div className="diario-modal__note">No se pudo: {error}</div>}
            {report.origen === 'plantilla' && (
              <div className="diario-modal__note">
                Esta es la crónica automática de respaldo (la Redacción no estaba disponible).{' '}
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => void escribir(data, decls)}
                >
                  ✍️ Volver a redactar
                </button>
              </div>
            )}
            {showDecl && (
              <section className="diario-decl">
                <h4>🎙️ Declaraciones de los protagonistas</h4>
                <p style={{ margin: 0, opacity: 0.8 }}>
                  Agregá frases que se dijeron después del partido. La Redacción las usa textuales
                  y la primera sale destacada en la tapa.
                </p>
                {decls.map((d, i) => (
                  <div key={i} className="diario-decl__row">
                    <span>
                      <b>{d.autor}:</b> «{d.texto}»
                    </span>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      aria-label={`Quitar declaración de ${d.autor}`}
                      onClick={() => setDecls((ds) => ds.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <div className="diario-decl__form">
                  <input
                    id="diario-decl-autor"
                    list="diario-decl-jugadores"
                    placeholder="Quién"
                    value={autor}
                    onChange={(e) => setAutor(e.target.value)}
                  />
                  <datalist id="diario-decl-jugadores">
                    {data.players.map((p) => (
                      <option key={p.playerId} value={p.name} />
                    ))}
                  </datalist>
                  <textarea
                    id="diario-decl-texto"
                    placeholder="Qué dijo"
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                  />
                  <button type="button" className="btn btn--ghost" onClick={agregarDecl}>
                    + Agregar
                  </button>
                </div>
                <div>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => void escribir(data, decls)}
                  >
                    ✍️ Volver a redactar con estas declaraciones
                  </button>
                </div>
              </section>
            )}
            <DiarioPaper data={data} report={report} />
          </>
        )}
      </div>

      {exporting && data && report && (
        <div className="diario-export" aria-hidden="true">
          <DiarioPaper ref={exportRef} data={data} report={report} />
        </div>
      )}
    </div>,
    document.body,
  );
}
