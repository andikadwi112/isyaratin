// Evaluasi kata (WL-BISINDO): leave-one-signer-out, (1) klasifikasi DTW, (2) simulasi streaming real-time.
import fs from 'node:fs';
import { Recognizer, featurizeSeq, resampleByTime, trimFrames, dtwCost, mirrorFrame, type Sample } from '../web/src/lib/recognizer';
import type { Frame } from '../web/src/lib/hands';

const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).samples.map((s: any, i: number) => ({ ...s, id: i + 1 }));
const PER = Number(process.argv[3] || 8); // template per kata dari peraga lain
const signers = [...new Set(data.map((s: any) => s.signer))].sort() as string[];
const prep = (fr: Frame[]) => {
  let seq = featurizeSeq(resampleByTime(trimFrames(fr)), 15);
  if (seq.length > 40) { const st = Math.ceil(seq.length / 40); seq = seq.filter((_, i) => i % st === 0); }
  return seq;
};

let ok = 0, tot = 0, sOk = 0, sAny = 0, sWrong = 0;
const conf = new Map<string, number>();
for (const sg of signers) {
  const test = data.filter((s: any) => s.signer === sg);
  const pool = data.filter((s: any) => s.signer !== sg);
  // ambil PER template per kata, merata antar peraga
  const train: Sample[] = [];
  const byLab = new Map<string, Sample[]>();
  for (const s of pool) { if (!byLab.has(s.label)) byLab.set(s.label, []); byLab.get(s.label)!.push(s); }
  for (const [, xs] of byLab) {
    const bySg = new Map<string, Sample[]>();
    for (const x of xs) { const k = (x as any).signer; if (!bySg.has(k)) bySg.set(k, []); bySg.get(k)!.push(x); }
    const pick: Sample[] = [];
    for (let i = 0; pick.length < PER && i < 20; i++) for (const arr of bySg.values()) if (arr[i] && pick.length < PER) pick.push(arr[i]);
    train.push(...pick);
  }
  const tpl = [...train, ...train.map((s) => ({ ...s, frames: s.frames.map(mirrorFrame) }))].map((s) => ({ label: s.label, seq: prep(s.frames) }));
  // (1) klasifikasi
  for (const s of test) {
    const q = prep(s.frames);
    const best = new Map<string, number>();
    for (const t of tpl) { const c = dtwCost(q, t.seq); if (c < (best.get(t.label) ?? Infinity)) best.set(t.label, c); }
    const ranked = [...best.entries()].filter(([, c]) => Number.isFinite(c)).sort((a, b) => a[1] - b[1]);
    const pred = ranked[0]?.[0] ?? '-';
    tot++; if (pred === s.label) ok++; else conf.set(`${s.label}->${pred}`, (conf.get(`${s.label}->${pred}`) || 0) + 1);
  }
  // (2) streaming: diam 1 dtk, isyarat, diam 1,5 dtk — sama seperti di aplikasi
  const rec = new Recognizer(); rec.load(train);
  for (const s of test.slice(0, Number(process.env.NSTREAM || 64))) {
    rec.resetState();
    let t = 0; const evs: string[] = [];
    const feed = (f: Frame, dt: number) => { t += dt; const e = rec.push(f, t); if (e && e.kind === 'dynamic') evs.push(e.label); };
    for (let i = 0; i < 30; i++) feed({ l: null, r: null }, 33);
    const fr = trimFrames(s.frames);
    for (let i = 0; i < fr.length; i++) feed(fr[i], i ? Math.max(1, (fr[i].t ?? 0) - (fr[i - 1].t ?? 0)) : 33);
    for (let i = 0; i < 45; i++) feed({ l: null, r: null }, 33);
    if (evs.length) sAny++;
    if (evs.includes(s.label)) sOk++;
    if (evs.some((e) => e !== s.label)) sWrong++;
  }
}
let nStream = 0; for (const sg of signers) nStream += Math.min(Number(process.env.NSTREAM || 64), data.filter((s: any) => s.signer === sg).length);
console.log(`template/kata: ${PER} | klasifikasi peraga baru: ${(100 * ok / tot).toFixed(1)}% (${ok}/${tot})`);
console.log(`streaming: terdeteksi benar ${(100 * sOk / nStream).toFixed(1)}%, ada deteksi salah ${(100 * sWrong / nStream).toFixed(1)}%, tidak terdeteksi apa pun ${(100 * (nStream - sAny) / nStream).toFixed(1)}%`);
console.log('tertukar terbanyak:', [...conf.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}(${v})`).join(' '));
