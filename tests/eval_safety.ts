// Tes keselamatan pengenal dengan kamus produksi: pose diam tidak boleh memicu kata, huruf tidak boleh berulang.
import fs from 'node:fs';
import { Recognizer, type Sample } from '../web/src/lib/recognizer';
import type { Frame } from '../web/src/lib/hands';

const res = await fetch('https://rwsys.my.id/api/signs/data');
const dict = ((await res.json()) as { samples: Sample[] }).samples;
const heldOut: any[] = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).samples; // kata WL yang TIDAK dipakai di kamus
const inDict = new Set(dict.map((s: any) => s.frames[0]?.t + ':' + JSON.stringify(s.frames[0]?.l?.slice(0, 3))));
const test = heldOut.filter((s) => !inDict.has(s.frames[0]?.t + ':' + JSON.stringify(s.frames[0]?.l?.slice(0, 3))));
const rec = new Recognizer(); rec.load(dict);
let rnd = 7; const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647 - 0.5);
const jitter = (f: Frame): Frame => ({ l: f.l && f.l.map((v) => v + rand() * 0.004), r: f.r && f.r.map((v) => v + rand() * 0.004) });
let t = 0;
const run = (frames: Frame[]) => { const ev: string[] = []; for (const f of frames) { t += 33; const e = rec.push(f, t); if (e) ev.push(e.label); } return ev; };
const none = (n: number): Frame[] => Array(n).fill({ l: null, r: null });

// 1) pose diam 5 dtk (frame pertama 60 kata)
let idleWords = 0, idleCases = 0;
for (const s of test.slice(0, 60)) {
  rec.resetState(); t += 2000;
  const ev = run([...none(10), ...Array.from({ length: 150 }, () => jitter(s.frames[0])), ...none(30)]);
  const words = ev.filter((e) => e.length > 1);
  if (words.length) idleCases++;
  idleWords += words.length;
}
console.log(`[1] pose diam 5 dtk: ${idleCases}/60 kasus memicu kata (total ${idleWords} kata)`);

// 2) huruf ditahan 3 dtk: tidak boleh jadi kata, tidak boleh berulang
const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
let wordLeak = 0, repeats = 0, recognised = 0;
for (const L of letters) {
  const smp = dict.find((s) => s.label === L)!;
  rec.resetState(); t += 2000;
  const ev = run([...none(10), ...Array.from({ length: 90 }, () => jitter(smp.frames[0])), ...none(30)]);
  if (ev.some((e) => e.length > 1)) wordLeak++;
  if (ev.filter((e) => e === L).length > 1) repeats++;
  if (ev.includes(L)) recognised++;
}
console.log(`[2] huruf ditahan 3 dtk: dikenali ${recognised}/26, bocor jadi kata ${wordLeak}/26, berulang ${repeats}/26`);

// 3) huruf ditahan dengan 1 frame hilang tiap 25 frame
let dropRepeats = 0;
for (const L of letters) {
  const smp = dict.find((s) => s.label === L)!;
  rec.resetState(); t += 2000;
  const fr = Array.from({ length: 90 }, (_, i) => (i % 25 === 24 ? { l: null, r: null } : jitter(smp.frames[0])));
  const ev = run([...none(10), ...fr, ...none(30)]);
  if (ev.filter((e) => e === L).length > 1) dropRepeats++;
}
console.log(`[3] huruf + kamera kehilangan tangan sesaat: berulang ${dropRepeats}/26`);

// 4) kata dari peraga yang tak ada di kamus, lalu tangan turun
let ok = 0, stray = 0, wrong = 0, n = 0;
for (const s of test.slice(0, 120)) {
  rec.resetState(); t += 2000; n++;
  const fr = s.frames.map((f: Frame) => jitter(f));
  const ev = run([...none(15), ...fr, ...none(45)]);
  if (ev.includes(s.label)) ok++;
  if (ev.some((e: string) => e.length === 1)) stray++;
  if (ev.some((e: string) => e.length > 1 && e !== s.label)) wrong++;
}
console.log(`[4] kata peraga baru: benar ${(100 * ok / n).toFixed(0)}%, ada huruf nyasar ${(100 * stray / n).toFixed(0)}%, ada kata salah ${(100 * wrong / n).toFixed(0)}% (n=${n})`);
