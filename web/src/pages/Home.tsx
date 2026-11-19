import { useRef, useState } from 'react';
import { ProfileForm } from '../components/ProfileForm';
import { HeroDemo } from '../components/HeroDemo';
import { Icon } from '../components/Icons';
import { api } from '../lib/api';
import { navigate, Link } from '../router';

export function Home() {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const startRef = useRef<HTMLElement>(null);

  const create = async () => {
    setBusy(true); setErr('');
    try { const { code } = await api.createRoom(); navigate(`/r/${code}`); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  };

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseInvite(code);
    if (!target) { setErr('Kode ruang tidak valid. Bentuknya tiga kelompok huruf/angka, misalnya abc-def-ghi, atau tempel tautan undangan lengkap.'); return; }
    navigate(target);
  };

  return (
    <main className="home">
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-text">
            <h1>Ngobrol tanpa sekat, <span className="hl">pakai isyarat</span> atau suara.</h1>
            <p className="lead">
              Video call yang menerjemahkan bahasa isyarat BISINDO jadi teks dan suara, lalu ucapan jadi teks dan isyarat.
              Langsung di browser, tanpa memasang aplikasi.
            </p>
            <div className="hero-cta">
              <button className="btn primary big" onClick={() => startRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                Mulai panggilan <Icon name="arrow" size={20} />
              </button>
              <Link href="/kamus" className="btn ghost big">Lihat kamus isyarat</Link>
            </div>
          </div>
          <HeroDemo />
        </div>
      </section>

      <section className="flows" aria-label="Cara kerja">
        <div className="flows-inner">
          <div className="flow-row tuli">
            <span className="flow-who">Teman yang berisyarat</span>
            <ol>
              <li><Icon name="hand" size={22} /> Berisyarat di depan kamera</li>
              <li><Icon name="keyboard" size={22} /> Isyarat terbaca jadi teks</li>
              <li><Icon name="speaker" size={22} /> Lawan bicara mendengar suaranya</li>
            </ol>
          </div>
          <div className="flow-row dengar">
            <span className="flow-who">Teman yang berbicara</span>
            <ol>
              <li><Icon name="mic" size={22} /> Bicara seperti biasa</li>
              <li><Icon name="keyboard" size={22} /> Ucapan muncul jadi teks besar</li>
              <li><Icon name="hand" size={22} /> Diperagakan sebagai isyarat</li>
            </ol>
          </div>
        </div>
      </section>

      <section className="start" ref={startRef} id="mulai">
        <div className="start-inner">
          <div className="start-copy">
            <h2>Siap mengobrol?</h2>
            <p>Isi nama dan pilih caramu berkomunikasi. Setelah ruang dibuat, kirim tautannya ke lawan bicara. Satu ruang untuk dua orang.</p>
            <form className="join" onSubmit={join}>
              <label className="field">
                <span>Diajak teman? Masukkan kode ruangnya</span>
                <div className="inline">
                  <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="mis. abc-def-ghi" />
                  <button className="btn">Gabung</button>
                </div>
              </label>
            </form>
            {err && <p className="error" role="alert">{err}</p>}
            <p className="tip">Gunakan Google Chrome di laptop atau HP Android. Baru pertama kali? <Link href="/cek">Cek perangkatmu dulu</Link> (±1 menit). Video tidak disimpan, dan pengenalan tangan berjalan di perangkatmu sendiri.</p>
          </div>
          <div className="start-form">
            <ProfileForm submitLabel="Buat ruang baru" onSubmit={create} busy={busy} />
          </div>
        </div>
      </section>
    </main>
  );
}

/** Terima kode (abc-def-ghi, "abc def ghi", abcdefghi) atau tautan undangan lengkap (mempertahankan ?peran=). */
export function parseInvite(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let text = raw, query = '';
  try {
    if (/^https?:\/\//i.test(raw) || raw.includes('/r/')) {
      const u = new URL(raw, location.origin);
      text = u.pathname;
      const peran = u.searchParams.get('peran');
      if (peran) query = `?peran=${encodeURIComponent(peran)}`;
    }
  } catch { /* bukan URL */ }
  const m = text.toLowerCase().replace(/^.*\/r\//, '').match(/([a-z0-9]{3})[\s-]?([a-z0-9]{3})[\s-]?([a-z0-9]{3})/);
  return m ? `/r/${m[1]}-${m[2]}-${m[3]}${query}` : null;
}
