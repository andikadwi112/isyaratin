import { useEffect, useMemo, useState } from 'react';
import { loadSamples } from '../../lib/api';
import type { Sample } from '../../lib/recognizer';
import { LoopPreview } from '../LoopPreview';
import { Link } from '../../router';
import { cn } from '../../lib/utils';
import { ArrowRight, Hand } from 'lucide-react';

export function DictPreview({ q }: { q: string }) {
  const [samples, setSamples] = useState<Sample[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [pickId, setPickId] = useState<string | null>(null);

  const load = () => { setLoadErr(''); loadSamples().then(setSamples).catch((e) => setLoadErr(e.message)); };
  useEffect(load, []);

  const entries = useMemo(() => {
    const m = new Map<string, Sample>();
    for (const s of samples ?? []) if (!m.has(s.label)) m.set(s.label, s);
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [samples]);

  const shown = entries.filter((e) => e.label.includes(q.trim().toLowerCase()));
  const current = shown.find((e) => e.label === pickId) ?? shown[0] ?? null;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:col-span-7">
        {loadErr ? (
          <div className="col-span-full rounded-2xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500" role="alert">
            Gagal memuat kamus: {loadErr}.{' '}
            <button onClick={load} className="font-semibold text-indigo-600 hover:text-indigo-700">Coba lagi</button>
          </div>
        ) : samples === null ? (
          <div className="col-span-full rounded-2xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">Memuat kosakata BISINDO…</div>
        ) : shown.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
            Kata isyarat tidak ditemukan. Coba kata kunci lain seperti <strong>"Halo"</strong> atau <strong>"Terima Kasih"</strong>.
          </div>
        ) : (
          shown.map((s) => {
            const isActive = current?.label === s.label;
            return (
              <button
                key={s.label}
                type="button"
                onClick={() => setPickId(s.label)}
                aria-pressed={isActive}
                className={cn(
                  'flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all',
                  isActive ? 'border-indigo-600 bg-indigo-50/60 shadow-sm' : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50/60',
                )}
              >
                <div>
                  <span className="text-[11px] font-semibold text-zinc-500">{s.kind === 'static' ? 'Isyarat Statis' : 'Isyarat Dinamis'}</span>
                  <h3 className="mt-0.5 font-display text-base font-bold text-zinc-900">{s.label.length === 1 ? s.label.toUpperCase() : s.label}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-600">{s.recorder ? `Direkam oleh ${s.recorder}` : 'Kosakata kamus Isyaratin'}</p>
                </div>
                <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', isActive ? 'bg-indigo-600 text-white' : 'bg-zinc-100 text-zinc-600')}>
                  <ArrowRight className="size-4" strokeWidth={2.2} aria-hidden="true" />
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="sticky top-24 rounded-2xl border border-zinc-200 bg-zinc-50 p-6 shadow-soft lg:col-span-5">
        <div className="mb-4 flex items-center justify-between">
          <span className="rounded-full border border-indigo-200/70 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">Panduan Gerakan</span>
          <span className="text-xs font-medium text-zinc-500">{current ? (current.kind === 'static' ? 'Isyarat Statis' : 'Isyarat Dinamis') : '—'}</span>
        </div>

        <div className="mb-4 flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-5 text-center">
          <div className="mb-3 flex size-32 items-center justify-center rounded-2xl border border-indigo-100 bg-indigo-50/70 text-indigo-600">
            {current ? <LoopPreview frames={current.frames} className="size-28" /> : <Hand className="size-16" strokeWidth={1.8} aria-hidden="true" />}
          </div>
          <h3 className="font-display text-xl font-bold text-zinc-900">{current ? (current.label.length === 1 ? current.label.toUpperCase() : current.label) : 'Pilih kata'}</h3>
          <p className="mt-0.5 text-xs font-medium text-teal-700">{current ? `Pratinjau gerakan • ${current.frames.length} frame rekaman` : 'Kosakata BISINDO'}</p>
        </div>

        <div className="space-y-3">
          <div>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-zinc-500">Cara Memperagakan</h4>
            <p className="text-sm leading-relaxed text-zinc-700">
              {current
                ? 'Tonton pratinjau gerakan di atas — bingkai rekaman asli ditampilkan ulang oleh renderer landmark Isyaratin. Buka kamus lengkap untuk memperlambat dan mengulang gerakan.'
                : 'Pilih kata di sebelah kiri untuk melihat pratinjau gerakannya.'}
            </p>
          </div>
          <div className="flex items-center justify-between border-t border-zinc-200/80 pt-2">
            <span className="text-xs text-zinc-500">Status Model AI:</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
              <span className="size-2 rounded-full bg-teal-500" aria-hidden="true" />
              Terdeteksi Otomatis
            </span>
          </div>
          <Link href="/kamus" className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-indigo-700 hover:text-indigo-800">
            <span>Buka kamus lengkap</span>
            <ArrowRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
