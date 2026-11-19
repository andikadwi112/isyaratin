import { useEffect, useRef } from 'react';
import { HandCanvas, boundsOf, type HandCanvasHandle } from './HandCanvas';
import type { Frame } from '../lib/hands';

/** Memutar ulang rekaman landmark secara berulang (pratinjau / kartu kamus). */
export function LoopPreview({ frames, className, playing = true }: { frames: Frame[]; className?: string; playing?: boolean }) {
  const ref = useRef<HandCanvasHandle>(null);
  useEffect(() => {
    if (!frames.length) return;
    const view = boundsOf(frames);
    const t0 = frames[0].t ?? 0;
    const span = Math.max(400, (frames[frames.length - 1].t ?? frames.length * 33) - t0);
    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const el = (now - start) % (span + 600);
      const target = t0 + Math.min(el, span);
      let i = frames.findIndex((f, k) => (f.t ?? k * 33) >= target);
      if (i < 0) i = frames.length - 1;
      ref.current?.draw(frames[i], { view, glow: true });
      if (playing) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frames, playing]);
  return <HandCanvas ref={ref} className={className} />;
}
