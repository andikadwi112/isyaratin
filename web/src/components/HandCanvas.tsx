// Menggambar tangan "kerangka" bergaya dari data landmark — dipakai untuk overlay kamera,
// pratinjau rekaman, dan animasi isyarat untuk pengguna Tuli.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { HAND_BONES, type Frame } from '../lib/hands';

export interface DrawOpts {
  mirror?: boolean;
  /** Bingkai sumber [x0, y0, w, h] dalam koordinat frame; default memenuhi kanvas (overlay kamera). */
  view?: [number, number, number, number];
  colors?: { l: string; r: string };
  glow?: boolean;
  alpha?: number;
  /** 'cover' = sama seperti <video style=object-fit:cover> */
  fit?: 'contain' | 'cover';
}

// kiri hijau, kanan oranye: dua warna yang tetap terbedakan bagi kebanyakan buta warna
const DEFAULT_COLORS = { l: '#12a37f', r: '#ff6b4a' };

export function drawFrame(ctx: CanvasRenderingContext2D, f: Frame | null, opts: DrawOpts & { aspect?: number } = {}) {
  const { width: W, height: H } = ctx.canvas;
  if (!f) return;
  const colors = opts.colors ?? DEFAULT_COLORS;
  const aspect = opts.aspect ?? W / H;
  const [vx, vy, vw, vh] = opts.view ?? [0, 0, aspect, 1];
  const sx = W / vw, sy = H / vh;
  const s = opts.fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  const P = (h: number[], i: number): [number, number] => {
    let x = (h[i * 3] - vx) * s + ox;
    const y = (h[i * 3 + 1] - vy) * s + oy;
    if (opts.mirror) x = W - x;
    return [x, y];
  };
  const unit = Math.max(1.5, Math.min(W, H) / 120);
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const side of ['l', 'r'] as const) {
    const h = f[side];
    if (!h) continue;
    const c = colors[side];
    // telapak terisi tipis
    ctx.beginPath();
    for (const i of [0, 1, 5, 9, 13, 17]) { const [x, y] = P(h, i); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.closePath();
    ctx.fillStyle = c + '22';
    ctx.fill();
    if (opts.glow) { ctx.shadowColor = c; ctx.shadowBlur = unit * 5; }
    ctx.strokeStyle = c;
    ctx.lineWidth = unit * 2.4;
    ctx.beginPath();
    for (const [a, b] of HAND_BONES) { const [x1, y1] = P(h, a); const [x2, y2] = P(h, b); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < 21; i++) {
      const [x, y] = P(h, i);
      const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.beginPath();
      ctx.arc(x, y, unit * (tip ? 2.6 : 1.8), 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Kotak pembatas seluruh frame (untuk memusatkan animasi). */
export function boundsOf(frames: Frame[], pad = 0.35): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of frames) for (const h of [f.l, f.r]) {
    if (!h) continue;
    for (let i = 0; i < 21; i++) {
      x0 = Math.min(x0, h[i * 3]); x1 = Math.max(x1, h[i * 3]);
      y0 = Math.min(y0, h[i * 3 + 1]); y1 = Math.max(y1, h[i * 3 + 1]);
    }
  }
  if (!Number.isFinite(x0)) return [0, 0, 1, 1];
  const w = x1 - x0, h = y1 - y0, size = Math.max(w, h, 0.12) * (1 + pad);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return [cx - size / 2, cy - size / 2, size, size];
}

export interface HandCanvasHandle { draw(f: Frame | null, opts?: DrawOpts): void; canvas: HTMLCanvasElement | null }

/** Kanvas yang otomatis menyesuaikan ukuran (devicePixelRatio) dengan elemen induknya. */
export const HandCanvas = forwardRef<HandCanvasHandle, { className?: string }>(function HandCanvas({ className }, ref) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = cv.current!;
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.max(1, Math.round(c.clientWidth * dpr));
      c.height = Math.max(1, Math.round(c.clientHeight * dpr));
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, []);
  useImperativeHandle(ref, () => ({
    canvas: cv.current,
    draw(f, opts) {
      const c = cv.current;
      if (!c) return;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      drawFrame(ctx, f, opts);
    },
  }), []);
  return <canvas ref={cv} className={className} />;
});
