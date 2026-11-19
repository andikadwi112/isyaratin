// Isyaratin server: REST API + signaling WebRTC lewat WebSocket.
// File statis (hasil build web) dilayani langsung oleh Nginx.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { WebSocketServer } from 'ws';
import { openDb } from './db.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const DOMAIN = process.env.DOMAIN || 'rwsys.my.id';
const TURN_SECRET = process.env.TURN_SECRET
  || (process.env.TURN_SECRET_FILE && fs.readFileSync(process.env.TURN_SECRET_FILE, 'utf8').trim()) || '';
const TURN_TTL = 6 * 3600;
const DB_FILE = process.env.DB_FILE || './data/rwsys.db';
const SESSION_DAYS = 14;
const COOKIE = 'isy_s';

const db = openDb(DB_FILE);
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- password & sesi ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
function checkPassword(pw, stored) {
  const [alg, s, k] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(k, 'base64');
  return key.length === want.length && crypto.timingSafeEqual(key, want);
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

// Admin pertama dibuat dari ADMIN_PASSWORD saat database masih kosong
if (db.userCount() === 0 && process.env.ADMIN_PASSWORD) {
  db.addUser({ username: 'admin', name: 'Admin', role: 'admin', passHash: hashPassword(process.env.ADMIN_PASSWORD) });
  log('akun admin awal dibuat');
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentUser(req) {
  const t = cookies(req)[COOKIE];
  if (!t) return null;
  const u = db.session(sha(t));
  return u && u.active ? u : null;
}
const publicUser = (u) => u && { id: u.id, username: u.username, name: u.name, role: u.role };

// pembatas percobaan login (per IP)
const fails = new Map();
function tooManyFails(ip) {
  const f = fails.get(ip);
  if (!f) return false;
  if (Date.now() - f.t > 10 * 60_000) { fails.delete(ip); return false; }
  return f.n >= 8;
}
function addFail(ip) { const f = fails.get(ip) || { n: 0, t: Date.now() }; f.n++; fails.set(ip, f); }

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
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(new HttpError(400, 'JSON tidak valid')); }
    });
    req.on('error', reject);
  });
}

const normLabel = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);
const normUsername = (s) => String(s || '').trim().toLowerCase();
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
  return { iceServers, ttl: TURN_TTL };
}

// frames = [{l: number[63]|null, r: number[63]|null, t?: ms}]
function validFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 3 || frames.length > 150) return false;
  return frames.every((f) => f && ['l', 'r'].every((k) =>
    f[k] == null || (Array.isArray(f[k]) && f[k].length === 63 && f[k].every((n) => typeof n === 'number' && Number.isFinite(n)))));
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
  const user = currentUser(req);
  const needUser = () => { if (!user) throw new HttpError(401, 'Silakan masuk dulu'); return user; };
  const needAdmin = () => { needUser(); if (user.role !== 'admin') throw new HttpError(403, 'Khusus admin'); return user; };
  let mm;

  if (p === '/api/health') return send(res, 200, { ok: true, rooms: rooms.size, clients: wss.clients.size });
  if (p === '/api/turn' && m === 'GET') return send(res, 200, turnCredentials());

  if (p === '/api/rooms' && m === 'POST') {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    let code;
    do {
      code = Array.from(crypto.randomBytes(9), (b) => alphabet[b % alphabet.length]).join('');
      code = `${code.slice(0, 3)}-${code.slice(3, 6)}-${code.slice(6)}`;
    } while (rooms.has(code));
    return send(res, 200, { code });
  }

  // --- autentikasi ---
  if (p === '/api/auth/me' && m === 'GET') return user ? send(res, 200, { user: publicUser(user) }) : send(res, 401, { user: null });
  if (p === '/api/auth/login' && m === 'POST') {
    if (tooManyFails(ip)) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi 10 menit lagi.');
    const { username, password } = await readJson(req, 4096);
    const u = db.userByName(normUsername(username));
    if (!u || !u.active || !checkPassword(String(password || ''), u.pass_hash)) { addFail(ip); throw new HttpError(401, 'Nama pengguna atau kata sandi salah'); }
    fails.delete(ip);
    const token = crypto.randomBytes(32).toString('base64url');
    db.addSession(sha(token), u.id, Date.now() + SESSION_DAYS * 86400_000);
    db.touchLogin(u.id);
    db.purgeSessions();
    return send(res, 200, { user: publicUser(u) }, {
      'set-cookie': `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`,
    });
  }
  if (p === '/api/auth/logout' && m === 'POST') {
    const t = cookies(req)[COOKIE];
    if (t) db.delSession(sha(t));
    return send(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
  }
  if (p === '/api/auth/password' && m === 'POST') {
    const u = db.userById(needUser().id);
    const { current, next } = await readJson(req, 4096);
    if (!checkPassword(String(current || ''), u.pass_hash)) throw new HttpError(400, 'Kata sandi lama salah');
    if (String(next || '').length < 8) throw new HttpError(400, 'Kata sandi baru minimal 8 karakter');
    db.updateUser(u.id, { pass_hash: hashPassword(String(next)) });
    return send(res, 200, { ok: true });
  }

  // --- kamus isyarat (publik: baca) ---
  if (p === '/api/signs' && m === 'GET') return send(res, 200, { version: db.version(), signs: db.listSigns() });
  if (p === '/api/signs/data' && m === 'GET') {
    const etag = `"v${db.version()}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); return res.end(); }
    return send(res, 200, { version: db.version(), samples: db.allSamples() }, { etag, 'cache-control': 'no-cache' });
  }
  if (p.startsWith('/api/signs/label/') && m === 'GET') {
    return send(res, 200, { samples: db.samplesFor(normLabel(decodeURIComponent(p.slice(17)))) });
  }

  // --- kamus isyarat (tim: tulis) ---
  if (p === '/api/signs/samples' && m === 'POST') {
    const u = needUser();
    const body = await readJson(req);
    const label = normLabel(body.label);
    const kind = body.kind === 'dynamic' ? 'dynamic' : 'static';
    if (!label) throw new HttpError(400, 'Label wajib diisi');
    if (!validFrames(body.frames)) throw new HttpError(400, 'Data frame tidak valid');
    const id = db.addSample({ label, kind, frames: body.frames, recorder: u.name });
    log('sample+', id, label, kind, body.frames.length, u.username);
    return send(res, 201, { id, version: db.version() });
  }
  if ((mm = p.match(/^\/api\/signs\/samples\/(\d+)$/)) && m === 'DELETE') {
    needUser();
    return send(res, db.deleteSample(Number(mm[1])) ? 200 : 404, { version: db.version() });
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
    if (p === '/api/admin/users' && m === 'POST') {
      const b = await readJson(req, 4096);
      const username = normUsername(b.username);
      if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Nama pengguna 3-24 karakter: huruf kecil, angka, titik, minus');
      if (String(b.password || '').length < 8) throw new HttpError(400, 'Kata sandi minimal 8 karakter');
      if (db.userByName(username)) throw new HttpError(409, 'Nama pengguna sudah dipakai');
      const id = db.addUser({ username, name: String(b.name || username).trim().slice(0, 40), role: b.role === 'admin' ? 'admin' : 'tim', passHash: hashPassword(String(b.password)) });
      return send(res, 201, { id });
    }
    if ((mm = p.match(/^\/api\/admin\/users\/(\d+)$/)) && m === 'PATCH') {
      const id = Number(mm[1]);
      const b = await readJson(req, 4096);
      const f = {};
      if (b.name != null) f.name = String(b.name).trim().slice(0, 40);
      if (b.role != null) f.role = b.role === 'admin' ? 'admin' : 'tim';
      if (b.active != null) f.active = b.active ? 1 : 0;
      if (b.password) {
        if (String(b.password).length < 8) throw new HttpError(400, 'Kata sandi minimal 8 karakter');
        f.pass_hash = hashPassword(String(b.password));
      }
      if (id === user.id && (f.active === 0 || f.role === 'tim')) throw new HttpError(400, 'Tidak bisa menonaktifkan / menurunkan akun sendiri');
      db.updateUser(id, f);
      if (f.active === 0 || f.pass_hash) db.delUserSessions(id);
      return send(res, 200, { ok: true });
    }
    if ((mm = p.match(/^\/api\/admin\/labels\/(.+)$/))) {
      const label = normLabel(decodeURIComponent(mm[1]));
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
      return send(res, 200, { app: 'isyaratin', exported_at: Date.now(), samples: db.allSamples() },
        { 'content-disposition': `attachment; filename="isyaratin-kamus-${stamp}.json"` });
    }
    if (p === '/api/admin/import' && m === 'POST') {
      const b = await readJson(req, 64 * 1024 * 1024);
      const list = (Array.isArray(b.samples) ? b.samples : []).filter((s) => normLabel(s.label) && validFrames(s.frames))
        .map((s) => ({ ...s, label: normLabel(s.label), kind: s.kind === 'dynamic' ? 'dynamic' : 'static' }));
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
  });
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// ---------- signaling ----------
// rooms: code -> Map(peerId -> ws). Maksimal 2 peserta per ruang.
const rooms = new Map();
const callIds = new Map(); // code -> id log panggilan
const ROOM_RE = /^[a-z0-9-]{3,32}$/;
const RELAY = new Set(['signal', 'caption', 'state']);

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws')) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function sendWs(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function leave(ws) {
  const room = ws.room && rooms.get(ws.room);
  if (!room) return;
  room.delete(ws.id);
  if (room.size < 2 && callIds.has(ws.room)) { db.callEnd(callIds.get(ws.room)); callIds.delete(ws.room); }
  for (const other of room.values()) sendWs(other, { type: 'peer-left', id: ws.id });
  if (room.size === 0) rooms.delete(ws.room);
  ws.room = null;
}

wss.on('connection', (ws) => {
  ws.id = crypto.randomBytes(6).toString('hex');
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'join') {
      const code = String(msg.room || '').toLowerCase();
      if (!ROOM_RE.test(code)) return sendWs(ws, { type: 'error', error: 'Kode ruang tidak valid' });
      leave(ws);
      let room = rooms.get(code);
      if (!room) { room = new Map(); rooms.set(code, room); }
      if (room.size >= 2) return sendWs(ws, { type: 'room-full' });
      ws.room = code;
      ws.joinedAt = Date.now();
      ws.info = { id: ws.id, name: String(msg.name || 'Tamu').slice(0, 30), role: msg.role === 'tuli' ? 'tuli' : 'dengar' };
      const peers = [...room.values()].map((o) => o.info);
      room.set(ws.id, ws);
      if (room.size === 2) callIds.set(code, db.callStart(code, [...room.values()].map((w) => w.info.role).sort().join('+')));
      // Yang bergabung belakangan = "polite" (perfect negotiation)
      sendWs(ws, { type: 'joined', id: ws.id, peers, polite: peers.length > 0 });
      for (const other of room.values()) if (other !== ws) sendWs(other, { type: 'peer-joined', peer: ws.info });
      return;
    }

    if (msg.type === 'leave') return leave(ws);
    if (msg.type === 'ping') return sendWs(ws, { type: 'pong', t: msg.t });

    if (RELAY.has(msg.type) && ws.room) {
      const room = rooms.get(ws.room);
      if (!room) return;
      for (const other of room.values()) if (other !== ws) sendWs(other, { ...msg, from: ws.id });
    }
  });

  ws.on('close', () => leave(ws));
  ws.on('error', () => leave(ws));
});

const hb = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 20_000);

server.listen(PORT, HOST, () => log(`isyaratin server di http://${HOST}:${PORT} (TURN ${TURN_SECRET ? 'aktif' : 'nonaktif'})`));

function shutdown() {
  log('shutdown');
  clearInterval(hb);
  for (const id of callIds.values()) db.callEnd(id);
  for (const ws of wss.clients) ws.close(1001, 'server restart');
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
