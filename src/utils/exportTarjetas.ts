/**
 * Exporta las tarjetas "Legends" como PNG de alta resolución, una por
 * jugador, empaquetadas en un .zip.
 *
 * Cada archivo mide 5 cm de ancho × 8 cm de alto a 600 ppp
 * (1181 × 1890 px) y lleva la resolución guardada en el PNG (chunk pHYs),
 * así al imprimir sale exactamente a 5 × 8 cm.
 *
 * La tarjeta se redibuja en un <canvas> a tamaño final (no es una captura de
 * pantalla): el texto queda nítido y las posiciones replican las del CSS de
 * .legcard en index.css. El marco es 3:4 y el formato pedido es 5:8, así que
 * la tarjeta ocupa todo el ancho y se completa arriba y abajo con negro (el
 * mismo color del borde del marco), sin deformarla.
 */

export interface TarjetaExport {
  name: string;
  photoUrl: string;
  ovr: number | string;
  position: string;
  heightCm: number | string;
  hand: string;
  stats: (number | string)[];
  cups: (number | string)[];
}

const DPI = 600;
const CM_PER_IN = 2.54;
const OUT_W = Math.round((5 / CM_PER_IN) * DPI); // 1181
const OUT_H = Math.round((8 / CM_PER_IN) * DPI); // 1890

const FRAME_SRC = '/legends-frame.png';
const FRAME_RATIO = 1200 / 896;
const FONT = '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

// Mismos valores que .legcard (index.css) y NUM_X / CUP_X (Tarjetas.tsx).
const NUM_X = [16.5, 31, 46, 60, 73, 85.4];
const CUP_X = [30, 56, 81];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    img.src = src;
  });
}

async function ensureFonts(): Promise<void> {
  if (!document.fonts) return;
  await Promise.all([
    document.fonts.load(`900 100px "DM Sans"`),
    document.fonts.load(`800 100px "DM Sans"`),
  ]).catch(() => undefined);
}

/** Texto dorado con degradé y sombra, como .legcard__* en CSS. */
function goldText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  opts: {
    weight?: number;
    align?: CanvasTextAlign;
    letterSpacing?: number;
    maxWidth?: number;
    shadow: number;
  },
) {
  const { weight = 900, align = 'center', letterSpacing = 0, maxWidth, shadow } = opts;
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  let fs = size;
  const setFont = () => {
    ctx.font = `${weight} ${fs}px ${FONT}`;
    if ('letterSpacing' in ctx) {
      (ctx as unknown as { letterSpacing: string }).letterSpacing = `${letterSpacing * fs}px`;
    }
  };
  setFont();
  if (maxWidth) {
    while (fs > size * 0.4 && ctx.measureText(text).width > maxWidth) {
      fs *= 0.95;
      setFont();
    }
  }
  const g = ctx.createLinearGradient(0, y - fs / 2, 0, y + fs / 2);
  g.addColorStop(0, '#fdebab');
  g.addColorStop(0.45, '#e7c25c');
  g.addColorStop(1, '#b8862a');
  ctx.shadowColor = 'rgba(60, 40, 6, 0.6)';
  ctx.shadowOffsetY = shadow;
  ctx.fillStyle = g;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Dibuja la foto con object-fit: cover y object-position: center top. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / s;
  const sh = h / s;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = 0;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function renderCard(
  frame: HTMLImageElement,
  photo: HTMLImageElement | null,
  d: TarjetaExport,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = OUT_W;
  canvas.height = OUT_H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, OUT_W, OUT_H);

  const W = OUT_W;
  const H = Math.round(W * FRAME_RATIO);
  const oy = Math.round((OUT_H - H) / 2);
  ctx.translate(0, oy);

  const cq = W / 100;
  const px = (p: number) => (p / 100) * W;
  const py = (p: number) => (p / 100) * H;
  // En pantalla la sombra es de 1px sobre una tarjeta de ~300px de ancho.
  const shadow = Math.max(1, W / 300);

  if (photo) drawCover(ctx, photo, px(34), py(4), px(53), py(48));
  ctx.drawImage(frame, 0, 0, W, H);

  goldText(ctx, String(d.ovr), px(19), py(13), 12 * cq, { letterSpacing: -0.02, shadow });
  goldText(ctx, d.position, px(19), py(32), 8 * cq, { shadow, maxWidth: px(26) });
  goldText(ctx, d.name, px(50), py(57), 11 * cq, {
    letterSpacing: 0.01,
    maxWidth: px(78),
    shadow,
  });
  goldText(ctx, String(d.heightCm), W - px(64), py(62.5), 4.6 * cq, {
    weight: 800,
    align: 'right',
    shadow,
  });
  goldText(ctx, d.hand, px(52), py(62.5), 4.6 * cq, { weight: 800, align: 'left', shadow });
  d.stats.forEach((v, i) =>
    goldText(ctx, String(v), px(NUM_X[i]), py(78), 6.5 * cq, { shadow }),
  );
  d.cups.forEach((v, i) =>
    goldText(ctx, String(v), px(CUP_X[i]), py(87), 5.5 * cq, { shadow }),
  );

  return canvas;
}

// ---------- PNG: guardar la resolución (pHYs) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array, start = 0, end = data.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Inserta un chunk pHYs (DPI) justo después del IHDR. */
function withDpi(png: Uint8Array, dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // metros
  dv.setUint32(17, crc32(chunk, 4, 17));
  const ihdrEnd = 8 + 25; // firma + IHDR (4 largo + 4 tipo + 13 datos + 4 crc)
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (!b) return reject(new Error('No se pudo generar la imagen'));
      b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, 'image/png');
  });
}

// ---------- ZIP mínimo (sin compresión: los PNG ya vienen comprimidos) ----------

function buildZip(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // nombres en UTF-8
    lv.setUint16(8, 0, true); // sin compresión
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    parts.push(local, f.data);

    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);

    offset += local.length + size;
  }

  const cenSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/zip' });
}

function safeFileName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return base || 'jugador';
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Genera un PNG por tarjeta (5 × 8 cm a 600 ppp) y descarga todos juntos en
 * un .zip. `onProgress` recibe (hechas, total).
 */
export async function downloadAllTarjetas(
  cards: TarjetaExport[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ total: number; sinFoto: string[] }> {
  await ensureFonts();
  const frame = await loadImage(FRAME_SRC).catch(() => {
    throw new Error('No se encontró el marco de la tarjeta (legends-frame.png).');
  });

  const files: { name: string; data: Uint8Array }[] = [];
  const used = new Set<string>();
  const sinFoto: string[] = [];
  onProgress?.(0, cards.length);

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const photo = await loadImage(c.photoUrl).catch(() => null);
    if (!photo) sinFoto.push(c.name);
    const canvas = renderCard(frame, photo, c);
    const png = withDpi(await canvasToPng(canvas), DPI);

    let base = `tarjeta-${safeFileName(c.name)}`;
    let n = 2;
    while (used.has(base)) base = `tarjeta-${safeFileName(c.name)}-${n++}`;
    used.add(base);
    files.push({ name: `${base}.png`, data: png });

    canvas.width = canvas.height = 0; // liberar memoria (iOS)
    onProgress?.(i + 1, cards.length);
  }

  downloadBlob(buildZip(files), 'tarjetas-basquet-martes.zip');
  return { total: files.length, sinFoto };
}
