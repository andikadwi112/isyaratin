import type { Role } from './call';

export interface Profile { name: string; role: Role }
const KEY = 'rw.profile';

export function getProfile(): Profile | null {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); return p?.name && p?.role ? p : null; } catch { return null; }
}
export function saveProfile(p: Profile) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* */ } }
