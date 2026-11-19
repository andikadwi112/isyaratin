import { useState } from 'react';
import { ProfileForm } from '../components/ProfileForm';
import { Icon } from '../components/Icons';
import { api } from '../lib/api';
import { navigate, Link } from '../router';

export function Home() {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');

  const create = async () => {
    setBusy(true); setErr('');
    try { const { code } = await api.createRoom(); navigate(`/r/${code}`); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  };

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toLowerCase().replace(/^.*\/r\//, '').replace(/[^a-z0-9-]/g, '');
    if (c.length < 3) { setErr('Kode ruang minimal 3 karakter'); return; }
    navigate(`/r/${c}`);
  };

  return (
    <main className="home">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><Icon name="sparkle" size={14} /> BISINDO ⇄ Suara · real-time</span>
          <h1>Video call tanpa batas antara <em>Teman Tuli</em> dan <em>Teman Dengar</em>.</h1>
          <p className="lead">
            Isyarat diterjemahkan menjadi teks dan suara. Ucapan diterjemahkan menjadi teks dan animasi isyarat.
            Langsung di browser, tanpa instal aplikasi.
          </p>
          <div className="flow">
            <div><Icon name="hand" /><span>Isyarat</span></div>
            <Icon name="arrow" className="flow-arrow" />
            <div><Icon name="keyboard" /><span>Teks</span></div>
            <Icon name="arrow" className="flow-arrow" />
            <div><Icon name="speaker" /><span>Suara</span></div>
          </div>
        </div>

        <div className="card hero-card">
          <h2>Mulai panggilan</h2>
          <ProfileForm submitLabel="Buat ruang baru" onSubmit={create} busy={busy} />
          <div className="divider"><span>atau gabung ke ruang</span></div>
          <form className="join" onSubmit={join}>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kode / tautan ruang, mis. abc-def-ghi" aria-label="Kode ruang" />
            <button className="btn">Gabung</button>
          </form>
          {err && <p className="error">{err}</p>}
        </div>
      </section>

      <section className="features">
        <article className="card feature">
          <span className="feature-ic"><Icon name="hand" /></span>
          <h3>Isyarat → suara</h3>
          <p>Kamera mengenali isyarat BISINDO (abjad jari dan kata) dengan AI di perangkatmu, lalu lawan bicara mendengarnya sebagai suara dan subtitle.</p>
        </article>
        <article className="card feature">
          <span className="feature-ic"><Icon name="mic" /></span>
          <h3>Suara → isyarat</h3>
          <p>Ucapan lawan bicara diubah jadi teks, lalu diperagakan sebagai animasi tangan isyarat. Kata yang belum ada di kamus dieja dengan abjad jari.</p>
        </article>
        <article className="card feature">
          <span className="feature-ic"><Icon name="shield" /></span>
          <h3>Privat & ringan</h3>
          <p>Video mengalir langsung antar perangkat (WebRTC P2P). Pengenalan tangan berjalan di browser, jadi tidak ada video yang dikirim ke server untuk diproses.</p>
        </article>
        <article className="card feature">
          <span className="feature-ic"><Icon name="book" /></span>
          <h3>Kamus yang terus tumbuh</h3>
          <p>Setiap isyarat yang direkam di <Link href="/rekam">Studio Rekam</Link> langsung membuat AI makin pintar dan menambah <Link href="/kamus">kamus animasi</Link>.</p>
        </article>
      </section>
    </main>
  );
}
