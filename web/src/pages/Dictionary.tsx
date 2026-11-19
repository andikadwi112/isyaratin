import { useEffect, useMemo, useRef, useState } from 'react';
import { loadSamples } from '../lib/api';
import type { Sample } from '../lib/recognizer';
import { LoopPreview } from '../components/LoopPreview';
import { SignPlayer, type SignPlayerHandle } from '../components/SignPlayer';
import { Icon } from '../components/Icons';
import { Link } from '../router';

export function Dictionary() {
  const [samples, setSamples] = useState<Sample[] | null>(null);
  const [q, setQ] = useState('');
  const [text, setText] = useState('halo nama saya rani');
  const player = useRef<SignPlayerHandle>(null);

  useEffect(() => { loadSamples().then(setSamples).catch(() => setSamples([])); }, []);

  const entries = useMemo(() => {
    const m = new Map<string, Sample>();
    for (const s of samples ?? []) if (!m.has(s.label)) m.set(s.label, s);
    return [...m.values()].sort((a, b) => (a.label.length === 1) === (b.label.length === 1) ? a.label.localeCompare(b.label) : a.label.length === 1 ? -1 : 1);
  }, [samples]);
  const shown = entries.filter((e) => e.label.includes(q.trim().toLowerCase()));

  return (
    <main className="dict">
      <section className="card try">
        <div>
          <h2>Coba terjemahkan kalimat ke isyarat</h2>
          <p className="muted">Ini yang dilihat Teman Tuli saat lawan bicara berbicara. Kata yang ada di kamus diperagakan; sisanya dieja dengan abjad jari.</p>
          <form className="typebox" onSubmit={(e) => { e.preventDefault(); player.current?.clear(); player.current?.enqueue(text); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ketik kalimat…" />
            <button className="btn primary"><Icon name="play" size={16} /> Peragakan</button>
          </form>
        </div>
        <SignPlayer ref={player} samples={samples ?? []} className="try-player" />
      </section>

      <div className="dict-head">
        <h2>Kamus Isyarat BISINDO <small className="muted">({entries.length} entri)</small></h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari…" className="search" />
      </div>
      {samples === null ? <div className="spinner" /> : entries.length === 0 ? (
        <div className="card empty">
          <p>Kamus masih kosong. Tim bisa mulai merekam isyarat di <Link href="/rekam">Studio Rekam</Link>.</p>
        </div>
      ) : (
        <div className="dict-grid">
          {shown.map((s) => (
            <button key={s.label} className="card dict-card" onClick={() => { player.current?.clear(); player.current?.enqueue(s.label); }}>
              <LoopPreview frames={s.frames} className="dict-canvas" />
              <b>{s.label.length === 1 ? s.label.toUpperCase() : s.label}</b>
              <small className={`tag ${s.kind}`}>{s.kind === 'static' ? 'statis' : 'dinamis'}</small>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
