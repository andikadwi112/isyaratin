// Ilustrasi hidup di beranda: dua layar video call yang memperagakan cara kerja Isyaratin.
// Tangan digambar dengan renderer landmark yang sama seperti di aplikasi.
import { useEffect, useRef, useState } from 'react';
import { HandCanvas, type HandCanvasHandle } from './HandCanvas';
import type { Frame } from '../lib/hands';
import { Icon } from './Icons';

// pose telapak terbuka (21 titik landmark MediaPipe), koordinat 0..1
const PALM: [number, number][] = [
  [0.5, 0.95], [0.38, 0.86], [0.29, 0.76], [0.23, 0.67], [0.18, 0.59],
  [0.4, 0.58], [0.37, 0.44], [0.355, 0.35], [0.345, 0.27],
  [0.5, 0.56], [0.5, 0.4], [0.5, 0.3], [0.5, 0.21],
  [0.59, 0.58], [0.62, 0.44], [0.635, 0.35], [0.645, 0.28],
  [0.67, 0.63], [0.72, 0.53], [0.75, 0.46], [0.77, 0.4],
];

function wave(angle: number, scale = 1, cx = 0.5, cy = 0.62): Frame {
  const [wx, wy] = PALM[0];
  const c = Math.cos(angle), s = Math.sin(angle);
  const pts = PALM.flatMap(([x, y]) => {
    const dx = (x - wx) * scale, dy = (y - wy) * scale;
    return [cx + (dx * c - dy * s), cy + 0.33 * scale + (dx * s + dy * c), 0];
  });
  return { l: null, r: pts };
}

type Phase = 0 | 1 | 2 | 3;
// 0: Rani berisyarat · 1: teks + suara sampai ke Budi · 2: Budi berbicara · 3: teks + isyarat sampai ke Rani

export function HeroDemo() {
  const hand = useRef<HandCanvasHandle>(null);
  const mini = useRef<HandCanvasHandle>(null);
  const [phase, setPhase] = useState<Phase>(0);

  useEffect(() => {
    const durations = [2200, 2000, 1800, 2600];
    let p: Phase = 0;
    let t: number;
    const next = () => { p = ((p + 1) % 4) as Phase; setPhase(p); t = window.setTimeout(next, durations[p]); };
    t = window.setTimeout(next, durations[0]);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let raf = 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const loop = (now: number) => {
      const a = reduce ? 0 : Math.sin(now / 260) * 0.22;
      hand.current?.draw(wave(a, 0.98, 0.5, 0.55), { view: [0, 0, 1, 1], colors: { l: '#12a37f', r: '#ffd23f' } });
      mini.current?.draw(phase === 3 ? wave(reduce ? 0 : Math.sin(now / 200) * 0.25, 0.8, 0.5, 0.22) : null, { view: [0, 0, 1, 1], colors: { l: '#12a37f', r: '#1b1f3b' } });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  return (
    <div className="demo" aria-label="Contoh percakapan: Rani berisyarat halo, Budi mendengarnya sebagai suara lalu menjawab, dan jawabannya tampil sebagai teks dan isyarat untuk Rani." role="img">
      <div className="tile tile-a">
        <span className="tile-name"><i className="who-dot tuli" />Rani · berisyarat</span>
        <HandCanvas ref={hand} className="tile-hand" />
        <div className={`tile-cap ${phase === 3 ? 'show' : ''}`}>
          <HandCanvas ref={mini} className="mini-hand" />
          <span>“Halo juga! Apa kabar?”</span>
        </div>
        <span className={`tile-badge ${phase === 0 ? 'show' : ''}`}>Isyarat terbaca: <b>HALO</b></span>
      </div>
      <div className="tile tile-b">
        <span className="tile-name"><i className="who-dot dengar" />Budi · berbicara</span>
        <div className={`bars ${phase === 2 ? 'talk' : ''}`} aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 90}ms` }} />)}
        </div>
        <div className={`tile-cap ${phase === 1 ? 'show' : ''}`}>
          <Icon name="speaker" size={18} className="speaker" />
          <span>“Halo!”</span>
        </div>
      </div>
    </div>
  );
}
