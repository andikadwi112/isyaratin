# Konfigurasi server rwsys.my.id

Ubuntu 22.04, 2 vCPU / 3,6 GB RAM, di belakang NAT 1:1 (IP privat 10.11.29.226 → publik 149.41.195.68).
**Rahasia tidak disimpan di repo** — berkas berisi `GANTI_SAYA` / `GANTI_DENGAN_...` harus diisi di server.

| Berkas di repo | Lokasi di server |
|---|---|
| `../nginx-main.conf` | `/etc/nginx/nginx.conf` (nginx.org mainline) |
| `../nginx-rwsys.conf` | `/etc/nginx/sites-available/rwsys.my.id` (+ symlink di `sites-enabled`) |
| `../nginx-tuning.conf` | `/etc/nginx/conf.d/00-rwsys-tuning.conf` |
| `../nginx-security.conf`, `../nginx-proxy.conf` | `/etc/nginx/snippets/rwsys-sec.conf`, `rwsys-proxy.conf` |
| `../nginx-modules-load.conf`, `../nginx-modules-http.conf` | `/etc/nginx/modules-isy/load.conf`, `/etc/nginx/modules-isy-http/extras.conf` |
| `../nginx-isy-modules.sh` | `/usr/local/sbin/nginx-isy-modules` |
| `../nginx-systemd-hardening.conf` | `/etc/systemd/system/nginx.service.d/hardening.conf` |
| `apt-nginx.list`, `apt-preferences-99nginx` | `/etc/apt/sources.list.d/nginx.list`, `/etc/apt/preferences.d/99nginx` |
| `apt-99nginx-isy-modules` | `/etc/apt/apt.conf.d/99nginx-isy-modules` |
| `unattended-upgrades-origins.txt` | baris Allowed-Origins di `/etc/apt/apt.conf.d/50unattended-upgrades` |
| `logrotate-nginx` | `/etc/logrotate.d/nginx` |
| `rwsys.service` | `/etc/systemd/system/rwsys.service` |
| `env.example` | `/etc/rwsys/env` (640 root:rwsys; isi `ADMIN_PASSWORD`) |
| `turnserver.conf` | `/etc/turnserver.conf` (isi secret = isi `/etc/rwsys/turn_secret`) |
| `coturn-override.conf` | `/etc/systemd/system/coturn.service.d/override.conf` |
| `letsencrypt-deploy-coturn.sh`, `letsencrypt-deploy-nginx.sh` | `/etc/letsencrypt/renewal-hooks/deploy/` |
| `sshd-hardening.conf` | `/etc/ssh/sshd_config.d/00-hardening.conf` |
| `fail2ban-jail.local` | `/etc/fail2ban/jail.local` |
| `sysctl-99-rwsys.conf` | `/etc/sysctl.d/99-rwsys.conf` |
| `journald-size.conf` | `/etc/systemd/journald.conf.d/size.conf` |
| `cron-rwsys-backup` | `/etc/cron.d/rwsys-backup` (backup SQLite harian ke `/var/backups/rwsys`, 14 hari) |
| `modprobe-disable-sctp.conf` | `/etc/modprobe.d/disable-sctp.conf` (mitigasi NGINX2Root tahap kernel; jalankan `update-initramfs -u`, berlaku setelah reboot) |
| `ufw-rules.txt` | aturan firewall (jalankan baris per baris; default deny incoming) |

## Membangun ulang server dari nol (ringkas)
1. Paket: `nginx` (repo nginx.org, lihat berkas apt), `coturn`, `certbot`, `ufw`, `fail2ban`, `sqlite3`, `brotli`, build tools (`build-essential libpcre2-dev zlib1g-dev libssl-dev cmake git`) untuk modul nginx.
2. Node.js 24 dari tarball resmi nodejs.org ke `/usr/local`.
3. User sistem: `useradd --system --home /opt/rwsys --shell /usr/sbin/nologin rwsys`; folder `/var/lib/rwsys` (750 rwsys).
4. Secret TURN: `openssl rand -hex 32 > /etc/rwsys/turn_secret` (640 root:rwsys), salin ke `turnserver.conf`.
5. Sertifikat: `certbot certonly --webroot -w /var/www/html -d rwsys.my.id` (pembaruan otomatis memakai webroot).
6. Modul nginx (headers-more, brotli) dibangun dari source terverifikasi di `/usr/local/src/ngx` — lihat `../nginx-isy-modules.sh`.
7. Kode aplikasi di `/opt/rwsys`, lalu `/opt/rwsys/deploy.sh`.
8. Port yang harus terbuka di firewall cloud: 22, 80, 443/tcp, 3478 tcp+udp, 5349/tcp, 49160-49400/udp.
