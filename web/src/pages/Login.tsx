import { useEffect, useState } from 'react';
import { api, setMe, useMe } from '../lib/api';
import { navigate } from '../router';

export function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const next = safeNext(new URLSearchParams(location.search).get('ke'));
  const me = useMe();
  useEffect(() => { if (me) navigate(next, true); }, [me, next]);

  return (
    <main className="page narrow">
      <h1>Masuk tim</h1>
      <p className="muted">Untuk anggota tim yang merekam isyarat dan mengelola kamus. Pengguna biasa tidak perlu masuk untuk melakukan panggilan.</p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setErr('');
          try {
            const { user } = await api.login(username, password);
            setMe(user);
            navigate(next, true);
          } catch (e: any) { setErr(e.message); setBusy(false); }
        }}
      >
        <label className="field">
          <span>Nama pengguna</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        </label>
        <label className="field">
          <span>Kata sandi</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
      </form>
    </main>
  );
}

/** hanya izinkan tujuan di situs ini sendiri */
function safeNext(v: string | null): string {
  if (!v) return '/rekam';
  try {
    const u = new URL(v, location.origin);
    return u.origin === location.origin ? u.pathname + u.search + u.hash : '/rekam';
  } catch { return '/rekam'; }
}
