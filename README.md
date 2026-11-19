# Ruang Wicara (RWSYS)

Video call dua arah BISINDO ⇄ suara — https://rwsys.my.id. Konsep lengkap: `docs/KONSEP-APLIKASI.txt`.

- `server/` Node 24: API + WebSocket signaling + SQLite (`node:sqlite`)
- `web/` React + Vite + MediaPipe; pengenal isyarat di `web/src/lib/recognizer.ts`
- `tests/` e2e (Playwright, 2 browser) & uji pengenal (data sintetis)
- `deploy.sh` dijalankan di server (`/opt/rwsys/deploy.sh`)

Server: systemd `rwsys` (env `/etc/rwsys/env`, DB `/var/lib/rwsys/rwsys.db`), Nginx `/etc/nginx/sites-available/rwsys.my.id`,
coturn `/etc/turnserver.conf` (secret `/etc/rwsys/turn_secret`), static `/var/www/rwsys`.

Deploy dari mesin dev: `rsync -az --exclude node_modules --exclude dist --exclude .git --exclude public/mediapipe --exclude public/models ./ root@149.41.195.68:/opt/rwsys/ && ssh root@149.41.195.68 /opt/rwsys/deploy.sh`
