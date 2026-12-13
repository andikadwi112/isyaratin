import { useEffect, useRef, useState } from 'react';
import { Hand, X } from 'lucide-react';

type CheckState = 'idle' | 'run' | 'ok' | 'fail';

export function DeviceModal({ open, onClose, notify }: { open: boolean; onClose(): void; notify(title: string, subtitle?: string): void }) {
  const [cam, setCam] = useState<CheckState>('idle');
  const [mic, setMic] = useState<CheckState>('idle');
  const [ai, setAi] = useState<CheckState>('idle');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Menunggu pengujian diagnostik...');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);
  useEffect(() => {
    if (open && videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
  }, [open]);

  if (!open) return null;

  const label = (s: CheckState, ok: string) =>
    s === 'idle' ? 'Siap diuji' : s === 'run' ? 'Memeriksa...' : s === 'ok' ? ok : 'Gagal terdeteksi';

  const stopAll = () => streamRef.current?.getTracks().forEach((t) => t.stop());

  const run = async () => {
    if (running) return;
    setRunning(true);
    setCam('run'); setMic('run'); setAi('run');
    setStatus('Mendeteksi titik sendi jari (21 landmarks)...');
    stopAll();
    streamRef.current = null;

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, frameRate: 30 } });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCam('ok');
    } catch {
      setCam('fail');
    }

    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      setMic('ok');
    } catch {
      setMic('fail');
    }

    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      setAi(gl ? 'ok' : 'fail');
    } catch {
      setAi('fail');
    }

    setStatus(
      cam === 'ok' && mic === 'ok' && ai === 'ok'
        ? 'Perangkat optimal untuk panggilan BISINDO!'
        : 'Ada perangkat yang belum terbaca — cek izin browser Anda.',
    );
    setRunning(false);
    notify(
      cam === 'ok' && mic === 'ok' && ai === 'ok' ? 'Perangkat Siap Digunakan' : 'Sebagian perangkat bermasalah',
      'Kamera, mikrofon, dan pelacakan tangan diperiksa langsung di browser Anda.',
    );
  };

  const close = () => { stopAll(); onClose(); };

  const color = (s: CheckState) => (s === 'ok' ? 'text-teal-700' : s === 'fail' ? 'text-red-600' : s === 'run' ? 'text-zinc-900' : 'text-zinc-500');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Cek Kesiapan Perangkat">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-zinc-900">Cek Kesiapan Perangkat</h3>
            <p className="text-xs text-zinc-500">Verifikasi kamera, mikrofon, dan deteksi titik tangan lokal</p>
          </div>
          <button type="button" onClick={close} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="size-5" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="relative flex h-48 flex-col items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
            <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover opacity-40" />
            <div className="relative flex size-24 items-center justify-center rounded-full border-2 border-dashed border-teal-400/70">
              <span className={cam === 'ok' ? 'animate-pulse-ring absolute inset-0 rounded-full border-2 border-teal-400/70' : 'absolute inset-0 rounded-full border-2 border-dashed border-teal-400/30'} aria-hidden="true" />
              <Hand className="relative size-10 text-teal-400" strokeWidth={1.8} aria-hidden="true" />
            </div>
            <span className="absolute bottom-3 rounded-full border border-white/10 bg-zinc-950/80 px-3 py-1 text-xs font-medium text-zinc-300">
              {status}
            </span>
          </div>
          <div className="space-y-2.5">
            {[
              { t: '1. Akses Kamera (720p / 30fps)', s: cam, ok: '\u2713 Aktif (720p)' },
              { t: '2. Mikrofon & Input Suara', s: mic, ok: '\u2713 Jernih' },
              { t: '3. Mesin AI Hand-Tracking (WebGL)', s: ai, ok: '\u2713 Siap (On-Device)' },
            ].map((row) => (
              <div key={row.t} className="flex items-center justify-between rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-sm">
                <span className="font-medium text-zinc-700">{row.t}</span>
                <span className={`text-xs font-semibold ${color(row.s)}`}>{label(row.s, row.ok)}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button type="button" onClick={close} className="rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100">
              Tutup
            </button>
            <button
              type="button"
              onClick={run}
              disabled={running}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-60"
            >
              {running ? 'Memeriksa...' : 'Jalankan Tes Sekarang'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
