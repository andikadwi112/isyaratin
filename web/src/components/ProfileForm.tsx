import { useState } from 'react';
import type { Role } from '../lib/call';
import { getProfile, saveProfile, type Profile } from '../lib/profile';
import { Icon } from './Icons';

export function RolePicker({ role, onChange }: { role: Role; onChange(r: Role): void }) {
  return (
    <div className="roles" role="radiogroup" aria-label="Peran">
      <button type="button" role="radio" aria-checked={role === 'tuli'} className={`role ${role === 'tuli' ? 'on' : ''}`} onClick={() => onChange('tuli')}>
        <span className="role-ic"><Icon name="hand" size={26} /></span>
        <b>Saya berisyarat</b>
        <small>Tuli / Hard of Hearing. Isyaratku diubah jadi suara, ucapan lawan bicara tampil sebagai isyarat & teks.</small>
      </button>
      <button type="button" role="radio" aria-checked={role === 'dengar'} className={`role ${role === 'dengar' ? 'on' : ''}`} onClick={() => onChange('dengar')}>
        <span className="role-ic"><Icon name="ear" size={26} /></span>
        <b>Saya berbicara</b>
        <small>Pengguna dengar. Cukup bicara seperti biasa, isyarat lawan bicara terdengar sebagai suara.</small>
      </button>
    </div>
  );
}

export function ProfileForm({ submitLabel, onSubmit, busy }: { submitLabel: string; onSubmit(p: Profile): void; busy?: boolean }) {
  const init = getProfile();
  const [name, setName] = useState(init?.name ?? '');
  const [role, setRole] = useState<Role>(init?.role ?? 'dengar');
  return (
    <form
      className="profile-form"
      onSubmit={(e) => {
        e.preventDefault();
        const p = { name: name.trim() || 'Tamu', role };
        saveProfile(p);
        onSubmit(p);
      }}
    >
      <label className="field">
        <span>Nama panggilan</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Rani" maxLength={30} autoComplete="nickname" />
      </label>
      <RolePicker role={role} onChange={setRole} />
      <button className="btn primary lg" disabled={busy}>{busy ? 'Memproses…' : submitLabel} <Icon name="arrow" size={18} /></button>
    </form>
  );
}
