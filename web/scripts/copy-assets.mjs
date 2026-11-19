// Salin runtime WASM MediaPipe & unduh model hand landmarker ke public/ (self-hosted, tanpa CDN).
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const wasmSrc = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = path.join(root, 'public/mediapipe/wasm');
fs.mkdirSync(wasmDst, { recursive: true });
for (const f of fs.readdirSync(wasmSrc)) fs.copyFileSync(path.join(wasmSrc, f), path.join(wasmDst, f));

const model = path.join(root, 'public/models/hand_landmarker.task');
if (!fs.existsSync(model)) {
  fs.mkdirSync(path.dirname(model), { recursive: true });
  const url = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`gagal unduh model: ${res.status}`);
  fs.writeFileSync(model, Buffer.from(await res.arrayBuffer()));
  console.log('model diunduh');
}
console.log('aset MediaPipe siap');
