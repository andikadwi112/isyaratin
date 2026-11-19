// Sesi video call 1-lawan-1: WebSocket signaling + WebRTC (pola "perfect negotiation").
// Video/audio mengalir langsung antar browser (P2P); jika jaringan memblokir, lewat TURN rwsys.my.id.

export type Role = 'tuli' | 'dengar';
export interface PeerInfo { id: string; name: string; role: Role }
export interface Caption { id: string; text: string; final: boolean; source: 'speech' | 'sign' | 'text'; from?: string; at?: number }
export interface PeerState { mic?: boolean; cam?: boolean; listening?: boolean; signing?: boolean }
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

export class CallSession {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private ice: RTCIceServer[] = [];
  private polite = false;
  private makingOffer = false;
  private ignoreOffer = false;
  private closed = false;
  private wsRetry = 0;
  private statsTimer = 0;
  private disconnectTimer = 0;
  private prevBytes = { out: 0, in: 0, t: 0 };
  private pendingCandidates: RTCIceCandidateInit[] = [];
  peer: PeerInfo | null = null;
  status: CallStatus = 'connecting';

  constructor(
    private room: string,
    private me: { name: string; role: Role },
    private local: MediaStream,
    private h: Handlers,
  ) {}

  async start() {
    await this.refreshIce();
    this.connectWs();
  }

  private async refreshIce() {
    try {
      const r = await fetch('/api/turn');
      this.ice = (await r.json()).iceServers;
    } catch {
      this.ice = [{ urls: 'stun:stun.l.google.com:19302' }];
    }
  }

  private setStatus(s: CallStatus) { this.status = s; this.h.status(s); }

  private connectWs() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.wsRetry = 0;
      ws.send(JSON.stringify({ type: 'join', room: this.room, ...this.me }));
    };
    ws.onmessage = (e) => this.onWs(JSON.parse(e.data));
    ws.onclose = () => {
      if (this.closed) return;
      if (this.status !== 'full') this.setStatus('reconnecting');
      setTimeout(() => !this.closed && this.connectWs(), Math.min(8000, 500 * 2 ** this.wsRetry++));
    };
  }

  private sendWs(msg: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private async onWs(msg: any) {
    switch (msg.type) {
      case 'joined':
        this.polite = msg.polite;
        if (msg.peers.length) {
          this.setPeer(msg.peers[0]);
          this.createPc();
        } else this.setStatus('waiting');
        break;
      case 'peer-joined':
        this.setPeer(msg.peer);
        this.createPc();
        break;
      case 'peer-left':
        this.closePc();
        this.setPeer(null);
        this.setStatus('waiting');
        break;
      case 'room-full':
        this.setStatus('full');
        this.closed = true;
        this.ws?.close();
        break;
      case 'signal':
        await this.onSignal(msg);
        break;
      case 'caption':
        this.h.caption({ id: msg.id, text: msg.text, final: msg.final, source: msg.source, from: msg.from, at: Date.now() });
        break;
      case 'state':
        this.h.peerState(msg.state);
        break;
    }
  }

  private setPeer(p: PeerInfo | null) { this.peer = p; this.h.peer(p); }

  private createPc() {
    this.closePc();
    this.setStatus('calling');
    // ?relay=1 di URL → paksa lewat TURN (untuk menguji/demo jaringan yang ketat)
    const forceRelay = new URLSearchParams(location.search).has('relay');
    const pc = new RTCPeerConnection({
      iceServers: this.ice, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require', iceCandidatePoolSize: 2,
      iceTransportPolicy: forceRelay ? 'relay' : 'all',
    });
    this.pc = pc;
    for (const track of this.local.getTracks()) {
      if (track.kind === 'video') (track as any).contentHint = 'motion'; // isyarat = gerakan → utamakan kehalusan gerak
      pc.addTrack(track, this.local);
    }
    this.preferCodecs(pc);

    const remote = new MediaStream();
    pc.ontrack = (e) => {
      remote.addTrack(e.track);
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
      const s = pc.connectionState;
      if (s === 'connected') {
        clearTimeout(this.disconnectTimer);
        this.setStatus('connected');
        this.tuneSenders(pc);
        this.startStats();
      } else if (s === 'disconnected') {
        this.setStatus('reconnecting');
        clearTimeout(this.disconnectTimer);
        this.disconnectTimer = window.setTimeout(() => pc.connectionState !== 'connected' && pc.restartIce(), 3000);
      } else if (s === 'failed') {
        this.setStatus('reconnecting');
        this.refreshIce().then(() => { pc.setConfiguration({ iceServers: this.ice }); pc.restartIce(); });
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
      if (!p.encodings?.length) p.encodings = [{}];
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
      if (!pc) return;
      const report = await pc.getStats();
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
      this.h.stats(st);
    }, 2000);
  }

  private closePc() {
    clearInterval(this.statsTimer);
    clearTimeout(this.disconnectTimer);
    this.pendingCandidates = [];
    this.prevBytes = { out: 0, in: 0, t: 0 };
    if (this.pc) {
      this.pc.ontrack = this.pc.onicecandidate = this.pc.onnegotiationneeded = this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.h.remoteStream(null);
  }

  sendCaption(c: Omit<Caption, 'from' | 'at'>) { this.sendWs({ type: 'caption', ...c }); }
  sendState(state: PeerState) { this.sendWs({ type: 'state', state }); }

  /** Ganti kamera (mis. depan/belakang di HP) tanpa memutus panggilan. */
  async replaceVideoTrack(track: MediaStreamTrack) {
    const s = this.pc?.getSenders().find((x) => x.track?.kind === 'video');
    if (s) await s.replaceTrack(track);
  }

  close() {
    this.closed = true;
    this.sendWs({ type: 'leave' });
    this.closePc();
    this.ws?.close();
    this.setStatus('closed');
  }
}
