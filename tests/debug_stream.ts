// Lacak biaya SPRING terbaik per frame saat streaming satu contoh, untuk memahami kenapa tidak terdeteksi.
import fs from 'node:fs';
import { Recognizer, trimFrames, type Sample } from '../web/src/lib/recognizer';
const data: Sample[] = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).samples.map((s: any, i: number) => ({ ...s, id: i + 1 }));
const test = data.filter((s: any) => s.signer === '1').slice(0, 6);
const train = data.filter((s: any) => s.signer !== '1');
const per = new Map<string, Sample[]>();
for (const s of train) { if (!per.has(s.label)) per.set(s.label, []); if (per.get(s.label)!.length < 8) per.get(s.label)!.push(s); }
const rec = new Recognizer(); rec.load([...per.values()].flat());
console.log('thrDyn', rec.thrDyn.toFixed(3), 'thrStatic', rec.thrStatic.toFixed(3), 'templates', rec.labels.dynamic.length);
for (const s of test) {
  rec.resetState();
  let t = 0, minCost = Infinity, minLabel = '', okFrames = 0, marginFail = 0;
  const fr = trimFrames(s.frames);
  const all = [...Array(30).fill({ l: null, r: null }), ...fr, ...Array(45).fill({ l: null, r: null })];
  for (let i = 0; i < all.length; i++) {
    t += 33; rec.push(all[i], t);
    const d = rec.live.dynBest;
    if (d && d.cost < minCost) { minCost = d.cost; minLabel = d.label; }
    if (d && d.cost < d.thr) okFrames++;
  }
  console.log(`${s.label.padEnd(12)} biaya min ${minCost.toFixed(3)} (${minLabel}) | frame di bawah ambang: ${okFrames} | live.hands=${rec.live.hands}`);
}
