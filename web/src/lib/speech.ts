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

// Selama TTS berbicara (+ jeda pendek), hasil SEMENTARA diabaikan agar suara dari speaker tidak ikut
// ditranskripsi. Hasil FINAL tetap dikirim, kecuali isinya mirip kalimat yang sedang dibacakan (gema TTS).
let muteUntil = 0;
let lastSpoken = '';
// (tidak memakai speechSynthesis.speaking: di Chrome nilainya bisa macet 'true' dan membungkam STT selamanya)
const sttMuted = () => performance.now() < muteUntil;

const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
/** true jika teks hasil dengar kemungkinan besar gema dari TTS (≥60% katanya ada di kalimat yang dibacakan). */
function looksLikeEcho(text: string) {
  if (!lastSpoken) return false;
  const spoken = new Set(words(lastSpoken));
  const w = words(text);
  if (!w.length) return true;
  return w.filter((x) => spoken.has(x)).length / w.length >= 0.6;
}

const ERROR_TEXT: Record<string, string> = {
  network: 'Teks ucapan terputus karena koneksi internet. Mencoba lagi…',
  'audio-capture': 'Mikrofon tidak bisa dipakai untuk teks ucapan (mungkin dipakai aplikasi lain). Di sebagian HP Android, teks ucapan tidak bisa berjalan bersamaan dengan panggilan; gunakan kolom ketik bila perlu.',
  'language-not-supported': 'Bahasa Indonesia tidak didukung pengenal suara di browser ini.',
  'bad-grammar': 'Pengenal suara bermasalah. Mencoba lagi…',
};

export class SpeechToText {
  private rec: SR | null = null;
  private active = false;
  private failed = false;
  private restarts = 0;
  private lastStart = 0;
  private startedAt = 0;
  private deniedTries = 0;
  private watchdog = 0;
  private running = false;
  private pendingInterim = '';
  private lastErrorShown = '';
  private onVisible = () => { if (document.visibilityState === 'visible' && this.active && !this.running) this.spawn(); };

  constructor(
    private onText: (text: string, final: boolean) => void,
    private onState: (s: SttState, detail?: string) => void,
    public lang = 'id-ID',
  ) {}

  start() {
    if (!SRClass) { this.onState('unsupported'); return; }
    this.active = true;
    this.failed = false;
    this.startedAt = performance.now();
    this.deniedTries = 0;
    document.addEventListener('visibilitychange', this.onVisible);
    this.spawn();
  }

  /** Kirim sisa hasil sementara sebagai final (mis. sesi berakhir sebelum Chrome memberi hasil final). */
  private flushInterim() {
    const t = this.pendingInterim;
    this.pendingInterim = '';
    if (t && !looksLikeEcho(t)) this.onText(t, true);
  }

  private spawn() {
    if (!this.active || !SRClass) return;
    try { this.rec?.abort(); } catch { /* */ }
    const rec = new SRClass();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => {
      this.running = true;
      clearTimeout(this.watchdog);
      this.lastStart = performance.now();
      this.startedAt = this.lastStart; // jendela "menunggu izin" dihitung dari start terakhir yang berhasil
      this.deniedTries = 0;
      this.lastErrorShown = '';
      this.onState('listening');
    };
    rec.onresult = (e: any) => {
      const muted = sttMuted();
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const txt = String(r[0]?.transcript ?? '').trim();
        if (!txt) continue;
        if (r.isFinal) {
          this.pendingInterim = '';
          if (!(muted && looksLikeEcho(txt))) this.onText(txt, true);
        } else interim += (interim ? ' ' : '') + txt;
      }
      if (interim && !muted) { this.pendingInterim = interim; this.onText(interim, false); }
    };
    rec.onerror = (e: any) => {
      const err = String(e?.error || 'unknown');
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        // Sering terjadi kalau dimulai saat browser masih menampilkan permintaan izin mikrofon:
        // coba lagi beberapa kali sebelum menyerah.
        if (this.deniedTries++ < 6 && performance.now() - this.startedAt < 60_000) {
          this.onState('error', 'Menunggu izin mikrofon…');
        } else {
          this.active = false;
          this.failed = true;
          this.onState('error', 'Teks ucapan berhenti: izin mikrofon ditolak. Izinkan mikrofon di browser, lalu ketuk tombol Teks untuk mencoba lagi.');
        }
      } else if (err !== 'no-speech' && err !== 'aborted') {
        // tampilkan tiap jenis kesalahan sekali per rangkaian (bukan tiap percobaan ulang)
        const msg = ERROR_TEXT[err] ?? `Teks ucapan bermasalah (${err}). Mencoba lagi…`;
        if (msg !== this.lastErrorShown) { this.lastErrorShown = msg; this.onState('error', msg); }
      }
    };
    // Chrome menghentikan sesi tiap ±60 detik / saat hening: nyalakan ulang otomatis.
    rec.onend = () => {
      this.running = false;
      clearTimeout(this.watchdog);
      if (rec !== this.rec) return; // instance lama
      this.flushInterim();
      if (!this.active) { if (!this.failed) this.onState('off'); return; }
      if (document.visibilityState === 'hidden') return; // dilanjutkan saat tab terlihat lagi
      const quick = performance.now() - this.lastStart < 1500;
      this.restarts = quick ? this.restarts + 1 : 0;
      setTimeout(() => this.spawn(), Math.min(5000, 300 * 2 ** Math.min(this.restarts, 4)));
    };
    this.rec = rec;
    // pengaman: jika tidak pernah 'start' (gagal diam-diam), buat ulang
    clearTimeout(this.watchdog);
    this.watchdog = window.setTimeout(() => { if (this.active && !this.running && rec === this.rec) this.spawn(); }, 5000);
    try { rec.start(); } catch { /* ditangani watchdog */ }
  }

  stop() {
    this.flushInterim();
    this.active = false;
    this.running = false;
    clearTimeout(this.watchdog);
    document.removeEventListener('visibilitychange', this.onVisible);
    try { this.rec?.abort(); } catch { /* */ }
    this.rec = null;
    if (!this.failed) this.onState('off');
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

const alive = new Set<SpeechSynthesisUtterance>();

export function speak(text: string, rate = 1) {
  if (!ttsSupported || !text.trim()) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'id-ID';
  if (voice) u.voice = voice;
  u.rate = rate;
  // perkiraan durasi bicara (±14 karakter/detik) sebagai batas atas bila onend tidak pernah terpanggil
  const estMs = Math.min(20_000, 1500 + (text.length / 14) * 1000 / rate);
  u.onstart = () => { muteUntil = performance.now() + estMs; lastSpoken = text; };
  u.onend = u.onerror = () => { muteUntil = performance.now() + 700; alive.delete(u); };
  alive.add(u); // simpan referensi: Chrome kadang tidak memanggil onend bila utterance dibuang GC
  speechSynthesis.speak(u);
}

export function stopSpeaking() { if (ttsSupported) speechSynthesis.cancel(); muteUntil = performance.now() + 300; }

/** iOS Safari hanya mengizinkan TTS setelah dipanggil sekali di dalam aksi pengguna (klik). */
export function primeSpeech() {
  if (!ttsSupported) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* */ }
}
export const voiceName = () => voice?.name ?? (ttsSupported ? 'bawaan sistem' : 'tidak tersedia');
