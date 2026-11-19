import { useEffect, useState } from 'react';
import type { Sample } from './recognizer';
import type { Frame } from './hands';

export interface SignInfo { label: string; kind: 'static' | 'dynamic'; samples: number; updated_at: number; recorders: string[] }
export interface User { id: number; username: string; name: string; role: 'admin' | 'tim' }

async function j<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && me) setMe(null); // sesi berakhir (keluar di tab lain / akun dinonaktifkan)
    const msg = body.error
      || (r.status === 429 ? 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.'
        : r.status === 413 ? 'Berkas terlalu besar.'
          : r.status >= 500 ? 'Server sedang bermasalah. Coba lagi sebentar lagi.'
            : `Permintaan gagal (kode ${r.status}).`);
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return body as T;
}

/** fetch dengan pesan galat jaringan yang bisa dipahami */
function fetch(input: string, init?: RequestInit) {
  return window.fetch(input, init).catch(() => {
    throw new Error('Tidak bisa terhubung ke server. Periksa koneksi internet lalu coba lagi.');
  });
}
const json = (method: string, body?: unknown): RequestInit => ({
  method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  createRoom: () => fetch('/api/rooms', { method: 'POST' }).then((r) => j<{ code: string }>(r)),
  roomInfo: (code: string) => fetch(`/api/rooms/${code}`).then((r) => j<{ peers: { name: string; role: 'tuli' | 'dengar' }[]; full: boolean }>(r)),
  signs: () => fetch('/api/signs').then((r) => j<{ version: number; signs: SignInfo[] }>(r)),
  samplesFor: (label: string) => fetch(`/api/signs/label/${encodeURIComponent(label)}`).then((r) => j<{ samples: Sample[] }>(r)),
  addSample: (s: { label: string; kind: 'static' | 'dynamic'; frames: Frame[] }) => fetch('/api/signs/samples', json('POST', s)).then((r) => j<{ id: number }>(r)),
  deleteSample: (id: number) => fetch(`/api/signs/samples/${id}`, { method: 'DELETE' }).then((r) => j(r)),

  login: (username: string, password: string) => fetch('/api/auth/login', json('POST', { username, password })).then((r) => j<{ user: User }>(r)),
  logout: () => fetch('/api/auth/logout', { method: 'POST' }).then((r) => j(r)),
  sendDiag: (name: string, results: { id: string; status: string; detail: string }[]) => fetch('/api/diag', json('POST', { name, results })).then((r) => j(r)),
  me: () => fetch('/api/auth/me').then((r) => (r.ok ? r.json().then((b) => (b.user ?? null) as User | null) : null)),
  changePassword: (current: string, next: string) => fetch('/api/auth/password', json('POST', { current, next })).then((r) => j(r)),

  admin: {
    stats: () => fetch('/api/admin/stats').then((r) => j<AdminStats>(r)),
    calls: () => fetch('/api/admin/calls').then((r) => j<AdminCalls>(r)),
    users: () => fetch('/api/admin/users').then((r) => j<{ users: AdminUser[] }>(r)),
    addUser: (u: { username: string; name: string; role: 'admin' | 'tim'; password: string }) => fetch('/api/admin/users', json('POST', u)).then((r) => j(r)),
    updateUser: (id: number, f: Partial<{ name: string; role: string; active: boolean; password: string }>) => fetch(`/api/admin/users/${id}`, json('PATCH', f)).then((r) => j(r)),
    updateLabel: (label: string, f: { label?: string; kind?: 'static' | 'dynamic' }) => fetch(`/api/admin/labels/${encodeURIComponent(label)}`, json('PATCH', f)).then((r) => j(r)),
    deleteLabel: (label: string) => fetch(`/api/admin/labels/${encodeURIComponent(label)}`, { method: 'DELETE' }).then((r) => j(r)),
    diag: () => fetch('/api/admin/diag').then((r) => j<{ reports: { id: number; name: string | null; ua: string; summary: string; results: { id: string; status: string; detail: string }[]; created_at: number }[] }>(r)),
    importData: (data: unknown) => fetch('/api/admin/import', json('POST', data)).then((r) => j<{ imported: number }>(r)),
  },
};

export interface CallStat { n: number; avg_ms: number; total_ms: number }
export interface AdminStats {
  labels: number; samples: number; lettersDone: number; lettersAny: number; words: number;
  recorders: { name: string; n: number }[]; liveRooms: number; liveClients: number; callsToday: CallStat; calls7d: CallStat;
}
export interface AdminCalls {
  live: { code: string; peers: { name: string; role: string; since: number }[] }[];
  recent: { id: number; room: string; roles: string; started_at: number; ended_at: number | null }[];
}
export interface AdminUser { id: number; username: string; name: string; role: 'admin' | 'tim'; active: number; created_at: number; last_login: number | null; samples: number }

// ---- status login (dibagi ke semua komponen) ----
let me: User | null | undefined;
const meListeners = new Set<(u: User | null) => void>();
export function setMe(u: User | null) { me = u; meListeners.forEach((f) => f(u)); }
export function useMe(): User | null | undefined {
  const [u, setU] = useState(me);
  useEffect(() => {
    meListeners.add(setU);
    if (me === undefined) api.me().then(setMe).catch(() => setMe(null));
    // cek ulang sesi saat tab kembali aktif (mis. sudah keluar di tab lain)
    const recheck = () => { if (document.visibilityState === 'visible' && me) api.me().then((u) => { if ((u?.id ?? null) !== (me?.id ?? null)) setMe(u); }).catch(() => {}); };
    document.addEventListener('visibilitychange', recheck);
    return () => { meListeners.delete(setU); document.removeEventListener('visibilitychange', recheck); };
  }, []);
  return u;
}

// ---- kamus isyarat di-cache; dimuat ulang hanya jika versi berubah (ETag) ----
let cache: { version: number; samples: Sample[] } | null = null;
let etag = '';
export async function loadSamples(): Promise<Sample[]> {
  const r = await fetch('/api/signs/data', { headers: etag ? { 'if-none-match': etag } : {} });
  if (r.status === 304 && !cache) etag = '';
  if (r.status === 304 && cache) return cache.samples;
  const data = await j<{ version: number; samples: Sample[] }>(r);
  etag = r.headers.get('etag') || '';
  cache = data;
  return data.samples;
}

/** Kosakata yang disarankan untuk direkam tim (BISINDO). */
export const SUGGESTED = {
  huruf: 'abcdefghijklmnopqrstuvwxyz'.split(''),
  kata: ['halo', 'terima kasih', 'maaf', 'tolong', 'ya', 'tidak', 'saya', 'kamu', 'nama', 'apa', 'siapa', 'di mana',
    'kapan', 'bagaimana', 'baik', 'sakit', 'makan', 'minum', 'rumah', 'sekolah', 'kerja', 'teman', 'senang', 'sedih',
    'tunggu', 'paham', 'tidak paham', 'ulangi', 'pelan-pelan', 'selamat pagi', 'sampai jumpa'],
};
export const TARGET_SAMPLES = 8;

export const fmtDur = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} dtk` : `${Math.floor(s / 60)} mnt ${s % 60} dtk`;
};
export const fmtTime = (t: number | null) => (t ? new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
