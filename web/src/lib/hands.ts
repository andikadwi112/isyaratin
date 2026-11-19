// Deteksi landmark tangan (MediaPipe Hand Landmarker) di perangkat pengguna.
// Model berjalan di Web Worker (hand-worker.ts) agar halaman tidak pernah membeku.
// Tidak ada video yang dikirim ke server — semua komputasi di perangkat pengguna.
import type { Frame } from './frame';

export type { Frame, Hand } from './frame';
export { resultToFrame } from './frame';

/** delegate yang sedang dipakai ('GPU' | 'CPU'), untuk halaman cek perangkat */
export let activeDelegate: 'GPU' | 'CPU' | null = null;
/** lama pemuatan + pemanasan model terakhir (ms), untuk halaman cek perangkat */
export let warmupMs = 0;

type Pending = (r: { frame: Frame | null; cost: number; error?: string }) => void;

class HandEngine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();

  init(prefer: 'GPU' | 'CPU' = 'GPU'): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL('./hand-worker.ts', import.meta.url));
      this.worker = w;
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') { activeDelegate = m.delegate; warmupMs = m.warmMs; resolve(); }
        else if (m.type === 'error') { reject(new Error(m.message)); }
        else if (m.type === 'result') { const p = this.pending.get(m.id); this.pending.delete(m.id); p?.(m); }
      };
      w.onerror = (e) => reject(new Error(e.message || 'worker gagal'));
      w.postMessage({ type: 'init', prefer });
    });
    this.ready.catch(() => { this.worker?.terminate(); this.worker = null; this.ready = null; });
    return this.ready;
  }

  /** Bangun ulang dengan CPU (dipakai jika GPU bermasalah di tengah jalan). */
  async resetCPU() {
    this.worker?.terminate(); this.worker = null; this.ready = null;
    for (const p of this.pending.values()) p({ frame: null, cost: 0, error: 'reset' });
    this.pending.clear();
    return this.init('CPU');
  }

  async detect(source: HTMLVideoElement, ts: number): Promise<{ frame: Frame | null; cost: number; error?: string }> {
    await this.init();
    const bitmap = await createImageBitmap(source);
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker!.postMessage({ type: 'detect', id, bitmap, ts, aspect: source.videoWidth / source.videoHeight }, [bitmap]);
    });
  }
}

export const handEngine = new HandEngine();

/** Muat & panaskan model (aman dipanggil berkali-kali). */
export function loadHandLandmarker(): Promise<void> { return handEngine.init(); }

export const hasHands = (f: Frame) => !!(f.l || f.r);

/**
 * Menjalankan deteksi pada <video> terus-menerus. Hanya satu frame diproses pada satu waktu
 * (frame berikutnya menunggu), sehingga laju otomatis menyesuaikan kecepatan perangkat.
 */
export class HandTracker {
  private running = false;
  private stopped = false;
  private busy = false;
  private lastRun = 0;
  private lastTs = -1;
  private handle = 0;
  private errors = 0;
  private costAvg = 0;
  private baseFps: number;
  fps = 0;
  private fpsCount = 0;
  private fpsT = 0;
  onFatal?: (e: unknown) => void;

  constructor(
    private video: HTMLVideoElement,
    private onFrame: (f: Frame) => void,
    private maxFps = 30,
  ) { this.baseFps = maxFps; }

  async start() {
    await handEngine.init();
    if (this.stopped) return; // dihentikan saat model masih dimuat
    this.running = true;
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    const tick = () => {
      if (!this.running) return;
      const now = performance.now();
      if (!this.busy && v.readyState >= 2 && v.videoWidth > 0 && now - this.lastRun >= 1000 / this.maxFps - 2) {
        this.lastRun = now;
        this.busy = true;
        const ts = Math.max(now, this.lastTs + 1);
        this.lastTs = ts;
        handEngine.detect(v, ts).then(({ frame, cost, error }) => {
          this.busy = false;
          if (!this.running) return;
          if (error || !frame) {
            // GPU/WebGL bermasalah terus-menerus → pindah ke CPU sekali; jika tetap gagal, laporkan
            if (error && error !== 'reset' && ++this.errors === 5) handEngine.resetCPU().then(() => { this.errors = 0; }).catch((e) => this.onFatal?.(e));
            return;
          }
          this.errors = 0;
          // HP lambat: turunkan laju deteksi agar baterai & CPU tidak terkuras (minimal 12 fps)
          this.costAvg = this.costAvg ? this.costAvg * 0.9 + cost * 0.1 : cost;
          const target = this.costAvg > 45 ? 12 : this.costAvg > 28 ? 18 : this.costAvg > 18 ? 24 : this.baseFps;
          this.maxFps = Math.min(this.baseFps, target);
          frame.t = performance.now();
          this.onFrame(frame);
          this.fpsCount++;
          const t = performance.now();
          if (t - this.fpsT > 1000) { this.fps = this.fpsCount; this.fpsCount = 0; this.fpsT = t; }
        }).catch(() => { this.busy = false; });
      }
      this.handle = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };
    tick();
  }

  stop() {
    this.stopped = true;
    this.running = false;
    const v = this.video as HTMLVideoElement & { cancelVideoFrameCallback?: (h: number) => void };
    if (v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(this.handle); else cancelAnimationFrame(this.handle);
  }
}

// Sambungan tulang tangan (indeks landmark MediaPipe)
export const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
