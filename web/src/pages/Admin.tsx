// Halaman admin: ringkasan, kelola kamus, akun tim, log panggilan, cadangan data.
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDur, fmtTime, TARGET_SAMPLES, useMe, type AdminCalls, type AdminStats, type AdminUser, type SignInfo } from '../lib/api';
import type { Sample } from '../lib/recognizer';
import { LoopPreview } from '../components/LoopPreview';
import { Modal } from '../components/Modal';
import { Link } from '../router';

type Tab = 'ringkasan' | 'kamus' | 'tim' | 'panggilan' | 'perangkat' | 'data';
const TABS: [Tab, string][] = [['ringkasan', 'Ringkasan'], ['kamus', 'Kamus'], ['tim', 'Akun tim'], ['panggilan', 'Panggilan'], ['perangkat', 'Cek perangkat'], ['data', 'Cadangan data']];

export function Admin() {
  const me = useMe();
  const fromHash = () => { const h = location.hash.slice(1) as Tab; return TABS.some(([k]) => k === h) ? h : 'ringkasan'; };
  const [tab, setTab] = useState<Tab>(fromHash);
  useEffect(() => { history.replaceState(null, '', `#${tab}`); }, [tab]);
  useEffect(() => { const f = () => setTab(fromHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);

  if (me === undefined) return <div className="center-fill"><div className="spinner" aria-label="Memuat" /></div>;
  if (!me || me.role !== 'admin') {
    return (
      <main className="page narrow">
        <h1>Admin</h1>
        <p>{me ? 'Halaman ini khusus akun admin.' : 'Silakan masuk dengan akun admin.'}</p>
        {!me && <Link href="/masuk?ke=/admin" className="btn primary">Masuk</Link>}
      </main>
    );
  }

  return (
    <main className="page admin">
      <h1>Admin</h1>
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} id={`tab-${k}`} role="tab" aria-selected={tab === k} aria-controls="admin-panel" tabIndex={tab === k ? 0 : -1} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}
            onKeyDown={(e) => {
              const i = TABS.findIndex(([x]) => x === k);
              const n = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i - 1 + TABS.length) % TABS.length : -1;
              if (n >= 0) { setTab(TABS[n][0]); document.getElementById(`tab-${TABS[n][0]}`)?.focus(); }
            }}>{label}</button>
        ))}
      </div>
      <div id="admin-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {tab === 'ringkasan' && <Overview />}
      {tab === 'kamus' && <Lexicon />}
      {tab === 'tim' && <Team myId={me.id} />}
      {tab === 'panggilan' && <Calls />}
      {tab === 'perangkat' && <DeviceReports />}
      {tab === 'data' && <DataTools />}
      </div>
    </main>
  );
}

function useLoad<T>(fn: () => Promise<T>, everyMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const reload = useCallback(() => fn().then((d) => { setData(d); setErr(''); }).catch((e) => setErr(e.message)), [fn]);
  useEffect(() => {
    reload();
    if (!everyMs) return;
    const iv = setInterval(reload, everyMs);
    return () => clearInterval(iv);
  }, [reload, everyMs]);
  return { data, err, reload };
}

function Overview() {
  const { data: s, err } = useLoad<AdminStats>(api.admin.stats, 15000);
  if (err) return <p className="error">{err}</p>;
  if (!s) return <div className="spinner" aria-label="Memuat" />;
  return (
    <div className="admin-grid">
      <section>
        <h2>Kamus isyarat</h2>
        <dl className="facts">
          <div><dt>Isyarat</dt><dd>{s.labels}</dd></div>
          <div><dt>Contoh rekaman</dt><dd>{s.samples}</dd></div>
          <div><dt>Abjad jari lengkap</dt><dd>{s.lettersDone} dari 26</dd></div>
          <div><dt>Abjad jari sudah ada</dt><dd>{s.lettersAny} dari 26</dd></div>
          <div><dt>Kata</dt><dd>{s.words}</dd></div>
        </dl>
        <p className="muted small">"Lengkap" berarti punya minimal {TARGET_SAMPLES} contoh.</p>
      </section>
      <section>
        <h2>Panggilan</h2>
        <dl className="facts">
          <div><dt>Sedang berlangsung</dt><dd>{s.liveRooms} ruang, {s.liveClients} orang</dd></div>
          <div><dt>Hari ini</dt><dd>{s.callsToday.n} panggilan, total {fmtDur(s.callsToday.total_ms)}</dd></div>
          <div><dt>7 hari terakhir</dt><dd>{s.calls7d.n} panggilan</dd></div>
          <div><dt>Rata-rata durasi (7 hari)</dt><dd>{s.calls7d.n ? fmtDur(s.calls7d.avg_ms) : '-'}</dd></div>
        </dl>
      </section>
      <section>
        <h2>Kontribusi perekam</h2>
        {s.recorders.length === 0 ? <p className="muted">Belum ada rekaman.</p> : (
          <table className="table">
            <thead><tr><th>Nama</th><th className="num">Contoh</th></tr></thead>
            <tbody>{s.recorders.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{r.n}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Lexicon() {
  const { data, err, reload } = useLoad(api.signs);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<{ label: string; samples: Sample[] } | null>(null);
  const [msg, setMsg] = useState('');
  if (err) return <p className="error">{err}</p>;
  if (!data) return <div className="spinner" aria-label="Memuat" />;
  const rows = data.signs.filter((s) => s.label.includes(q.trim().toLowerCase()));

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg(ok); } catch (e: any) { setMsg(`Gagal: ${e.message}`); }
    reload();
  };
  const rename = (s: SignInfo) => {
    const to = prompt(`Ganti label "${s.label}" menjadi:`, s.label);
    if (!to || to.trim().toLowerCase() === s.label) return;
    run(() => api.admin.updateLabel(s.label, { label: to }), `Label "${s.label}" diganti menjadi "${to.trim().toLowerCase()}".`);
  };
  const toggleKind = (s: SignInfo) =>
    run(() => api.admin.updateLabel(s.label, { kind: s.kind === 'static' ? 'dynamic' : 'static' }), `Jenis "${s.label}" diubah.`);
  const remove = (s: SignInfo) => {
    if (!confirm(`Hapus isyarat "${s.label}" beserta ${s.samples} contohnya? Tindakan ini tidak bisa dibatalkan.`)) return;
    run(() => api.admin.deleteLabel(s.label), `Isyarat "${s.label}" dihapus.`);
  };

  return (
    <section>
      <div className="toolbar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari label" aria-label="Cari label" className="search" />
        <span className="muted">{rows.length} isyarat</span>
      </div>
      {msg && <p className="note" role="status">{msg}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Label</th><th>Jenis</th><th className="num">Contoh</th><th>Perekam</th><th>Terakhir</th><th><span className="sr-only">Aksi</span></th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.label + s.kind}>
                <td><button className="linklike strong" onClick={() => api.samplesFor(s.label).then((r) => setOpen({ label: s.label, samples: r.samples })).catch((e) => setMsg(e.message))}>{s.label}</button></td>
                <td>{s.kind === 'static' ? 'statis' : 'dinamis'}</td>
                <td className={`num ${s.samples < TARGET_SAMPLES ? 'low' : ''}`}>{s.samples}</td>
                <td>{s.recorders.join(', ') || '-'}</td>
                <td>{fmtTime(s.updated_at)}</td>
                <td className="actions">
                  <button className="btn sm" onClick={() => rename(s)}>Ganti label</button>
                  <button className="btn sm" onClick={() => toggleKind(s)}>Jadikan {s.kind === 'static' ? 'dinamis' : 'statis'}</button>
                  <button className="btn sm danger" onClick={() => remove(s)}>Hapus</button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">Belum ada isyarat.</td></tr>}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal label={`Contoh ${open.label}`} onClose={() => setOpen(null)}>
            <h2>“{open.label}”, {open.samples.length} contoh</h2>
            <div className="sample-grid">
              {open.samples.map((x) => (
                <div key={x.id} className="sample">
                  <LoopPreview frames={x.frames} className="sample-canvas" />
                  <small>#{x.id} · {x.recorder ?? '-'}</small>
                  <button className="btn sm danger" onClick={async () => {
                    if (!confirm(`Hapus contoh #${x.id} dari "${open.label}"? Tindakan ini tidak bisa dibatalkan.`)) return;
                    try {
                      await api.deleteSample(x.id);
                      setOpen((cur) => cur && { ...cur, samples: cur.samples.filter((y) => y.id !== x.id) }); reload();
                    } catch (e: any) { setMsg(e.message); }
                  }}>Hapus</button>
                </div>
              ))}
            </div>
            <button className="btn" onClick={() => setOpen(null)}>Tutup</button>
        </Modal>
      )}
    </section>
  );
}

function Team({ myId }: { myId: number }) {
  const { data, err, reload } = useLoad(api.admin.users);
  const [form, setForm] = useState({ username: '', name: '', role: 'tim' as 'tim' | 'admin', password: '' });
  const [msg, setMsg] = useState('');
  const [ferr, setFerr] = useState('');
  if (err) return <p className="error">{err}</p>;
  if (!data) return <div className="spinner" aria-label="Memuat" />;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg(ok); setFerr(''); reload(); return true; } catch (e: any) { setFerr(e.message); setMsg(''); return false; }
  };
  const genPass = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

  return (
    <div className="admin-grid two">
      <section>
        <h2>Akun</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Nama</th><th>Pengguna</th><th>Peran</th><th className="num">Rekaman</th><th>Terakhir masuk</th><th><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody>
              {data.users.map((u: AdminUser) => (
                <tr key={u.id} className={u.active ? '' : 'inactive'}>
                  <td>{u.name}{u.id === myId && <span className="muted"> (kamu)</span>}</td>
                  <td>{u.username}</td>
                  <td>{u.role === 'admin' ? 'Admin' : 'Tim'}{!u.active && ', nonaktif'}</td>
                  <td className="num">{u.samples}</td>
                  <td>{fmtTime(u.last_login)}</td>
                  <td className="actions">
                    <button className="btn sm" onClick={() => {
                      const p = genPass();
                      act(() => api.admin.updateUser(u.id, { password: p }), `Kata sandi baru untuk ${u.username}: ${p}  (catat, hanya tampil sekali)`);
                    }}>Reset sandi</button>
                    {u.id !== myId && (
                      <button className="btn sm" onClick={() => act(() => api.admin.updateUser(u.id, { active: !u.active }), `${u.username} ${u.active ? 'dinonaktifkan' : 'diaktifkan'}.`)}>
                        {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {msg && <p className="note" role="status">{msg}</p>}
        {ferr && <p className="error" role="alert">{ferr}</p>}
      </section>
      <section>
        <h2>Tambah anggota</h2>
        <form className="stack" onSubmit={(e) => {
          e.preventDefault();
          const f = { ...form };
          act(() => api.admin.addUser(f), `Akun ${f.username} dibuat. Kata sandi: ${f.password}`).then((ok) => ok && setForm({ username: '', name: '', role: 'tim', password: '' }));
        }}>
          <label className="field"><span>Nama tampilan</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label className="field"><span>Nama pengguna</span><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} placeholder="huruf kecil, mis. rani" autoCapitalize="none" required /></label>
          <label className="field"><span>Kata sandi (minimal 8 karakter)</span>
            <div className="inline">
              <input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={8} required />
              <button type="button" className="btn" onClick={() => setForm({ ...form, password: genPass() })}>Buatkan</button>
            </div>
          </label>
          <label className="field"><span>Peran</span>
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'tim' | 'admin' })}>
              <option value="tim">Tim: bisa merekam dan menghapus contoh</option>
              <option value="admin">Admin: semua akses</option>
            </select>
          </label>
          <button className="btn primary">Tambah akun</button>
        </form>
      </section>
    </div>
  );
}

function Calls() {
  const { data, err } = useLoad<AdminCalls>(api.admin.calls, 5000);
  if (err) return <p className="error">{err}</p>;
  if (!data) return <div className="spinner" aria-label="Memuat" />;
  const roleText = (r: string) => r.split('+').map((x) => (x === 'tuli' ? 'berisyarat' : 'berbicara')).join(' & ');
  return (
    <div className="stack-lg">
      <section>
        <h2>Sedang berlangsung</h2>
        {data.live.length === 0 ? <p className="muted">Tidak ada ruang aktif.</p> : (
          <table className="table">
            <thead><tr><th>Ruang</th><th>Peserta</th></tr></thead>
            <tbody>{data.live.map((r) => (
              <tr key={r.code}><td><code>{r.code}</code></td><td>{r.peers.map((p) => `${p.name} (${p.role === 'tuli' ? 'berisyarat' : 'berbicara'})`).join(', ')}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <section>
        <h2>50 panggilan terakhir</h2>
        <p className="muted small">Yang dicatat hanya waktu, durasi, dan jenis peserta. Isi percakapan tidak pernah disimpan.</p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Mulai</th><th>Durasi</th><th>Peserta</th><th>Ruang</th></tr></thead>
            <tbody>
              {data.recent.map((c) => (
                <tr key={c.id}>
                  <td>{fmtTime(c.started_at)}</td>
                  <td>{c.ended_at ? fmtDur(c.ended_at - c.started_at) : 'berlangsung'}</td>
                  <td>{roleText(c.roles)}</td>
                  <td><code>{c.room}</code></td>
                </tr>
              ))}
              {data.recent.length === 0 && <tr><td colSpan={4} className="muted">Belum ada panggilan.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function DataTools() {
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  return (
    <div className="admin-grid two">
      <section>
        <h2>Unduh kamus</h2>
        <p>Semua rekaman isyarat dalam satu berkas JSON. Berguna sebagai cadangan, untuk lampiran laporan, atau untuk melatih model lain.</p>
        <a className="btn primary" href="/api/admin/export" download>Unduh berkas JSON</a>
      </section>
      <section>
        <h2>Pulihkan dari berkas</h2>
        <p>Contoh dari berkas akan <b>ditambahkan</b> ke kamus. Isyarat yang sudah ada tidak dihapus.</p>
        <input type="file" accept="application/json,.json" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setMsg(''); setErr('');
          try { const r = await api.admin.importData(JSON.parse(await f.text())); setMsg(`${r.imported} contoh ditambahkan.`); }
          catch (x: any) { setErr(x.message); }
          e.target.value = '';
        }} />
        {msg && <p className="note" role="status">{msg}</p>}
        {err && <p className="error" role="alert">{err}</p>}
      </section>
    </div>
  );
}

function DeviceReports() {
  const { data, err } = useLoad(api.admin.diag);
  if (err) return <p className="error">{err}</p>;
  if (!data) return <div className="spinner" aria-label="Memuat" />;
  const mark = (st: string) => (st === 'ok' ? '✓' : st === 'fail' ? '✕' : st === 'warn' ? '!' : '–');
  return (
    <section>
      <p className="muted small">Hasil dari halaman <Link href="/cek">Cek perangkat</Link> yang dikirim pengguna (100 terakhir). Tidak berisi gambar atau suara.</p>
      {data.reports.length === 0 && <p className="muted">Belum ada laporan.</p>}
      <div className="stack">
        {data.reports.map((r) => (
          <details key={r.id} className="report">
            <summary>
              <b>{r.name || 'tanpa nama'}</b> · {fmtTime(r.created_at)} · {/Android/i.test(r.ua) ? 'HP Android' : 'PC/laptop'} ·{' '}
              {r.results.map((x) => <span key={x.id} className={`rk ${x.status}`} title={x.id}>{mark(x.status)}</span>)}
            </summary>
            <ul>{r.results.map((x) => <li key={x.id}><b>{x.id}</b> ({x.status}): {x.detail || '-'}</li>)}</ul>
            <p className="muted small">{r.ua}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
