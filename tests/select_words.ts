// Pilih contoh kata paling representatif: per kata, per peraga, ambil yang biaya DTW rata-ratanya
// ke contoh lain kata yang sama paling kecil (medoid). Buang contoh yang terlalu pendek.
import fs from 'node:fs';
import { featurizeSeq, resampleByTime, trimFrames, dtwCost } from '../web/src/lib/recognizer';
const [inFile, outFile, perSignerStr] = process.argv.slice(2);
const PER_SIGNER = Number(perSignerStr || 2);
const data = JSON.parse(fs.readFileSync(inFile, 'utf8')).samples.filter((s: any) => s.frames.length >= 15 && s.frames[s.frames.length - 1].t >= 600);
const prep = (fr: any[]) => { let q = featurizeSeq(resampleByTime(trimFrames(fr)), 15); if (q.length > 40) { const st = Math.ceil(q.length / 40); q = q.filter((_, i) => i % st === 0); } return q; };
const by = new Map<string, any[]>();
for (const s of data) { if (!by.has(s.label)) by.set(s.label, []); by.get(s.label)!.push({ ...s, q: prep(s.frames) }); }
const out: any[] = [];
for (const [label, xs] of by) {
  for (const s of xs) {
    const cs = xs.filter((o) => o !== s).map((o) => dtwCost(s.q, o.q)).filter(Number.isFinite);
    s.score = cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length : Infinity;
  }
  const signers = [...new Set(xs.map((s) => s.signer))];
  const picked: any[] = [];
  for (const sg of signers) picked.push(...xs.filter((s) => s.signer === sg).sort((a, b) => a.score - b.score).slice(0, PER_SIGNER));
  out.push(...picked.map(({ q, score, signer, source_file, ...rest }) => rest));
  console.log(label.padEnd(13), picked.length, 'contoh dari', signers.length, 'peraga');
}
fs.writeFileSync(outFile, JSON.stringify({ app: 'isyaratin', samples: out }));
console.log('total', out.length, '->', outFile);
