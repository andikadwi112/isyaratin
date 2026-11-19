# Isyaratin (RWSYS)

Video call dua arah BISINDO ⇄ suara — https://rwsys.my.id. Konsep lengkap: `docs/KONSEP-APLIKASI.txt`.

- `server/` Node 24: API + WebSocket signaling + SQLite (`node:sqlite`)
- `web/` React + Vite + MediaPipe; pengenal isyarat di `web/src/lib/recognizer.ts`
- `tests/` e2e (Playwright, 2 browser) & uji pengenal (data sintetis)
- `deploy.sh` dijalankan di server (`/opt/rwsys/deploy.sh`)

Server: systemd `rwsys` (env `/etc/rwsys/env`, DB `/var/lib/rwsys/rwsys.db`), Nginx `/etc/nginx/sites-available/rwsys.my.id`,
coturn `/etc/turnserver.conf` (secret `/etc/rwsys/turn_secret`), static `/var/www/rwsys`.

Deploy dari mesin dev: `rsync -az --exclude node_modules --exclude dist --exclude .git --exclude public/mediapipe --exclude public/models ./ root@149.41.195.68:/opt/rwsys/ && ssh root@149.41.195.68 /opt/rwsys/deploy.sh`

## Nginx (sejak 2026-11-19)
- nginx.org **mainline** (repo `/etc/apt/sources.list.d/nginx.list`, pin 900), ikut unattended-upgrades (`nginx:stable`).
- Modul tambahan (headers-more → tanpa header `Server`; brotli + `.br` statis) dibangun dari source terverifikasi
  di `/usr/local/src/ngx`. Hook apt `/etc/apt/apt.conf.d/99nginx-isy-modules` → `/usr/local/sbin/nginx-isy-modules`
  membangun ulang modul setiap nginx diperbarui; bila gagal, modul dinonaktifkan (nginx tetap jalan). Log: `/var/log/nginx-isy-modules.log`.
- Konfigurasi: `ops/nginx-main.conf`, `ops/nginx-modules-*.conf`, `ops/nginx-rwsys.conf`, sandbox systemd `ops/nginx-systemd-hardening.conf`.
- HTTP/3 sengaja dimatikan (unduhan model AI sempat macet lewat QUIC); `Alt-Svc: clear`.
- Rollback ke nginx Ubuntu 1.18: `/root/backup-nginx/rollback.sh`.
- Sertifikat diperpanjang dengan certbot **webroot** (`/var/www/html`).
