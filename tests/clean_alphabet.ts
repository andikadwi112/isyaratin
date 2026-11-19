// Bersihkan contoh abjad: buang contoh yang tidak konsisten (leave-one-out salah kelas), lalu pilih maks N per huruf.
import fs from 'node:fs';
import { Recognizer, type Sample } from '../web/src/lib/recognizer';

const [out, nStr, ...files] = process.argv.slice(2);
const N = Number(nStr);
let all: Sample[] = files.flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')).samples).map((s: any, i: number) => ({ ...s, id: i + 1 }));
console.log('awal', all.length);

for (let round = 1; round <= 2; round++) {
  const keep: Sample[] = [];
  // LOO per huruf sekaligus: latih tanpa contoh yang diuji
  for (const s of all) {
    const r = new Recognizer();
    r.load(all.filter((x) => x.id !== s.id));
    const p = r.predictStatic(s.frames[0]);
    if (p?.label === s.label) keep.push(s);
  }
  console.log(`putaran ${round}: tersisa ${keep.length}`);
  all = keep;
}

// maks N per huruf, seimbang antar sumber
const by = new Map<string, Sample[]>();
for (const s of all) { if (!by.has(s.label)) by.set(s.label, []); by.get(s.label)!.push(s); }
const final: any[] = [];
const report: string[] = [];
for (const [label, xs] of [...by.entries()].sort()) {
  const bySrc = new Map<string, Sample[]>();
  for (const s of xs) { const k = s.recorder ?? ''; if (!bySrc.has(k)) bySrc.set(k, []); bySrc.get(k)!.push(s); }
  const pick: Sample[] = [];
  for (let i = 0; pick.length < N && i < 50; i++) for (const arr of bySrc.values()) if (arr[i] && pick.length < N) pick.push(arr[i]);
  final.push(...pick.map(({ id, ...rest }) => rest));
  report.push(`${label}:${pick.length}`);
}
const missing = 'abcdefghijklmnopqrstuvwxyz'.split('').filter((c) => !by.has(c));
console.log(report.join(' '), '| huruf kosong:', missing.join(',') || '-');
fs.writeFileSync(out, JSON.stringify({ app: 'isyaratin', samples: final }));
console.log('akhir', final.length, '->', out);
