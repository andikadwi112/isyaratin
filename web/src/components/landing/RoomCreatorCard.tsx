import { useState } from 'react';
import type { Role } from '../../lib/call';
import { getProfile, saveProfile, type Profile } from '../../lib/profile';
import { Hand, Mic, Copy, ArrowRight, Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export function RoomCreatorCard({ notify }: { notify(title: string, subtitle?: string): void }) {
  const init = getProfile();
  const [name, setName] = useState(init?.name ?? '');
  const [role, setRole] = useState<Role>(init?.role ?? 'dengar');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ code: string; label: string } | null>(null);

  const createAndCopy = async () => {
    if (busy) return;
    setBusy(true);
    saveProfile({ name: name.trim() || 'Tamu', role } satisfies Profile);
    try {
      const { api } = await import('../../lib/api');
      const { code } = await api.createRoom();
      const url = `${location.origin}/r/${code}`;
      try { await navigator.clipboard.writeText(url); } catch {}
      setMade({ code, label: `${name.trim() || 'Tamu'} • ${role === 'tuli' ? 'Berisyarat' : 'Berbicara'}` });
      notify('Tautan disalin!', `Kode ruang ${code} siap dibagikan ke teman Anda.`);
    } catch (e: any) {
      notify('Gagal membuat ruang', e?.message ?? 'Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 shadow-soft sm:p-7 lg:col-span-7">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Langkah Cepat</span>
            <h3 className="mt-0.5 font-display text-xl font-bold text-zinc-900">Buat Ruang Baru</h3>
          </div>
          <span className="rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-600">Gratis &amp; Instan</span>
        </div>

        <div>
          <label htmlFor="nickname-input" className="mb-1.5 block text-sm font-semibold text-zinc-800">Nama panggilan Anda</label>
          <input
            id="nickname-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Contoh: Rani atau Budi"
            maxLength={30}
            autoComplete="nickname"
            className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 transition-all focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>

        <div>
          <span className="mb-2 block text-sm font-semibold text-zinc-800">Pilih cara Anda berkomunikasi:</span>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Pilih cara berkomunikasi">
            <label
              className={cn(
                'relative flex cursor-pointer flex-col justify-between rounded-xl p-4 transition-all',
                role === 'tuli' ? 'border-2 border-indigo-600 bg-indigo-50/40' : 'border border-zinc-200 bg-white hover:border-zinc-300',
              )}
            >
              <input type="radio" name="comm-role" value="sign" checked={role === 'tuli'} onChange={() => setRole('tuli')} className="sr-only" />
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className={cn('flex size-8 items-center justify-center rounded-lg', role === 'tuli' ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-600')}>
                    <Hand className="size-4" strokeWidth={2.2} aria-hidden="true" />
                  </span>
                  <span className={cn('flex size-5 items-center justify-center rounded-full', role === 'tuli' ? 'bg-indigo-600 text-white' : 'border border-zinc-300 bg-white')}>
                    {role === 'tuli' && <Check className="size-3" strokeWidth={3} aria-hidden="true" />}
                  </span>
                </div>
                <h4 className="font-display text-base font-bold text-zinc-900">Saya berisyarat</h4>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600">Isyarat diubah jadi teks &amp; suara; ucapan lawan bicara tampil sebagai teks besar &amp; animasi peragaan isyarat.</p>
              </div>
            </label>

            <label
              className={cn(
                'relative flex cursor-pointer flex-col justify-between rounded-xl p-4 transition-all',
                role === 'dengar' ? 'border-2 border-teal-600 bg-teal-50/40' : 'border border-zinc-200 bg-white hover:border-zinc-300',
              )}
            >
              <input type="radio" name="comm-role" value="speak" checked={role === 'dengar'} onChange={() => setRole('dengar')} className="sr-only" />
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className={cn('flex size-8 items-center justify-center rounded-lg border', role === 'dengar' ? 'bg-teal-600 border-teal-600 text-white' : 'border-teal-200 bg-teal-50 text-teal-700')}>
                    <Mic className="size-4" strokeWidth={2.2} aria-hidden="true" />
                  </span>
                  <span className={cn('flex size-5 items-center justify-center rounded-full', role === 'dengar' ? 'bg-teal-600 text-white' : 'border border-zinc-300 bg-white')}>
                    {role === 'dengar' && <Check className="size-3" strokeWidth={3} aria-hidden="true" />}
                  </span>
                </div>
                <h4 className="font-display text-base font-bold text-zinc-900">Saya berbicara</h4>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600">Ucapan diubah jadi teks besar; isyarat lawan bicara dibacakan dengan suara &amp; teks secara real-time.</p>
              </div>
            </label>
          </div>
        </div>
      </div>

      <div className="space-y-3 pt-6">
        <button
          type="button"
          onClick={createAndCopy}
          disabled={busy}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-indigo-700 disabled:opacity-60 sm:text-base"
        >
          <Copy className="size-5" strokeWidth={2} aria-hidden="true" />
          <span>{busy ? 'Menyiapkan ruang…' : 'Buat Ruang & Salin Tautan'}</span>
        </button>

        {made && (
          <div className="flex flex-col justify-between gap-2 rounded-xl border border-teal-200 bg-white p-3 sm:flex-row sm:items-center">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">Ruang Siap Digunakan</span>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="font-mono text-sm font-bold text-zinc-900">{made.code}</span>
                <span className="text-xs text-zinc-400">&bull;</span>
                <span className="text-xs font-medium text-zinc-600">Mode: {made.label}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                notify(`Memasuki ruang ${made.code}`, 'Kamera dan penerjemah dua arah aktif.');
                import('../../router').then(({ navigate }) => navigate(`/r/${made.code}`));
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-700"
            >
              <span>Masuk Ruang</span>
              <ArrowRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
