import type { Sample } from './recognizer';
import type { Frame } from './hands';

export interface SignInfo { label: string; kind: 'static' | 'dynamic'; samples: number; updated_at: number }

const PIN_KEY = 'rw.pin';
export const getPin = () => localStorage.getItem(PIN_KEY) || '';
export const setPin = (p: string) => localStorage.setItem(PIN_KEY, p);

async function j<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body as T;
}

export const api = {
  createRoom: () => fetch('/api/rooms', { method: 'POST' }).then((r) => j<{ code: string }>(r)),
  signs: () => fetch('/api/signs').then((r) => j<{ version: number; signs: SignInfo[] }>(r)),
  checkPin: (pin: string) => fetch('/api/pin', { method: 'POST', headers: { 'x-team-pin': pin } }).then((r) => r.ok),
  addSample: (s: { label: string; kind: 'static' | 'dynamic'; frames: Frame[]; recorder: string }) =>
    fetch('/api/signs/samples', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-team-pin': getPin() },
      body: JSON.stringify(s),
    }).then((r) => j<{ id: number; version: number }>(r)),
  deleteSample: (id: number) =>
    fetch(`/api/signs/samples/${id}`, { method: 'DELETE', headers: { 'x-team-pin': getPin() } }).then((r) => j(r)),
  deleteLabel: (label: string) =>
    fetch(`/api/signs/label/${encodeURIComponent(label)}`, { method: 'DELETE', headers: { 'x-team-pin': getPin() } }).then((r) => j(r)),
};

// Kamus isyarat di-cache di memori; dimuat ulang hanya jika versi di server berubah (ETag).
let cache: { version: number; samples: Sample[] } | null = null;
let etag = '';
const listeners = new Set<() => void>();

export async function loadSamples(force = false): Promise<Sample[]> {
  const r = await fetch('/api/signs/data', { headers: !force && etag ? { 'if-none-match': etag } : {} });
  if (r.status === 304 && cache) return cache.samples;
  const data = await j<{ version: number; samples: Sample[] }>(r);
  etag = r.headers.get('etag') || '';
  cache = data;
  listeners.forEach((f) => f());
  return data.samples;
}

export const cachedSamples = () => cache?.samples ?? [];
export function onSamplesChanged(f: () => void) { listeners.add(f); return () => listeners.delete(f); }

/** Kosakata yang disarankan untuk direkam tim (BISINDO). */
export const SUGGESTED = {
  huruf: 'abcdefghijklmnopqrstuvwxyz'.split(''),
  kata: ['halo', 'terima kasih', 'maaf', 'tolong', 'ya', 'tidak', 'saya', 'kamu', 'nama', 'apa', 'siapa', 'di mana',
    'kapan', 'bagaimana', 'baik', 'sakit', 'makan', 'minum', 'rumah', 'sekolah', 'kerja', 'teman', 'senang', 'sedih',
    'tunggu', 'paham', 'tidak paham', 'ulangi', 'pelan-pelan', 'selamat pagi', 'sampai jumpa'],
};
