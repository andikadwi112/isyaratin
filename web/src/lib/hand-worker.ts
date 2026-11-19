/// <reference lib="webworker" />
// Deteksi tangan di Web Worker: pemanasan GPU (bisa ±8 dtk di laptop Windows) dan setiap deteksi
// berjalan di luar thread utama, sehingga video call, tombol, dan sinyal tidak pernah membeku.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { resultToFrame } from './frame';

let lm: HandLandmarker | null = null;
let delegate: 'GPU' | 'CPU' = 'GPU';
let lastTs = -1;

async function create(d: 'GPU' | 'CPU') {
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: d },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.5,
    ...(d === 'GPU' ? { canvas: new OffscreenCanvas(1, 1) } : {}),
  });
}

function blank() {
  const c = new OffscreenCanvas(256, 192);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 256, 192);
  return c.transferToImageBitmap();
}

/** jalankan beberapa deteksi pada gambar kosong; yang pertama = pemanasan (shader GPU tersusun) */
function bench(l: HandLandmarker, runs = 3) {
  const times: number[] = [];
  for (let i = 0; i <= runs; i++) {
    const bmp = blank();
    lastTs = Math.max(lastTs + 1, performance.now());
    const t0 = performance.now();
    try { l.detectForVideo(bmp, lastTs); } finally { bmp.close(); }
    if (i > 0) times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
}

async function init(prefer: 'GPU' | 'CPU') {
  const t0 = performance.now();
  if (prefer === 'GPU') {
    try {
      lm = await create('GPU'); delegate = 'GPU';
      const gpuMs = bench(lm);
      // GPU lambat (driver/WebGL software)? bandingkan dengan CPU dan pakai yang lebih cepat
      if (gpuMs > 40) {
        const cpu = await create('CPU');
        const cpuMs = bench(cpu);
        if (cpuMs < gpuMs) { lm.close(); lm = cpu; delegate = 'CPU'; } else cpu.close();
      }
    } catch {
      lm = await create('CPU'); delegate = 'CPU'; bench(lm, 1);
    }
  } else { lm = await create('CPU'); delegate = 'CPU'; bench(lm, 1); }
  return performance.now() - t0;
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const ms = await init(m.prefer ?? 'GPU');
      (self as any).postMessage({ type: 'ready', delegate, warmMs: Math.round(ms) });
    } catch (err) {
      (self as any).postMessage({ type: 'error', message: String(err) });
    }
  } else if (m.type === 'detect') {
    const bmp: ImageBitmap = m.bitmap;
    if (!lm) { bmp.close(); (self as any).postMessage({ type: 'result', id: m.id, frame: null, error: 'not-ready' }); return; }
    const t0 = performance.now();
    try {
      lastTs = Math.max(lastTs + 1, m.ts);
      const frame = resultToFrame(lm.detectForVideo(bmp, lastTs), m.aspect);
      (self as any).postMessage({ type: 'result', id: m.id, frame, cost: performance.now() - t0 });
    } catch (err) {
      (self as any).postMessage({ type: 'result', id: m.id, frame: null, error: String(err), cost: performance.now() - t0 });
    } finally { bmp.close(); }
  }
};
