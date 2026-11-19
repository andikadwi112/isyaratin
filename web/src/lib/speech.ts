// Suara → teks (Web Speech API, bahasa Indonesia) dan teks → suara (speechSynthesis).

type SR = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null; onstart: (() => void) | null;
};

const SRClass: (new () => SR) | undefined =
  (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;

export const sttSupported = !!SRClass;
export const ttsSupported = typeof speechSynthesis !== 'undefined';

export type SttState = 'off' | 'listening' | 'error' | 'unsupported';

// Selama TTS berbicara (+ jeda pendek), hasil pengenalan suara diabaikan agar suara
// dari speaker tidak ikut ditranskripsi dan dikirim balik ke lawan bicara.
let muteUntil = 0;
const sttMuted = () => performance.now() < muteUntil || (ttsSupported && speechSynthesis.speaking);

export class SpeechToText {
  private rec: SR | null = null;
  private active = false;
  private restarts = 0;
  private lastStart = 0;

  constructor(
    private onText: (text: string, final: boolean) => void,
    private onState: (s: SttState, detail?: string) => void,
    public lang = 'id-ID',
  ) {}

  start() {
    if (!SRClass) { this.onState('unsupported'); return; }
    this.active = true;
    this.spawn();
  }

  private spawn() {
    if (!this.active || !SRClass) return;
    const rec = new SRClass();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => { this.lastStart = performance.now(); this.onState('listening'); };
    rec.onresult = (e: any) => {
      if (sttMuted()) return;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const txt = r[0].transcript.trim();
        if (!txt) continue;
        if (r.isFinal) this.onText(txt, true); else interim += (interim ? ' ' : '') + txt;
      }
      if (interim) this.onText(interim, false);
    };
    rec.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.active = false;
        this.onState('error', 'Izin mikrofon / layanan pengenalan suara ditolak');
      } else if (e.error === 'audio-capture') {
        this.onState('error', 'Mikrofon sedang dipakai aplikasi lain. Di sebagian HP Android, teks ucapan tidak bisa berjalan bersamaan dengan panggilan; gunakan kolom ketik bila perlu.');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        this.onState('error', e.error);
      }
    };
    // Chrome menghentikan sesi tiap ±60 detik / saat hening: nyalakan ulang otomatis.
    rec.onend = () => {
      if (!this.active) { this.onState('off'); return; }
      const quick = performance.now() - this.lastStart < 1500;
      this.restarts = quick ? this.restarts + 1 : 0;
      setTimeout(() => this.spawn(), Math.min(5000, 150 * 2 ** this.restarts));
    };
    this.rec = rec;
    try { rec.start(); } catch { /* sudah berjalan */ }
  }

  stop() {
    this.active = false;
    try { this.rec?.abort(); } catch { /* */ }
    this.rec = null;
    this.onState('off');
  }
}

// ---------- TTS ----------
let voice: SpeechSynthesisVoice | null = null;

function pickVoice() {
  if (!ttsSupported) return;
  const vs = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('id'));
  // Utamakan suara online/natural (Google, Microsoft Gadis/Ardi) jika tersedia
  voice = vs.find((v) => /google/i.test(v.name)) || vs.find((v) => /natural|online/i.test(v.name)) || vs[0] || null;
}
if (ttsSupported) { pickVoice(); speechSynthesis.addEventListener?.('voiceschanged', pickVoice); }

export function speak(text: string, rate = 1) {
  if (!ttsSupported || !text.trim()) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'id-ID';
  if (voice) u.voice = voice;
  u.rate = rate;
  u.onstart = () => { muteUntil = performance.now() + 30_000; };
  u.onend = u.onerror = () => { muteUntil = performance.now() + 700; };
  speechSynthesis.speak(u);
}

export function stopSpeaking() { if (ttsSupported) speechSynthesis.cancel(); muteUntil = performance.now() + 300; }

/** iOS Safari hanya mengizinkan TTS setelah dipanggil sekali di dalam aksi pengguna (klik). */
export function primeSpeech() {
  if (!ttsSupported) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* */ }
}
export const voiceName = () => voice?.name ?? (ttsSupported ? 'bawaan sistem' : 'tidak tersedia');
