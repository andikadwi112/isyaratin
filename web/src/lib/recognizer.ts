// Pengenal isyarat BISINDO berbasis contoh (few-shot), berjalan real-time di browser.
//
//  - Isyarat STATIS (huruf abjad jari / pose diam): k-Nearest Neighbor pada bentuk tangan
//    yang dinormalisasi (relatif pergelangan, diskalakan ukuran tangan).
//  - Isyarat DINAMIS (kata dengan gerakan): streaming subsequence-DTW (algoritma SPRING)
//    terhadap template rekaman tim, sehingga gerakan bisa dikenali kapan pun dimulai
//    tanpa tombol "mulai/selesai".
//
// Keuntungan pendekatan ini: tim cukup merekam 5–10 contoh per isyarat lewat halaman /rekam,
// tanpa proses training berjam-jam, dan model langsung ter-update untuk semua pengguna.
import type { Frame, Hand } from './hands';

export interface Sample { id: number; label: string; kind: 'static' | 'dynamic'; frames: Frame[]; recorder?: string | null }

interface HandFeat { s: Float32Array; v: [number, number]; size: number; wx: number; wy: number }
/** rel = posisi pergelangan kanan relatif terhadap kiri (dalam satuan ukuran tangan), jika dua tangan terlihat */
export interface Feat { l: HandFeat | null; r: HandFeat | null; speed: number; rel: [number, number] | null }

const MISS = 0.6;        // penalti jika satu tangan ada di template tapi tidak di input (atau sebaliknya)
const VEL_W = 0.06;      // bobot arah/kecepatan pergelangan pada isyarat dinamis
const VEL_SAT = 4;       // kecepatan disaturasi: arah gerak lebih penting daripada cepat-lambatnya
const Z_W = 0.5;         // bobot sumbu kedalaman (z MediaPipe lebih noisy)
const STILL = 1.6;
const REL_W = Number((globalThis as any).__REL_W ?? 0.08); // bobot posisi relatif antar dua tangan       // batas "tangan diam" (ukuran-tangan per detik)
const DYN_FPS = 15;      // laju sampling untuk pencocokan dinamis

// ---------- fitur ----------
function handShape(h: number[]): { s: Float32Array; size: number; wx: number; wy: number } {
  const wx = h[0], wy = h[1], wz = h[2];
  // ukuran tangan = rata-rata panjang 4 tulang telapak (lebih stabil terhadap rotasi daripada satu tulang)
  let size = 0;
  for (const k of [5, 9, 13, 17]) size += Math.hypot(h[k * 3] - wx, h[k * 3 + 1] - wy, (h[k * 3 + 2] - wz) * Z_W);
  size = size / 4 || 1e-3;
  const s = new Float32Array(63);
  for (let i = 0; i < 21; i++) {
    s[i * 3] = (h[i * 3] - wx) / size;
    s[i * 3 + 1] = (h[i * 3 + 1] - wy) / size;
    s[i * 3 + 2] = ((h[i * 3 + 2] - wz) / size) * Z_W;
  }
  return { s, size, wx, wy };
}

/** Mengubah deretan frame mentah menjadi fitur (dengan kecepatan dari frame sebelumnya). */
export class Featurizer {
  private prev: { l: { x: number; y: number; vx: number; vy: number } | null; r: { x: number; y: number; vx: number; vy: number } | null } = { l: null, r: null };
  private prevT = 0;

  reset() { this.prev = { l: null, r: null }; this.prevT = 0; }

  push(f: Frame, t: number): Feat {
    const dt = this.prevT ? Math.min(Math.max((t - this.prevT) / 1000, 1 / 120), 0.25) : 1 / 30;
    this.prevT = t;
    let speed = 0;
    const one = (h: Hand, side: 'l' | 'r'): HandFeat | null => {
      if (!h) { this.prev[side] = null; return null; }
      const { s, size, wx, wy } = handShape(h);
      const p = this.prev[side];
      let vx = 0, vy = 0;
      if (p) {
        // kecepatan dinormalisasi ukuran tangan, dihaluskan (EMA)
        vx = 0.5 * p.vx + 0.5 * ((wx - p.x) / size / dt);
        vy = 0.5 * p.vy + 0.5 * ((wy - p.y) / size / dt);
      }
      this.prev[side] = { x: wx, y: wy, vx, vy };
      speed = Math.max(speed, Math.hypot(vx, vy));
      const mag = Math.hypot(vx, vy);
      const k = mag > 0 ? (VEL_SAT * mag) / (VEL_SAT + mag) / mag : 0; // |v'| = SAT·|v|/(SAT+|v|)
      return { s, v: [vx * k, vy * k], size, wx, wy };
    };
    const l = one(f.l, 'l'), r = one(f.r, 'r');
    const rel: [number, number] | null = l && r
      ? [(r.wx - l.wx) / ((l.size + r.size) / 2), (r.wy - l.wy) / ((l.size + r.size) / 2)]
      : null;
    return { l, r, speed, rel };
  }
}

export function featurizeSeq(frames: Frame[], fps = 30): Feat[] {
  const fz = new Featurizer();
  return frames.map((f, i) => fz.push(f, f.t ?? i * (1000 / fps)));
}

function rms(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < 63; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s / 21);
}

export function frameDist(a: Feat, b: Feat, useVel: boolean): number {
  let d = 0, n = 0;
  for (const side of ['l', 'r'] as const) {
    const A = a[side], B = b[side];
    if (!A && !B) continue;
    n++;
    if (!A || !B) { d += MISS; continue; }
    d += rms(A.s, B.s);
    if (useVel) d += VEL_W * Math.hypot(A.v[0] - B.v[0], A.v[1] - B.v[1]);
  }
  if (!n) return MISS;
  d /= n;
  // isyarat dua tangan: jarak & arah antar tangan ikut menentukan
  if (a.rel && b.rel) d += REL_W * Math.hypot(a.rel[0] - b.rel[0], a.rel[1] - b.rel[1]);
  return d;
}

const present = (f: Feat) => !!(f.l || f.r);

/** Resample berdasarkan waktu ke laju DYN_FPS (supaya template & input sebanding). */
export function resampleByTime(frames: Frame[], fps = DYN_FPS): Frame[] {
  if (!frames.length) return frames;
  const hasT = frames.every((f) => typeof f.t === 'number');
  const ts = frames.map((f, i) => (hasT ? (f.t as number) : i * 33.33));
  const out: Frame[] = [];
  const step = 1000 / fps;
  let j = 0;
  for (let t = ts[0]; t <= ts[ts.length - 1] + 1; t += step) {
    while (j < ts.length - 1 && ts[j + 1] <= t) j++;
    out.push({ ...frames[j], t });
  }
  return out;
}

/** Versi cermin sebuah frame (kiri↔kanan): agar isyarat peraga kidal / foto tercermin tetap dikenali.
 *  Fitur memakai koordinat relatif pergelangan, jadi cukup membalik tanda sumbu x. */
export function mirrorFrame(f: Frame): Frame {
  const flip = (h: Hand) => (h ? h.map((v, i) => (i % 3 === 0 ? -v : v)) : null);
  return { l: flip(f.r), r: flip(f.l), t: f.t };
}

/** Buang frame tanpa tangan di awal/akhir rekaman. */
export function trimFrames(frames: Frame[]): Frame[] {
  let a = 0, b = frames.length - 1;
  while (a <= b && !frames[a].l && !frames[a].r) a++;
  while (b >= a && !frames[b].l && !frames[b].r) b--;
  return frames.slice(a, b + 1);
}

/**
 * DTW dengan pola langkah terbatas (sama dengan versi streaming):
 * tiap frame input maju 0, 1, atau 2 frame template → gerakan boleh 2× lebih cepat, atau lebih lambat.
 * Biaya dinormalisasi per frame input.
 */
export function dtwCost(A: Feat[], B: Feat[]): number {
  const n = A.length, m = B.length;
  let prev = new Float64Array(m + 1).fill(Infinity);
  prev[0] = 0;
  let cur = new Float64Array(m + 1);
  for (let i = 1; i <= n; i++) {
    cur.fill(Infinity);
    for (let j = 1; j <= m; j++) {
      const best = Math.min(prev[j - 1], prev[j], j >= 2 ? prev[j - 2] : Infinity);
      if (best < Infinity) cur[j] = best + frameDist(A[i - 1], B[j - 1], true);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m] / n;
}

function percentile(xs: number[], p: number) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

// ---------- SPRING: streaming subsequence DTW ----------
class SpringTemplate {
  // D[j] = biaya kumulatif terbaik yang berakhir di frame template j pada frame input terakhir
  // L[j] = jumlah frame input di jalur itu; S[j] = indeks frame input awal
  D: Float64Array; L: Float64Array; S: Float64Array;
  nD: Float64Array; nL: Float64Array; nS: Float64Array;
  constructor(public label: string, public seq: Feat[], public stride = 1) {
    const m = seq.length + 1;
    this.D = new Float64Array(m); this.L = new Float64Array(m); this.S = new Float64Array(m);
    this.nD = new Float64Array(m); this.nL = new Float64Array(m); this.nS = new Float64Array(m);
    this.reset();
  }
  reset() { this.D.fill(Infinity); this.D[0] = 0; this.L.fill(0); this.S.fill(0); }
  /**
   * Streaming subsequence DTW (SPRING) dengan pola langkah terbatas:
   * frame input baru boleh maju 0 (input melambat), 1, atau 2 (input 2× lebih cepat) frame template.
   * Kolom 0 selalu 0 → kecocokan boleh mulai kapan saja. Mengembalikan biaya rata-rata per frame input
   * untuk kecocokan yang berakhir di frame ini.
   */
  step(x: Feat, idx: number): number {
    const T = this.seq, m = T.length;
    const { D, L, S, nD, nL, nS } = this;
    nD[0] = 0; nL[0] = 0; nS[0] = idx + 1;
    for (let j = 1; j <= m; j++) {
      // kandidat asal: (input-1, j-1), (input-1, j), (input-1, j-2)
      let best = D[j - 1], bl = L[j - 1], bs = j - 1 === 0 ? idx : S[j - 1];
      if (D[j] < best) { best = D[j]; bl = L[j]; bs = S[j]; }
      if (j >= 2 && D[j - 2] < best) { best = D[j - 2]; bl = L[j - 2]; bs = j - 2 === 0 ? idx : S[j - 2]; }
      if (best === Infinity) { nD[j] = Infinity; nL[j] = 0; nS[j] = idx; continue; }
      nD[j] = best + frameDist(x, T[j - 1], true); nL[j] = bl + 1; nS[j] = bs;
    }
    this.D = nD; this.L = nL; this.S = nS; this.nD = D; this.nL = L; this.nS = S;
    const span = this.L[m];
    const len = m * this.stride; // panjang asli template (dalam frame 15 fps)
    if (!Number.isFinite(this.D[m]) || span < Math.max(3, len * 0.45) || span > len * 2.5) return Infinity;
    return this.D[m] / span;
  }
  /** indeks frame input tempat kecocokan terakhir dimulai */
  get matchStart() { return this.S[this.seq.length]; }
}

export interface RecognizerLive {
  hands: boolean;
  moving: boolean;
  staticBest: { label: string; dist: number; thr: number } | null;
  dynBest: { label: string; cost: number; thr: number } | null;
  holdProgress: number; // 0..1 menuju huruf/pose statis dikonfirmasi
}

export type RecognizerEvent = { kind: 'static' | 'dynamic'; label: string; score: number };

export class Recognizer {
  private staticPts: { label: string; f: Feat; sid: number }[] = [];
  private templates: SpringTemplate[] = [];
  thrStatic = 0.22;
  thrDyn = 0.3;
  /** ambang per kata (dinamis), dikalibrasi dari variasi antar-contoh kata itu */
  thrDynByLabel = new Map<string, number>();
  static DYN_THR_MULT = Number((globalThis as any).__DYN_MULT ?? 1.6);
  static DYN_MARGIN = Number((globalThis as any).__DYN_MARGIN ?? 0.88);
  sensitivity = 1; // > 1 = lebih mudah menerima (lebih longgar)
  labels: { static: string[]; dynamic: string[] } = { static: [], dynamic: [] };

  private fz = new Featurizer();
  private dynFz = new Featurizer();
  private lastDynT = 0;
  private dynIdx = 0;
  private stableLabel = '';
  private stableCount = 0;
  private lastEmitted = '';
  private releaseCount = 0;
  private cand: { label: string; cost: number; age: number } | null = null;
  private cooldownUntil = 0;
  live: RecognizerLive = { hands: false, moving: false, staticBest: null, dynBest: null, holdProgress: 0 };

  static readonly HOLD_FRAMES = 9;
  /** isyarat kata harus menempuh gerak pergelangan minimal ini (dalam satuan ukuran tangan) */
  static MIN_WORD_MOVE = Number((globalThis as any).__MIN_MOVE ?? 1.2);
  static DYN_THR_CAP = Number((globalThis as any).__DYN_CAP ?? 1.2);
  private cum = new Float64Array(1024); // jarak tempuh pergelangan kumulatif per frame 15fps (ring buffer)
  private prevW: { l: [number, number, number] | null; r: [number, number, number] | null } = { l: null, r: null };
  private prevT = 0;
  private absentRun = 0;
  private lastWord = '';
  private lastWordT = -1e9;
  private postWord = false;
  private recentMove = 0; // jarak tempuh pergelangan ±0,5 detik terakhir

  load(input: Sample[], mirror = true) {
    this.staticPts = [];
    this.templates = [];
    // tambahkan versi cermin tiap contoh (id negatif agar kalibrasi tetap per-contoh)
    const samples = mirror
      ? [...input, ...input.map((s) => ({ ...s, id: -s.id - 1, frames: s.frames.map(mirrorFrame) }))]
      : input;
    const statics = samples.filter((s) => s.kind === 'static');
    const dyns = samples.filter((s) => s.kind === 'dynamic');

    for (const s of statics) {
      const feats = featurizeSeq(trimFrames(s.frames)).filter(present);
      const step = Math.max(1, Math.floor(feats.length / 12));
      for (let i = 0; i < feats.length; i += step) this.staticPts.push({ label: s.label, f: feats[i], sid: s.id });
    }
    for (const s of dyns) {
      const fr = resampleByTime(trimFrames(s.frames));
      if (fr.length < 4) continue;
      let seq = featurizeSeq(fr, DYN_FPS);
      const stride = seq.length > 40 ? Math.ceil(seq.length / 40) : 1;
      if (stride > 1) seq = seq.filter((_, i) => i % stride === 0);
      this.templates.push(new SpringTemplate(s.label, seq, stride));
    }
    this.labels = {
      static: [...new Set(statics.map((s) => s.label))].sort(),
      dynamic: [...new Set(dyns.map((s) => s.label))].sort(),
    };
    this.calibrate();
    this.resetState();
  }

  /** Ambang otomatis dari variasi antar-contoh label yang sama. */
  private calibrate() {
    const intra: number[] = [];
    const bySid = new Map<number, { label: string; f: Feat }[]>();
    for (const p of this.staticPts) { if (!bySid.has(p.sid)) bySid.set(p.sid, []); bySid.get(p.sid)!.push(p); }
    for (const [sid, pts] of bySid) {
      const others = this.staticPts.filter((p) => p.sid !== sid && p.label === pts[0].label);
      if (!others.length) continue;
      const f = pts[Math.floor(pts.length / 2)].f;
      intra.push(Math.min(...others.map((o) => frameDist(f, o.f, false))));
    }
    const ps = percentile(intra, 0.8);
    this.thrStatic = Number.isFinite(ps) ? Math.min(0.4, Math.max(0.12, ps * 1.8)) : 0.22;

    // ambang dinamis per kata: persentil-80 biaya DTW antar contoh kata yang sama
    const all: number[] = [];
    this.thrDynByLabel.clear();
    const byLabel = new Map<string, SpringTemplate[]>();
    for (const t of this.templates) { if (!byLabel.has(t.label)) byLabel.set(t.label, []); byLabel.get(t.label)!.push(t); }
    for (const [label, ts] of byLabel) {
      const costs: number[] = [];
      for (let i = 0; i < ts.length && i < 8; i++) for (let j = 0; j < ts.length && j < 8; j++) {
        if (i === j) continue;
        const c = dtwCost(ts[i].seq, ts[j].seq);
        if (Number.isFinite(c)) costs.push(c);
      }
      const p = percentile(costs, 0.8);
      if (Number.isFinite(p)) { this.thrDynByLabel.set(label, Math.min(Recognizer.DYN_THR_CAP, Math.max(0.15, p * Recognizer.DYN_THR_MULT))); all.push(p); }
    }
    const pd = percentile(all, 0.5);
    this.thrDyn = Number.isFinite(pd) ? Math.min(Recognizer.DYN_THR_CAP, Math.max(0.15, pd * Recognizer.DYN_THR_MULT)) : 0.3;
  }

  resetState() {
    this.fz.reset(); this.dynFz.reset();
    for (const t of this.templates) t.reset();
    this.stableLabel = ''; this.stableCount = 0; this.lastEmitted = ''; this.cand = null;
    this.lastDynT = 0; this.dynIdx = 0; this.cooldownUntil = 0;
    this.releaseCount = 0; this.cum.fill(0); this.prevW = { l: null, r: null }; this.prevT = 0;
    this.absentRun = 0; this.lastWord = ''; this.lastWordT = -1e9; this.postWord = false; this.recentMove = 0;
  }

  get ready() { return this.staticPts.length > 0 || this.templates.length > 0; }

  private classifyStatic(x: Feat) {
    if (!this.staticPts.length) return null;
    const K = 5;
    const best: { label: string; d: number }[] = [];
    for (const p of this.staticPts) {
      const d = frameDist(x, p.f, false);
      if (best.length < K || d < best[best.length - 1].d) {
        best.push({ label: p.label, d });
        best.sort((a, b) => a.d - b.d);
        if (best.length > K) best.pop();
      }
    }
    const votes = new Map<string, number>();
    for (const b of best) votes.set(b.label, (votes.get(b.label) || 0) + 1 / (b.d + 0.02));
    const label = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const dist = best.find((b) => b.label === label)!.d;
    return { label, dist };
  }

  /** Klasifikasi satu frame statis (untuk evaluasi akurasi). */
  predictStatic(frame: Frame) { return this.classifyStatic(new Featurizer().push(frame, 0)); }

  /** Proses satu frame kamera. Mengembalikan event jika ada isyarat yang dikenali. */
  push(frame: Frame, t: number): RecognizerEvent | null {
    // jeda panjang (tab tersembunyi, kamera mati-nyala): mulai bersih agar potongan lama tidak tersambung
    if (this.prevT && (t - this.prevT > 600 || t < this.prevT)) this.resetState();
    this.prevT = t;
    const x = this.fz.push(frame, t);
    const hands = present(x);
    const moving = x.speed > STILL;
    this.live.hands = hands;
    this.live.moving = moving;
    this.absentRun = hands ? 0 : this.absentRun + 1;
    // tangan benar-benar turun → boleh mengulang huruf/kata yang sama
    if (this.absentRun >= 5) { this.lastEmitted = ''; this.postWord = false; this.lastWord = ''; }
    if (this.postWord && t - this.lastWordT > 2500) { this.postWord = false; this.lastWord = ''; }
    let event: RecognizerEvent | null = null;

    // --- dinamis (diambil sampel 15 fps) ---
    if (this.templates.length && t - this.lastDynT >= 1000 / DYN_FPS - 5) {
      this.lastDynT = t;
      const xd = this.dynFz.push(frame, t);
      const idx = this.dynIdx++;
      // jarak tempuh pergelangan (satuan ukuran tangan), kumulatif
      let step = 0;
      for (const side of ['l', 'r'] as const) {
        const h = xd[side], p = this.prevW[side];
        if (h && p) step = Math.max(step, Math.hypot(h.wx - p[0], h.wy - p[1]) / ((h.size + p[2]) / 2));
        this.prevW[side] = h ? [h.wx, h.wy, h.size] : null;
      }
      const N = this.cum.length;
      this.cum[idx % N] = (idx ? this.cum[(idx - 1) % N] : 0) + Math.min(step, 2);
      this.recentMove = this.cum[idx % N] - (idx >= 8 ? this.cum[(idx - 8) % N] : 0);
      const perLabel = new Map<string, { c: number; start: number }>();
      for (const tp of this.templates) {
        const c = tp.step(xd, idx);
        if (c < (perLabel.get(tp.label)?.c ?? Infinity)) perLabel.set(tp.label, { c, start: tp.matchStart });
      }
      const ranked = [...perLabel.entries()].sort((a, b) => a[1].c - b[1].c);
      const [bl, best] = ranked[0] ?? ['', { c: Infinity, start: idx }];
      const bc = best.c;
      const thr = (this.thrDynByLabel.get(bl) ?? this.thrDyn) * this.sensitivity;
      const second = ranked[1]?.[1].c ?? Infinity;
      // gerak pergelangan selama rentang yang cocok: isyarat kata harus benar-benar bergerak
      const s0 = Math.max(0, Math.min(idx, Math.round(best.start)));
      const moved = idx - s0 < N ? this.cum[idx % N] - (s0 ? this.cum[(s0 - 1) % N] : 0) : Infinity;
      this.live.dynBest = Number.isFinite(bc) ? { label: bl, cost: bc, thr } : null;
      const ok = hands && bc < thr && bc < second * Recognizer.DYN_MARGIN && t > this.cooldownUntil
        && moved >= Recognizer.MIN_WORD_MOVE && bl !== this.lastWord;
      if (ok) {
        if (!this.cand || bc < this.cand.cost) this.cand = { label: bl, cost: bc, age: 0 };
        else this.cand.age++;
      } else if (this.cand) this.cand.age = 99;
      if (this.cand && this.cand.age >= 2) {
        event = { kind: 'dynamic', label: this.cand.label, score: 1 - this.cand.cost / thr };
        this.lastWord = this.cand.label;
        this.lastWordT = t;
        this.postWord = true; // pose akhir kata jangan dibaca sebagai huruf
        this.cand = null;
        this.cooldownUntil = t + 500;
        for (const tp of this.templates) tp.reset();
        this.stableCount = 0; this.stableLabel = '';
      }
    }
    if (event) { this.live.holdProgress = 0; return event; }

    // --- statis (harus diam sebentar) ---
    if (!hands) {
      this.live.staticBest = null; this.stableCount = 0; this.stableLabel = '';
      this.live.holdProgress = 0;
      return null;
    }
    const sb = this.classifyStatic(x);
    const thr = this.thrStatic * this.sensitivity;
    this.live.staticBest = sb ? { label: sb.label, dist: sb.dist, thr } : null;
    // sedang membentuk kata? jangan keluarkan huruf dulu
    // (hanya jika tangan baru saja bergerak: pose diam yang mirip awal sebuah kata tidak dihitung)
    const wordForming = !!this.cand || (this.recentMove > 0.6 && !!this.live.dynBest && this.live.dynBest.cost < this.live.dynBest.thr);
    const accepted = sb && sb.dist < thr && !moving && !wordForming && !this.postWord && t > this.cooldownUntil ? sb.label : '';
    if (accepted && accepted === this.stableLabel) this.stableCount++;
    else { this.stableLabel = accepted; this.stableCount = accepted ? 1 : 0; }
    // huruf sama boleh diulang hanya setelah tangan turun, atau setelah huruf LAIN stabil cukup lama
    if (accepted && accepted !== this.lastEmitted) this.releaseCount++; else if (accepted) this.releaseCount = 0;
    if (this.releaseCount > 10) this.lastEmitted = '';

    this.live.holdProgress = accepted && accepted !== this.lastEmitted ? Math.min(1, this.stableCount / Recognizer.HOLD_FRAMES) : 0;
    if (accepted && this.stableCount >= Recognizer.HOLD_FRAMES && accepted !== this.lastEmitted) {
      this.lastEmitted = accepted;
      this.releaseCount = 0;
      return { kind: 'static', label: accepted, score: 1 - sb!.dist / thr };
    }
    return null;
  }
}

/**
 * Menyusun hasil pengenalan menjadi kalimat:
 *  - label 1 karakter (huruf abjad jari) dikumpulkan jadi ejaan kata,
 *  - label lain dianggap kata utuh,
 *  - tangan turun ±1 detik → ejaan jadi kata; ±2,2 detik → kalimat dikirim.
 */
export class SignComposer {
  words: string[] = [];
  spelled = '';
  private lastHands = 0;
  constructor(private onChange: (text: string, final: boolean) => void, public autoSendMs = 2200) {}

  get text() { return [...this.words, this.spelled].filter(Boolean).join(' '); }

  add(label: string) {
    if (label.length === 1) this.spelled += label;
    else { this.flushSpelled(); this.words.push(label); }
    this.onChange(this.text, false);
  }

  private flushSpelled() { if (this.spelled) { this.words.push(this.spelled); this.spelled = ''; } }

  tick(hands: boolean, t: number) {
    if (hands) { this.lastHands = t; return; }
    const idle = t - this.lastHands;
    if (this.spelled && idle > 1500) { this.flushSpelled(); this.onChange(this.text, false); }
    if (this.autoSendMs > 0 && this.words.length && idle > this.autoSendMs) this.send();
  }

  backspace() {
    if (this.spelled) this.spelled = this.spelled.slice(0, -1); else this.words.pop();
    this.onChange(this.text, false);
  }

  send() {
    this.flushSpelled();
    const text = this.text;
    this.words = [];
    if (text) this.onChange(text, true);
  }

  clear() { this.words = []; this.spelled = ''; this.onChange('', false); }
}
