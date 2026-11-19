import { useEffect, useMemo, useRef, useState } from 'react';
import { loadSamples } from '../lib/api';
import type { Sample } from '../lib/recognizer';
import { LoopPreview } from '../components/LoopPreview';
import { SignPlayer, type SignPlayerHandle } from '../components/SignPlayer';
import { Link } from '../router';

export function Dictionary() {
  const [samples, setSamples] = useState<Sample[] | null>(null);
  const [q, setQ] = useState('');
  const [text, setText] = useState('halo nama saya rani');
  const player = useRef<SignPlayerHandle>(null);

  const [loadErr, setLoadErr] = useState('');
  const load = () => { setLoadErr(''); loadSamples().then(setSamples).catch((e) => setLoadErr(e.message)); };
  useEffect(load, []);

  const entries = useMemo(() => {
    const m = new Map<string, Sample>();
    for (const s of samples ?? []) if (!m.has(s.label)) m.set(s.label, s);
    return [...m.values()].sort((a, b) => (a.label.length === 1) === (b.label.length === 1) ? a.label.localeCompare(b.label) : a.label.length === 1 ? -1 : 1);
  }, [samples]);
  const shown = entries.filter((e) => e.label.includes(q.trim().toLowerCase()));

  return (
    <main className="page dict">
      <h1>Kamus isyarat</h1>
      <section className="try">
        <div>
          <h2>Coba ubah kalimat jadi isyarat</h2>
          <p>Seperti inilah ucapan tampil bagi pengguna yang berisyarat. Kata yang ada di kamus diperagakan. Kata lain dieja dengan abjad jari.</p>
          <form className="typebox" onSubmit={(e) => { e.preventDefault(); player.current?.clear(); player.current?.enqueue(text); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ketik kalimat…" aria-label="Kalimat untuk diperagakan" maxLength={300} />
            <button className="btn primary">Peragakan</button>
          </form>
        </div>
        <SignPlayer ref={player} samples={samples ?? []} className="try-player" />
      </section>

      <div className="dict-head">
        <h2>Daftar isyarat BISINDO <small className="muted">({entries.length})</small></h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari isyarat" className="search" aria-label="Cari isyarat" />
      </div>
      {loadErr ? (
        <div className="empty" role="alert"><p>Gagal memuat kamus: {loadErr}</p><button className="btn" onClick={load}>Coba lagi</button></div>
      ) : samples === null ? <div className="spinner" aria-label="Memuat" /> : entries.length === 0 ? (
        <p className="empty">Kamus masih kosong. Isyarat akan muncul di sini setelah tim merekamnya di <Link href="/rekam">studio rekam</Link>.</p>
      ) : (
        <>
        {shown.length === 0 && <p className="empty">Tidak ada isyarat “{q}”. Kata yang tidak ada di kamus akan dieja dengan abjad jari.</p>}
        <div className="dict-grid">
          {shown.map((s) => (
            <button key={s.label} className="dict-card" onClick={() => { player.current?.clear(); player.current?.enqueue(s.label); }}>
              <LoopPreview frames={s.frames} className="dict-canvas" />
              <b>{s.label.length === 1 ? s.label.toUpperCase() : s.label}</b>
              <small className={`tag ${s.kind}`}>{s.kind === 'static' ? 'statis' : 'dinamis'}</small>
            </button>
          ))}
        </div>
        <Credits samples={samples ?? []} />
        </>
      )}
    </main>
  );
}

/** Atribusi dataset publik yang dipakai (syarat lisensi Creative Commons). */
const DATASETS: { match: RegExp; text: string; url: string; license: string }[] = [
  { match: /Kemendikdasmen/, text: 'BISINDO Dataset (abjad A–Z sesuai acuan Kemendikdasmen), Mendeley Data', url: 'https://data.mendeley.com/datasets/4xnkvr88tk/1', license: 'CC BY 4.0' },
  { match: /UMN/, text: 'BISINDO Indonesian Sign Language: Alphabet Image Data, S. A. Sanjaya, Universitas Multimedia Nusantara', url: 'https://data.mendeley.com/datasets/ywnjpbcz8m/1', license: 'CC BY 4.0' },
  { match: /WL-BISINDO/, text: 'WL-BISINDO: Word-Level BISINDO video dataset (varian Banten)', url: 'https://github.com/AceKinnn/WL-BISINDO', license: 'CC BY-NC 4.0' },
];

function Credits({ samples }: { samples: Sample[] }) {
  const used = DATASETS.filter((d) => samples.some((s) => d.match.test(s.recorder ?? '')));
  if (!used.length) return null;
  return (
    <section className="credits">
      <h2>Sumber data</h2>
      <p>Sebagian contoh isyarat diolah dari dataset publik berikut. Foto/video aslinya tidak ditampilkan; yang dipakai hanya titik sendi tangan hasil deteksi MediaPipe.</p>
      <ul>
        {used.map((d) => (
          <li key={d.url}><a href={d.url} target="_blank" rel="noopener noreferrer">{d.text}</a> · lisensi {d.license}</li>
        ))}
      </ul>
    </section>
  );
}
