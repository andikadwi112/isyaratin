import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { navigate } from '../../router';

export function TeamModal({ open, onClose, notify }: { open: boolean; onClose(): void; notify(title: string, subtitle?: string): void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dlgRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    firstInputRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const dlg = dlgRef.current;
      if (!dlg) return;
      const foci = [...dlg.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null);
      if (!foci.length) return;
      const first = foci[0];
      const last = foci[foci.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !dlg.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.body.style.overflow = prevOverflow; document.removeEventListener('keydown', onKey, true); };
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const { api, setMe } = await import('../../lib/api');
      const { user } = await api.login(username.trim(), password);
      setMe(user);
      onClose();
      navigate('/rekam');
    } catch (e: any) {
      setErr(e?.message ?? 'Nama pengguna atau kata sandi salah');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="presentation"
    >
      <div
        ref={dlgRef}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label="Masuk Tim dan Organisasi"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-zinc-900">Masuk Tim &amp; Organisasi</h3>
            <p className="text-xs text-zinc-500">Akses fitur khusus institusi, sekolah, atau layanan publik</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup" className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="size-5" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 p-6">
          <div>
            <label htmlFor="team-user" className="mb-1 block text-sm font-semibold text-zinc-800">Nama pengguna</label>
            <input
              id="team-user"
              ref={firstInputRef}
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="mis. admin"
              className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-sm transition-all focus:border-indigo-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="team-pass" className="mb-1 block text-sm font-semibold text-zinc-800">Kata sandi</label>
            <input
              id="team-pass"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-sm transition-all focus:border-indigo-600 focus:bg-white focus:outline-none"
            />
          </div>
          {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100">Batal</button>
            <button type="submit" disabled={busy} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
              {busy ? 'Memeriksa…' : 'Masuk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
