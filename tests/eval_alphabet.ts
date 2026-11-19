// Evaluasi lintas-sumber: latih dengan satu dataset, uji dengan dataset lain (peraga & foto berbeda).
import fs from 'node:fs';
import { Recognizer, type Sample } from '../web/src/lib/recognizer';

const load = (f: string): Sample[] => JSON.parse(fs.readFileSync(f, 'utf8')).samples.map((s: any, i: number) => ({ ...s, id: i + 1 }));
const [fa, fb] = process.argv.slice(2);
const A = load(fa), B = load(fb);

function evaluate(train: Sample[], test: Sample[], name: string) {
  const r = new Recognizer();
  r.load(train);
  let ok = 0, accepted = 0, okAccepted = 0;
  const confusions = new Map<string, number>();
  for (const s of test) {
    const p = r.predictStatic(s.frames[0]);
    if (!p) continue;
    const hit = p.label === s.label;
    if (hit) ok++; else confusions.set(`${s.label}->${p.label}`, (confusions.get(`${s.label}->${p.label}`) || 0) + 1);
    if (p.dist < r.thrStatic) { accepted++; if (hit) okAccepted++; }
  }
  const top = [...confusions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}(${v})`).join(' ');
  console.log(`${name}: top-1 ${(100 * ok / test.length).toFixed(1)}% (${ok}/${test.length}) | lolos ambang ${accepted}, benar ${okAccepted} (${(100 * okAccepted / Math.max(1, accepted)).toFixed(1)}%) | ambang ${r.thrStatic.toFixed(3)}`);
  console.log('   salah terbanyak:', top || '-');
}
evaluate(A, B, 'latih Kemendik → uji UMN');
evaluate(B, A, 'latih UMN → uji Kemendik');
// gabungan: 5-fold sederhana (tiap contoh diuji oleh model tanpa dirinya)
const all = [...A, ...B].map((s, i) => ({ ...s, id: i + 1 }));
let ok = 0;
for (let k = 0; k < 4; k++) {
  const test = all.filter((_, i) => i % 4 === k), train = all.filter((_, i) => i % 4 !== k);
  const r = new Recognizer(); r.load(train);
  for (const s of test) if (r.predictStatic(s.frames[0])?.label === s.label) ok++;
}
console.log(`gabungan (4-fold): top-1 ${(100 * ok / all.length).toFixed(1)}%`);
