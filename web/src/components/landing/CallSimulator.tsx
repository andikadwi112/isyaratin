import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { cn } from '../../lib/utils';

const PHRASES = [
  { gesture: '"HALO, APA KABAR?"', confidence: '98% Akurat', speech: '"Kabar baik Rani! Ayo mulai diskusi."', label: 'Halo, Apa Kabar?' },
  { gesture: '"TERIMA KASIH BANYAK"', confidence: '96% Akurat', speech: '"Sama-sama, senang bisa membantu!"', label: 'Terima Kasih' },
  { gesture: '"TOLONG ULANGI PELAN"', confidence: '97% Akurat', speech: '"Baik, saya ulangi penjelasannya ya."', label: 'Tolong Ulangi' },
];

type Perspective = 'sign' | 'speak';

const NOTES: Record<Perspective, React.ReactNode> = {
  sign: (
    <>
      <span className="size-2 shrink-0 rounded-full bg-indigo-600" aria-hidden="true" />
      <span><strong>Mode Saya Berisyarat:</strong> Ucapan Budi otomatis diubah menjadi teks kontras tinggi &amp; panduan isyarat visual.</span>
    </>
  ),
  speak: (
    <>
      <span className="size-2 shrink-0 rounded-full bg-teal-600" aria-hidden="true" />
      <span><strong>Mode Saya Berbicara:</strong> Isyarat Rani dibacakan lewat audio suara (TTS) &amp; ditampilkan sebagai teks.</span>
    </>
  ),
};

export function CallSimulator() {
  const [pov, setPov] = useState<Perspective>('sign');
  const [idx, setIdx] = useState(0);
  const p = PHRASES[idx];

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-rose-400" />
            <span className="size-2.5 rounded-full bg-amber-400" />
            <span className="size-2.5 rounded-full bg-emerald-400" />
          </div>
          <span className="ml-1 text-xs font-semibold text-zinc-600">Simulasi Langsung &bull; <span className="font-mono text-zinc-800">ISY-842-KLM</span></span>
        </div>

        <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-200/80 p-0.5 text-xs font-medium" role="tablist" aria-label="Perspektif tampilan">
          <button
            type="button"
            onClick={() => setPov('sign')}
            aria-selected={pov === 'sign'}
            className={cn(
              'rounded-md px-2.5 py-1 transition-all',
              pov === 'sign' ? 'bg-white font-semibold text-indigo-700 shadow-sm' : 'text-zinc-600 hover:text-zinc-900',
            )}
          >
            Tampilan: Saya Berisyarat
          </button>
          <button
            type="button"
            onClick={() => setPov('speak')}
            aria-selected={pov === 'speak'}
            className={cn(
              'rounded-md px-2.5 py-1 transition-all',
              pov === 'speak' ? 'bg-white font-semibold text-teal-700 shadow-sm' : 'text-zinc-600 hover:text-zinc-900',
            )}
          >
            Saya Berbicara
          </button>
        </div>
      </div>
      <div className="space-y-3.5 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 p-3">
            <svg className="absolute inset-0 h-full w-full opacity-90" viewBox="0 0 320 240" fill="none" aria-hidden="true">
              <circle cx="160" cy="110" r="95" fill="url(#raniGlow)" opacity="0.25" />
              <circle cx="160" cy="82" r="28" fill="#3f3f46" />
              <path d="M104 210c0-34 25-56 56-56s56 22 56 56" fill="#3f3f46" />
              <g stroke="#2dd4bf" strokeWidth="2" strokeLinecap="round">
                <line x1="112" y1="142" x2="98" y2="115" /><line x1="112" y1="142" x2="108" y2="110" />
                <line x1="112" y1="142" x2="118" y2="112" /><line x1="112" y1="142" x2="126" y2="118" />
                <line x1="112" y1="142" x2="92" y2="132" />
                <line x1="208" y1="138" x2="222" y2="112" /><line x1="208" y1="138" x2="212" y2="108" />
                <line x1="208" y1="138" x2="202" y2="110" /><line x1="208" y1="138" x2="194" y2="116" />
              </g>
              <g fill="#f0fdfa" stroke="#0d9488" strokeWidth="1.5">
                <circle cx="112" cy="142" r="3.5" />
                <circle cx="98" cy="115" r="2.5" /><circle cx="108" cy="110" r="2.5" /><circle cx="118" cy="112" r="2.5" /><circle cx="126" cy="118" r="2.5" />
                <circle cx="208" cy="138" r="3.5" />
                <circle cx="222" cy="112" r="2.5" /><circle cx="212" cy="108" r="2.5" /><circle cx="202" cy="110" r="2.5" />
              </g>
              <defs>
                <radialGradient id="raniGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(160 110) rotate(90) scale(95)">
                  <stop stop-color="#4f46e5" />
                  <stop offset="1" stop-color="#18181b" stopOpacity="0" />
                </radialGradient>
              </defs>
            </svg>

            <div className="relative z-10 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950/75 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                <span className="size-1.5 rounded-full bg-teal-400" aria-hidden="true" />
                Rani (Berisyarat)
              </span>
              <span className="rounded-md border border-teal-400/40 bg-teal-500/20 font-mono text-[11px] font-semibold text-teal-200">{p.confidence}</span>
            </div>

            <div className="relative z-10 rounded-lg border border-indigo-400/30 bg-zinc-950/85 p-2.5 backdrop-blur-md">
              <div className="mb-0.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                <span>Isyarat Terbaca</span>
                <span className="flex items-center gap-1 text-teal-300">
                  <Volume2 className="size-3" strokeWidth={2.2} aria-hidden="true" />
                  Suara Aktif
                </span>
              </div>
              <p className="font-display text-sm font-bold tracking-wide text-white">{p.gesture}</p>
            </div>
          </div>
          <div className="relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-xl border border-zinc-700 bg-zinc-800 p-3">
            <svg className="absolute inset-0 h-full w-full opacity-90" viewBox="0 0 320 240" fill="none" aria-hidden="true">
              <circle cx="160" cy="84" r="28" fill="#52525b" />
              <path d="M104 210c0-34 25-56 56-56s56 22 56 56" fill="#52525b" />
            </svg>

            <div className="relative z-10 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950/75 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                <span className="size-1.5 rounded-full bg-indigo-400" aria-hidden="true" />
                Budi (Berbicara)
              </span>
              <div className="flex h-4 items-end gap-0.5 rounded-md bg-zinc-950/70 px-2 py-1" aria-hidden="true">
                <span className="w-0.5 rounded-full bg-indigo-400 wave-bar-1" />
                <span className="w-0.5 rounded-full bg-indigo-400 wave-bar-2" />
                <span className="w-0.5 rounded-full bg-indigo-400 wave-bar-3" />
                <span className="w-0.5 rounded-full bg-indigo-400 wave-bar-4" />
              </div>
            </div>

            <div className="relative z-10 rounded-lg border border-zinc-200 bg-white/95 p-2.5 shadow-sm backdrop-blur-md">
              <div className="mb-0.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                <span>{pov === 'sign' ? 'Teks Besar & Peragaan Isyarat' : 'Transkrip Ucapan Anda'}</span>
                <span className="rounded bg-indigo-50 px-1.5 py-0.2 text-[10px]">BISINDO</span>
              </div>
              <p className="font-display text-sm font-bold leading-snug text-zinc-900">{p.speech}</p>
            </div>
          </div>
        </div>
        <div className="space-y-2.5 rounded-xl border border-zinc-200/90 bg-zinc-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-700">Coba ganti frasa simulasi:</span>
            <div className="flex flex-wrap gap-1.5">
              {PHRASES.map((ph, i) => (
                <button
                  key={ph.label}
                  type="button"
                  onClick={() => setIdx(i)}
                  aria-pressed={i === idx}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    i === idx ? 'bg-indigo-600 text-white' : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100',
                  )}
                >
                  {ph.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-zinc-200/70 bg-white px-3 py-2 text-xs text-zinc-600">
            {NOTES[pov]}
          </div>
        </div>
      </div>
    </div>
  );
}
