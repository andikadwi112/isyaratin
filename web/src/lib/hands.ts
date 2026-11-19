// Deteksi landmark tangan (MediaPipe Hand Landmarker) langsung di browser.
// Tidak ada video yang dikirim ke server — semua komputasi di perangkat pengguna.
import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';

/**
 * 21 titik × (x, y, z). y dalam 0..1 (tinggi gambar), x dikali rasio aspek (lebar/tinggi)
 * supaya skala horizontal & vertikal sama. null = tangan tidak terlihat.
 */
export type Hand = number[] | null;
export interface Frame { l: Hand; r: Hand; t?: number }

let loader: Promise<HandLandmarker> | null = null;
/** delegate yang sedang dipakai ('GPU' | 'CPU'), untuk halaman cek perangkat */
export let activeDelegate: 'GPU' | 'CPU' | null = null;
// MediaPipe mewajibkan timestamp naik terus untuk SATU instance landmarker yang dipakai bersama
let lastTs = -1;

/** Bangun ulang pendeteksi dengan CPU (dipakai jika GPU bermasalah di tengah jalan). */
export function reloadHandLandmarkerCPU(): Promise<HandLandmarker> {
  loader = (async () => {
    const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    activeDelegate = 'CPU';
    return HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.5,
    });
  })();
  loader.catch(() => { loader = null; });
  return loader;
}

export function loadHandLandmarker(): Promise<HandLandmarker> {
  if (!loader) {
    loader = (async () => {
      const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      const make = (delegate: 'GPU' | 'CPU') =>
        HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.6,
          minTrackingConfidence: 0.5,
        });
      try { const g = await make('GPU'); activeDelegate = 'GPU'; return g; }
      catch (e) { console.warn('GPU delegate gagal, pakai CPU', e); const c = await make('CPU'); activeDelegate = 'CPU'; return c; }
    })();
    loader.catch(() => { loader = null; });
  }
  return loader;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function resultToFrame(res: HandLandmarkerResult, aspect = 1): Frame {
  const f: Frame = { l: null, r: null };
  res.landmarks.forEach((lm, i) => {
    const side = res.handedness[i]?.[0]?.categoryName === 'Left' ? 'l' : 'r';
    const key = f[side] ? (side === 'l' ? 'r' : 'l') : side; // dua tangan berlabel sama → isi slot kosong
    if (f[key]) return;
    f[key] = lm.flatMap((p) => [r3(p.x * aspect), r3(p.y), r3(p.z * aspect)]);
  });
  return f;
}

export const hasHands = (f: Frame) => !!(f.l || f.r);

/**
 * Menjalankan deteksi pada <video> secara terus-menerus (dibatasi maxFps).
 * Memakai requestVideoFrameCallback agar hanya memproses frame kamera yang baru.
 */
export class HandTracker {
  private running = false;
  private stopped = false;
  private lastRun = 0;
  private handle = 0;
  fps = 0;
  private fpsCount = 0;
  private fpsT = 0;

  constructor(
    private video: HTMLVideoElement,
    private onFrame: (f: Frame) => void,
    private maxFps = 30,
  ) { this.baseFps = maxFps; }
  private baseFps: number;

  private errors = 0;
  private costAvg = 0; // rata-rata waktu deteksi per frame (ms)
  onFatal?: (e: unknown) => void;

  async start() {
    let lm = await loadHandLandmarker();
    if (this.stopped) return; // dihentikan saat model masih dimuat
    this.running = true;
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    const tick = () => {
      if (!this.running) return;
      const now = performance.now();
      if (v.readyState >= 2 && v.videoWidth > 0 && now - this.lastRun >= 1000 / this.maxFps - 2) {
        this.lastRun = now;
        const ts = Math.max(now, lastTs + 1);
        lastTs = ts;
        try {
          const t0 = performance.now();
          const f = resultToFrame(lm.detectForVideo(v, ts), v.videoWidth / v.videoHeight);
          // HP lambat: turunkan laju deteksi agar video call & UI tetap lancar (minimal 12 fps)
          this.costAvg = this.costAvg ? this.costAvg * 0.9 + (performance.now() - t0) * 0.1 : performance.now() - t0;
          const target = this.costAvg > 45 ? 12 : this.costAvg > 28 ? 18 : this.costAvg > 18 ? 24 : this.baseFps;
          if (target !== this.maxFps) this.maxFps = Math.min(this.baseFps, target);
          f.t = now;
          this.onFrame(f);
          this.errors = 0;
        } catch (e) {
          console.warn(e);
          // GPU/WebGL bermasalah terus-menerus → pindah ke CPU sekali; jika tetap gagal, laporkan
          if (++this.errors === 5) {
            this.running = false;
            reloadHandLandmarkerCPU().then((cpu) => { lm = cpu; this.errors = 0; if (!this.stopped) { this.running = true; tick(); } })
              .catch((err) => this.onFatal?.(err));
            return;
          }
        }
        this.fpsCount++;
        if (now - this.fpsT > 1000) { this.fps = this.fpsCount; this.fpsCount = 0; this.fpsT = now; }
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
