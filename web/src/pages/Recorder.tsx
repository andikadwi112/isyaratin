// Studio Rekam: tim merekam contoh isyarat BISINDO → menjadi data pengenal AI sekaligus animasi kamus.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HandCanvas, type HandCanvasHandle } from '../components/HandCanvas';
import { LoopPreview } from '../components/LoopPreview';
import { Modal } from '../components/Modal';
import { Icon } from '../components/Icons';
import { HandTracker, type Frame } from '../lib/hands';
import { Recognizer, trimFrames, type Sample } from '../lib/recognizer';
import { api, loadSamples, SUGGESTED, TARGET_SAMPLES as TARGET, useMe, type SignInfo } from '../lib/api';
import { Link } from '../router';

type Phase = 'idle' | 'countdown' | 'recording' | 'review' | 'saving';

export function Recorder() {
  const me = useMe();
  if (me === undefined) return <div className="center-fill"><div className="spinner" aria-label="Memuat" /></div>;
  if (!me) {
    return (
      <main className="page narrow">
        <h1>Studio rekam</h1>
        <p>Studio rekam khusus anggota tim yang merekam contoh isyarat. Silakan masuk dengan akun tim.</p>
        <Link href="/masuk?ke=/rekam" className="btn primary">Masuk tim</Link>
      </main>
    );
  }
  return <Studio name={me.name} userId={me.id} isAdmin={me.role === 'admin'} />;
}

function Studio({ name, userId, isAdmin }: { name: string; userId: number; isAdmin: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HandCanvasHandle>(null);
  const buf = useRef<Frame[] | null>(null);
  const recStart = useRef(0);
  const handsRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [camErr, setCamErr] = useState('');
  const [hands, setHands] = useState(false);

  const [label, setLabel] = useState('a');
  const [kind, setKind] = useState<'static' | 'dynamic'>('static');
  const [duration, setDuration] = useState(2500);
  const [batch, setBatch] = useState(1);
  const [phase, setPhase] = useState<Phase>('idle');
  const [count, setCount] = useState(0);
  const [left, setLeft] = useState(0);
  const [take, setTake] = useState<Frame[] | null>(null);
  const [msg, setMsg] = useState('');
  const [hint, setHint] = useState('');
  const [signs, setSigns] = useState<SignInfo[]>([]);
  const [tab, setTab] = useState<'rekam' | 'uji'>('rekam');
  const [inspect, setInspect] = useState<{ label: string; samples: Sample[] } | null>(null);

  // uji pengenal
  const recognizer = useMemo(() => new Recognizer(), []);
  const [events, setEvents] = useState<{ label: string; kind: string; score: number; at: number }[]>([]);
  const [live, setLive] = useState(recognizer.live);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const refresh = useCallback(async () => {
    try {
      const r = await api.signs();
      setSigns(r.signs);
      recognizer.load(await loadSamples());
    } catch (e: any) { setMsg(`Gagal memuat daftar isyarat: ${e.message}`); }
  }, [recognizer]);
  // batalkan rekaman beruntun saat halaman ditinggalkan / tombol Berhenti ditekan
  const abort = useRef(false);
  useEffect(() => () => { abort.current = true; buf.current = null; }, []);
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let tracker: HandTracker | null = null;
    let cancelled = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
      } catch (e: any) { setCamErr(`Kamera tidak bisa diakses: ${e?.name || e}`); return; }
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.current!.srcObject = stream;
      tracker = new HandTracker(video.current!, (f) => {
        overlay.current?.draw(f, { mirror: true, fit: 'cover' });
        const h = !!(f.l || f.r);
        if (h !== handsRef.current) { handsRef.current = h; setHands(h); }
        if (buf.current) buf.current.push({ l: f.l, r: f.r, t: Math.round(f.t! - recStart.current) });
        if (tabRef.current === 'uji' && recognizer.ready) {
          const ev = recognizer.push(f, f.t!);
          if (ev) setEvents((xs) => [{ ...ev, at: Date.now() }, ...xs].slice(0, 12));
        }
      });
      try { await tracker.start(); setReady(true); }
      catch { setCamErr('Pendeteksi tangan gagal dimuat. Muat ulang halaman, atau coba browser Chrome/Edge terbaru.'); }
    })();
    const iv = window.setInterval(() => { if (tabRef.current === 'uji') setLive({ ...recognizer.live }); }, 150);
    return () => { cancelled = true; tracker?.stop(); stream?.getTracks().forEach((t) => t.stop()); clearInterval(iv); };
  }, [recognizer]);

  const kindTouched = useRef(false); // jenis yang dipilih manual tidak ditimpa saat mengetik label
  const pickLabel = (l: string, k?: 'static' | 'dynamic') => {
    setLabel(l);
    if (k) { setKind(k); kindTouched.current = false; }
    else if (!kindTouched.current) setKind(l.length === 1 ? 'static' : 'dynamic');
    setMsg('');
  };
  const chooseKind = (k: 'static' | 'dynamic') => { setKind(k); kindTouched.current = true; };

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const recordOnce = async (): Promise<Frame[] | null> => {
    setPhase('countdown');
    for (let i = 3; i > 0; i--) { if (abort.current) return null; setCount(i); await sleep(700); }
    setCount(0);
    if (abort.current) return null;
    setPhase('recording');
    recStart.current = performance.now();
    buf.current = [];
    await sleep(kind === 'static' ? 1200 : duration);
    if (abort.current) { buf.current = null; return null; } // dihentikan di tengah rekaman: jangan disimpan
    if (!buf.current) return null; // dibatalkan
    const frames = trimFrames(buf.current);
    buf.current = null;
    const withHands = frames.filter((f) => f.l || f.r).length;
    if (withHands < (kind === 'static' ? 8 : 10)) { setMsg('Tangan kurang terdeteksi. Pastikan tangan terlihat jelas & cahaya cukup.'); return null; }
    const t0 = frames[0].t ?? 0;
    const out = frames.map((f) => ({ ...f, t: (f.t ?? 0) - t0 }));
    setHint(qualityHint(out, kind));
    return out;
  };

  const save = async (frames: Frame[]) => {
    setPhase('saving');
    try {
      await api.addSample({ label: label.trim().toLowerCase(), kind, frames });
      return true;
    } catch (e: any) { setMsg(`Gagal menyimpan: ${e.message}`); return false; }
  };

  const start = async () => {
    if (!label.trim()) { setMsg('Isi label isyarat dulu'); return; }
    setMsg(''); setHint(''); setTake(null);
    abort.current = false;
    if (batch === 1) {
      const fr = await recordOnce();
      if (fr) { setTake(fr); setPhase('review'); } else setPhase('idle');
      return;
    }
    let saved = 0;
    for (let i = batch; i > 0; i--) {
      if (abort.current) break;
      setLeft(i);
      const fr = await recordOnce();
      if (fr && (await save(fr))) { saved++; setTake(fr); }
      await sleep(500);
    }
    setLeft(0);
    setPhase('idle');
    setMsg(abort.current ? `Dihentikan. ${saved} contoh "${label}" tersimpan.` : `${saved} dari ${batch} contoh "${label}" tersimpan.`);
    refresh();
  };

  const confirmTake = async () => {
    if (!take) return;
    if (await save(take)) { setMsg(`Contoh "${label}" tersimpan.`); setTake(null); setPhase('idle'); refresh(); }
    else setPhase('review'); // gagal simpan: rekaman tidak dibuang, bisa dicoba lagi
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of signs) m.set(s.label, (m.get(s.label) || 0) + s.samples);
    return m;
  }, [signs]);

  const openInspect = async (l: string) => {
    try { await openInspectInner(l); } catch (e: any) { setMsg(`Gagal membuka contoh: ${e.message}`); }
  };
  const openInspectInner = async (l: string) => {
    const r = await api.samplesFor(l);
    setInspect({ label: l, samples: r.samples });
  };

  const busy = phase === 'countdown' || phase === 'recording' || phase === 'saving';

  return (
    <main className="studio">
      <section className="studio-cam">
        <div className="tabs">
          <button className={tab === 'rekam' ? 'on' : ''} onClick={() => setTab('rekam')}>Rekam isyarat</button>
          <button className={tab === 'uji' ? 'on' : ''} onClick={() => { setTab('uji'); recognizer.resetState(); }}>Uji pengenalan</button>
        </div>
        <div className={`cam-box ${phase}`}>
          <video ref={video} autoPlay playsInline muted />
          <HandCanvas ref={overlay} className="local-overlay" />
          {!ready && !camErr && <div className="cam-msg"><div className="spinner" aria-hidden="true" /> Menyiapkan kamera dan pendeteksi tangan…</div>}
          {camErr && <div className="cam-msg error">{camErr}</div>}
          {phase === 'countdown' && <div className="countdown">{count}</div>}
          {phase === 'recording' && <div className="rec-badge"><i /> Merekam “{label}”</div>}
          {left > 0 && <div className="batch-badge">sisa {left}×</div>}
          <span className={`hand-ind ${hands ? 'on' : ''}`}><Icon name="hand" size={16} /> {hands ? 'Tangan terlihat' : 'Tangan belum terlihat'}</span>
        </div>

        {tab === 'rekam' ? (
          <div className="box rec-form">
            <div className="grid2">
              <label className="field">
                <span>Label isyarat (huruf / kata)</span>
                <input value={label} onChange={(e) => pickLabel(e.target.value.toLowerCase())} list="sugg" placeholder="mis. a, halo, terima kasih" disabled={busy} />
                <datalist id="sugg">{[...SUGGESTED.huruf, ...SUGGESTED.kata].map((s) => <option key={s} value={s} />)}</datalist>
              </label>
              <div className="field">
                <span>Perekam</span>
                <p className="static-val">{name}</p>
              </div>
            </div>
            <div className="seg">
              <button className={kind === 'static' ? 'on' : ''} onClick={() => chooseKind('static')} disabled={busy}>
                <b>Statis</b><small>pose diam, mis. abjad jari</small>
              </button>
              <button className={kind === 'dynamic' ? 'on' : ''} onClick={() => chooseKind('dynamic')} disabled={busy}>
                <b>Dinamis</b><small>kata dengan gerakan</small>
              </button>
            </div>
            <div className="grid2">
              {kind === 'dynamic' && (
                <label className="slider">Durasi {(duration / 1000).toFixed(1)} dtk
                  <input type="range" min={1500} max={4000} step={250} value={duration} onChange={(e) => setDuration(Number(e.target.value))} disabled={busy} />
                </label>
              )}
              <label className="slider">Rekam beruntun
                <select value={batch} onChange={(e) => setBatch(Number(e.target.value))} disabled={busy}>
                  <option value={1}>1× (dengan pratinjau)</option>
                  <option value={3}>3× simpan otomatis</option>
                  <option value={5}>5× simpan otomatis</option>
                  <option value={10}>10× simpan otomatis</option>
                </select>
              </label>
            </div>
            {phase === 'review' && take ? (
              <div className="review">
                <LoopPreview frames={take} className="review-canvas" />
                <div>
                  <p><b>Pratinjau “{label}”</b> · {take.length} frame</p>
                  <div className="row">
                    <button className="btn primary" onClick={confirmTake}><Icon name="check" size={16} /> Simpan</button>
                    <button className="btn" onClick={() => { setTake(null); setPhase('idle'); }}>Buang</button>
                    <button className="btn ghost" onClick={start}>Ulangi</button>
                  </div>
                </div>
              </div>
            ) : (
              <button className="btn primary lg rec-btn" onClick={start} disabled={busy || !ready}>
                <Icon name="record" size={18} /> {busy ? (phase === 'saving' ? 'Menyimpan…' : 'Sedang merekam…') : `Rekam “${label || '…'}”`}
              </button>
            )}
            {left > 0 && <button className="btn danger" onClick={() => { abort.current = true; }}>Berhenti merekam</button>}
            {msg && <p className="small note" role="status">{msg}</p>}
            {hint && <p className="warn small" role="status">{hint}</p>}
            <p className="muted small">
              Rekam 5 sampai 10 contoh untuk tiap isyarat. Geser sedikit posisi dan jarak tanganmu di setiap contoh, dan ajak
              anggota tim lain ikut merekam supaya pengenalan cocok untuk banyak gaya tangan.
            </p>
          </div>
        ) : (
          <div className="box rec-form">
            <h2 className="ph">Uji pengenalan ({signs.length} isyarat tersimpan)</h2>
            <div className="guess"><span>Pose terdekat: <b>{live.staticBest?.label.toUpperCase() ?? '-'}</b> <small className="muted">jarak {live.staticBest?.dist.toFixed(3) ?? '-'} / ambang {live.staticBest?.thr.toFixed(3) ?? (recognizer.thrStatic * recognizer.sensitivity).toFixed(3)}</small></span></div>
            <div className="guess"><span>Gerakan terdekat: <b>{live.dynBest?.label ?? '-'}</b> <small className="muted">biaya {live.dynBest?.cost.toFixed(3) ?? '-'} / ambang {live.dynBest?.thr.toFixed(3) ?? '-'}</small></span></div>
            <div className="hold wide"><i style={{ width: `${live.holdProgress * 100}%` }} /></div>
            <div className="events">
              {events.length === 0 && <p className="muted small">Peragakan isyarat yang sudah direkam. Hasilnya muncul di sini.</p>}
              {events.map((e) => (
                <span key={e.at} className={`chip ${e.kind}`}>{e.label} <small>{Math.round(Math.max(0, e.score) * 100)}%</small></span>
              ))}
            </div>
          </div>
        )}
      </section>

      <aside className="studio-side">
        <div className="side-sec">
          <h3>Abjad jari <small className="muted">({SUGGESTED.huruf.filter((h) => (counts.get(h) || 0) >= TARGET).length}/26 lengkap)</small></h3>
          <div className="chips">
            {SUGGESTED.huruf.map((h) => {
              const c = counts.get(h) || 0;
              return (
                <button key={h} className={`chip letter ${c >= TARGET ? 'done' : c ? 'part' : ''} ${label === h ? 'sel' : ''}`} onClick={() => pickLabel(h, 'static')} disabled={busy}>
                  {h.toUpperCase()}<small>{c}</small>
                </button>
              );
            })}
          </div>
        </div>
        <div className="side-sec">
          <h3>Kosakata dasar</h3>
          <div className="chips">
            {SUGGESTED.kata.map((k) => {
              const c = counts.get(k) || 0;
              return (
                <button key={k} className={`chip ${c >= TARGET ? 'done' : c ? 'part' : ''} ${label === k ? 'sel' : ''}`} onClick={() => pickLabel(k, 'dynamic')} disabled={busy}>
                  {k}<small>{c}</small>
                </button>
              );
            })}
          </div>
        </div>
        <div className="side-sec">
          <h3>Tersimpan <button className="icon-btn" onClick={refresh} title="Muat ulang"><Icon name="refresh" size={16} /></button></h3>
          {signs.length === 0 && <p className="muted small">Belum ada rekaman.</p>}
          <div className="saved">
            {signs.map((s) => (
              <button key={s.label + s.kind} className="saved-row" onClick={() => openInspect(s.label)}>
                <b>{s.label}</b><span className={`tag ${s.kind}`}>{s.kind === 'static' ? 'statis' : 'dinamis'}</span><span>{s.samples}×</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {inspect && (
        <Modal label={`Contoh ${inspect.label}`} onClose={() => setInspect(null)}>
            <h3>“{inspect.label}” · {inspect.samples.length} contoh</h3>
            <div className="sample-grid">
              {inspect.samples.map((s) => (
                <div key={s.id} className="sample">
                  <LoopPreview frames={s.frames} className="sample-canvas" />
                  <small>#{s.id} {s.recorder ?? ''}</small>
                  {(isAdmin || (s as any).recorder_id === userId) && <button className="icon-btn danger" title="Hapus contoh" aria-label={`Hapus contoh #${s.id}`} onClick={async () => {
                    if (!confirm(`Hapus contoh #${s.id} dari "${inspect.label}"? Tindakan ini tidak bisa dibatalkan.`)) return;
                    try {
                      await api.deleteSample(s.id);
                      setInspect((cur) => cur && { ...cur, samples: cur.samples.filter((x) => x.id !== s.id) });
                      refresh();
                    } catch (e: any) { setMsg(`Gagal menghapus: ${e.message}`); }
                  }}><Icon name="trash" size={14} /></button>}
                </div>
              ))}
            </div>
            <div className="row">
              <button className="btn sm" onClick={() => setInspect(null)}>Tutup</button>
            </div>
        </Modal>
      )}
    </main>
  );
}

/** Periksa kualitas rekaman: laju kamera & apakah isyarat dinamis benar-benar bergerak. */
function qualityHint(frames: Frame[], kind: 'static' | 'dynamic'): string {
  const notes: string[] = [];
  const dur = (frames[frames.length - 1].t ?? 0) - (frames[0].t ?? 0);
  const fps = dur > 0 ? (frames.length - 1) / (dur / 1000) : 30;
  if (fps < 15) notes.push(`Kamera hanya terbaca sekitar ${Math.round(fps)} gambar per detik (ideal 25 sampai 30). Gunakan laptop/HP yang lebih kencang, Chrome terbaru, dan pastikan akselerasi perangkat keras aktif.`);
  if (kind === 'dynamic') {
    // rentang gerak pergelangan dibanding ukuran tangan
    let move = 0;
    for (const side of ['l', 'r'] as const) {
      const hs = frames.map((f) => f[side]).filter(Boolean) as number[][];
      if (hs.length < 2) continue;
      const size = Math.hypot(hs[0][27] - hs[0][0], hs[0][28] - hs[0][1]) || 0.1;
      const xs = hs.map((h) => h[0]), ys = hs.map((h) => h[1]);
      move = Math.max(move, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / size);
    }
    if (move < 0.6) notes.push('Tangan hampir tidak bergerak di rekaman ini. Jika isyaratnya memang pose diam, pilih jenis "Statis". Jika ada gerakannya, ulangi dan peragakan gerakannya dengan jelas.');
  }
  return notes.join(' ');
}
