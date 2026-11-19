// Mengubah teks (hasil suara lawan bicara) menjadi animasi isyarat BISINDO:
// kata yang ada di kamus → animasi tangan dari rekaman tim; kata lain → dieja huruf per huruf.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { HandCanvas, boundsOf, drawFrame, type HandCanvasHandle } from './HandCanvas';
import type { Sample } from '../lib/recognizer';
import { trimFrames } from '../lib/recognizer';

type Item =
  | { type: 'sign'; text: string; sample: Sample }
  | { type: 'letter'; text: string; word: string; sample?: Sample }
  | { type: 'gap'; text: string };

export interface SignPlayerHandle { enqueue(text: string): void; clear(): void }

function tokenize(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
}

export function buildItems(text: string, dict: Map<string, Sample[]>): Item[] {
  const words = tokenize(text);
  const items: Item[] = [];
  const pick = (label: string) => {
    const xs = dict.get(label);
    return xs?.length ? xs[Math.floor(Math.random() * xs.length)] : undefined;
  };
  for (let i = 0; i < words.length;) {
    let matched = 0;
    for (let n = Math.min(3, words.length - i); n >= 1 && !matched; n--) {
      const phrase = words.slice(i, i + n).join(' ');
      const s = phrase.length > 1 ? pick(phrase) : undefined;
      if (s) { items.push({ type: 'sign', text: phrase, sample: s }); matched = n; }
    }
    if (!matched) {
      const w = words[i];
      for (const ch of w.replace(/-/g, '')) items.push({ type: 'letter', text: ch, word: w, sample: pick(ch) });
      matched = 1;
    }
    i += matched;
    items.push({ type: 'gap', text: '' });
  }
  return items;
}

export const SignPlayer = forwardRef<SignPlayerHandle, { samples: Sample[]; className?: string; onIdle?: () => void }>(
  function SignPlayer({ samples, className, onIdle }, ref) {
    const canvas = useRef<HandCanvasHandle>(null);
    const queue = useRef<Item[]>([]);
    const [label, setLabel] = useState<{ main: string; sub: string } | null>(null);
    const [pending, setPending] = useState(0);

    const dict = useMemo(() => {
      const m = new Map<string, Sample[]>();
      // kata utuh: utamakan rekaman dinamis; huruf: statis
      for (const s of samples) {
        const k = s.label;
        if (!m.has(k)) m.set(k, []);
        m.get(k)!.push(s);
      }
      return m;
    }, [samples]);
    const dictRef = useRef(dict);
    dictRef.current = dict;
    const onIdleRef = useRef(onIdle);
    onIdleRef.current = onIdle;

    useImperativeHandle(ref, () => ({
      enqueue(text) {
        queue.current.push(...buildItems(text, dictRef.current));
        // terlalu jauh tertinggal dari percakapan: buang antrean lama, utamakan ucapan terbaru
        if (queue.current.length > 80) queue.current = queue.current.slice(-40);
        setPending(queue.current.length);
      },
      clear() { queue.current = []; setPending(0); },
    }), []);

    useEffect(() => {
      let raf = 0;
      let cur: { item: Item; start: number; dur: number; frames: any[]; view: [number, number, number, number] } | null = null;
      let idleNotified = true;
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        const cv = canvas.current?.canvas;
        if (!cv) return;
        const ctx = cv.getContext('2d')!;
        if (!cur || now - cur.start >= cur.dur) {
          const item = queue.current.shift();
          setPending(queue.current.length);
          if (!item) {
            if (cur) { cur = null; setLabel(null); ctx.clearRect(0, 0, cv.width, cv.height); }
            if (!idleNotified) { idleNotified = true; onIdleRef.current?.(); }
            return;
          }
          idleNotified = false;
          // percepat jika antrean menumpuk agar tidak tertinggal dari percakapan
          const speed = Math.min(2.5, 1 + 0.15 * Math.max(0, queue.current.length - 3));
          if (item.type === 'gap') {
            cur = { item, start: now, dur: 180 / speed, frames: [], view: [0, 0, 1, 1] };
          } else {
            const frames = item.sample ? trimFrames(item.sample.frames) : [];
            const span = frames.length > 1 && frames[0].t != null ? (frames[frames.length - 1].t! - frames[0].t!) : frames.length * 33;
            const isDyn = item.sample?.kind === 'dynamic';
            const dur = item.type === 'letter' ? 700 : isDyn ? Math.max(600, span) : 1000;
            cur = { item, start: now, dur: dur / speed, frames, view: boundsOf(frames) };
            setLabel(item.type === 'letter'
              ? { main: item.text.toUpperCase(), sub: `mengeja "${item.word}"` }
              : { main: item.text, sub: isDyn ? 'isyarat kata' : 'isyarat' });
          }
        }
        ctx.clearRect(0, 0, cv.width, cv.height);
        const { item, frames, start, dur, view } = cur;
        if (item.type === 'gap') return;
        if (!frames.length) {
          // tidak ada rekaman huruf → kartu huruf
          const W = cv.width, H = cv.height;
          ctx.save();
          ctx.fillStyle = '#ffd23f';
          ctx.font = `700 ${Math.round(H * 0.42)}px 'Bricolage Grotesque', system-ui`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(item.text.toUpperCase(), W / 2, H / 2);
          ctx.restore();
          return;
        }
        const p = Math.min(1, (now - start) / dur);
        const f = item.sample?.kind === 'dynamic' ? frames[Math.min(frames.length - 1, Math.floor(p * frames.length))] : frames[Math.floor(frames.length / 2)];
        const fade = Math.min(1, (now - start) / 120, (start + dur - now) / 120);
        drawFrame(ctx, f, { view, alpha: Math.max(0.15, fade) });
      };
      raf = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(raf);
    }, []);

    return (
      <div className={`signplayer ${className ?? ''}`}>
        <HandCanvas ref={canvas} className="signplayer-canvas" />
        <div className="signplayer-label">
          {label ? (<><strong>{label.main}</strong><span>{label.sub}</span></>) : <span className="muted">Belum ada ucapan untuk diperagakan.</span>}
          {pending > 2 && <em className="queue">{Math.ceil(pending / 2)} lagi</em>}
        </div>
      </div>
    );
  });
