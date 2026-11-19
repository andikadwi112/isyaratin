import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CallSession, type CallStatus, type Caption, type NetStats, type PeerInfo, type PeerState, type Role } from '../lib/call';
import { getProfile, saveProfile, type Profile } from '../lib/profile';
import { ProfileForm } from '../components/ProfileForm';
import { Icon } from '../components/Icons';
import { HandCanvas, type HandCanvasHandle } from '../components/HandCanvas';
import { SignPlayer, type SignPlayerHandle } from '../components/SignPlayer';
import { HandTracker, hasHands, loadHandLandmarker } from '../lib/hands';
import { Recognizer, SignComposer, type RecognizerLive, type Sample } from '../lib/recognizer';
import { api, loadSamples } from '../lib/api';
import { SpeechToText, primeSpeech, speak, stopSpeaking, sttSupported, ttsSupported, voiceName, type SttState } from '../lib/speech';
import { navigate, Link } from '../router';

interface Line { id: string; who: 'me' | 'peer'; text: string; final: boolean; source: Caption['source']; at: number }

const uid = () => Math.random().toString(36).slice(2, 10);
const QUICK = ['Halo!', 'Terima kasih', 'Bisa diulang?', 'Tolong bicara pelan-pelan', 'Ya', 'Tidak', 'Tunggu sebentar', 'Saya paham'];

export function Room({ code }: { code: string }) {
  const [profile, setProfile] = useState<Profile | null>(getProfile());
  const [joined, setJoined] = useState(false);
  const [info, setInfo] = useState<{ peers: { name: string; role: 'tuli' | 'dengar' }[]; full: boolean } | null>(null);
  useEffect(() => {
    if (joined) return;
    let stop = false;
    const load = () => api.roomInfo(code).then((r) => !stop && setInfo(r)).catch(() => {});
    load();
    const iv = window.setInterval(load, 5000); // tamu bisa membuka tautan sebelum tuan rumah masuk
    return () => { stop = true; clearInterval(iv); };
  }, [code, joined]);
  const host = info?.peers[0];
  const fromLink = roleFromLink();
  const suggested = host ? (host.role === 'tuli' ? 'dengar' : 'tuli') : fromLink;
  // calon pengguna isyarat: panaskan model deteksi tangan sejak layar masuk (di latar belakang)
  const likelyTuli = (suggested ?? profile?.role) === 'tuli';
  useEffect(() => { if (likelyTuli) loadHandLandmarker().catch(() => {}); }, [likelyTuli]);
  if (!joined || !profile) {
    return (
      <main className="lobby">
        <Link href="/" className="wordmark">Isyaratin</Link>
        <div className="box lobby-card">
          <h1>Masuk ke ruang <code>{code}</code></h1>
          {info?.full ? (
            <p className="warn">Ruang ini sudah berisi dua orang. Kamu tidak bisa bergabung kecuali salah satu keluar.</p>
          ) : host ? (
            <p className="host-note"><b>{host.name}</b> sudah di ruang ini dan memilih <b>{host.role === 'tuli' ? 'berisyarat' : 'berbicara'}</b>. Kami pilihkan peran pasangannya untukmu, tapi kamu tetap bisa menggantinya.</p>
          ) : fromLink ? (
            <p className="host-note">Temanmu mengundangmu sebagai <b>{fromLink === 'tuli' ? 'pengguna isyarat' : 'pembicara'}</b>. Peran itu sudah kami pilihkan, tapi kamu tetap bisa menggantinya.</p>
          ) : (
            <p className="muted">Kamu orang pertama di ruang ini. Setelah masuk, kirim tautannya ke lawan bicara.</p>
          )}
          <p className="muted small">Browser akan meminta izin kamera dan mikrofon. Pilih "Izinkan" agar lawan bicara bisa melihat dan mendengarmu. Ada kendala? <Link href="/cek">Cek perangkat</Link>.</p>
          <ProfileForm submitLabel="Masuk ke ruang" suggestedRole={suggested} onSubmit={(p) => { primeSpeech(); setProfile(p); setJoined(true); }} />
        </div>
      </main>
    );
  }
  return <Call code={code} profile={profile} />;
}

const STATUS_TEXT: Record<CallStatus, string> = {
  connecting: 'Menghubungkan…', waiting: 'Menunggu lawan bicara', calling: 'Menyambungkan panggilan…',
  connected: 'Terhubung', reconnecting: 'Menyambung ulang…', full: 'Ruang penuh', replaced: 'Dibuka di tab lain', closed: 'Panggilan berakhir',
};

function Call({ code, profile }: { code: string; profile: Profile }) {
  const [role, setRole] = useState<Role>(profile.role);
  const isTuli = role === 'tuli';
  const roleRef = useRef(role);
  roleRef.current = role;
  const localV = useRef<HTMLVideoElement>(null);
  const remoteV = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HandCanvasHandle>(null);
  const player = useRef<SignPlayerHandle>(null);
  const callRef = useRef<CallSession | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const linesBox = useRef<HTMLDivElement>(null);

  const [streamReady, setStreamReady] = useState(false);
  const [status, setStatus] = useState<CallStatus>('connecting');
  const [peer, setPeer] = useState<PeerInfo | null>(null);
  const [peerState, setPeerState] = useState<PeerState>({});
  const [stats, setStats] = useState<NetStats | null>(null);
  const [hasRemote, setHasRemote] = useState(false);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [lines, setLines] = useState<Line[]>([]);
  const [overlayCap, setOverlayCap] = useState<{ id: string; text: string; final: boolean } | null>(null);
  const [sigOnline, setSigOnline] = useState(true);
  const [micLive, setMicLive] = useState(false); // ada track mikrofon hidup & aktif
  const [notice, setNotice] = useState('');
  const [typed, setTyped] = useState('');
  const [panelOpen, setPanelOpen] = useState(true);
  const [mediaIssue, setMediaIssue] = useState<MediaIssue>({});
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [needTap, setNeedTap] = useState(false);
  // "ada gambar" = elemen video sudah menerima frame (lebih andal daripada event mute/unmute di Safari)
  const checkRemoteVideo = useCallback(() => {
    const v = remoteV.current;
    const s = v?.srcObject as MediaStream | null;
    setRemoteHasVideo(!!v && !!s && s.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted) && v.videoWidth > 0 && v.readyState >= 2);
  }, []);
  useEffect(() => { const iv = window.setInterval(checkRemoteVideo, 1000); return () => clearInterval(iv); }, [checkRemoteVideo]);

  // Tuli
  const [signing, setSigning] = useState(isTuli);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [dictState, setDictState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [modelState, setModelState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [live, setLive] = useState<RecognizerLive | null>(null);
  const [draft, setDraft] = useState('');
  const [sens, setSens] = useState(1);
  const recognizer = useMemo(() => new Recognizer(), []);

  // Dengar
  const [listening, setListening] = useState(!isTuli && sttSupported);
  const [sttState, setSttState] = useState<SttState>(sttSupported ? 'off' : 'unsupported');
  const [myLive, setMyLive] = useState('');
  const [tts, setTts] = useState(!isTuli && ttsSupported);
  const ttsRef = useRef(tts);
  ttsRef.current = tts;

  const toast = useCallback((t: string) => { setNotice(t); window.setTimeout(() => setNotice((n) => (n === t ? '' : n)), 4500); }, []);

  const upsert = useCallback((l: Line) => {
    setLines((xs) => {
      const i = xs.findIndex((x) => x.id === l.id && x.who === l.who);
      if (i >= 0) { const c = xs.slice(); c[i] = l; return c; }
      return [...xs.slice(-199), l];
    });
  }, []);

  // ---- media + panggilan ----
  useEffect(() => {
    let cancelled = false;
    let capTimer = 0;
    const onPageHide = (e: PageTransitionEvent) => { if (!e.persisted) callRef.current?.close(); };
    (async () => {
      const { stream, issue } = await acquireMedia();
      setMediaIssue(issue);
      if (issue.video || issue.audio) toast(mediaIssueText(issue));
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      if (localV.current) localV.current.srcObject = stream;
      stream.getTracks().forEach(watchTrack);
      refreshMicLive();
      setStreamReady(true);

      const call = new CallSession(code, { name: profile.name, role: roleRef.current }, stream, {
        status: setStatus,
        peer: (p) => {
          setPeer(p);
          if (!p) {
            // lawan bicara pergi: bersihkan teks sementara & status lamanya
            setOverlayCap(null);
            setPeerState({});
            setLines((xs) => xs.filter((x) => !(x.who === 'peer' && !x.final)));
          }
        },
        peerState: setPeerState,
        stats: setStats,
        signaling: setSigOnline,
        remoteStream: (s) => {
          const v = remoteV.current;
          if (v && v.srcObject !== s) {
            v.srcObject = s;
            if (s) v.play().then(() => setNeedTap(false)).catch((e) => { if (e?.name === 'NotAllowedError') setNeedTap(true); });
          }
          setHasRemote(!!s && s.getTracks().length > 0);
          checkRemoteVideo();
        },
        caption: (c) => {
          if (!c.text) {
            setLines((xs) => xs.filter((x) => !(x.who === 'peer' && x.id === c.id)));
            setOverlayCap((o) => (o && o.id === c.id ? null : o)); // hanya hapus subtitle milik id yang sama
            return;
          }
          upsert({ id: c.id, who: 'peer', text: c.text, final: c.final, source: c.source, at: Date.now() });
          setOverlayCap({ id: c.id, text: c.text, final: c.final });
          clearTimeout(capTimer);
          if (c.final) capTimer = window.setTimeout(() => setOverlayCap((o) => (o && o.id === c.id ? null : o)), Math.min(15_000, 5000 + c.text.length * 60));
          if (c.final && c.text) {
            const tuli = roleRef.current === 'tuli';
            if (tuli && c.source !== 'sign') player.current?.enqueue(c.text);
            if (!tuli && c.source !== 'speech' && ttsRef.current) speak(c.text);
          }
        },
      });
      callRef.current = call;
      call.start();
      // tab/jendela ditutup: beri tahu server langsung (bukan menunggu masa tenggang sambung ulang)
      window.addEventListener('pagehide', onPageHide);
    })();
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      clearTimeout(capTimer);
      callRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      stopSpeaking();
    };
    // peran sengaja tidak jadi dependensi: ganti peran tidak boleh memutus panggilan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, profile.name, toast, upsert]);

  // gulir hanya kotak transkrip (bukan seluruh panel, agar animasi isyarat tetap terlihat)
  useEffect(() => { const b = linesBox.current; if (b) b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); }, [lines]);

  // kirim status perangkat ke lawan bicara
  useEffect(() => {
    const s = streamRef.current;
    callRef.current?.sendState({
      mic, cam, listening: !isTuli && listening && micLive && sttState === 'listening', signing: isTuli && signing,
      hasVideo: !!s && s.getVideoTracks().some((t) => t.readyState === 'live'),
      hasAudio: !!s && s.getAudioTracks().some((t) => t.readyState === 'live'),
    });
  }, [mic, cam, listening, signing, status, mediaIssue, micLive, sttState, isTuli, sigOnline]);

  const refreshMicLive = useCallback(() => {
    setMicLive(!!streamRef.current?.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled));
  }, []);
  /** kamera/mic dicabut atau izinnya dicabut di tengah panggilan → tampilkan banner "Coba lagi" */
  const watchTrack = useCallback((t: MediaStreamTrack) => {
    t.addEventListener('ended', () => {
      setMediaIssue((m) => ({ ...m, [t.kind]: 'ended' }));
      refreshMicLive();
      toast(t.kind === 'video' ? 'Kamera terputus. Tekan "Coba lagi" di panel.' : 'Mikrofon terputus. Tekan "Coba lagi" di panel.');
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // pengecekan berkala: event 'ended' tidak selalu terkirim (mis. izin dicabut lewat pengaturan browser)
  useEffect(() => {
    if (!streamReady) return;
    const iv = window.setInterval(() => {
      const st = streamRef.current;
      if (!st) return;
      refreshMicLive();
      for (const t of st.getTracks()) {
        if (t.readyState === 'ended') setMediaIssue((m) => (m[t.kind as 'audio' | 'video'] ? m : { ...m, [t.kind]: 'ended' }));
      }
    }, 2000);
    return () => clearInterval(iv);
  }, [streamReady, refreshMicLive]);

  // telemetri panggilan untuk diagnosis jarak jauh (angka teknis saja)
  const telRef = useRef({} as Record<string, unknown>);
  telRef.current = { remoteHasVideo, hasRemote, needTap, mediaIssue, peerState, sigOnline, role, mic, cam };
  useEffect(() => {
    if (!peer) return;
    const send = () => {
      const v = remoteV.current;
      callRef.current?.telemetry({ ...telRef.current, remoteVideo: v ? `${v.videoWidth}x${v.videoHeight} paused=${v.paused} rs=${v.readyState}` : '-', vis: document.visibilityState });
    };
    const first = window.setTimeout(send, 3000);
    const iv = window.setInterval(send, 10_000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [peer]);

  const stallRef = useRef(0);
  useEffect(() => {
    if (status !== 'connected' || !stats) return;
    const peerCamOn = peerState.hasVideo !== false && peerState.cam !== false;
    if (peerCamOn && (stats.fps === 0 || stats.inKbps === 0)) stallRef.current++; else stallRef.current = 0;
    if (stallRef.current === 4) { // ±8 detik tanpa frame video
      callRef.current?.restartIce();
      toast('Video lawan bicara terhenti, mencoba memulihkan sambungan…');
    }
  }, [stats, status, peerState.hasVideo, peerState.cam, toast]);

  // ganti peran di tengah panggilan: fitur menyesuaikan, koneksi video tetap
  const changeRole = (next: Role) => {
    if (next === role) return;
    setRole(next);
    saveProfile({ name: profile.name, role: next });
    callRef.current?.setRole(next);
    const tuli = next === 'tuli';
    setSigning(tuli);
    setListening(!tuli && sttSupported);
    if (tuli) stopSpeaking();
    setTts(!tuli && ttsSupported);
    toast(tuli ? 'Peranmu sekarang: berisyarat. Isyaratmu akan dibaca kamera.' : 'Peranmu sekarang: berbicara. Ucapanmu akan diubah jadi teks.');
  };

  // coba buka lagi kamera/mic yang tadi gagal, lalu kirim ke panggilan tanpa memutusnya
  const retryMedia = async () => {
    const s = streamRef.current;
    if (!s) return;
    const alive = (k: 'audio' | 'video') => s.getTracks().some((t) => t.kind === k && t.readyState === 'live');
    const want = { video: !alive('video'), audio: !alive('audio') };
    if (!want.video && !want.audio) { setMediaIssue({}); return; }
    // buang track yang sudah mati
    s.getTracks().filter((t) => t.readyState === 'ended').forEach((t) => s.removeTrack(t));
    const { stream: got, issue } = await acquireMedia(want);
    const results = await Promise.all(got.getTracks().map(async (t) => {
      if (t.kind === 'audio') t.enabled = mic;
      if (t.kind === 'video') t.enabled = cam;
      s.addTrack(t); watchTrack(t);
      return callRef.current ? callRef.current.addLocalTrack(t) : true;
    }));
    if (localV.current) { localV.current.srcObject = null; localV.current.srcObject = s; }
    refreshMicLive();
    const next = { video: want.video ? issue.video : undefined, audio: want.audio ? issue.audio : undefined };
    setMediaIssue(next);
    if (next.video || next.audio) toast(mediaIssueText(next));
    else if (peer && results.some((ok) => !ok)) toast('Kamera/mikrofon aktif di perangkatmu, tapi lawan bicara belum menerimanya. Tekan "Coba lagi" sekali lagi.');
    else toast('Kamera & mikrofon sudah aktif.');
  };

  // ---- Tuli: kamus + pengenal isyarat ----
  useEffect(() => {
    if (!isTuli) return;
    let stop = false;
    const loadDict = (quiet = false) => {
      if (!quiet) setDictState('loading');
      loadSamples().then((s) => {
        if (stop) return;
        setSamples((prev) => { if (prev !== s) recognizer.load(s); return s; });
        setDictState('ready');
      }).catch(() => { if (!stop && !quiet) setDictState('error'); });
    };
    dictReload.current = () => loadDict();
    loadDict();
    const iv = window.setInterval(() => loadDict(true), 3 * 60_000); // rekaman baru tim ikut terpakai tanpa muat ulang halaman
    loadHandLandmarker().then(() => !stop && setModelState('ready')).catch(() => !stop && setModelState('error'));
    return () => { stop = true; clearInterval(iv); };
  }, [isTuli, recognizer]);

  const dictReload = useRef<() => void>(() => {});
  useEffect(() => { recognizer.sensitivity = sens; }, [sens, recognizer]);

  const composer = useMemo(() => {
    let id = uid();
    return new SignComposer((text, final) => {
      setDraft(final ? '' : text);
      callRef.current?.sendCaption({ id, text, final, source: 'sign' });
      if (final) { upsert({ id, who: 'me', text, final: true, source: 'sign', at: Date.now() }); id = uid(); }
    });
  }, [upsert]);

  useEffect(() => {
    if (!isTuli || !signing || !streamReady || !cam || !localV.current) return;
    const tracker = new HandTracker(localV.current, (f) => {
      overlay.current?.draw(f, { mirror: true, fit: 'cover' });
      const ev = recognizer.ready ? recognizer.push(f, f.t!) : null;
      if (ev) composer.add(ev.label);
      composer.tick(hasHands(f), f.t!);
    }, 30);
    tracker.start().then(() => setModelState('ready')).catch(() => setModelState('error'));
    // tab disembunyikan: frame berhenti, jadi kirim kalimat yang sudah jadi agar tidak menggantung di layar lawan
    const onHide = () => { if (document.visibilityState === 'hidden') composer.send(); };
    document.addEventListener('visibilitychange', onHide);
    // perbarui UI hanya jika ringkasan status berubah (hindari render ulang seluruh halaman 8x/detik)
    let lastKey = '';
    const iv = window.setInterval(() => {
      const l = recognizer.live;
      const key = [l.hands, l.moving, l.staticBest?.label, l.staticBest && Math.round(l.staticBest.dist * 40),
        l.dynBest?.label, l.dynBest && Math.round(l.dynBest.cost * 40), Math.round(l.holdProgress * 10)].join('|');
      if (key !== lastKey) { lastKey = key; setLive({ ...l }); }
    }, 120);
    return () => {
      tracker.stop(); clearInterval(iv); overlay.current?.draw(null); setLive(null);
      document.removeEventListener('visibilitychange', onHide);
      composer.clear(); // hapus teks sementara di layar lawan bicara
    };
  }, [isTuli, signing, streamReady, cam, recognizer, composer]);

  // ---- Dengar: suara → teks ----
  useEffect(() => {
    if (isTuli || !listening || !mic || !streamReady || !micLive) { setMyLive(''); return; }
    let id = uid();
    const stt = new SpeechToText(
      (text, final) => {
        callRef.current?.sendCaption({ id, text, final, source: 'speech' });
        if (final) { upsert({ id, who: 'me', text, final: true, source: 'speech', at: Date.now() }); id = uid(); setMyLive(''); }
        else setMyLive(text);
      },
      (s, detail) => { setSttState(s); if (detail) toast(detail); },
    );
    stt.start();
    return () => {
      stt.stop();
      callRef.current?.sendCaption({ id, text: '', final: false, source: 'speech' }); // hapus teks sementara di layar lawan
    };
  }, [isTuli, listening, mic, streamReady, micLive, toast, upsert]);

  // ruang penuh / dibuka di tab lain: jangan biarkan kamera & mic tetap menyala
  useEffect(() => {
    if (status === 'full' || status === 'replaced') { streamRef.current?.getTracks().forEach((t) => t.stop()); setStreamReady(false); }
  }, [status]);

  // Layar HP jangan mati selama panggilan (pengguna isyarat tidak menyentuh layar; kamera ikut berhenti bila layar mati)
  useEffect(() => {
    const wl = (navigator as any).wakeLock;
    if (!wl) return;
    let lock: any = null;
    let stop = false;
    const acquire = async () => {
      if (stop || document.visibilityState !== 'visible') return;
      try { lock = await wl.request('screen'); } catch { /* ditolak (mis. hemat baterai) */ }
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => { stop = true; document.removeEventListener('visibilitychange', acquire); lock?.release?.().catch?.(() => {}); };
  }, []);

  // ---- aksi ----
  const sendText = (text: string) => {
    const t = text.trim();
    if (!t) return;
    const id = uid();
    callRef.current?.sendCaption({ id, text: t, final: true, source: 'text' });
    upsert({ id, who: 'me', text: t, final: true, source: 'text', at: Date.now() });
  };

  const toggleMic = () => { const v = !mic; streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = v)); setMic(v); refreshMicLive(); };
  const toggleCam = () => { const v = !cam; streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = v)); setCam(v); };
  const invite = `${location.origin}/r/${code}?peran=${isTuli ? 'bicara' : 'isyarat'}`;
  const copyInvite = async () => {
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) await navigator.share({ title: 'Isyaratin', text: `Ayo video call di Isyaratin. Kamu masuk sebagai ${isTuli ? 'pembicara' : 'pengguna isyarat'}.`, url: invite });
      else { await navigator.clipboard.writeText(invite); toast('Tautan undangan disalin'); }
    } catch { /* dibatalkan */ }
  };
  const leave = () => { callRef.current?.close(); navigate('/'); };

  const peerRoleText = peer ? (peer.role === 'tuli' ? 'berisyarat' : 'berbicara') : '';

  return (
    <div className={`call ${panelOpen ? '' : 'panel-closed'}`}>
      <section className="stage">
        <div className="stage-top">
          <span className={`pill status-${status}`}><i />{STATUS_TEXT[status]}</span>
          {stats && status === 'connected' && (
            <span className="pill subtle" title="Jalur koneksi media">
              <Icon name="wifi" size={14} /> {stats.type === 'relay' ? 'lewat server relay' : 'langsung'}
              {stats.rttMs != null && ` · ${stats.rttMs} ms`}{stats.inKbps != null && ` · ↓${(stats.inKbps / 1000).toFixed(1)} Mbps`}
              {stats.fps ? ` · ${Math.round(stats.fps)} fps` : ''}
            </span>
          )}
          <button className="pill subtle btn-pill" onClick={copyInvite}><Icon name="link" size={14} /> {code}</button>
          {!sigOnline && status !== 'full' && status !== 'replaced' && (
            <span className="pill warn-pill" role="status">Sinyal terputus · pesan ditahan & dikirim otomatis</span>
          )}
        </div>

        <video ref={remoteV} className={`remote ${hasRemote ? '' : 'hidden'}`} autoPlay playsInline
          onLoadedData={checkRemoteVideo} onResize={checkRemoteVideo} onPlaying={checkRemoteVideo} />
        {needTap && hasRemote && (
          <button className="tap-to-play" onClick={() => remoteV.current?.play().then(() => setNeedTap(false)).catch(() => {})}>
            <Icon name="play" size={28} /> Ketuk untuk menampilkan video & suara lawan bicara
          </button>
        )}
        {hasRemote && status === 'reconnecting' && (
          <div className="reconnect-veil" role="status"><div className="spinner" aria-hidden="true" /> Koneksi tersendat, menyambung ulang…</div>
        )}
        {peer && hasRemote && (!remoteHasVideo || peerState.cam === false) && (
          <div className="waiting no-video">
            <div className="avatar" aria-hidden="true">{peer.name.slice(0, 1).toUpperCase()}</div>
            <h2>{peer.name}</h2>
            <p>{peerState.hasVideo === false ? 'Kamera lawan bicara tidak aktif atau tidak diizinkan di perangkatnya.' : peerState.cam === false ? 'Lawan bicara mematikan kameranya.' : 'Menunggu video…'}</p>
          </div>
        )}
        {!hasRemote && (
          <div className="waiting">
            {status === 'replaced' ? (
              <><h2>Ruang ini dibuka di tab lain</h2><p>Panggilan dilanjutkan di tab yang baru. Tutup tab ini, atau muat ulang untuk memindahkan panggilan ke sini.</p>
                <button className="btn primary" onClick={() => location.reload()}>Pindahkan ke tab ini</button></>
            ) : status === 'full' ? (
              <><h2>Ruang sudah penuh</h2><p>Satu ruang hanya untuk dua orang. Kamera & mikrofonmu sudah dimatikan. Coba lagi nanti, atau buat ruang baru dari beranda.</p>
                <button className="btn" onClick={() => location.reload()}>Coba masuk lagi</button>
                <button className="btn primary" onClick={() => navigate('/')}>Ke beranda</button></>
            ) : peer && status === 'connected' ? (
              <>
                <div className="avatar" aria-hidden="true">{peer.name.slice(0, 1).toUpperCase()}</div>
                <h2>Terhubung dengan {peer.name}</h2>
                <p>{peerState.hasVideo === false && peerState.hasAudio === false
                  ? 'Kamera dan mikrofon lawan bicara tidak aktif. Minta dia mengizinkan akses kamera & mikrofon di browser, atau menutup aplikasi lain yang memakai kamera (Zoom, Meet, dll.), lalu tekan "Coba lagi" di layarnya.'
                  : 'Menunggu video dan suara dari lawan bicara…'}</p>
                <p className="muted small">Kalian tetap bisa mengobrol lewat teks di panel kanan.</p>
              </>
            ) : peer ? (
              <><div className="spinner" aria-hidden="true" /><h2>Menyambungkan dengan {peer.name}…</h2></>
            ) : (
              <>
                <h2>Menunggu lawan bicara</h2>
                <p>Kirim tautan ini ke orang yang ingin kamu ajak bicara. Tautannya menyarankan dia masuk sebagai <b>{isTuli ? 'pembicara' : 'pengguna isyarat'}</b>.</p>
                <div className="invite">
                  <code>{invite}</code>
                  <button className="btn primary" onClick={copyInvite}><Icon name="copy" size={16} /> Salin</button>
                </div>
              </>
            )}
          </div>
        )}
        {peer && hasRemote && (
          <div className="peer-tag">
            <b>{peer.name}</b> · {peerRoleText}
            {peerState.mic === false && <Icon name="micOff" size={14} />}
            {peerState.listening && <span className="mini">ucapan diterjemahkan</span>}
            {peerState.signing && <span className="mini">isyarat diterjemahkan</span>}
          </div>
        )}
        <div className="caption-live" aria-live="polite" aria-atomic="true">
          {overlayCap?.text && <div className={`caption ${overlayCap.final ? 'final' : ''}`}>{overlayCap.text}</div>}
        </div>

        <div className={`local ${cam ? '' : 'cam-off'}`}>
          <video ref={localV} autoPlay playsInline muted />
          <HandCanvas ref={overlay} className="local-overlay" />
          {isTuli && live && live.holdProgress > 0 && (
            <div className="hold"><i style={{ width: `${live.holdProgress * 100}%` }} /></div>
          )}
          <span className="local-name">Kamu · {isTuli ? 'berisyarat' : 'berbicara'}</span>
        </div>

        <div className="controls" role="toolbar" aria-label="Kontrol panggilan">
          <button className={`ctl ${mic ? '' : 'off'}`} onClick={toggleMic} aria-pressed={!mic}>
            <Icon name={mic ? 'mic' : 'micOff'} /><span>{mic ? 'Mic' : 'Mic mati'}</span>
          </button>
          <button className={`ctl ${cam ? '' : 'off'}`} onClick={toggleCam} aria-pressed={!cam}>
            <Icon name={cam ? 'cam' : 'camOff'} /><span>{cam ? 'Kamera' : 'Kamera mati'}</span>
          </button>
          {isTuli ? (
            <button className={`ctl ${signing ? 'on' : ''}`} onClick={() => setSigning(!signing)} aria-pressed={signing}>
              <Icon name="hand" /><span>Isyarat</span>
            </button>
          ) : (
            <>
              <button className={`ctl ${listening ? 'on' : ''}`} disabled={!sttSupported} onClick={() => setListening(!listening)} aria-pressed={listening}>
                <Icon name="keyboard" /><span>Teks</span>
              </button>
              <button className={`ctl ${tts ? 'on' : ''}`} disabled={!ttsSupported} onClick={() => { if (tts) stopSpeaking(); setTts(!tts); }} aria-pressed={tts}>
                <Icon name={tts ? 'speaker' : 'speakerOff'} /><span>Bacakan</span>
              </button>
            </>
          )}
          <button className="ctl ctl-invite" onClick={copyInvite}><Icon name="share" /><span>Undang</span></button>
          <button className="ctl panel-toggle" onClick={() => setPanelOpen(!panelOpen)} aria-pressed={panelOpen}><Icon name="book" /><span>Panel</span></button>
          <button className="ctl danger" onClick={leave}><Icon name="phoneOff" /><span>Akhiri</span></button>
        </div>
      </section>

      <aside className="panel">
        <RoleSwitch role={role} onChange={changeRole} />
        {peer && peer.role === role && (
          <div className="psec same-role" role="status">
            <p>Kalian berdua memilih <b>{isTuli ? 'berisyarat' : 'berbicara'}</b>. {isTuli
              ? 'Isyarat masing-masing tetap diterjemahkan jadi teks; ketik juga bisa dipakai.'
              : 'Panggilan berjalan seperti video call biasa dengan teks ucapan.'} Jika salah pilih, ganti lewat tombol "Peranku" di atas.</p>
          </div>
        )}
        {(mediaIssue.video || mediaIssue.audio) && (
          <div className="psec media-issue" role="alert">
            <p><b>{mediaIssueText(mediaIssue)}</b></p>
            <button className="btn sm" onClick={retryMedia}>Coba lagi</button>
          </div>
        )}
        <RoleTips key={role} role={role} />
        {isTuli ? (
          <>
            <div className="psec">
              <h2 className="ph">Ucapan lawan bicara</h2>
              <SignPlayer ref={player} samples={samples} />
              <button className="btn sm ghost skip-btn" onClick={() => player.current?.clear()}>Lewati antrean</button>
            </div>

            <div className="psec">
              <h2 className="ph">Isyaratku</h2>
              {modelState === 'loading' && <p className="muted small">Memuat model AI tangan…</p>}
              {modelState === 'error' && <p className="error small">Model tangan gagal dimuat. Coba muat ulang halaman.</p>}
              {dictState === 'loading' && <p className="muted small">Memuat kamus isyarat…</p>}
              {dictState === 'error' && (
                <p className="error small">Kamus isyarat gagal dimuat. <button className="linklike" onClick={() => dictReload.current()}>Coba lagi</button></p>
              )}
              {dictState === 'ready' && samples.length === 0 && (
                <p className="warn small">Kamus isyarat masih kosong, jadi isyarat belum bisa dikenali. Sementara itu, pakai frasa cepat atau kolom ketik di bawah.</p>
              )}
              <div className="detect">
                <span className={`dot ${live?.hands ? 'on' : ''}`} /> {live?.hands ? (live.moving ? 'Tangan bergerak' : 'Tangan terlihat') : signing ? 'Tangan belum terlihat di kamera' : 'Baca isyarat sedang dimatikan'}
                
              </div>
              {live?.staticBest && (
                <div className="guess">
                  <span>Pose: <b>{live.staticBest.label.toUpperCase()}</b></span>
                  <meter min={0} max={1} value={Math.max(0, 1 - live.staticBest.dist / (live.staticBest.thr * 1.5))} />
                </div>
              )}
              {live?.dynBest && (
                <div className="guess">
                  <span>Gerakan: <b>{live.dynBest.label}</b></span>
                  <meter min={0} max={1} value={Math.max(0, 1 - live.dynBest.cost / (live.dynBest.thr * 1.5))} />
                </div>
              )}
              <div className="draft">
                <span className={draft ? '' : 'muted'}>{draft || 'Kalimat dari isyaratmu akan muncul di sini.'}</span>
              </div>
              <div className="row">
                <button className="btn primary sm" onClick={() => composer.send()} disabled={!draft}><Icon name="send" size={16} /> Kirim</button>
                <button className="btn sm" onClick={() => composer.backspace()} disabled={!draft}>Hapus satu</button>
                <button className="btn sm ghost" onClick={() => composer.clear()} disabled={!draft}>Bersihkan</button>
              </div>
              <label className="slider small">
                Kepekaan <input type="range" min={0.6} max={1.8} step={0.1} value={sens} onChange={(e) => setSens(Number(e.target.value))} /> {sens.toFixed(1)}×
              </label>
              <p className="muted small">Turunkan tangan sekitar 2 detik untuk mengirim otomatis.</p>
            </div>

            <div className="psec quick" aria-label="Frasa cepat">
              {QUICK.map((q) => <button key={q} className="chip" onClick={() => sendText(q)}>{q}</button>)}
            </div>
          </>
        ) : (
          <>
            <div className="psec">
              <h2 className="ph">Ucapanku</h2>
              {sttState === 'unsupported' ? (
                <p className="warn small">Browser ini belum bisa mengubah suara jadi teks. Buka Isyaratin di Google Chrome atau Microsoft Edge. Sementara itu, kamu tetap bisa mengetik di bawah.</p>
              ) : (
                <div className="detect">
                  <span className={`dot ${sttState === 'listening' && listening && mic ? 'on rec' : ''}`} />
                  {!mic ? 'Mikrofon mati' : !micLive ? 'Mikrofon tidak tersedia. Tekan "Coba lagi" di atas.' : !listening ? 'Teks ucapan dimatikan' : sttState === 'listening' ? 'Mendengarkan. Bicaralah seperti biasa.' : sttState === 'error' ? 'Teks ucapan tersendat. Jika tidak pulih, ketuk tombol Teks dua kali.' : 'Menyiapkan…'}
                </div>
              )}
              <div className="draft"><span className={myLive ? '' : 'muted'}>{myLive || 'Ucapanmu tampil di sini dan di layar lawan bicara.'}</span></div>
            </div>
            <div className="psec">
              <h2 className="ph">Isyarat lawan bicara</h2>
              <p className="small muted">
                {tts ? <>Isyarat lawan bicara dibacakan otomatis dengan suara {voiceName()}.</> : 'Pembacaan dimatikan. Teks tetap tampil di layar.'}
              </p>
            </div>
          </>
        )}

        <div className="psec transcript">
          <h2 className="ph">Percakapan</h2>
          <div className="lines" ref={linesBox} role="log" aria-live="polite" aria-label="Riwayat percakapan">
            {lines.length === 0 && <p className="muted small">Belum ada percakapan.</p>}
            {lines.map((l) => (
              <div key={l.who + l.id} className={`line ${l.who} ${l.final ? '' : 'interim'}`}>
                <span className="who">{l.who === 'me' ? 'Kamu' : peer?.name ?? 'Lawan bicara'} · {l.source === 'sign' ? 'isyarat' : l.source === 'speech' ? 'ucapan' : 'ketikan'}</span>
                <span className="txt">{l.text}</span>
                {l.who === 'peer' && isTuli && l.final && l.source !== 'sign' && (
                  <button className="replay" title="Putar ulang isyarat" onClick={() => { player.current?.clear(); player.current?.enqueue(l.text); }}><Icon name="play" size={12} /></button>
                )}
                {l.who === 'peer' && !isTuli && l.final && l.source !== 'speech' && (
                  <button className="replay" title="Bacakan ulang" onClick={() => speak(l.text)}><Icon name="speaker" size={12} /></button>
                )}
              </div>
            ))}
          </div>
          <form className="typebox" onSubmit={(e) => { e.preventDefault(); sendText(typed); setTyped(''); }}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ketik pesan…" aria-label="Ketik pesan" maxLength={1000} />
            <button className="btn primary sm" aria-label="Kirim"><Icon name="send" size={16} /></button>
          </form>
        </div>
      </aside>

      <div className="toast-live" role="status" aria-live="polite">{notice && <div className="toast">{notice}</div>}</div>
    </div>
  );
}

// ---------- kamera & mikrofon ----------
interface MediaIssue { video?: string; audio?: string }

const VIDEO_C: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' };
const AUDIO_C: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/** Minta kamera & mic sekaligus; jika gagal, minta satu per satu agar yang berhasil tetap terpakai. */
async function acquireMedia(want = { video: true, audio: true }): Promise<{ stream: MediaStream; issue: MediaIssue }> {
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) return { stream: new MediaStream(), issue: { video: 'unsupported', audio: 'unsupported' } };
  try {
    return { stream: await md.getUserMedia({ video: want.video && VIDEO_C, audio: want.audio && AUDIO_C }), issue: {} };
  } catch { /* coba terpisah */ }
  const stream = new MediaStream();
  const issue: MediaIssue = {};
  for (const kind of ['video', 'audio'] as const) {
    if (!want[kind]) continue;
    try {
      const s = await md.getUserMedia(kind === 'video' ? { video: VIDEO_C } : { audio: AUDIO_C });
      s.getTracks().forEach((t) => stream.addTrack(t));
    } catch (e: any) {
      if (kind === 'video') {
        try { (await md.getUserMedia({ video: true })).getTracks().forEach((t) => stream.addTrack(t)); continue; } catch { /* */ }
      }
      issue[kind] = e?.name || 'Error';
    }
  }
  return { stream, issue };
}

function mediaIssueText(i: MediaIssue): string {
  const why = (n?: string) =>
    n === 'NotAllowedError' ? 'izin ditolak di browser'
      : n === 'NotReadableError' || n === 'AbortError' ? 'sedang dipakai aplikasi lain'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'perangkat tidak ditemukan'
          : n === 'unsupported' ? 'browser tidak mendukung' : n === 'ended' ? 'terputus (dicabut atau izinnya dicabut)' : 'tidak bisa dibuka';
  const parts: string[] = [];
  if (i.video) parts.push(`Kamera ${why(i.video)}`);
  if (i.audio) parts.push(`mikrofon ${why(i.audio)}`);
  return parts.length ? `${parts.join(', ')}. Lawan bicara tidak akan ${i.video ? 'melihat' : 'mendengar'}mu sampai masalah ini beres.` : '';
}

/** Saran peran dari tautan undangan: ?peran=bicara | isyarat */
function roleFromLink(): Role | undefined {
  const v = new URLSearchParams(location.search).get('peran');
  return v === 'bicara' || v === 'dengar' ? 'dengar' : v === 'isyarat' || v === 'tuli' ? 'tuli' : undefined;
}

const ROLE_TIPS: Record<Role, string[]> = {
  tuli: [
    'Duduk sekitar satu lengan dari kamera, tangan dan dada terlihat.',
    'Cahaya dari depan, hindari jendela terang di belakangmu.',
    'Tahan isyarat huruf sebentar sampai garis kuning penuh.',
    'Turunkan tangan sekitar 2 detik untuk mengirim kalimat.',
  ],
  dengar: [
    'Bicara jelas dengan kecepatan biasa, satu kalimat per napas.',
    'Hindari bicara bersamaan dengan bunyi bacaan isyarat.',
    'Lihat ke kamera saat lawan bicara berisyarat, ia butuh melihat wajahmu.',
    'Kalau teks ucapan tidak jalan, pakai kolom ketik di bawah.',
  ],
};

function RoleTips({ role }: { role: Role }) {
  const key = `isy.tips.${role}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  if (hidden) return null;
  return (
    <div className="psec tips">
      <h2 className="ph">Tips untuk yang {role === 'tuli' ? 'berisyarat' : 'berbicara'}</h2>
      <ul>{ROLE_TIPS[role].map((t) => <li key={t}>{t}</li>)}</ul>
      <button className="btn sm" onClick={() => { setHidden(true); try { localStorage.setItem(key, '1'); } catch { /* */ } }}>Mengerti</button>
    </div>
  );
}

function RoleSwitch({ role, onChange }: { role: Role; onChange(r: Role): void }) {
  return (
    <div className="psec role-switch">
      <span className="rs-label">Peranku</span>
      <div className="rs-seg" role="radiogroup" aria-label="Peranku di panggilan ini">
        {(['tuli', 'dengar'] as const).map((r) => (
          <button key={r} role="radio" aria-checked={role === r} className={`rs-${r} ${role === r ? 'on' : ''}`} onClick={() => onChange(r)}>
            <Icon name={r === 'tuli' ? 'hand' : 'mic'} size={16} /> {r === 'tuli' ? 'Berisyarat' : 'Berbicara'}
          </button>
        ))}
      </div>
    </div>
  );
}
