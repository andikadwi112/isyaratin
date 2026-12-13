import { useRef, useState } from 'react';
import { Camera, ArrowRight, LogIn } from 'lucide-react';
import { parseInvite } from '../../pages/Home';

export function formatRoomCode(raw: string): string {
  let val = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9);
  if (val.length > 6) val = `${val.slice(0, 3)}-${val.slice(3, 6)}-${val.slice(6, 9)}`;
  else if (val.length > 3) val = `${val.slice(0, 3)}-${val.slice(3)}`;
  return val;
}

export function JoinCard({ notify, onOpenDeviceModal }: { notify(title: string, subtitle?: string): void; onOpenDeviceModal(): void }) {
  const [code, setCode] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const join = () => {
    const target = parseInvite(code);
    if (!target) {
      notify('Masukkan kode ruang yang valid', 'Contoh format kode: abc-def-ghi');
      inputRef.current?.focus();
      return;
    }
    import('../../router').then(({ navigate }) => {
      notify(`Menghubungkan ke ${code}…`, 'Memuat model pelacakan tangan BISINDO lokal.');
      navigate(target);
    });
  };

  return (
    <div className="flex flex-1 flex-col justify-between gap-5 lg:col-span-5">
      <div className="flex flex-1 flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-6 shadow-soft sm:p-7">
        <div className="space-y-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">Punya Kode?</span>
            <h3 className="mt-0.5 font-display text-xl font-bold text-zinc-900">Gabung ke Ruang Teman</h3>
            <p className="mt-1 text-xs text-zinc-600 sm:text-sm">Masukkan kode ruang 9 karakter yang dibagikan teman Anda.</p>
          </div>

          <div>
            <label htmlFor="join-code-input" className="mb-1.5 block text-sm font-semibold text-zinc-800">Kode ruang</label>
            <input
              id="join-code-input"
              ref={inputRef}
              type="text"
              maxLength={11}
              value={code}
              onChange={(e) => setCode(formatRoomCode(e.target.value))}
              placeholder="abc-def-ghi"
              className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-3 font-mono text-base font-semibold uppercase tracking-wider text-zinc-900 placeholder-zinc-400 transition-all focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          </div>
        </div>

        <div className="pt-5">
          <button
            type="button"
            onClick={join}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300/80 bg-zinc-100 px-5 py-3.5 text-sm font-semibold text-zinc-900 transition-all hover:bg-zinc-200/80 sm:text-base"
          >
            <span>Gabung Sekarang</span>
            <LogIn className="size-4" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex items-start gap-3.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/60 p-5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-white text-indigo-600 shadow-sm">
          <Camera className="size-5" strokeWidth={2} aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h4 className="font-display text-sm font-bold text-zinc-900">Baru pertama kali? Cek Perangkat (&plusmn;1 menit)</h4>
          <p className="text-xs leading-relaxed text-zinc-600">Pastikan kamera, pencahayaan tangan, dan mikrofon terbaca jelas sebelum memulai obrolan.</p>
          <button type="button" onClick={onOpenDeviceModal} className="inline-flex items-center gap-1 pt-0.5 !text-sm font-semibold text-indigo-700 hover:text-indigo-800">
            <span>Mulai Tes Kamera &amp; Deteksi Tangan</span>
            <ArrowRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
