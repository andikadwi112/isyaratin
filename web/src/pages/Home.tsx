import { useState } from 'react';
import { ProfileForm } from '../components/ProfileForm';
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
    if (c.length < 3) { setErr('Kode ruang minimal 3 karakter.'); return; }
    navigate(`/r/${c}`);
  };

  return (
    <main className="page home">
      <section className="intro">
        <div className="intro-text">
          <h1>Video call untuk teman yang berisyarat dan teman yang berbicara.</h1>
          <p className="lead">
            Isyaratin menerjemahkan bahasa isyarat BISINDO menjadi teks dan suara, lalu menerjemahkan ucapan menjadi teks
            dan peragaan isyarat. Semuanya berjalan di browser, tanpa memasang aplikasi.
          </p>
          <ol className="steps">
            <li><b>Isi nama</b> dan pilih caramu berkomunikasi.</li>
            <li><b>Buat ruang</b>, lalu kirim tautannya ke lawan bicara.</li>
            <li><b>Mulai mengobrol.</b> Terjemahan muncul langsung di layar masing-masing.</li>
          </ol>
        </div>

        <div className="box start">
          <h2>Mulai panggilan</h2>
          <ProfileForm submitLabel="Buat ruang baru" onSubmit={create} busy={busy} />
          <form className="join" onSubmit={join}>
            <label className="field">
              <span>Sudah punya kode ruang?</span>
              <div className="inline">
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="mis. abc-def-ghi" />
                <button className="btn">Gabung</button>
              </div>
            </label>
          </form>
          {err && <p className="error" role="alert">{err}</p>}
        </div>
      </section>

      <section className="how">
        <div>
          <h2>Untuk yang berisyarat</h2>
          <ul>
            <li>Kamera mengenali abjad jari dan kata BISINDO yang ada di kamus.</li>
            <li>Kalimatmu tampil sebagai teks dan dibacakan di sisi lawan bicara.</li>
            <li>Ucapan lawan bicara muncul sebagai teks besar dan peragaan tangan.</li>
            <li>Selalu ada cadangan: frasa cepat dan kolom ketik.</li>
          </ul>
        </div>
        <div>
          <h2>Untuk yang berbicara</h2>
          <ul>
            <li>Bicara seperti biasa. Ucapanmu diubah jadi teks secara langsung.</li>
            <li>Isyarat lawan bicara dibacakan dengan suara dan tampil sebagai teks.</li>
            <li>Paling lancar di Google Chrome atau Microsoft Edge.</li>
          </ul>
        </div>
        <div>
          <h2>Tentang kamus isyarat</h2>
          <p>
            Peragaan isyarat dan pengenalan isyarat memakai rekaman tim kami sendiri. Lihat isinya di{' '}
            <Link href="/kamus">kamus isyarat</Link>. Kamus terus bertambah seiring tim merekam kosakata baru.
          </p>
        </div>
      </section>
    </main>
  );
}
