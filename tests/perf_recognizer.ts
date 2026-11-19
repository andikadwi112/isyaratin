// Ukur waktu muat & biaya per frame pengenal dengan seluruh kamus produksi.
import { Recognizer, type Sample } from '../web/src/lib/recognizer';
const res = await fetch('https://rwsys.my.id/api/signs/data');
const { samples } = (await res.json()) as { samples: Sample[] };
let t0 = performance.now();
const r = new Recognizer(); r.load(samples);
console.log(`contoh: ${samples.length} | muat+kalibrasi: ${(performance.now() - t0).toFixed(0)} ms | huruf ${r.labels.static.length}, kata ${r.labels.dynamic.length}`);
const f = samples.find((s) => s.kind === 'dynamic')!.frames;
t0 = performance.now();
let t = 0;
for (let k = 0; k < 300; k++) r.push(f[k % f.length], (t += 33));
const per = (performance.now() - t0) / 300;
console.log(`biaya per frame kamera: ${per.toFixed(2)} ms (anggaran 30 fps = 33 ms; perangkat lemah bisa 3-5x lebih lambat)`);
