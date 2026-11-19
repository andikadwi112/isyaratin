// Penyimpanan Isyaratin (SQLite bawaan Node 24, tanpa dependensi native)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS samples (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      label      TEXT NOT NULL,
      kind       TEXT NOT NULL CHECK (kind IN ('static','dynamic')),
      frames     TEXT NOT NULL,
      n_frames   INTEGER NOT NULL,
      recorder   TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS samples_label ON samples(label);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    INSERT OR IGNORE INTO meta (k, v) VALUES ('version', '1');

    CREATE TABLE IF NOT EXISTS users (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      username   TEXT NOT NULL UNIQUE,
      name       TEXT NOT NULL,
      role       TEXT NOT NULL CHECK (role IN ('admin','tim')),
      pass_hash  TEXT NOT NULL,
      active     INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    -- log panggilan: hanya metadata (tanpa isi percakapan)
    CREATE TABLE IF NOT EXISTS calls (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      room       TEXT NOT NULL,
      roles      TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at   INTEGER
    );
    CREATE INDEX IF NOT EXISTS calls_started ON calls(started_at);
    -- telemetri panggilan: ringkasan teknis berkala tiap peserta (tanpa gambar/suara/isi percakapan)
    CREATE TABLE IF NOT EXISTS telemetry (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      room       TEXT NOT NULL,
      client     TEXT,
      name       TEXT,
      role       TEXT,
      ua         TEXT,
      data       TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS telemetry_room ON telemetry(room, created_at);
    -- laporan halaman "Cek perangkat" (tanpa gambar/suara, hanya hasil uji)
    CREATE TABLE IF NOT EXISTS diag (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT,
      ua         TEXT,
      summary    TEXT NOT NULL,
      results    TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  // migrasi: kepemilikan rekaman berdasarkan ID akun (bukan nama tampilan yang bisa sama/berubah)
  const cols = db.prepare(`PRAGMA table_info(samples)`).all().map((c) => c.name);
  if (!cols.includes('recorder_id')) {
    db.exec(`ALTER TABLE samples ADD COLUMN recorder_id INTEGER`);
    db.exec(`UPDATE samples SET recorder_id = (SELECT id FROM users u WHERE u.name = samples.recorder LIMIT 1)
             WHERE recorder NOT LIKE 'Dataset %'`);
  }

  const q = {
    list: db.prepare(`SELECT label, kind, COUNT(*) AS samples, MAX(created_at) AS updated_at,
                      GROUP_CONCAT(DISTINCT recorder) AS recorders
                      FROM samples GROUP BY label, kind ORDER BY label`),
    all: db.prepare(`SELECT id, label, kind, frames, recorder, created_at FROM samples ORDER BY label, id`),
    meta: db.prepare(`SELECT id, label, recorder, recorder_id FROM samples WHERE id = ?`),
    byLabel: db.prepare(`SELECT id, label, kind, frames, recorder, recorder_id, created_at FROM samples WHERE label = ? ORDER BY id`),
    insert: db.prepare(`INSERT INTO samples (label, kind, frames, n_frames, recorder, recorder_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`),
    del: db.prepare(`DELETE FROM samples WHERE id = ?`),
    delLabel: db.prepare(`DELETE FROM samples WHERE label = ?`),
    rename: db.prepare(`UPDATE samples SET label = ? WHERE label = ?`),
    setKind: db.prepare(`UPDATE samples SET kind = ? WHERE label = ?`),
    getVersion: db.prepare(`SELECT v FROM meta WHERE k = 'version'`),
    bump: db.prepare(`UPDATE meta SET v = CAST(v AS INTEGER) + 1 WHERE k = 'version'`),

    userCount: db.prepare(`SELECT COUNT(*) AS n FROM users`),
    userByName: db.prepare(`SELECT * FROM users WHERE username = ?`),
    userById: db.prepare(`SELECT * FROM users WHERE id = ?`),
    users: db.prepare(`SELECT u.id, u.username, u.name, u.role, u.active, u.created_at, u.last_login,
                       (SELECT COUNT(*) FROM samples s WHERE s.recorder_id = u.id) AS samples
                       FROM users u ORDER BY u.role, u.name`),
    addUser: db.prepare(`INSERT INTO users (username, name, role, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)`),
    touchLogin: db.prepare(`UPDATE users SET last_login = ? WHERE id = ?`),
    addSession: db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`),
    session: db.prepare(`SELECT u.id, u.username, u.name, u.role, u.active FROM sessions s JOIN users u ON u.id = s.user_id
                         WHERE s.token_hash = ? AND s.expires_at > ?`),
    delSession: db.prepare(`DELETE FROM sessions WHERE token_hash = ?`),
    delUserSessions: db.prepare(`DELETE FROM sessions WHERE user_id = ?`),
    purgeSessions: db.prepare(`DELETE FROM sessions WHERE expires_at < ?`),

    callStart: db.prepare(`INSERT INTO calls (room, roles, started_at) VALUES (?, ?, ?)`),
    callEnd: db.prepare(`UPDATE calls SET ended_at = ? WHERE id = ? AND ended_at IS NULL`),
    callRoles: db.prepare(`UPDATE calls SET roles = ? WHERE id = ?`),
    callsRecent: db.prepare(`SELECT id, room, roles, started_at, ended_at FROM calls ORDER BY id DESC LIMIT 50`),
    callStats: db.prepare(`SELECT COUNT(*) AS n, COALESCE(AVG(ended_at - started_at), 0) AS avg_ms,
                           COALESCE(SUM(ended_at - started_at), 0) AS total_ms FROM calls WHERE started_at >= ? AND ended_at IS NOT NULL`),
    closeDangling: db.prepare(`UPDATE calls SET ended_at = started_at WHERE ended_at IS NULL`),
    telAdd: db.prepare(`INSERT INTO telemetry (room, client, name, role, ua, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`),
    telPrune: db.prepare(`DELETE FROM telemetry WHERE created_at < ?`),
    diagAdd: db.prepare(`INSERT INTO diag (name, ua, summary, results, created_at) VALUES (?, ?, ?, ?, ?)`),
    diagList: db.prepare(`SELECT id, name, ua, summary, results, created_at FROM diag ORDER BY id DESC LIMIT 100`),
    diagPrune: db.prepare(`DELETE FROM diag WHERE id NOT IN (SELECT id FROM diag ORDER BY id DESC LIMIT 500)`),
    recorders: db.prepare(`SELECT COALESCE(recorder, '(tanpa nama)') AS name, COUNT(*) AS n FROM samples GROUP BY recorder ORDER BY n DESC`),
  };
  q.closeDangling.run();

  const version = () => Number(q.getVersion.get().v);
  const bump = () => q.bump.run();
  const mapRow = (r) => ({ ...r, frames: JSON.parse(r.frames) });

  return {
    version,
    listSigns: () => q.list.all().map((r) => ({ ...r, recorders: r.recorders ? r.recorders.split(',') : [] })),
    allSamples: () => q.all.all().map(mapRow),
    /** JSON array semua contoh, dirangkai langsung dari teks frames tersimpan (tanpa parse ulang). */
    allSamplesJson() {
      const parts = q.all.all().map((r) =>
        `{"id":${r.id},"label":${JSON.stringify(r.label)},"kind":"${r.kind}","recorder":${JSON.stringify(r.recorder)},"created_at":${r.created_at},"frames":${r.frames}}`);
      return `[${parts.join(',')}]`;
    },
    sampleMeta: (id) => q.meta.get(id),
    samplesFor: (label) => q.byLabel.all(label).map(mapRow),
    addSample({ label, kind, frames, recorder, recorderId }) {
      const info = q.insert.run(label, kind, JSON.stringify(frames), frames.length, recorder ?? null, recorderId ?? null, Date.now());
      bump();
      return Number(info.lastInsertRowid);
    },
    importSamples(list) {
      db.exec('BEGIN');
      try {
        for (const s of list) q.insert.run(s.label, s.kind, JSON.stringify(s.frames), s.frames.length, s.recorder ?? null, null, s.created_at || Date.now());
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      bump();
    },
    deleteSample(id) { const r = q.del.run(id); if (r.changes) bump(); return r.changes > 0; },
    deleteLabel(label) { const r = q.delLabel.run(label); if (r.changes) bump(); return Number(r.changes); },
    renameLabel(from, to) { const r = q.rename.run(to, from); if (r.changes) bump(); return Number(r.changes); },
    setKind(label, kind) { const r = q.setKind.run(kind, label); if (r.changes) bump(); return Number(r.changes); },

    userCount: () => Number(q.userCount.get().n),
    userByName: (u) => q.userByName.get(u),
    userById: (id) => q.userById.get(id),
    users: () => q.users.all(),
    addUser: ({ username, name, role, passHash }) => Number(q.addUser.run(username, name, role, passHash, Date.now()).lastInsertRowid),
    updateUser(id, fields) {
      const allowed = ['name', 'role', 'active', 'pass_hash'];
      const keys = Object.keys(fields).filter((k) => allowed.includes(k));
      if (!keys.length) return 0;
      const stmt = db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`);
      return Number(stmt.run(...keys.map((k) => fields[k]), id).changes);
    },
    touchLogin: (id) => q.touchLogin.run(Date.now(), id),
    addSession: (hash, userId, exp) => q.addSession.run(hash, userId, exp),
    session: (hash) => q.session.get(hash, Date.now()),
    delSession: (hash) => q.delSession.run(hash),
    delUserSessions: (id) => q.delUserSessions.run(id),
    purgeSessions: () => q.purgeSessions.run(Date.now()),

    callStart: (room, roles) => Number(q.callStart.run(room, roles, Date.now()).lastInsertRowid),
    callEnd: (id) => q.callEnd.run(Date.now(), id),
    callRoles: (id, roles) => q.callRoles.run(roles, id),
    callsRecent: () => q.callsRecent.all(),
    callStats: (since) => q.callStats.get(since),
    recorders: () => q.recorders.all(),
    telAdd: (room, client, name, role, ua, data) => q.telAdd.run(room, client, name, role, ua, data, Date.now()),
    telPrune: () => q.telPrune.run(Date.now() - 14 * 86400_000),
    diagAdd: (name, ua, summary, results) => { q.diagAdd.run(name, ua, summary, results, Date.now()); q.diagPrune.run(); },
    diagList: () => q.diagList.all().map((r) => ({ ...r, results: JSON.parse(r.results) })),
    close: () => db.close(),
  };
}
