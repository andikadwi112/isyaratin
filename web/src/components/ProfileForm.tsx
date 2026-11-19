import { useEffect, useState } from 'react';
import type { Role } from '../lib/call';
import { getProfile, saveProfile, type Profile } from '../lib/profile';
import { Icon } from './Icons';

const ROLES: { value: Role; title: string; desc: string }[] = [
  { value: 'tuli', title: 'Saya berisyarat', desc: 'Isyaratku diubah jadi teks dan suara. Ucapan lawan bicara tampil sebagai teks dan peragaan isyarat.' },
  { value: 'dengar', title: 'Saya berbicara', desc: 'Ucapanku diubah jadi teks untuk lawan bicara. Isyarat lawan bicara dibacakan untukku.' },
];

export function RolePicker({ role, onChange }: { role: Role; onChange(r: Role): void }) {
  return (
    <fieldset className="roles">
      <legend>Cara berkomunikasi</legend>
      {ROLES.map((r) => (
        <label key={r.value} className={`role role-${r.value} ${role === r.value ? 'on' : ''}`}>
          <input type="radio" name="role" value={r.value} checked={role === r.value} onChange={() => onChange(r.value)} />
          <span className="role-ic" aria-hidden="true"><Icon name={r.value === 'tuli' ? 'hand' : 'mic'} size={26} /></span>
          <span>
            <b>{r.title}</b>
            <small>{r.desc}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function ProfileForm({ submitLabel, onSubmit, busy, suggestedRole }: { submitLabel: string; onSubmit(p: Profile): void; busy?: boolean; suggestedRole?: Role }) {
  const init = getProfile();
  const [name, setName] = useState(init?.name ?? '');
  const [role, setRole] = useState<Role>(suggestedRole ?? init?.role ?? 'dengar');
  // saran peran bisa datang belakangan (setelah info ruang dimuat)
  useEffect(() => { if (suggestedRole) setRole(suggestedRole); }, [suggestedRole]);
  return (
    <form
      className="stack"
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
      <button className="btn primary big" disabled={busy}>{busy ? 'Menyiapkan ruang…' : submitLabel}</button>
    </form>
  );
}
