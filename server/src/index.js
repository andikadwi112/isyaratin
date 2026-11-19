// RWSYS server: REST API kecil + signaling WebRTC lewat WebSocket.
// File statis (hasil build web) dilayani langsung oleh Nginx.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { WebSocketServer } from 'ws';
import { openDb } from './db.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const DOMAIN = process.env.DOMAIN || 'rwsys.my.id';
const TEAM_PIN = process.env.TEAM_PIN || '';
const TURN_SECRET = process.env.TURN_SECRET
  || (process.env.TURN_SECRET_FILE && fs.readFileSync(process.env.TURN_SECRET_FILE, 'utf8').trim()) || '';
const TURN_TTL = 6 * 3600;
const DB_FILE = process.env.DB_FILE || './data/rwsys.db';

const db = openDb(DB_FILE);
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- util HTTP ----------
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(data);
}

function readJson(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('payload terlalu besar'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('JSON tidak valid'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const pinOk = (req) => {
  if (!TEAM_PIN) return true;
  const got = Buffer.from(String(req.headers['x-team-pin'] || ''));
  const want = Buffer.from(TEAM_PIN);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
};

const normLabel = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);

function turnCredentials() {
  const iceServers = [{ urls: [`stun:${DOMAIN}:3478`] }];
  if (TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + TURN_TTL}:rw${crypto.randomBytes(4).toString('hex')}`;
    const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');
    iceServers.push({
      urls: [
        `turn:${DOMAIN}:3478?transport=udp`,
        `turn:${DOMAIN}:3478?transport=tcp`,
        `turns:${DOMAIN}:5349?transport=tcp`,
      ],
      username, credential,
    });
  }
  return { iceServers, ttl: TURN_TTL };
}

// Validasi sampel isyarat: frames = [{l: number[63]|null, r: number[63]|null}]
function validFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 3 || frames.length > 120) return false;
  return frames.every((f) => f && ['l', 'r'].every((k) =>
    f[k] == null || (Array.isArray(f[k]) && f[k].length === 63 && f[k].every((n) => typeof n === 'number' && Number.isFinite(n)))));
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;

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

  if (p === '/api/pin' && m === 'POST') return pinOk(req) ? send(res, 200, { ok: true }) : send(res, 401, { error: 'PIN salah' });

  if (p === '/api/signs' && m === 'GET') return send(res, 200, { version: db.version(), signs: db.listSigns() });

  if (p === '/api/signs/data' && m === 'GET') {
    const etag = `"v${db.version()}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); return res.end(); }
    return send(res, 200, { version: db.version(), samples: db.allSamples() }, { etag, 'cache-control': 'no-cache' });
  }

  if (p.startsWith('/api/signs/label/') && m === 'GET') {
    return send(res, 200, { samples: db.samplesFor(normLabel(decodeURIComponent(p.slice(17)))) });
  }

  if (p === '/api/signs/samples' && m === 'POST') {
    if (!pinOk(req)) return send(res, 401, { error: 'PIN tim salah' });
    const body = await readJson(req);
    const label = normLabel(body.label);
    const kind = body.kind === 'dynamic' ? 'dynamic' : 'static';
    if (!label) return send(res, 400, { error: 'label wajib diisi' });
    if (!validFrames(body.frames)) return send(res, 400, { error: 'data frame tidak valid' });
    const id = db.addSample({ label, kind, frames: body.frames, recorder: String(body.recorder || '').slice(0, 40) || null });
    log('sample+', id, label, kind, body.frames.length);
    return send(res, 201, { id, version: db.version() });
  }

  let mm;
  if ((mm = p.match(/^\/api\/signs\/samples\/(\d+)$/)) && m === 'DELETE') {
    if (!pinOk(req)) return send(res, 401, { error: 'PIN tim salah' });
    return send(res, db.deleteSample(Number(mm[1])) ? 200 : 404, { version: db.version() });
  }
  if (p.startsWith('/api/signs/label/') && m === 'DELETE') {
    if (!pinOk(req)) return send(res, 401, { error: 'PIN tim salah' });
    return send(res, 200, { deleted: db.deleteLabel(normLabel(decodeURIComponent(p.slice(17)))), version: db.version() });
  }

  return send(res, 404, { error: 'tidak ditemukan' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!e.status) log('error', e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'server error' });
  });
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// ---------- signaling ----------
// rooms: code -> Map(peerId -> ws). Maksimal 2 peserta per ruang.
const rooms = new Map();
const ROOM_RE = /^[a-z0-9-]{3,32}$/;
const RELAY = new Set(['signal', 'caption', 'chat', 'state', 'sign']);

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
  for (const other of room.values()) sendWs(other, { type: 'peer-left', id: ws.id });
  if (room.size === 0) rooms.delete(ws.room);
  ws.room = null;
}

wss.on('connection', (ws, req) => {
  ws.id = crypto.randomBytes(6).toString('hex');
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'join') {
      const code = String(msg.room || '').toLowerCase();
      if (!ROOM_RE.test(code)) return sendWs(ws, { type: 'error', error: 'kode ruang tidak valid' });
      leave(ws);
      let room = rooms.get(code);
      if (!room) { room = new Map(); rooms.set(code, room); }
      if (room.size >= 2) return sendWs(ws, { type: 'room-full' });
      ws.room = code;
      ws.info = {
        id: ws.id,
        name: String(msg.name || 'Tamu').slice(0, 30),
        role: msg.role === 'tuli' ? 'tuli' : 'dengar',
      };
      const peers = [...room.values()].map((o) => o.info);
      room.set(ws.id, ws);
      // Yang bergabung belakangan = "polite" (perfect negotiation)
      sendWs(ws, { type: 'joined', id: ws.id, peers, polite: peers.length > 0 });
      for (const other of room.values()) if (other !== ws) sendWs(other, { type: 'peer-joined', peer: ws.info });
      log('join', code, ws.info.role, `(${room.size}/2)`);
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

server.listen(PORT, HOST, () => log(`rwsys server di http://${HOST}:${PORT} (TURN ${TURN_SECRET ? 'aktif' : 'nonaktif'})`));

function shutdown() {
  log('shutdown');
  clearInterval(hb);
  for (const ws of wss.clients) ws.close(1001, 'server restart');
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
