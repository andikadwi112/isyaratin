// Uji logika pengenal dengan tangan sintetis (tanpa kamera).
import { Recognizer, SignComposer, type Sample } from '../web/src/lib/recognizer';
import type { Frame } from '../web/src/lib/hands';

// tangan sintetis: 21 titik; "pose" menentukan jari mana yang ditekuk
function hand(cx: number, cy: number, pose: number[], scale = 0.3, jitter = 0.006): number[] {
  const out: number[] = [];
  const fingerBase = [[-0.5, -0.3], [-0.25, -0.9], [0, -1], [0.25, -0.95], [0.5, -0.8]];
  out.push(cx, cy, 0);
  for (let f = 0; f < 5; f++) {
    for (let j = 1; j <= 4; j++) {
      const bent = pose[f];
      const len = j * 0.35 * (bent ? (j > 2 ? 0.4 : 0.8) : 1);
      const [dx, dy] = fingerBase[f];
      out.push(cx + (dx * len + (bent && j > 2 ? 0.15 : 0)) * scale + (Math.random() - 0.5) * jitter,
               cy + dy * len * scale * (bent && j > 2 ? -0.3 : 1) + (Math.random() - 0.5) * jitter, 0);
    }
  }
  return out;
}
// indeks 9 (pangkal jari tengah) dipakai utk skala → pastikan ada
const A = [1, 1, 1, 1, 1], B = [1, 0, 0, 0, 0], V = [1, 0, 0, 1, 1];
const still = (pose: number[], n = 30, cx = 0.9, cy = 0.5): Frame[] => Array.from({ length: n }, (_, i) => ({ l: null, r: hand(cx, cy, pose), t: i * 33 }));
const wave = (n = 45): Frame[] => Array.from({ length: n }, (_, i) => ({ l: null, r: hand(0.6 + 0.4 * Math.sin((i / n) * Math.PI * 2), 0.5, [0, 0, 0, 0, 0]), t: i * 33 }));
const swipeDown = (n = 45): Frame[] => Array.from({ length: n }, (_, i) => ({ l: null, r: hand(0.9, 0.2 + 0.6 * (i / n), [0, 0, 0, 0, 0]), t: i * 33 }));

let id = 1;
const samples: Sample[] = [];
for (let k = 0; k < 5; k++) {
  samples.push({ id: id++, label: 'a', kind: 'static', frames: still(A) });
  samples.push({ id: id++, label: 'b', kind: 'static', frames: still(B) });
  samples.push({ id: id++, label: 'v', kind: 'static', frames: still(V) });
  samples.push({ id: id++, label: 'halo', kind: 'dynamic', frames: wave(36 + k * 6) });   // kecepatan bervariasi
  samples.push({ id: id++, label: 'turun', kind: 'dynamic', frames: swipeDown(36 + k * 6) });
}
const rec = new Recognizer();
rec.load(samples);
console.log('thrStatic', rec.thrStatic.toFixed(3), 'thrDyn', rec.thrDyn.toFixed(3), rec.labels);

let t = 0;
const out: string[] = [];
const comp = new SignComposer((txt, fin) => { if (fin) out.push('FINAL:' + txt); });
const feed = (frames: Frame[]) => { for (const f of frames) { t += 33; const ev = rec.push(f, t); if (ev) { out.push(`${ev.kind}:${ev.label}`); comp.add(ev.label); } comp.tick(!!(f.l || f.r), t); } };
const none = (n: number): Frame[] => Array.from({ length: n }, () => ({ l: null, r: null }));

feed(none(10)); feed(still(B, 25)); feed(none(5)); feed(still(A, 25)); feed(still(B, 25)); feed(none(40)); // ejaan "bab"
feed(wave(50)); feed(none(10)); feed(swipeDown(45)); feed(none(90));
const before = out.length;
feed(still([0, 1, 0, 1, 0], 60)); feed(none(10)); // pose asing → tidak boleh dikenali
const falsePos = out.slice(before).filter((x) => !x.startsWith('FINAL'));
console.log(out.join(' | '), '| false positives:', falsePos.length ? falsePos : 'none');
const ok = out.includes('static:b') && out.includes('static:a') && out.includes('dynamic:halo') && out.includes('dynamic:turun') && out.some((x) => x.startsWith('FINAL:')) && falsePos.length === 0;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
