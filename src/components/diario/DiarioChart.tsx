import { useEffect, useRef } from 'react';
import type { DiarioData } from '../../lib/diario';

const ORANGE = '#f26b1d';
const ORANGE_DARK = '#c94e0b';
const GREY = '#9a9a9a';
const INK = '#111111';
const MUTE = '#5c5c5c';
const PAPER = '#ffffff';
const TINT = '#fde6d6';
const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';

/**
 * Puntos acumulados por minuto + franja de diferencia.
 * Se dibuja en <canvas> (no SVG) para que html2canvas lo copie tal cual al
 * exportar el PDF, con las tipografías ya cargadas.
 */
export function DiarioChart({ data }: { data: DiarioData }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const draw = () => drawChart(canvas, box.clientWidth, box.clientHeight, data);
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    void document.fonts?.ready.then(draw);
    return () => ro.disconnect();
  }, [data]);

  return (
    <div ref={boxRef} className="dp-fig">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Puntos acumulados de cada equipo minuto a minuto"
      />
    </div>
  );
}

function drawChart(
  canvas: HTMLCanvasElement,
  W: number,
  H: number,
  d: DiarioData,
) {
  if (W < 10 || H < 10) return;
  const dpr = Math.max(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const plays = d.plays;
  if (plays.length === 0) return;
  const narrow = W < 520;
  const last = plays[plays.length - 1];
  const winner = d.winner;
  const loser = winner === 'A' ? 'B' : winner === 'B' ? 'A' : null;
  // Colores: el ganador en naranja; en empate, A naranja y B gris.
  const colorOf = (t: 'A' | 'B') =>
    winner === 'tie' ? (t === 'A' ? ORANGE : GREY) : t === winner ? ORANGE : GREY;

  const m = { l: 30, r: narrow ? 62 : 80, t: 14, b: 26 };
  const stripH = Math.round(H * 0.18);
  const gap = 28;
  const mainB = H - m.b - stripH - gap;
  const xEnd = Math.max(10, Math.ceil(last.t / 5) * 5);
  const yTop = Math.max(10, Math.ceil((Math.max(d.scoreA, d.scoreB) + 4) / 10) * 10);
  const x = (v: number) => m.l + (v / xEnd) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v / yTop) * (mainB - m.t);
  const maxD = Math.max(4, ...plays.map((p) => Math.abs(p.a - p.b)));
  const dMax = Math.ceil(maxD * 1.2);
  const sMid = mainB + gap + stripH / 2;
  const yd = (v: number) => sMid - (v / dMax) * (stripH / 2);
  const fin = last.t + 0.4;

  const text = (
    s: string,
    tx: number,
    ty: number,
    opts: { align?: CanvasTextAlign; color?: string; bold?: boolean; size?: number; halo?: boolean } = {},
  ) => {
    ctx.font = `${opts.bold ? 800 : 600} ${opts.size ?? 14}px ${FONT}`;
    ctx.textAlign = opts.align ?? 'left';
    ctx.textBaseline = 'alphabetic';
    if (opts.halo !== false) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = PAPER;
      ctx.lineJoin = 'round';
      ctx.strokeText(s, tx, ty);
    }
    ctx.fillStyle = opts.color ?? INK;
    ctx.fillText(s, tx, ty);
  };
  const line = (x1: number, y1: number, x2: number, y2: number, color: string, w = 1) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke();
  };

  // Franja de la racha final del ganador
  if (d.finalRun && d.finalRun.pts >= 4) {
    // La racha arranca después del último punto del perdedor.
    const lastLoser = [...plays].reverse().find((p) => p.team === loser);
    const r1 = x(lastLoser ? lastLoser.t : 0);
    const r2 = x(fin);
    ctx.fillStyle = TINT;
    ctx.fillRect(r1, m.t, r2 - r1, mainB - m.t);
    ctx.fillRect(r1, mainB + gap, r2 - r1, stripH);
    text(`${d.finalRun.pts}-0`, (r1 + r2) / 2, y(yTop * 0.1), {
      align: 'center',
      bold: true,
      color: ORANGE_DARK,
    });
  }

  // Grilla
  for (let v = 0; v <= yTop; v += 10) {
    line(m.l, y(v), x(fin), y(v), v ? 'rgba(17,17,17,.1)' : 'rgba(17,17,17,.6)');
    text(String(v), m.l - 6, y(v) + 4, { align: 'right' });
  }
  const step = narrow ? 20 : 10;
  for (let v = 0; v <= xEnd; v += step) text(`${v}'`, x(v), H - 6, { align: 'center' });

  // Líneas escalonadas (primero el perdedor, el ganador queda arriba)
  const order: ('A' | 'B')[] = loser ? [loser, winner as 'A' | 'B'] : ['B', 'A'];
  for (const k of order) {
    ctx.beginPath();
    ctx.moveTo(x(0), y(0));
    let lastY = y(0);
    for (const p of plays) {
      if (p.team !== k) continue;
      ctx.lineTo(x(p.t), lastY);
      lastY = y(k === 'A' ? p.a : p.b);
      ctx.lineTo(x(p.t), lastY);
    }
    ctx.lineTo(x(fin), lastY);
    ctx.strokeStyle = colorOf(k);
    ctx.lineWidth = winner !== 'tie' && k === winner ? 4.5 : 3;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Cartel del ganador
  const tagW = narrow ? 200 : 232;
  const tagH = narrow ? 46 : 52;
  ctx.fillStyle = '#111';
  roundRect(ctx, m.l + 6, m.t + 4, tagW, tagH, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(m.l + 26, m.t + 4 + tagH / 2, 11, 0, Math.PI * 2);
  ctx.fillStyle = ORANGE;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  const tagTitle = winner === 'tie' ? 'RESULTADO' : 'GANADOR';
  const tagBody =
    winner === 'tie'
      ? `EMPATE ${d.scoreA}-${d.scoreB}`
      : `EQUIPO ${d.names[winner].toUpperCase()} ${Math.max(d.scoreA, d.scoreB)}-${Math.min(d.scoreA, d.scoreB)}`;
  text(tagTitle, m.l + 46, m.t + 4 + (narrow ? 17 : 19), {
    bold: true,
    color: ORANGE,
    halo: false,
    size: 13,
  });
  ctx.font = `${narrow ? 17 : 21}px Anton, Impact, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  let body = tagBody;
  while (ctx.measureText(body).width > tagW - 50 && body.length > 4) body = body.slice(0, -2);
  ctx.fillText(body, m.l + 46, m.t + 4 + (narrow ? 37 : 43));

  // Etiquetas finales, separadas si los marcadores están pegados
  let ya = y(d.scoreA) + 5;
  let yb = y(d.scoreB) + 5;
  if (Math.abs(ya - yb) < 18) {
    const mid = (ya + yb) / 2;
    const upA = d.scoreA >= d.scoreB;
    ya = mid + (upA ? -9 : 9);
    yb = mid + (upA ? 9 : -9);
  }
  text(`${d.names.A} ${d.scoreA}`, x(fin) + 8, ya, {
    bold: winner === 'A',
    color: winner === 'A' ? ORANGE_DARK : MUTE,
  });
  text(`${d.names.B} ${d.scoreB}`, x(fin) + 8, yb, {
    bold: winner === 'B',
    color: winner === 'B' ? ORANGE_DARK : MUTE,
  });

  // Máxima ventaja del perdedor (si la tuvo)
  const lostLead = loser ? d.maxLead[loser] : null;
  if (lostLead && lostLead.d >= 4 && !narrow) {
    const p = plays.find((q) => q.a === lostLead.a && q.b === lostLead.b);
    if (p) {
      const py = y(Math.max(p.a, p.b));
      line(x(p.t), py - 6, x(p.t), py - 20, INK);
      text(
        `Min ${lostLead.minute}: ${d.names[loser!]} ${Math.max(p.a, p.b)}-${Math.min(p.a, p.b)}`,
        x(p.t) - 4,
        py - 26,
        { align: 'right' },
      );
    }
  }

  // Punto final y jugada decisiva
  if (winner !== 'tie') {
    const ws = winner === 'A' ? d.scoreA : d.scoreB;
    ctx.beginPath();
    ctx.arc(x(last.t), y(ws), 7, 0, Math.PI * 2);
    ctx.fillStyle = ORANGE;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PAPER;
    ctx.stroke();
    if (d.decisive && !narrow && d.decisive === last) {
      const ay = y(ws * 0.66);
      line(x(last.t), y(ws) + 9, x(last.t), ay, ORANGE_DARK);
      const kind = d.decisive.pts === 1 ? 'libre' : d.decisive.pts === 2 ? 'doble' : 'triple';
      text(`Min ${d.decisive.minute}: ${kind} de ${d.decisive.name},`, x(last.t) - 6, ay + 14, {
        align: 'right',
        bold: true,
      });
      text(`el ${d.names[winner].toLowerCase()} pasa al frente`, x(last.t) - 6, ay + 31, {
        align: 'right',
      });
    }
  }

  // Franja de diferencia
  const strip = (positive: boolean, color: string) => {
    ctx.save();
    ctx.beginPath();
    if (positive) ctx.rect(0, 0, W, sMid);
    else ctx.rect(0, sMid, W, H);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(x(0), yd(0));
    let cy = yd(0);
    for (const p of plays) {
      ctx.lineTo(x(p.t), cy);
      cy = yd(p.a - p.b);
      ctx.lineTo(x(p.t), cy);
    }
    ctx.lineTo(x(fin), cy);
    ctx.lineTo(x(fin), yd(0));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  };
  strip(true, colorOf('A'));
  strip(false, colorOf('B'));
  line(m.l, sMid, x(fin), sMid, INK);
  text('Diferencia en el tablero', m.l, mainB + gap - 8, { bold: true });
  text(d.names.A, x(fin) + 8, yd(dMax / 2) + 4, { color: winner === 'A' ? ORANGE_DARK : MUTE });
  text(d.names.B, x(fin) + 8, yd(-dMax / 2) + 4, { color: winner === 'B' ? ORANGE_DARK : MUTE });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
