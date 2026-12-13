import { useEffect, useState } from 'react';
import { Hand, Video, BookOpen, Check, Search } from 'lucide-react';
import { CallSimulator } from '../components/landing/CallSimulator';
import { RoomCreatorCard } from '../components/landing/RoomCreatorCard';
import { JoinCard } from '../components/landing/JoinCard';
import { DictPreview } from '../components/landing/DictPreview';
import { DeviceModal } from '../components/landing/DeviceModal';
import { TeamModal } from '../components/landing/TeamModal';
import { ToastContainer, useToasts } from '../components/landing/Toast';

const TRUST = ['Tanpa instalasi', 'Mendukung Chrome Desktop & Android', 'Video tidak direkam'];

const WORKFLOWS = [
  {
    eyebrow: 'Alur Pengguna 01',
    title: 'Untuk Teman Tuli / Berisyarat',
    icon: Hand,
    box: 'border-indigo-100 bg-indigo-50 text-indigo-600',
    dot: 'text-indigo-600',
    num: 'bg-indigo-600',
    steps: [
      { h: 'Berisyarat Alami di Depan Kamera', p: 'Model AI lokal di browser melacak 21 titik sendi jari dan ekspresi gestur BISINDO secara real-time tanpa mengirim video ke server.' },
      { h: 'Otomatis Menjadi Teks & Suara', p: 'Isyarat yang dikenali langsung muncul sebagai teks jelas dan dibacakan melalui sintesis suara (Text-to-Speech) ke lawan bicara.' },
      { h: 'Baca Balasan & Lihat Peragaan Isyarat', p: 'Saat lawan bicara menjawab dengan suara, ucapannya tampil sebagai teks berukuran besar disertai panduan gerakan isyarat.' },
    ],
  },
  {
    eyebrow: 'Alur Pengguna 02',
    title: 'Untuk Teman Dengar / Berbicara',
    icon: Video,
    box: 'border-teal-100 bg-teal-50 text-teal-700',
    dot: 'text-teal-700',
    num: 'bg-teal-600',
    steps: [
      { h: 'Berbicara Seperti Panggilan Biasa', p: 'Tidak perlu menghafal seluruh kosakata isyarat terlebih dahulu—cukup bicara dengan tempo wajar menggunakan mikrofon perangkat Anda.' },
      { h: 'Transkripsi Ucapan Instan ke Layar', p: 'Suara Anda dikonversi secara real-time menjadi takarir (caption) akurat yang mudah dibaca oleh rekan bicara Anda.' },
      { h: 'Dengar & Baca Terjemahan Isyarat', p: 'Gerakan tangan rekan Anda diterjemahkan langsung ke layar beserta audio suara yang jernih agar diskusi mengalir alami.' },
    ],
  },
];

export function Home() {
  const { toasts, notify } = useToasts();
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [dictQ, setDictQ] = useState('');

  useEffect(() => {
    const f = (e: Event) => setDeviceOpen(true);
    window.addEventListener('isy:open-device-modal', f);
    const g = (e: Event) => setTeamOpen(true);
    window.addEventListener('isy:open-team-modal', g);
    return () => { window.removeEventListener('isy:open-device-modal', f); window.removeEventListener('isy:open-team-modal', g); };
  }, []);

  return (
    <main className="bg-zinc-50 font-sans text-zinc-900">
      <ToastContainer toasts={toasts} />
      <DeviceModal open={deviceOpen} onClose={() => setDeviceOpen(false)} notify={notify} />
      <TeamModal open={teamOpen} onClose={() => setTeamOpen(false)} notify={notify} />
      <section className="relative overflow-hidden pb-16 pt-10 sm:pb-24 sm:pt-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-soft sm:text-sm">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-600" />
                </span>
                <span>100% di Browser &bull; Privasi Terjaga (On-Device AI)</span>
              </div>

              <h1 className="font-display text-3xl font-extrabold leading-[1.15] tracking-tight text-zinc-900 sm:text-5xl lg:text-[3.25rem]">
                Ngobrol tanpa sekat, pakai <span className="text-indigo-600">isyarat</span> atau <span className="text-teal-700">suara</span>.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-zinc-600 sm:text-lg">
                Video call yang menerjemahkan bahasa isyarat BISINDO menjadi teks dan suara, serta mengubah ucapan menjadi teks besar dan peragaan isyarat secara real-time.
              </p>

              <div className="flex flex-col items-stretch gap-3 pt-1 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => { document.getElementById('mulai-panggilan')?.scrollIntoView({ behavior: 'smooth' }); window.setTimeout(() => document.getElementById('nickname-input')?.focus(), 300); }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-base font-semibold text-white shadow-sm transition-all hover:bg-indigo-700"
                >
                  <Video className="size-5" strokeWidth={2} aria-hidden="true" />
                  <span>Buat Ruang Panggilan</span>
                </button>
                <button
                  type="button"
                  onClick={() => document.getElementById('kamus-isyarat')?.scrollIntoView({ behavior: 'smooth' })}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-6 py-3.5 text-base font-semibold text-zinc-800 transition-all hover:bg-zinc-100"
                >
                  <BookOpen className="size-5 text-indigo-600" strokeWidth={2} aria-hidden="true" />
                  <span>Lihat Kamus Isyarat</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-zinc-200/80 pt-3 text-xs font-medium text-zinc-500 sm:text-sm">
                {TRUST.map((t) => (
                  <span key={t} className="flex items-center gap-1.5">
                    <Check className="size-4 text-teal-600" strokeWidth={2.5} aria-hidden="true" />
                    {t}
                  </span>
                ))}
              </div>
            </div>
            <div className="lg:col-span-6">
              <CallSimulator />
            </div>
          </div>
        </div>
      </section>
      <section id="mulai-panggilan" className="scroll-mt-16 border-y border-zinc-200/80 bg-white py-10 sm:py-16">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto mb-8 max-w-2xl text-center sm:mb-10">
            <h2 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">Mulai Percakapan Sekarang</h2>
            <p className="mt-2 text-sm text-zinc-600 sm:text-base">Buat ruang panggilan baru dalam hitungan detik atau masukkan kode ruang dari teman Anda.</p>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <RoomCreatorCard notify={notify} />
            <JoinCard notify={notify} onOpenDeviceModal={() => setDeviceOpen(true)} />
          </div>
        </div>
      </section>
      <section id="cara-kerja" className="scroll-mt-16 py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-10 max-w-2xl sm:mb-12">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Komunikasi Inklusif Dua Arah</span>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">Bagaimana Isyaratin Menjembatani Percakapan?</h2>
            <p className="mt-2 text-sm text-zinc-600 sm:text-base">Setiap peserta mendapatkan antarmuka yang disesuaikan dengan preferensi komunikasi masing-masing secara simultan.</p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-8">
            {WORKFLOWS.map((w) => (
              <div key={w.eyebrow} className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-soft sm:p-8">
                <div className="mb-6 flex items-center gap-3 border-b border-zinc-100 pb-5">
                  <div className={`flex size-11 items-center justify-center rounded-xl border ${w.box}`}>
                    <w.icon className="size-6" strokeWidth={2} aria-hidden="true" />
                  </div>
                  <div>
                    <span className={`text-xs font-semibold ${w.dot}`}>{w.eyebrow}</span>
                    <h3 className="font-display text-lg font-bold text-zinc-900 sm:text-xl">{w.title}</h3>
                  </div>
                </div>
                <ol className="space-y-5">
                  {w.steps.map((s, i) => (
                    <li key={s.h} className="flex items-start gap-3.5">
                      <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold text-white ${w.num}`}>{i + 1}</span>
                      <div>
                        <h4 className="text-sm font-semibold text-zinc-900 sm:text-base">{s.h}</h4>
                        <p className="mt-0.5 text-xs leading-relaxed text-zinc-600 sm:text-sm">{s.p}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section id="kamus-isyarat" className="scroll-mt-16 border-t border-zinc-200/80 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-col justify-between gap-6 md:flex-row md:items-end sm:mb-10">
            <div className="max-w-xl">
              <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">Kosakata Dasar BISINDO</span>
              <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">Kamus Isyarat Interaktif</h2>
              <p className="mt-2 text-sm text-zinc-600 sm:text-base">Pelajari gerakan tangan dasar Bahasa Isyarat Indonesia yang didukung oleh sistem deteksi Isyaratin.</p>
            </div>

            <div className="w-full md:w-80">
              <label htmlFor="dict-search" className="sr-only">Cari kata isyarat BISINDO</label>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" strokeWidth={2} aria-hidden="true" />
                <input
                  id="dict-search"
                  type="text"
                  value={dictQ}
                  onChange={(e) => setDictQ(e.target.value)}
                  placeholder="Cari kata (misal: Terima Kasih)..."
                  className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-2.5 pl-10 pr-4 text-sm text-zinc-900 placeholder-zinc-400 transition-all focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
            </div>
          </div>

          <DictPreview q={dictQ} />
        </div>
      </section>
      <footer className="border-t border-zinc-200 bg-zinc-50 py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 border-b border-zinc-200/80 pb-8 md:flex-row md:items-center">
            <div className="max-w-md space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Hand className="size-4" strokeWidth={2.2} aria-hidden="true" />
                </div>
                <span className="font-display text-lg font-bold text-zinc-900">Isyaratin</span>
              </div>
              <p className="text-xs leading-relaxed text-zinc-600 sm:text-sm">
                Seluruh pemrosesan pelacakan tangan (On-Device Hand Tracking) berjalan langsung di perangkat Anda. Streaming video bersifat peer-to-peer dan tidak pernah disimpan di server.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-sm font-medium text-zinc-600">
              <button type="button" onClick={() => document.getElementById('cara-kerja')?.scrollIntoView({ behavior: 'smooth' })} className="transition-colors hover:text-zinc-900">Cara Kerja</button>
              <button type="button" onClick={() => document.getElementById('kamus-isyarat')?.scrollIntoView({ behavior: 'smooth' })} className="transition-colors hover:text-zinc-900">Kamus Isyarat</button>
              <button type="button" onClick={() => setDeviceOpen(true)} className="transition-colors hover:text-zinc-900">Cek Perangkat</button>
              <button type="button" onClick={() => document.getElementById('mulai-panggilan')?.scrollIntoView({ behavior: 'smooth' })} className="transition-colors hover:text-zinc-900">Buat Ruang</button>
            </div>
          </div>

          <div className="flex flex-col items-center justify-between gap-4 pt-6 text-xs text-zinc-500 sm:flex-row">
            <p>&copy; 2026 Isyaratin (rwsys.my.id). Dibangun untuk komunikasi inklusif tanpa batas.</p>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
              Optimal di Google Chrome &amp; Edge (Desktop / Android)
            </span>
          </div>
        </div>
      </footer>
    </main>
  );
}

export function parseInvite(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let text = raw, query = '';
  try {
    if (/^https?:\/\//i.test(raw) || raw.includes('/r/')) {
      const u = new URL(raw, location.origin);
      text = u.pathname;
      const peran = u.searchParams.get('peran');
      if (peran) query = `?peran=${encodeURIComponent(peran)}`;
    }
  } catch {}
  const m = text.toLowerCase().replace(/^.*\/r\//, '').match(/([a-z0-9]{3})[\s-]?([a-z0-9]{3})[\s-]?([a-z0-9]{3})/);
  return m ? `/r/${m[1]}-${m[2]}-${m[3]}${query}` : null;
}
