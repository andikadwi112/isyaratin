// Cek perangkat: uji kemampuan Chrome di laptop/HP pengguna sebelum video call,
// lalu (opsional) kirim hasilnya ke tim. Tidak ada gambar/suara yang dikirim, hanya hasil uji.
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { activeDelegate, handEngine, loadHandLandmarker, warmupMs } from '../lib/hands';
import { Icon } from '../components/Icons';
import { Link } from '../router';

type Status = 'idle' | 'run' | 'ok' | 'warn' | 'fail' | 'skip';
interface Check { id: string; title: string; status: Status; detail: string; ask?: string }

const INITIAL: Check[] = [
  { id: 'browser', title: 'Browser', status: 'idle', detail: '' },
  { id: 'kamera', title: 'Kamera', status: 'idle', detail: '' },
  { id: 'mikrofon', title: 'Mikrofon', status: 'idle', detail: '', ask: 'Ucapkan sesuatu, misalnya "satu dua tiga".' },
  { id: 'teks-ucapan', title: 'Teks ucapan (suara → teks)', status: 'idle', detail: '', ask: 'Ucapkan: "halo apa kabar".' },
  { id: 'suara-bacaan', title: 'Suara bacaan (teks → suara)', status: 'idle', detail: '' },
  { id: 'koneksi', title: 'Koneksi ke server panggilan', status: 'idle', detail: '' },
  { id: 'deteksi-tangan', title: 'Deteksi tangan', status: 'idle', detail: '', ask: 'Angkat satu tangan ke depan kamera.' },
  { id: 'layar-menyala', title: 'Layar tetap menyala saat panggilan', status: 'idle', detail: '' },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function browserInfo() {
  const ua = navigator.userAgent;
  const android = /Android/i.test(ua);
  const m = ua.match(/Chrome\/(\d+)/);
  const brands: string[] = ((navigator as any).userAgentData?.brands ?? []).map((b: any) => b.brand);
  const isChrome = brands.length ? brands.includes('Google Chrome') || brands.includes('Chromium') : !!m && !/Edg|OPR|SamsungBrowser|UCBrowser/i.test(ua);
  return { android, version: m ? Number(m[1]) : 0, isChrome };
}

export function Cek() {
  const [checks, setChecks] = useState<Check[]>(INITIAL);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [name, setName] = useState(() => { try { return JSON.parse(localStorage.getItem('rw.profile') || '{}').name || ''; } catch { return ''; } });
  const [sent, setSent] = useState('');
  const [level, setLevel] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);

  useEffect(() => () => { streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop())); }, []);

  const set = (id: string, status: Status, detail: string) =>
    setChecks((cs) => cs.map((c) => (c.id === id ? { ...c, status, detail } : c)));

  const run = async () => {
    setRunning(true); setDone(false); setSent('');
    setChecks(INITIAL.map((c) => ({ ...c })));
    const info = browserInfo();
    const device = info.android ? 'HP Android' : 'PC/laptop';

    // 1) browser
    set('browser', 'run', '');
    if (!window.isSecureContext) set('browser', 'fail', 'Halaman tidak dibuka lewat https, kamera tidak akan bisa dipakai.');
    else if (!info.isChrome) set('browser', 'warn', `Bukan Google Chrome (${device}). Isyaratin dioptimalkan untuk Chrome; gunakan Chrome agar semua fitur jalan.`);
    else if (info.version && info.version < 110) set('browser', 'warn', `Chrome ${info.version} sudah lama. Perbarui Chrome ke versi terbaru.`);
    else set('browser', 'ok', `Google Chrome ${info.version} di ${device}.`);

    // 2) kamera
    set('kamera', 'run', '');
    let cam: MediaStream | null = null;
    try {
      cam = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' } });
      streams.current.push(cam);
      if (video.current) { video.current.srcObject = cam; await video.current.play().catch(() => {}); }
      const st = cam.getVideoTracks()[0].getSettings();
      set('kamera', 'ok', `Kamera aktif ${st.width}×${st.height}, ${Math.round(st.frameRate || 0)} fps.`);
    } catch (e: any) {
      set('kamera', 'fail', e?.name === 'NotAllowedError' ? 'Izin kamera ditolak. Ketuk ikon gembok di bilah alamat → Izinkan kamera, lalu ulangi.'
        : e?.name === 'NotReadableError' ? 'Kamera sedang dipakai aplikasi lain (Zoom/Meet/WhatsApp). Tutup aplikasi itu lalu ulangi.' : `Kamera tidak bisa dibuka (${e?.name || e}).`);
    }

    // 3) mikrofon + pengukur suara
    set('mikrofon', 'run', '');
    let mic: MediaStream | null = null;
    let rmsNow = () => 0;
    let actx: AudioContext | null = null;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streams.current.push(mic);
      actx = new AudioContext();
      const an = actx.createAnalyser(); an.fftSize = 1024;
      actx.createMediaStreamSource(mic).connect(an);
      const buf = new Float32Array(an.fftSize);
      rmsNow = () => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; return Math.sqrt(s / buf.length); };
      let peak = 0;
      for (let i = 0; i < 40; i++) { const r = rmsNow(); peak = Math.max(peak, r); setLevel(Math.min(1, r * 12)); await sleep(100); }
      setLevel(0);
      set('mikrofon', peak > 0.01 ? 'ok' : 'warn', peak > 0.01 ? 'Mikrofon menangkap suara dengan baik.' : 'Mikrofon aktif tapi hampir tidak menangkap suara. Periksa mic tidak dibisukan / terlalu jauh.');
    } catch (e: any) {
      set('mikrofon', 'fail', e?.name === 'NotAllowedError' ? 'Izin mikrofon ditolak. Ketuk ikon gembok di bilah alamat → Izinkan mikrofon.' : `Mikrofon tidak bisa dibuka (${e?.name || e}).`);
    }

    // 4) teks ucapan, sambil mic panggilan tetap aktif (meniru kondisi saat video call)
    set('teks-ucapan', 'run', '');
    const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) set('teks-ucapan', 'fail', 'Browser ini tidak punya pengenal suara. Gunakan Google Chrome.');
    else {
      const res = await new Promise<{ text: string; err: string }>((resolve) => {
        const rec = new SR();
        rec.lang = 'id-ID'; rec.continuous = true; rec.interimResults = true;
        let text = '', err = '';
        const finish = () => { try { rec.abort(); } catch { /* */ } resolve({ text, err }); };
        rec.onresult = (e: any) => { for (let i = e.resultIndex; i < e.results.length; i++) text = (e.results[i][0].transcript || '').trim() || text; if (/kabar|halo/i.test(text)) setTimeout(finish, 600); };
        rec.onerror = (e: any) => { if (e.error !== 'no-speech' && e.error !== 'aborted') { err = e.error; finish(); } };
        try { rec.start(); } catch { err = 'start'; finish(); }
        setTimeout(finish, 10_000);
      });
      // apakah mic panggilan masih menangkap suara saat pengenal suara aktif? (titik rawan di Android)
      const micDuringSR = mic ? rmsNow() : 0;
      if (res.err === 'not-allowed' || res.err === 'service-not-allowed') set('teks-ucapan', 'fail', 'Izin mikrofon untuk teks ucapan ditolak.');
      else if (res.err === 'audio-capture') set('teks-ucapan', 'fail', 'Teks ucapan tidak bisa berjalan bersamaan dengan mic panggilan di perangkat ini. Saat panggilan, gunakan kolom ketik.');
      else if (res.err === 'network') set('teks-ucapan', 'fail', 'Teks ucapan butuh internet ke layanan Google dan gagal tersambung.');
      else if (res.err) set('teks-ucapan', 'fail', `Teks ucapan gagal (${res.err}).`);
      else if (!res.text) set('teks-ucapan', 'warn', 'Tidak ada ucapan yang tertangkap dalam 10 detik. Ulangi dan bicaralah lebih dekat ke mic.');
      else set('teks-ucapan', 'ok', `Tertangkap: "${res.text}".${mic && info.android && micDuringSR < 0.002 ? ' Catatan: mic panggilan sempat sunyi saat teks ucapan aktif.' : ''}`);
    }

    // 5) suara bacaan
    set('suara-bacaan', 'run', '');
    if (typeof speechSynthesis === 'undefined') set('suara-bacaan', 'fail', 'Browser tidak mendukung suara bacaan.');
    else {
      const voices = await new Promise<SpeechSynthesisVoice[]>((r) => {
        const v = speechSynthesis.getVoices(); if (v.length) return r(v);
        speechSynthesis.onvoiceschanged = () => r(speechSynthesis.getVoices()); setTimeout(() => r(speechSynthesis.getVoices()), 2000);
      });
      const idv = voices.filter((v) => v.lang.toLowerCase().startsWith('id'));
      const spoke = await new Promise<boolean>((r) => {
        const u = new SpeechSynthesisUtterance('Tes suara Isyaratin'); u.lang = 'id-ID'; if (idv[0]) u.voice = idv[0];
        u.onend = () => r(true); u.onerror = () => r(false); speechSynthesis.speak(u); setTimeout(() => r(false), 8000);
      });
      if (!spoke) set('suara-bacaan', 'fail', 'Suara bacaan tidak berbunyi. Periksa volume media HP/laptop tidak nol.');
      else if (!idv.length) set('suara-bacaan', 'warn', 'Berbunyi, tapi tidak ada suara bahasa Indonesia; logat bisa terdengar asing.');
      else set('suara-bacaan', 'ok', `Berbunyi dengan suara "${idv[0].name}". Apakah kamu mendengar "Tes suara Isyaratin"?`);
    }

    // 6) koneksi: signaling + STUN/TURN
    set('koneksi', 'run', '');
    try {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      const code = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('').replace(/(...)(...)(...)/, '$1-$2-$3');
      const ice = await new Promise<RTCIceServer[]>((resolve, reject) => {
        const to = setTimeout(() => reject(new Error('timeout')), 8000);
        ws.onopen = () => ws.send(JSON.stringify({ type: 'join', room: code, name: 'cek', role: 'dengar', clientId: 'cek-' + code }));
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'joined') { clearTimeout(to); resolve(m.iceServers); } };
        ws.onerror = () => { clearTimeout(to); reject(new Error('ws')); };
      });
      const pc = new RTCPeerConnection({ iceServers: ice });
      const types = new Set<string>();
      pc.onicecandidate = (e) => { if (e.candidate?.type) types.add(e.candidate.type); };
      pc.createDataChannel('cek');
      await pc.setLocalDescription();
      for (let i = 0; i < 30 && !types.has('relay'); i++) await sleep(200);
      pc.close(); ws.send(JSON.stringify({ type: 'leave' })); ws.close();
      if (types.has('relay')) set('koneksi', 'ok', `Server panggilan & server relay terjangkau (${[...types].join(', ')}).`);
      else if (types.has('srflx')) set('koneksi', 'warn', 'Server panggilan terjangkau, tapi server relay tidak. Panggilan bisa gagal di jaringan kantor/kampus yang ketat.');
      else set('koneksi', 'warn', 'Hanya jaringan lokal yang terdeteksi. Panggilan antar jaringan berbeda mungkin gagal.');
    } catch {
      set('koneksi', 'fail', 'Tidak bisa terhubung ke server panggilan. Periksa koneksi internet.');
    }

    // 7) deteksi tangan
    set('deteksi-tangan', 'run', '');
    if (!cam || !video.current) set('deteksi-tangan', 'skip', 'Dilewati karena kamera tidak aktif.');
    else {
      try {
        await loadHandLandmarker(); // pemanasan berjalan di Web Worker: halaman tetap responsif
        const v = video.current;
        const costs: number[] = [];
        let hands = 0, ts = performance.now();
        const end = performance.now() + 5000;
        while (performance.now() < end) {
          if (v.readyState >= 2) {
            ts = Math.max(ts + 1, performance.now());
            const r = await handEngine.detect(v, ts);
            if (r.frame) { costs.push(r.cost); if (r.frame.l || r.frame.r) hands++; }
          }
          await sleep(30);
        }
        const n = costs.length;
        const ms = n ? costs.sort((x, y) => x - y)[Math.floor(n / 2)] : 0; // median, tanpa pemanasan
        const where = activeDelegate === 'GPU' ? 'GPU' : 'CPU';
        const speed = ms < 20 ? 'cepat' : ms < 45 ? 'cukup' : 'lambat';
        const st: Status = ms >= 45 ? 'warn' : hands ? 'ok' : 'warn';
        set('deteksi-tangan', st, `${speed}: ${ms.toFixed(0)} ms/frame (${where}), pemanasan awal ${(warmupMs / 1000).toFixed(1)} dtk di latar belakang. ${hands ? `Tangan terdeteksi di ${Math.round((100 * hands) / n)}% frame.` : 'Tangan belum terdeteksi: pastikan tangan terlihat jelas & cahaya cukup.'}${ms >= 45 ? ' Perangkat ini lambat untuk baca isyarat; video call tetap bisa.' : ''}`);
      } catch {
        set('deteksi-tangan', 'fail', 'Model deteksi tangan gagal dimuat. Perbarui Chrome atau coba perangkat lain.');
      }
    }

    // 8) layar tetap menyala
    const wl = (navigator as any).wakeLock;
    if (!wl) set('layar-menyala', 'warn', 'Tidak didukung: atur waktu layar mati HP lebih lama saat video call.');
    else { try { const l = await wl.request('screen'); await l.release(); set('layar-menyala', 'ok', 'Didukung: layar tidak akan mati sendiri selama panggilan.'); } catch { set('layar-menyala', 'warn', 'Ditolak (mungkin mode hemat baterai aktif).'); } }

    actx?.close().catch(() => {});
    streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streams.current = [];
    if (video.current) video.current.srcObject = null;
    setRunning(false); setDone(true);
  };

  const send = async () => {
    try {
      await api.sendDiag(name.trim() || 'tanpa nama', checks.map((c) => ({ id: c.id, status: c.status === 'idle' || c.status === 'run' ? 'skip' : c.status, detail: c.detail })));
      setSent('Terkirim. Terima kasih, tim bisa melihat hasil ini.');
    } catch (e: any) { setSent(`Gagal mengirim: ${e.message}`); }
  };

  const current = checks.find((c) => c.status === 'run');
  const okCount = checks.filter((c) => c.status === 'ok').length;

  return (
    <main className="page cek">
      <h1>Cek perangkat</h1>
      <p className="lead-sm">Pastikan Chrome di laptop atau HP-mu siap untuk video call Isyaratin. Butuh sekitar 1 menit. Izinkan kamera dan mikrofon saat diminta.</p>
      <div className="cek-grid">
        <div>
          <div className="cek-cam">
            <video ref={video} muted playsInline />
            {current?.ask && <div className="cek-ask" role="status">{current.ask}</div>}
            {current?.id === 'mikrofon' && <div className="cek-level"><i style={{ width: `${level * 100}%` }} /></div>}
          </div>
          <button className="btn primary big" onClick={run} disabled={running}>{running ? 'Sedang mengecek…' : done ? 'Cek ulang' : 'Mulai cek'}</button>
        </div>
        <ol className="cek-list" aria-live="polite">
          {checks.map((c) => (
            <li key={c.id} className={`cek-item ${c.status}`}>
              <span className="cek-ic" aria-hidden="true">{c.status === 'ok' ? '✓' : c.status === 'fail' ? '✕' : c.status === 'warn' ? '!' : c.status === 'run' ? '…' : c.status === 'skip' ? '–' : ''}</span>
              <div>
                <b>{c.title}</b>
                <span className="sr-only"> {c.status}</span>
                {c.detail && <p>{c.detail}</p>}
              </div>
            </li>
          ))}
        </ol>
      </div>
      {done && (
        <section className="cek-send">
          <h2>{okCount === checks.length ? 'Semua siap. Selamat mengobrol!' : `${okCount} dari ${checks.length} siap`}</h2>
          <p>Kirim hasil ini ke tim agar kami bisa membantu jika ada kendala. Hanya hasil uji di atas yang dikirim, tanpa gambar atau suara.</p>
          <div className="inline">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama kamu" aria-label="Nama kamu" maxLength={40} />
            <button className="btn" onClick={send}><Icon name="send" size={16} /> Kirim hasil</button>
          </div>
          {sent && <p className="note" role="status">{sent}</p>}
          <p><Link href="/">Kembali ke beranda</Link></p>
        </section>
      )}
    </main>
  );
}
