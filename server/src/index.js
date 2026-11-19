// Isyaratin server: REST API + signaling WebRTC lewat WebSocket.
// File statis (hasil build web) dilayani langsung oleh Nginx.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { WebSocketServer } from 'ws';
import { openDb } from './db.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const DOMAIN = process.env.DOMAIN || 'rwsys.my.id';
const ORIGIN = `https://${DOMAIN}`;
const DEV = process.env.NODE_ENV !== 'production';
const TURN_SECRET = process.env.TURN_SECRET
  || (process.env.TURN_SECRET_FILE && fs.readFileSync(process.env.TURN_SECRET_FILE, 'utf8').trim()) || '';
const TURN_TTL = 6 * 3600;
const DB_FILE = process.env.DB_FILE || './data/rwsys.db';
const SESSION_DAYS = 14;
const COOKIE = 'isy_s';

const db = openDb(DB_FILE);
const log = (...a) => console.log(new Date().toISOString(), ...a);

// Jaring pengaman terakhir: jangan biarkan satu error tak terduga mematikan semua panggilan.
process.on('uncaughtException', (e) => log('uncaughtException', e));
process.on('unhandledRejection', (e) => log('unhandledRejection', e));

// ---------- password & sesi ----------
const scrypt = promisify(crypto.scrypt); // async: berjalan di threadpool, tidak memblokir event loop
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function checkPassword(pw, stored) {
  const [alg, s, k] = String(stored).split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const key = await scrypt(pw, Buffer.from(s, 'base64'), 32, SCRYPT);
  const want = Buffer.from(k, 'base64');
  return key.length === want.length && crypto.timingSafeEqual(key, want);
}
// hash palsu: dipakai saat pengguna tidak ada, supaya waktu respons sama (anti enumerasi)
const DUMMY_HASH = await hashPassword(crypto.randomBytes(16).toString('hex'));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

// Admin pertama dibuat dari ADMIN_PASSWORD saat database masih kosong
if (db.userCount() === 0 && process.env.ADMIN_PASSWORD) {
  db.addUser({ username: 'admin', name: 'Admin', role: 'admin', passHash: await hashPassword(process.env.ADMIN_PASSWORD) });
  log('akun admin awal dibuat');
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* cookie rusak: abaikan */ }
  }
  return out;
}
function currentUser(req) {
  const t = cookies(req)[COOKIE];
  if (!t || t.length > 100) return null;
  const u = db.session(sha(t));
  return u && u.active ? u : null;
}
const publicUser = (u) => u && { id: u.id, username: u.username, name: u.name, role: u.role };
const sessionCookie = (token, maxAge) => `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
async function newSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.addSession(sha(token), userId, Date.now() + SESSION_DAYS * 86400_000);
  return sessionCookie(token, SESSION_DAYS * 86400);
}

// ---------- pembatas percobaan (per IP & per nama pengguna) ----------
const WINDOW = 10 * 60_000;
const attempts = new Map(); // key -> { n, t }
function hit(key) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || now - a.t > WINDOW) { attempts.set(key, { n: 1, t: now }); return 1; }
  return ++a.n;
}
const count = (key) => { const a = attempts.get(key); return a && Date.now() - a.t <= WINDOW ? a.n : 0; };
setInterval(() => { const now = Date.now(); for (const [k, a] of attempts) if (now - a.t > WINDOW) attempts.delete(k); }, 60_000).unref();

// ---------- util HTTP ----------
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(data);
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function readJson(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Data terlalu besar')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
        resolve(v);
      } catch { reject(new HttpError(400, 'JSON tidak valid')); }
    });
    req.on('error', reject);
  });
}

const str = (v, max = 200) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, max);
const normLabel = (s) => str(s, 80).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);
const normUsername = (s) => str(s, 64).trim().toLowerCase();
const USERNAME_RE = /^[a-z0-9._-]{3,24}$/;

function turnCredentials() {
  const iceServers = [{ urls: [`stun:${DOMAIN}:3478`] }];
  if (TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + TURN_TTL}:u${crypto.randomBytes(4).toString('hex')}`;
    const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');
    iceServers.push({
      urls: [`turn:${DOMAIN}:3478?transport=udp`, `turn:${DOMAIN}:3478?transport=tcp`, `turns:${DOMAIN}:5349?transport=tcp`],
      username, credential,
    });
  }
  return iceServers;
}

/** Bersihkan frame rekaman: hanya {l, r, t}, angka berhingga, minimal satu tangan per frame. */
function cleanFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 3 || frames.length > 150) return null;
  const hand = (h) => {
    if (h == null) return null;
    if (!Array.isArray(h) || h.length !== 63) throw 0;
    return h.map((n) => { if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 10) throw 0; return Math.round(n * 1000) / 1000; });
  };
  try {
    const out = frames.map((f) => {
      if (!f || typeof f !== 'object') throw 0;
      const l = hand(f.l), r = hand(f.r);
      if (!l && !r) throw 0;
      const t = Number(f.t);
      return Number.isFinite(t) ? { l, r, t: Math.round(t) } : { l, r };
    });
    return out;
  } catch { return null; }
}

// Cache respons kamus: dibangun ulang hanya jika versi berubah (tanpa parse/stringify ulang tiap request)
let dataCache = { version: -1, body: '' };
function signsDataBody() {
  const v = db.version();
  if (dataCache.version !== v) dataCache = { version: v, body: `{"version":${v},"samples":${db.allSamplesJson()}}` };
  return dataCache;
}

// Cek asal permintaan untuk aksi yang mengubah data (lapisan tambahan selain SameSite=Strict)
function sameOrigin(req) {
  const o = req.headers.origin;
  return !o || o === ORIGIN || (DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;
  const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress);
  if (m !== 'GET' && m !== 'HEAD' && !sameOrigin(req)) throw new HttpError(403, 'Asal permintaan tidak diizinkan');
  const user = currentUser(req);
  const needUser = () => { if (!user) throw new HttpError(401, 'Silakan masuk dulu'); return user; };
  const needAdmin = () => { needUser(); if (user.role !== 'admin') throw new HttpError(403, 'Khusus admin'); return user; };
  let mm;

  if (p === '/api/health') return send(res, 200, { ok: true });

  if (p === '/api/rooms' && m === 'POST') return send(res, 200, { code: newRoomCode() });
  // info ruang untuk layar masuk: siapa yang sudah ada & perannya (untuk menyarankan peran tamu)
  if ((mm = p.match(/^\/api\/rooms\/([a-z0-9]{3}-[a-z0-9]{3}-[a-z0-9]{3})$/)) && m === 'GET') {
    const room = rooms.get(mm[1]);
    const peers = room ? [...room.values()].map((w) => ({ name: w.info.name, role: w.info.role })) : [];
    return send(res, 200, { peers, full: peers.length >= 2 });
  }

  // --- laporan cek perangkat (publik, dibatasi) ---
  if (p === '/api/diag' && m === 'POST') {
    if (hit(`diag:${ip}`) > 20) throw new HttpError(429, 'Terlalu banyak laporan. Coba lagi nanti.');
    const b = await readJson(req, 32 * 1024);
    if (!Array.isArray(b.results) || b.results.length > 30) throw new HttpError(400, 'Laporan tidak valid');
    const results = b.results.map((r) => ({ id: str(r?.id, 30), status: ['ok', 'warn', 'fail', 'skip'].includes(r?.status) ? r.status : 'skip', detail: str(r?.detail, 400) }));
    const summary = results.map((r) => `${r.id}:${r.status}`).join(' ');
    db.diagAdd(str(b.name, 40) || null, str(req.headers['user-agent'], 300), summary, JSON.stringify(results));
    log('diag', str(b.name, 40), summary);
    return send(res, 201, { ok: true });
  }

  // --- autentikasi ---
  // 200 + user:null (bukan 401) agar pengunjung biasa tidak memunculkan error di konsol
  if (p === '/api/auth/me' && m === 'GET') return send(res, 200, { user: user ? publicUser(user) : null });
  if (p === '/api/auth/login' && m === 'POST') {
    if (count(`ip:${ip}`) >= 20) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi 10 menit lagi.');
    const b = await readJson(req, 4096);
    const username = normUsername(b.username);
    if (count(`u:${username}`) >= 8) throw new HttpError(429, 'Terlalu banyak percobaan untuk akun ini. Coba lagi 10 menit lagi.');
    // dihitung SEBELUM verifikasi, supaya permintaan paralel tidak lolos semua
    hit(`ip:${ip}`); hit(`u:${username}`);
    const u = db.userByName(username);
    const ok = await checkPassword(str(b.password, 200), u?.pass_hash ?? DUMMY_HASH);
    if (!u || !u.active || !ok) throw new HttpError(401, 'Nama pengguna atau kata sandi salah');
    attempts.delete(`u:${username}`);
    db.touchLogin(u.id);
    db.purgeSessions();
    return send(res, 200, { user: publicUser(u) }, { 'set-cookie': await newSession(u.id) });
  }
  if (p === '/api/auth/logout' && m === 'POST') {
    const t = cookies(req)[COOKIE];
    if (t) db.delSession(sha(t));
    return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
  }
  if (p === '/api/auth/password' && m === 'POST') {
    const me = needUser();
    if (hit(`pw:${me.id}`) > 10) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi nanti.');
    const u = db.userById(me.id);
    const b = await readJson(req, 4096);
    if (!(await checkPassword(str(b.current, 200), u.pass_hash))) throw new HttpError(400, 'Kata sandi lama salah');
    const next = str(b.next, 200);
    if (next.length < 8) throw new HttpError(400, 'Kata sandi baru minimal 8 karakter');
    db.updateUser(u.id, { pass_hash: await hashPassword(next) });
    db.delUserSessions(u.id); // keluarkan sesi lain di perangkat lain
    return send(res, 200, { ok: true }, { 'set-cookie': await newSession(u.id) });
  }

  // --- kamus isyarat (publik: baca) ---
  if (p === '/api/signs' && m === 'GET') return send(res, 200, { version: db.version(), signs: db.listSigns() });
  if (p === '/api/signs/data' && m === 'GET') {
    const { version, body } = signsDataBody();
    const etag = `"v${version}"`;
    // gzip Nginx mengubah ETag jadi lemah (W/"vN"), jadi bandingkan tanpa awalan W/
    const inm = String(req.headers['if-none-match'] || '').replace(/^W\//, '');
    if (inm === etag) { res.writeHead(304, { etag, 'cache-control': 'no-cache' }); return res.end(); }
    return send(res, 200, body, { etag, 'cache-control': 'no-cache' });
  }
  if (p.startsWith('/api/signs/label/') && m === 'GET') {
    let label;
    try { label = normLabel(decodeURIComponent(p.slice(17))); } catch { throw new HttpError(400, 'Label tidak valid'); }
    return send(res, 200, { samples: db.samplesFor(label) });
  }

  // --- kamus isyarat (tim: tulis) ---
  if (p === '/api/signs/samples' && m === 'POST') {
    const u = needUser();
    if (hit(`rec:${u.id}`) > 300) throw new HttpError(429, 'Terlalu banyak rekaman dalam 10 menit');
    const body = await readJson(req, 1024 * 1024);
    const label = normLabel(body.label);
    const kind = body.kind === 'dynamic' ? 'dynamic' : 'static';
    if (!label) throw new HttpError(400, 'Label wajib diisi');
    const frames = cleanFrames(body.frames);
    if (!frames) throw new HttpError(400, 'Data rekaman tidak valid');
    const id = db.addSample({ label, kind, frames, recorder: u.name, recorderId: u.id });
    log('sample+', id, label, kind, frames.length, u.username);
    return send(res, 201, { id, version: db.version() });
  }
  if ((mm = p.match(/^\/api\/signs\/samples\/(\d+)$/)) && m === 'DELETE') {
    const u = needUser();
    const s = db.sampleMeta(Number(mm[1]));
    if (!s) throw new HttpError(404, 'Contoh tidak ditemukan');
    // anggota tim hanya boleh menghapus rekamannya sendiri; admin boleh semua
    if (u.role !== 'admin' && s.recorder_id !== u.id) throw new HttpError(403, 'Hanya bisa menghapus rekaman sendiri');
    db.deleteSample(s.id);
    return send(res, 200, { version: db.version() });
  }

  // --- admin ---
  if (p.startsWith('/api/admin/')) {
    needAdmin();
    if (p === '/api/admin/stats' && m === 'GET') {
      const signs = db.listSigns();
      const byLabel = new Map();
      for (const s of signs) byLabel.set(s.label, (byLabel.get(s.label) || 0) + s.samples);
      const day = new Date(); day.setHours(0, 0, 0, 0);
      return send(res, 200, {
        labels: byLabel.size,
        samples: signs.reduce((a, s) => a + s.samples, 0),
        lettersDone: [...'abcdefghijklmnopqrstuvwxyz'].filter((c) => (byLabel.get(c) || 0) >= 8).length,
        lettersAny: [...'abcdefghijklmnopqrstuvwxyz'].filter((c) => byLabel.get(c)).length,
        words: [...byLabel.keys()].filter((k) => k.length > 1).length,
        recorders: db.recorders(),
        liveRooms: rooms.size,
        liveClients: wss.clients.size,
        callsToday: db.callStats(day.getTime()),
        calls7d: db.callStats(Date.now() - 7 * 86400_000),
      });
    }
    if (p === '/api/admin/calls' && m === 'GET') {
      const live = [...rooms.entries()].map(([code, r]) => ({
        code, peers: [...r.values()].map((w) => ({ name: w.info.name, role: w.info.role, since: w.joinedAt })),
      }));
      return send(res, 200, { live, recent: db.callsRecent() });
    }
    if (p === '/api/admin/users' && m === 'GET') return send(res, 200, { users: db.users() });
    if (p === '/api/admin/diag' && m === 'GET') return send(res, 200, { reports: db.diagList() });
    if (p === '/api/admin/users' && m === 'POST') {
      const b = await readJson(req, 4096);
      const username = normUsername(b.username);
      if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Nama pengguna 3-24 karakter: huruf kecil, angka, titik, minus');
      const pw = str(b.password, 200);
      if (pw.length < 8) throw new HttpError(400, 'Kata sandi minimal 8 karakter');
      if (db.userByName(username)) throw new HttpError(409, 'Nama pengguna sudah dipakai');
      const name = str(b.name, 40).trim() || username;
      const id = db.addUser({ username, name, role: b.role === 'admin' ? 'admin' : 'tim', passHash: await hashPassword(pw) });
      return send(res, 201, { id });
    }
    if ((mm = p.match(/^\/api\/admin\/users\/(\d+)$/)) && m === 'PATCH') {
      const id = Number(mm[1]);
      if (!db.userById(id)) throw new HttpError(404, 'Akun tidak ditemukan');
      const b = await readJson(req, 4096);
      const f = {};
      if (b.name != null) { f.name = str(b.name, 40).trim(); if (!f.name) throw new HttpError(400, 'Nama kosong'); }
      if (b.role != null) f.role = b.role === 'admin' ? 'admin' : 'tim';
      if (b.active != null) f.active = b.active ? 1 : 0;
      if (b.password) {
        const pw = str(b.password, 200);
        if (pw.length < 8) throw new HttpError(400, 'Kata sandi minimal 8 karakter');
        f.pass_hash = await hashPassword(pw);
      }
      if (id === user.id && (f.active === 0 || f.role === 'tim')) throw new HttpError(400, 'Tidak bisa menonaktifkan / menurunkan akun sendiri');
      db.updateUser(id, f);
      if (f.active === 0 || f.pass_hash || f.role) db.delUserSessions(id);
      return send(res, 200, { ok: true });
    }
    if ((mm = p.match(/^\/api\/admin\/labels\/(.+)$/))) {
      let label;
      try { label = normLabel(decodeURIComponent(mm[1])); } catch { throw new HttpError(400, 'Label tidak valid'); }
      if (m === 'DELETE') return send(res, 200, { deleted: db.deleteLabel(label) });
      if (m === 'PATCH') {
        const b = await readJson(req, 4096);
        let n = 0;
        if (b.kind === 'static' || b.kind === 'dynamic') n += db.setKind(label, b.kind);
        if (b.label != null) {
          const to = normLabel(b.label);
          if (!to) throw new HttpError(400, 'Label baru kosong');
          n += db.renameLabel(label, to);
        }
        return send(res, 200, { changed: n });
      }
    }
    if (p === '/api/admin/export' && m === 'GET') {
      const stamp = new Date().toISOString().slice(0, 10);
      return send(res, 200, `{"app":"isyaratin","exported_at":${Date.now()},"samples":${db.allSamplesJson()}}`,
        { 'content-disposition': `attachment; filename="isyaratin-kamus-${stamp}.json"` });
    }
    if (p === '/api/admin/import' && m === 'POST') {
      const b = await readJson(req, 64 * 1024 * 1024);
      const list = [];
      for (const s of Array.isArray(b.samples) ? b.samples : []) {
        const label = normLabel(s?.label);
        const frames = cleanFrames(s?.frames);
        if (!label || !frames) continue;
        const created = Number(s.created_at);
        list.push({ label, kind: s.kind === 'dynamic' ? 'dynamic' : 'static', frames, recorder: str(s.recorder, 40) || null, created_at: Number.isFinite(created) ? created : Date.now() });
      }
      if (!list.length) throw new HttpError(400, 'Tidak ada contoh valid di berkas');
      db.importSamples(list);
      return send(res, 200, { imported: list.length });
    }
  }

  return send(res, 404, { error: 'Tidak ditemukan' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!e.status) log('error', e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Terjadi kesalahan server' });
    else res.end();
  });
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 120_000;

// ---------- signaling ----------
// rooms: code -> Map(peerId -> ws). Maksimal 2 peserta per ruang.
const rooms = new Map();
const callIds = new Map(); // code -> id log panggilan
const ROOM_RE = /^[a-z0-9]{3}-[a-z0-9]{3}-[a-z0-9]{3}$/;
const RELAY = new Set(['signal', 'caption', 'state']);
const GHOST_MS = 8000; // masa tenggang peserta yang terputus tanpa "Akhiri" (mis. HP pindah jaringan)
const MSG_RATE = 60;   // pesan per detik (rata-rata) per koneksi
const MSG_BURST = 200;

function newRoomCode() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let code;
  do {
    code = Array.from(crypto.randomBytes(9), (b) => alphabet[b % alphabet.length]).join('');
    code = `${code.slice(0, 3)}-${code.slice(3, 6)}-${code.slice(6)}`;
  } while (rooms.has(code));
  return code;
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  const origin = req.headers.origin;
  const okOrigin = origin === ORIGIN || (DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || ''));
  if (!req.url.startsWith('/ws') || !okOrigin) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function sendWs(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function endCall(code) {
  const id = callIds.get(code);
  if (id == null) return;
  callIds.delete(code);
  try { db.callEnd(id); } catch (e) { log('callEnd', e); }
}

function leave(ws) {
  clearTimeout(ws.ghostTimer);
  ws.ghost = false;
  const room = ws.room && rooms.get(ws.room);
  if (!room) { ws.room = null; return; }
  room.delete(ws.id);
  if (room.size < 2) endCall(ws.room);
  for (const other of room.values()) sendWs(other, { type: 'peer-left', id: ws.id });
  if (room.size === 0) rooms.delete(ws.room);
  ws.room = null;
}

function onMessage(ws, raw) {
  // token bucket sederhana: putuskan koneksi yang membanjiri server
  const now = Date.now();
  ws.tokens = Math.min(MSG_BURST, ws.tokens + ((now - ws.lastRefill) / 1000) * MSG_RATE);
  ws.lastRefill = now;
  if (ws.tokens < 1) { ws.close(1008, 'terlalu banyak pesan'); return; }
  ws.tokens -= 1;

  let msg; try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

  if (msg.type === 'join') {
    const code = str(msg.room, 40).toLowerCase();
    if (!ROOM_RE.test(code)) return sendWs(ws, { type: 'error', error: 'Kode ruang tidak valid' });
    if (ws.room === code) return; // join ganda ke ruang yang sama: abaikan
    leave(ws);
    const clientId = str(msg.clientId, 40);
    let room = rooms.get(code);
    if (!room) { room = new Map(); rooms.set(code, room); }

    // Tab yang sama tersambung ulang (mis. jaringan HP berpindah): ganti soket lama, jangan dihitung orang baru.
    const stale = clientId ? [...room.values()].find((o) => o.clientId === clientId) : null;
    if (stale) {
      room.delete(stale.id);
      clearTimeout(stale.ghostTimer);
      stale.room = null; // supaya 'close' soket lama tidak mengirim peer-left
      if (!stale.ghost) {
        // soket lama masih hidup (mis. tab duplikat): beri tahu agar berhenti menyambung ulang
        sendWs(stale, { type: 'replaced' });
        setTimeout(() => stale.terminate(), 200);
      }
    }
    if (room.size >= 2) return sendWs(ws, { type: 'room-full' });

    ws.room = code;
    ws.clientId = clientId;
    ws.joinedAt = now;
    ws.info = { id: ws.id, name: str(msg.name, 30).trim() || 'Tamu', role: msg.role === 'tuli' ? 'tuli' : 'dengar' };
    const peers = [...room.values()].map((o) => o.info);
    room.set(ws.id, ws);
    if (room.size === 2 && !callIds.has(code)) {
      try { callIds.set(code, db.callStart(code, [...room.values()].map((w) => w.info.role).sort().join('+'))); } catch (e) { log('callStart', e); }
    }
    // resume = klien masih punya koneksi media yang hidup: lawan bicara cukup diberi tahu id barunya.
    const resume = !!(stale && msg.resume);
    // Kredensial TURN hanya untuk peserta ruang (bukan endpoint publik).
    // Yang bergabung belakangan = "polite" (perfect negotiation); saat resume, peran lama dipertahankan.
    const polite = resume ? !!stale.polite : peers.length > 0;
    ws.polite = polite;
    sendWs(ws, { type: 'joined', id: ws.id, peers, polite, resumed: resume, iceServers: turnCredentials() });
    // pesan yang tiba selama terputus: kirim sekarang (sinyal WebRTC hanya bila koneksi media dipertahankan)
    if (stale?.buffer?.length) {
      for (const m of stale.buffer) if (resume || m.type !== 'signal') ws.send(m.raw);
      stale.buffer = [];
    }
    for (const other of room.values()) {
      if (other === ws) continue;
      if (resume) sendWs(other, { type: 'peer-resumed', peer: ws.info });
      else { other.polite = false; sendWs(other, { type: 'peer-joined', peer: ws.info }); }
    }
    return;
  }

  // telemetri panggilan (maks. 1 per 4 detik per koneksi, maks. 8 KB)
  if (msg.type === 'telemetry' && ws.room && ws.info) {
    if (now - (ws.lastTel || 0) < 4000) return;
    ws.lastTel = now;
    const data = JSON.stringify(msg.data ?? {});
    if (data.length > 8192) return;
    try { db.telAdd(ws.room, ws.clientId || null, ws.info.name, ws.info.role, ws.ua, data); } catch (e) { log('telemetry', e); }
    return;
  }
  if (msg.type === 'ice' && ws.room) return sendWs(ws, { type: 'ice', iceServers: turnCredentials() });
  // ganti peran di tengah panggilan
  if (msg.type === 'role' && ws.room && ws.info) {
    ws.info.role = msg.role === 'tuli' ? 'tuli' : 'dengar';
    const room = rooms.get(ws.room);
    for (const other of room?.values() ?? []) if (other !== ws) sendWs(other, { type: 'peer-role', peer: ws.info });
    const id = callIds.get(ws.room);
    if (id != null && room) {
      try { db.callRoles(id, [...room.values()].map((w) => w.info.role).sort().join('+')); } catch (e) { log('callRoles', e); }
    }
    return;
  }
  if (msg.type === 'leave') { ws.leftCleanly = true; return leave(ws); }
  if (msg.type === 'ping') return sendWs(ws, { type: 'pong', t: Number(msg.t) || 0 });

  if (RELAY.has(msg.type) && ws.room) {
    const room = rooms.get(ws.room);
    if (!room) return;
    const out = JSON.stringify({ ...msg, from: ws.id });
    for (const other of room.values()) {
      if (other === ws) continue;
      if (other.readyState === 1) other.send(out);
      else if (other.ghost && (msg.type === 'signal' || msg.type === 'state' || (msg.type === 'caption' && msg.final))) {
        (other.buffer ??= []).push({ type: msg.type, raw: out });
        if (other.buffer.length > 200) other.buffer.shift();
      }
    }
  }
}

wss.on('connection', (ws, req) => {
  ws.ua = str(req?.headers?.['user-agent'], 300);
  ws.id = crypto.randomBytes(6).toString('hex');
  ws.alive = true;
  ws.tokens = MSG_BURST;
  ws.lastRefill = Date.now();
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => {
    try { onMessage(ws, raw); } catch (e) { log('ws message', e); }
  });
  ws.on('close', () => {
    try {
      if (!ws.room || ws.leftCleanly || shuttingDown) return leave(ws);
      // terputus tanpa "Akhiri": tahan sebentar, mungkin segera tersambung lagi (resume)
      ws.ghost = true;
      ws.ghostTimer = setTimeout(() => { try { leave(ws); } catch (e) { log('leave', e); } }, GHOST_MS);
    } catch (e) { log('leave', e); }
  });
  ws.on('error', () => { /* 'close' menyusul */ });
});

setInterval(() => { try { db.telPrune(); } catch { /* */ } }, 3600_000).unref();

const hb = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    try { ws.ping(); } catch { /* */ }
  }
}, 20_000);

server.listen(PORT, HOST, () => log(`isyaratin server di http://${HOST}:${PORT} (TURN ${TURN_SECRET ? 'aktif' : 'nonaktif'})`));

let shuttingDown = false;
function shutdown() {
  shuttingDown = true;
  log('shutdown');
  clearInterval(hb);
  for (const code of [...callIds.keys()]) endCall(code);
  for (const ws of wss.clients) ws.close(1012, 'server restart');
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
