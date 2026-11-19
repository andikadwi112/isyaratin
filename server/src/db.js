// Penyimpanan kamus isyarat (SQLite bawaan Node 24, tanpa dependensi native)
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
  `);

  const q = {
    list: db.prepare(`SELECT label, kind, COUNT(*) AS samples, MAX(created_at) AS updated_at
                      FROM samples GROUP BY label, kind ORDER BY label`),
    all: db.prepare(`SELECT id, label, kind, frames, recorder, created_at FROM samples ORDER BY label, id`),
    byLabel: db.prepare(`SELECT id, label, kind, frames, recorder, created_at FROM samples WHERE label = ? ORDER BY id`),
    insert: db.prepare(`INSERT INTO samples (label, kind, frames, n_frames, recorder, created_at) VALUES (?, ?, ?, ?, ?, ?)`),
    del: db.prepare(`DELETE FROM samples WHERE id = ?`),
    delLabel: db.prepare(`DELETE FROM samples WHERE label = ?`),
    getVersion: db.prepare(`SELECT v FROM meta WHERE k = 'version'`),
    bump: db.prepare(`UPDATE meta SET v = CAST(v AS INTEGER) + 1 WHERE k = 'version'`),
  };

  const version = () => Number(q.getVersion.get().v);
  const mapRow = (r) => ({ ...r, frames: JSON.parse(r.frames) });

  return {
    version,
    listSigns: () => q.list.all(),
    allSamples: () => q.all.all().map(mapRow),
    samplesFor: (label) => q.byLabel.all(label).map(mapRow),
    addSample({ label, kind, frames, recorder }) {
      const info = q.insert.run(label, kind, JSON.stringify(frames), frames.length, recorder ?? null, Date.now());
      q.bump.run();
      return Number(info.lastInsertRowid);
    },
    deleteSample(id) { const r = q.del.run(id); q.bump.run(); return r.changes > 0; },
    deleteLabel(label) { const r = q.delLabel.run(label); q.bump.run(); return r.changes; },
    close: () => db.close(),
  };
}
