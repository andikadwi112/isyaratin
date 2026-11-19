// Sesi video call 1-lawan-1: WebSocket signaling + WebRTC (pola "perfect negotiation").
// Video/audio mengalir langsung antar browser (P2P); jika jaringan memblokir, lewat TURN rwsys.my.id.

export type Role = 'tuli' | 'dengar';
export interface PeerInfo { id: string; name: string; role: Role }
export interface Caption { id: string; text: string; final: boolean; source: 'speech' | 'sign' | 'text'; from?: string; at?: number }
export interface PeerState { mic?: boolean; cam?: boolean; listening?: boolean; signing?: boolean; hasVideo?: boolean; hasAudio?: boolean }
export interface NetStats { type: 'p2p' | 'relay' | '?'; rttMs?: number; outKbps?: number; inKbps?: number; fps?: number; res?: string }

export type CallStatus = 'connecting' | 'waiting' | 'calling' | 'connected' | 'reconnecting' | 'full' | 'replaced' | 'closed';

interface Handlers {
  status(s: CallStatus): void;
  remoteStream(s: MediaStream | null): void;
  peer(p: PeerInfo | null): void;
  caption(c: Caption): void;
  peerState(s: PeerState): void;
  stats(s: NetStats): void;
  /** jalur sinyal (WebSocket) terputus/tersambung: teks & sinyal ditahan sementara lalu dikirim ulang */
  signaling?(online: boolean): void;
}

const VIDEO_MAX_BITRATE = 1_800_000;

/** ID tetap per tab & ruang: server mengenali tab yang tersambung ulang (bukan orang ketiga). */
function clientIdFor(room: string) {
  const key = `isy.client.${room}`;
  const gen = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  try {
    let id = sessionStorage.getItem(key);
    if (!id) { id = gen(); sessionStorage.setItem(key, id); }
    return id;
  } catch { return gen(); }
}

export class CallSession {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private ice: RTCIceServer[] = [];
  private polite = false;
  private makingOffer = false;
  private ignoreOffer = false;
  private settingAnswer = false; // isSettingRemoteAnswerPending (pola perfect negotiation resmi)
  private sigChain: Promise<void> = Promise.resolve(); // pesan sinyal diproses BERURUTAN
  private offerWatch = 0;
  private closed = false;
  private everJoined = false;
  private wsRetry = 0;
  private statsTimer = 0;
  private disconnectTimer = 0;
  private prevBytes = { out: 0, in: 0, t: 0 };
  private pendingCandidates: RTCIceCandidateInit[] = [];
  /** pesan yang menunggu dikirim saat WebSocket putus (sinyal WebRTC, teks, status) */
  private outbox: { msg: any; kind: 'signal' | 'caption' | 'state' }[] = [];
  private graceTimer = 0;
  private readonly clientId: string;
  private readonly forceRelay = new URLSearchParams(location.search).has('relay');
  peer: PeerInfo | null = null;
  status: CallStatus = 'connecting';

  constructor(
    private room: string,
    private me: { name: string; role: Role },
    private local: MediaStream,
    private h: Handlers,
  ) {
    this.clientId = clientIdFor(room);
  }

  start() { this.connectWs(); }

  private setStatus(s: CallStatus) { if (s !== this.status) this.note(`status ${s}`); this.status = s; this.h.status(s); }

  private connectWs() {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.h.signaling?.(true);
      const alive = !!this.pc && ['connected', 'connecting', 'disconnected'].includes(this.pc.connectionState);
      ws.send(JSON.stringify({ type: 'join', room: this.room, clientId: this.clientId, resume: alive, ...this.me }));
    };
    ws.onmessage = (e) => {
      let msg: any;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.onWs(msg).catch((err) => console.warn('signal', err));
    };
    ws.onclose = (ev) => {
      if (this.closed || ws !== this.ws) return;
      this.h.signaling?.(false);
      if (ev.code === 1012) this.wsRetry = 0; // server restart: sambung lagi secepatnya
      // media P2P bisa tetap jalan walau signaling putus; status hanya berubah jika belum tersambung
      if (this.status !== 'connected') this.setStatus('reconnecting');
      setTimeout(() => this.connectWs(), Math.min(8000, 500 * 2 ** this.wsRetry++));
    };
  }

  private sendWs(msg: any) {
    if (this.ws?.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(msg)); return true; }
    const kind = msg?.type === 'signal' ? 'signal' : msg?.type === 'caption' ? 'caption' : msg?.type === 'state' ? 'state' : null;
    if (!kind || this.closed) return false;
    if (kind === 'state') this.outbox = this.outbox.filter((o) => o.kind !== 'state'); // cukup status terakhir
    if (kind === 'caption' && !msg.final && msg.text) return false; // teks sementara tidak perlu diantre
    this.outbox.push({ msg, kind });
    if (this.outbox.length > 200) this.outbox.splice(0, this.outbox.length - 200);
    return false;
  }

  /** kirim antrean setelah bergabung lagi; sinyal WebRTC hanya relevan jika koneksi lama dipertahankan */
  private flushOutbox(keepSignals: boolean) {
    const items = this.outbox.splice(0);
    for (const o of items) if (o.kind !== 'signal' || keepSignals) this.sendWs(o.msg);
  }

  private async onWs(msg: any) {
    switch (msg.type) {
      case 'joined':
        this.everJoined = true;
        this.polite = !!msg.polite;
        if (Array.isArray(msg.iceServers)) this.ice = msg.iceServers;
        this.wsRetry = 0;
        clearTimeout(this.graceTimer);
        if (msg.resumed && this.pc && msg.peers.length) {
          // signaling tersambung lagi; koneksi media dipertahankan
          this.setPeer(msg.peers[0]);
          this.flushOutbox(true);
          const pc = this.pc;
          if (pc.signalingState === 'have-local-offer' && pc.localDescription && !this.outbox.length) {
            // offer yang mungkin hilang saat putus: kirim ulang
            this.sendWs({ type: 'signal', description: pc.localDescription });
          }
          if (pc.connectionState !== 'connected' && pc.signalingState === 'stable') pc.restartIce();
          else if (pc.connectionState === 'connected') this.setStatus('connected');
        } else if (msg.peers.length) {
          this.flushOutbox(false);
          this.setPeer(msg.peers[0]);
          this.createPc();
        } else if (this.pc && this.pc.connectionState === 'connected' && !msg.resumed) {
          // mis. server baru restart: media masih jalan, beri waktu lawan bicara bergabung lagi
          this.flushOutbox(false);
          this.graceTimer = window.setTimeout(() => {
            if (!this.peer || this.status !== 'connected') return;
            this.closePc(); this.setPeer(null); this.setStatus('waiting');
          }, 12_000);
        } else {
          this.flushOutbox(false);
          this.closePc();
          this.setPeer(null);
          this.setStatus('waiting');
        }
        break;
      case 'replaced':
        // tab lain (mis. tab duplikat) memakai identitas yang sama: berhenti agar tidak saling tendang
        this.closed = true;
        this.closePc();
        this.setStatus('replaced');
        this.ws?.close();
        break;
      case 'peer-joined':
        clearTimeout(this.graceTimer);
        this.polite = false; // yang sudah ada di ruang selalu pihak "impolite"
        this.setPeer(msg.peer);
        this.createPc();
        break;
      case 'peer-resumed':
      case 'peer-role':
        this.setPeer(msg.peer);
        break;
      case 'peer-left':
        this.closePc();
        this.setPeer(null);
        this.setStatus('waiting');
        break;
      case 'room-full':
        if (this.everJoined) {
          this.ws?.close(); // kemungkinan soket lama kita belum dibersihkan: onclose akan mencoba lagi
        } else {
          this.setStatus('full');
          this.closed = true;
          this.ws?.close();
        }
        break;
      case 'ice':
        if (Array.isArray(msg.iceServers)) this.ice = msg.iceServers;
        break;
      case 'signal': {
        const pc = this.pc;
        this.sigChain = this.sigChain.then(() => (pc === this.pc ? this.onSignal(msg) : undefined)).catch((e) => console.warn('signal', e));
        break;
      }
      case 'caption':
        if (typeof msg.text !== 'string') return;
        this.h.caption({ id: String(msg.id), text: msg.text.slice(0, 2000), final: !!msg.final, source: msg.source, from: msg.from, at: Date.now() });
        break;
      case 'state':
        if (msg.state && typeof msg.state === 'object') this.h.peerState(msg.state);
        break;
    }
  }

  private setPeer(p: PeerInfo | null) { this.peer = p; this.h.peer(p); }

  private pcConfig(): RTCConfiguration {
    return {
      iceServers: this.ice, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require', iceCandidatePoolSize: 2,
      // ?relay=1 di URL → paksa lewat TURN (untuk menguji/demo jaringan yang ketat)
      iceTransportPolicy: this.forceRelay ? 'relay' : 'all',
    };
  }

  private createPc() {
    this.closePc();
    this.setStatus('calling');
    const pc = new RTCPeerConnection(this.pcConfig());
    this.pc = pc;
    for (const track of this.local.getTracks()) {
      if (track.kind === 'video') (track as any).contentHint = 'motion'; // isyarat = gerakan → utamakan kehalusan gerak
      pc.addTrack(track, this.local);
    }
    // tetap siap MENERIMA video/suara lawan walau kamera/mic sendiri tidak tersedia.
    // Hanya pihak "impolite" (yang sudah di ruang, pembuat offer) yang menambah slot ini; pihak polite
    // otomatis menerima lewat m-line dari offer lawan, sehingga tidak ada slot yatim yang memicu offer kedua.
    if (!this.polite) {
      for (const kind of ['audio', 'video'] as const) {
        if (!this.local.getTracks().some((t) => t.kind === kind)) pc.addTransceiver(kind, { direction: 'recvonly' });
      }
    }
    this.preferCodecs(pc);

    const remote = new MediaStream();
    pc.ontrack = (e) => {
      this.note(`ontrack ${e.track.kind}`);
      if (!remote.getTracks().includes(e.track)) remote.addTrack(e.track);
      e.track.onunmute = () => this.h.remoteStream(remote);
      this.h.remoteStream(remote);
    };
    pc.onicecandidate = ({ candidate }) => candidate && this.sendWs({ type: 'signal', candidate });
    pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        this.sendWs({ type: 'signal', description: pc.localDescription });
        this.watchOffer(pc);
      } catch (e) { console.warn(e); } finally { this.makingOffer = false; }
    };
    pc.onsignalingstatechange = () => { if (pc.signalingState === 'stable') clearTimeout(this.offerWatch); };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      const s = pc.connectionState;
      if (s === 'connected') {
        clearTimeout(this.disconnectTimer);
        this.setStatus('connected');
        this.tuneSenders(pc);
        this.startStats();
      } else if (s === 'disconnected') {
        this.setStatus('reconnecting');
        clearTimeout(this.disconnectTimer);
        this.disconnectTimer = window.setTimeout(() => pc === this.pc && pc.connectionState !== 'connected' && pc.restartIce(), 3000);
      } else if (s === 'failed') {
        this.setStatus('reconnecting');
        this.sendWs({ type: 'ice' }); // minta kredensial TURN baru
        window.setTimeout(() => {
          if (pc !== this.pc) return;
          try { pc.setConfiguration({ ...pc.getConfiguration(), iceServers: this.ice }); } catch (e) { console.warn('setConfiguration', e); }
          pc.restartIce();
        }, 300);
      }
    };
  }

  /** Offer yang tidak pernah dijawab (hilang di jalan) membuat koneksi tidak bisa negosiasi lagi:
   *  setelah 6 dtk, batalkan (rollback) lalu negosiasi ulang. */
  private watchOffer(pc: RTCPeerConnection) {
    clearTimeout(this.offerWatch);
    this.offerWatch = window.setTimeout(async () => {
      if (pc !== this.pc || pc.signalingState !== 'have-local-offer') return;
      try {
        await pc.setLocalDescription({ type: 'rollback' });
        pc.restartIce(); // memicu negotiationneeded → offer baru
      } catch (e) { console.warn('rollback', e); }
    }, 6000);
  }

  /** Utamakan VP9/VP8/H264 dgn urutan yang ramah CPU & kualitas; audio Opus. */
  private preferCodecs(pc: RTCPeerConnection) {
    const caps = (RTCRtpSender as any).getCapabilities?.('video');
    if (!caps) return;
    const order = ['video/VP9', 'video/VP8', 'video/H264', 'video/AV1'];
    const codecs = [...caps.codecs].sort((a: any, b: any) => {
      const ia = order.indexOf(a.mimeType), ib = order.indexOf(b.mimeType);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    for (const t of pc.getTransceivers()) {
      if (t.sender.track?.kind === 'video' && (t as any).setCodecPreferences) {
        try { (t as any).setCodecPreferences(codecs); } catch { /* */ }
      }
    }
  }

  private async tuneSenders(pc: RTCPeerConnection) {
    for (const s of pc.getSenders()) {
      if (!s.track) continue;
      const p = s.getParameters();
      if (!p.encodings?.length) continue;
      if (s.track.kind === 'video') {
        p.encodings[0].maxBitrate = VIDEO_MAX_BITRATE;
        p.encodings[0].maxFramerate = 30;
        (p as any).degradationPreference = 'maintain-framerate';
      } else {
        p.encodings[0].maxBitrate = 64_000;
        (p.encodings[0] as any).priority = 'high';
        (p.encodings[0] as any).networkPriority = 'high';
      }
      try { await s.setParameters(p); } catch (e) { console.warn('setParameters', e); }
    }
  }

  private async onSignal({ description, candidate }: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    const pc = this.pc;
    if (!pc) return;
    try {
      if (description) {
        // siap menerima offer jika tidak sedang membuat offer DAN (stabil ATAU sedang memasang jawaban)
        const readyForOffer = !this.makingOffer && (pc.signalingState === 'stable' || this.settingAnswer);
        const collision = description.type === 'offer' && !readyForOffer;
        this.note(`recv ${description.type}${collision ? ' (tabrakan' + (this.polite ? ', mengalah)' : ', diabaikan)') : ''}`);
        this.ignoreOffer = !this.polite && collision;
        if (this.ignoreOffer) return;
        this.settingAnswer = description.type === 'answer';
        try { await pc.setRemoteDescription(description); } finally { this.settingAnswer = false; }
        for (const c of this.pendingCandidates.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          this.sendWs({ type: 'signal', description: pc.localDescription });
        }
      } else if (candidate) {
        if (!pc.remoteDescription) { this.pendingCandidates.push(candidate); return; }
        try { await pc.addIceCandidate(candidate); } catch (e) { if (!this.ignoreOffer) throw e; }
      }
    } catch (e) { console.warn('signal', e); this.note(`signal error ${String((e as any)?.name || e)}`); }
  }

  /** catatan kejadian penting (untuk telemetri) */
  private events: string[] = [];
  note(ev: string) {
    const t = new Date().toTimeString().slice(0, 8);
    this.events.push(`${t} ${ev}`);
    if (this.events.length > 30) this.events.shift();
  }

  /** Ringkasan teknis panggilan (tanpa gambar/suara/teks percakapan), dikirim berkala ke server. */
  async telemetry(extra: Record<string, unknown>) {
    const pc = this.pc;
    const d: Record<string, unknown> = {
      status: this.status, polite: this.polite, peer: this.peer?.role ?? null,
      ws: this.ws?.readyState ?? -1, ...extra,
      local: this.local.getTracks().map((t) => `${t.kind}:${t.readyState}${t.enabled ? '' : ':off'}${t.muted ? ':muted' : ''}`),
      events: this.events.splice(0),
    };
    if (pc) {
      d.pc = { conn: pc.connectionState, ice: pc.iceConnectionState, sig: pc.signalingState };
      d.tx = pc.getTransceivers().map((t) => `${t.mid ?? '-'}:${t.receiver.track.kind}:${t.direction}/${t.currentDirection ?? '-'}:${t.sender.track ? t.sender.track.readyState : 'none'}`);
      try {
        const rep = await pc.getStats();
        const byId = new Map<string, any>(); rep.forEach((r: any) => byId.set(r.id, r));
        let pair: any = null;
        rep.forEach((r: any) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = byId.get(r.selectedCandidatePairId); });
        if (pair) {
          const lc = byId.get(pair.localCandidateId), rc = byId.get(pair.remoteCandidateId);
          d.path = `${lc?.candidateType}/${lc?.protocol}${lc?.relayProtocol ? '(' + lc.relayProtocol + ')' : ''} -> ${rc?.candidateType}/${rc?.protocol} rtt=${pair.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : '?'}ms`;
        }
        const out: string[] = [], inn: string[] = [];
        rep.forEach((r: any) => {
          if (r.type === 'outbound-rtp') out.push(`${r.kind}:${r.bytesSent}B${r.kind === 'video' ? ` ${r.frameWidth ?? 0}x${r.frameHeight ?? 0}@${r.framesPerSecond ?? 0} enc=${r.framesEncoded ?? 0} lim=${r.qualityLimitationReason ?? '-'}` : ''}`);
          if (r.type === 'inbound-rtp') inn.push(`${r.kind}:${r.bytesReceived}B${r.kind === 'video' ? ` ${r.frameWidth ?? 0}x${r.frameHeight ?? 0}@${r.framesPerSecond ?? 0} dec=${r.framesDecoded ?? 0} drop=${r.framesDropped ?? 0} pli=${r.pliCount ?? 0}` : ` lost=${r.packetsLost ?? 0}`}`);
        });
        d.out = out; d.in = inn;
      } catch { /* */ }
    }
    this.sendWs({ type: 'telemetry', data: d });
  }

  private startStats() {
    clearInterval(this.statsTimer);
    this.statsTimer = window.setInterval(async () => {
      const pc = this.pc;
      if (!pc || pc.connectionState === 'closed') return;
      let report: RTCStatsReport;
      try { report = await pc.getStats(); } catch { return; }
      const st: NetStats = { type: '?' };
      let out = 0, inn = 0;
      const byId = new Map<string, any>();
      report.forEach((r: any) => byId.set(r.id, r));
      // pasangan kandidat ICE yang sedang dipakai → tahu jalurnya P2P atau lewat TURN
      let pair: any = null;
      report.forEach((r: any) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = byId.get(r.selectedCandidatePairId); });
      if (!pair) report.forEach((r: any) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
      if (pair) {
        const lc = byId.get(pair.localCandidateId), rc = byId.get(pair.remoteCandidateId);
        st.type = lc?.candidateType === 'relay' || rc?.candidateType === 'relay' ? 'relay' : 'p2p';
        if (pair.currentRoundTripTime != null) st.rttMs = Math.round(pair.currentRoundTripTime * 1000);
      }
      report.forEach((r: any) => {
        if (r.type === 'outbound-rtp') out += r.bytesSent || 0;
        if (r.type === 'inbound-rtp') {
          inn += r.bytesReceived || 0;
          if (r.kind === 'video') { st.fps = r.framesPerSecond; if (r.frameWidth) st.res = `${r.frameWidth}×${r.frameHeight}`; }
        }
      });
      const now = performance.now();
      if (this.prevBytes.t) {
        const dt = (now - this.prevBytes.t) / 1000;
        st.outKbps = Math.round(((out - this.prevBytes.out) * 8) / dt / 1000);
        st.inKbps = Math.round(((inn - this.prevBytes.in) * 8) / dt / 1000);
      }
      this.prevBytes = { out, in: inn, t: now };
      if (pc === this.pc) this.h.stats(st);
    }, 2000);
  }

  private closePc() {
    clearInterval(this.statsTimer);
    clearTimeout(this.disconnectTimer);
    this.pendingCandidates = [];
    this.prevBytes = { out: 0, in: 0, t: 0 };
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.settingAnswer = false;
    clearTimeout(this.offerWatch);
    if (this.pc) {
      this.pc.ontrack = this.pc.onicecandidate = this.pc.onnegotiationneeded = this.pc.onconnectionstatechange = this.pc.onsignalingstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.h.remoteStream(null);
  }

  /** false = tertunda (jalur sinyal putus); akan dikirim otomatis setelah tersambung lagi */
  sendCaption(c: Omit<Caption, 'from' | 'at'>) { return this.sendWs({ type: 'caption', ...c }); }
  /** Ganti peran tanpa memutus panggilan (juga dipakai saat menyambung ulang). */
  setRole(role: Role) { this.me = { ...this.me, role }; this.sendWs({ type: 'role', role }); }
  sendState(state: PeerState) { this.sendWs({ type: 'state', state }); }

  /** Pulihkan jalur media (dipakai saat video lawan berhenti padahal koneksi tampak tersambung). */
  restartIce() { if (this.pc && this.pc.connectionState !== 'closed') this.pc.restartIce(); }

  /**
   * Pasang track baru (mis. kamera/mic yang baru diizinkan, atau pengganti track yang mati) ke panggilan.
   * Memakai slot (transceiver) yang SUDAH dinegosiasikan untuk jenis itu bila ada. Mengembalikan true
   * bila lawan bicara sudah menerima (arah kirim aktif) dalam 8 detik.
   */
  async addLocalTrack(track: MediaStreamTrack): Promise<boolean> {
    const pc = this.pc;
    if (!pc) return false;
    if (track.kind === 'video') (track as any).contentHint = 'motion';
    const kind = track.kind;
    const usable = (t: RTCRtpTransceiver) => !(t as any).stopped && t.receiver.track.kind === kind && t.currentDirection !== 'stopped';
    const tr =
      pc.getTransceivers().find((t) => usable(t) && t.mid != null && (!t.sender.track || t.sender.track.readyState === 'ended'))
      ?? pc.getTransceivers().find((t) => usable(t) && (!t.sender.track || t.sender.track.readyState === 'ended'));
    try {
      if (tr) {
        await tr.sender.replaceTrack(track);
        if (tr.direction !== 'sendrecv') tr.direction = 'sendrecv'; // memicu negosiasi bila perlu
      } else {
        pc.addTrack(track, this.local);
      }
    } catch (e) { console.warn('addLocalTrack', e); return false; }
    // tunggu sampai arah kirim aktif (negosiasi selesai)
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (pc !== this.pc) return false;
      const t = pc.getTransceivers().find((x) => x.sender.track === track);
      if (t && pc.signalingState === 'stable' && (t.currentDirection === 'sendrecv' || t.currentDirection === 'sendonly')) return true;
    }
    return false;
  }

  /** Ganti kamera (mis. depan/belakang di HP) tanpa memutus panggilan. */
  async replaceVideoTrack(track: MediaStreamTrack) {
    const s = this.pc?.getSenders().find((x) => x.track?.kind === 'video');
    if (s) await s.replaceTrack(track);
  }

  close() {
    if (this.closed && this.status !== 'replaced' && this.status !== 'full') return;
    clearTimeout(this.graceTimer);
    this.closed = true;
    this.sendWs({ type: 'leave' });
    this.closePc();
    this.ws?.close();
    this.setStatus('closed');
  }
}
