// Sesi video call 1-lawan-1: WebSocket signaling + WebRTC (pola "perfect negotiation").
// Video/audio mengalir langsung antar browser (P2P); jika jaringan memblokir, lewat TURN rwsys.my.id.

export type Role = 'tuli' | 'dengar';
export interface PeerInfo { id: string; name: string; role: Role }
export interface Caption { id: string; text: string; final: boolean; source: 'speech' | 'sign' | 'text'; from?: string; at?: number }
export interface PeerState { mic?: boolean; cam?: boolean; listening?: boolean; signing?: boolean; hasVideo?: boolean; hasAudio?: boolean }
export interface NetStats { type: 'p2p' | 'relay' | '?'; rttMs?: number; outKbps?: number; inKbps?: number; fps?: number; res?: string }

export type CallStatus = 'connecting' | 'waiting' | 'calling' | 'connected' | 'reconnecting' | 'full' | 'closed';

interface Handlers {
  status(s: CallStatus): void;
  remoteStream(s: MediaStream | null): void;
  peer(p: PeerInfo | null): void;
  caption(c: Caption): void;
  peerState(s: PeerState): void;
  stats(s: NetStats): void;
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
  private closed = false;
  private everJoined = false;
  private wsRetry = 0;
  private statsTimer = 0;
  private disconnectTimer = 0;
  private prevBytes = { out: 0, in: 0, t: 0 };
  private pendingCandidates: RTCIceCandidateInit[] = [];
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

  private setStatus(s: CallStatus) { this.status = s; this.h.status(s); }

  private connectWs() {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.wsRetry = 0;
      const alive = !!this.pc && ['connected', 'connecting', 'disconnected'].includes(this.pc.connectionState);
      ws.send(JSON.stringify({ type: 'join', room: this.room, clientId: this.clientId, resume: alive, ...this.me }));
    };
    ws.onmessage = (e) => {
      let msg: any;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.onWs(msg).catch((err) => console.warn('signal', err));
    };
    ws.onclose = () => {
      if (this.closed || ws !== this.ws) return;
      // media P2P bisa tetap jalan walau signaling putus; status hanya berubah jika belum tersambung
      if (this.status !== 'connected') this.setStatus('reconnecting');
      setTimeout(() => this.connectWs(), Math.min(8000, 500 * 2 ** this.wsRetry++));
    };
  }

  private sendWs(msg: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private async onWs(msg: any) {
    switch (msg.type) {
      case 'joined':
        this.everJoined = true;
        this.polite = !!msg.polite;
        if (Array.isArray(msg.iceServers)) this.ice = msg.iceServers;
        if (msg.resumed && this.pc) {
          // signaling tersambung lagi; koneksi media dipertahankan
          if (msg.peers[0]) this.setPeer(msg.peers[0]);
          if (this.pc.connectionState !== 'connected') this.pc.restartIce();
          else this.setStatus('connected');
        } else if (msg.peers.length) {
          this.setPeer(msg.peers[0]);
          this.createPc();
        } else {
          this.closePc();
          this.setPeer(null);
          this.setStatus('waiting');
        }
        break;
      case 'peer-joined':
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
      case 'signal':
        await this.onSignal(msg);
        break;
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
    // tetap siap MENERIMA video/suara lawan walau kamera/mic sendiri tidak tersedia
    for (const kind of ['audio', 'video'] as const) {
      if (!this.local.getTracks().some((t) => t.kind === kind)) pc.addTransceiver(kind, { direction: 'recvonly' });
    }
    this.preferCodecs(pc);

    const remote = new MediaStream();
    pc.ontrack = (e) => {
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
      } catch (e) { console.warn(e); } finally { this.makingOffer = false; }
    };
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
        const collision = description.type === 'offer' && (this.makingOffer || pc.signalingState !== 'stable');
        this.ignoreOffer = !this.polite && collision;
        if (this.ignoreOffer) return;
        await pc.setRemoteDescription(description);
        for (const c of this.pendingCandidates.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          this.sendWs({ type: 'signal', description: pc.localDescription });
        }
      } else if (candidate) {
        if (!pc.remoteDescription) { this.pendingCandidates.push(candidate); return; }
        try { await pc.addIceCandidate(candidate); } catch (e) { if (!this.ignoreOffer) throw e; }
      }
    } catch (e) { console.warn('signal', e); }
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
    if (this.pc) {
      this.pc.ontrack = this.pc.onicecandidate = this.pc.onnegotiationneeded = this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.h.remoteStream(null);
  }

  sendCaption(c: Omit<Caption, 'from' | 'at'>) { this.sendWs({ type: 'caption', ...c }); }
  /** Ganti peran tanpa memutus panggilan (juga dipakai saat menyambung ulang). */
  setRole(role: Role) { this.me = { ...this.me, role }; this.sendWs({ type: 'role', role }); }
  sendState(state: PeerState) { this.sendWs({ type: 'state', state }); }

  /** Pulihkan jalur media (dipakai saat video lawan berhenti padahal koneksi tampak tersambung). */
  restartIce() { if (this.pc && this.pc.connectionState !== 'closed') this.pc.restartIce(); }

  /** Tambahkan track baru (mis. kamera/mic yang baru diizinkan) ke panggilan yang sedang berjalan. */
  addLocalTrack(track: MediaStreamTrack) {
    const pc = this.pc;
    if (!pc) return;
    if (track.kind === 'video') (track as any).contentHint = 'motion';
    // pakai transceiver 'recvonly' yang sudah ada agar tidak menambah m-line baru
    const tr = pc.getTransceivers().find((t) => t.receiver.track.kind === track.kind && !t.sender.track);
    if (tr) { tr.direction = 'sendrecv'; tr.sender.replaceTrack(track).catch((e) => console.warn(e)); }
    else pc.addTrack(track, this.local);
  }

  /** Ganti kamera (mis. depan/belakang di HP) tanpa memutus panggilan. */
  async replaceVideoTrack(track: MediaStreamTrack) {
    const s = this.pc?.getSenders().find((x) => x.track?.kind === 'video');
    if (s) await s.replaceTrack(track);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.sendWs({ type: 'leave' });
    this.closePc();
    this.ws?.close();
    this.setStatus('closed');
  }
}
