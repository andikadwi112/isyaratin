#!/bin/bash
# Deploy di server: build frontend, pra-kompres aset, publikasikan, pasang config Nginx, restart API.
set -euo pipefail
cd /opt/rwsys

# 1) dependensi persis sesuai lockfile
(cd server && npm ci --omit=dev --no-audit --no-fund --silent)
(cd web && npm ci --no-audit --no-fund --silent && npm run build --silent)

# 2) gzip_static: Nginx kirim .gz yang sudah jadi, tanpa kompres ulang tiap request
find web/dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.wasm' -o -name '*.json' \) -size +1k -exec gzip -kf -9 {} \;
# brotli_static: ±15-25% lebih kecil dari gzip (dipakai bila modul brotli aktif)
if command -v brotli >/dev/null; then
  find web/dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.wasm' -o -name '*.json' \) -size +1k -exec brotli -kf -q 11 {} \;
fi

# 3) publikasikan: file non-aset disinkron penuh (hapus sisa .gz basi);
#    aset ber-hash lama disimpan 2 hari agar tab yang masih terbuka tidak rusak
mkdir -p /var/www/rwsys
rsync -a --delete --exclude 'assets/' web/dist/ /var/www/rwsys/
rsync -a web/dist/assets/ /var/www/rwsys/assets/
find /var/www/rwsys/assets -type f -mtime +2 -delete 2>/dev/null || true

# 4) config Nginx dari repo
install -m 644 ops/nginx-main.conf /etc/nginx/nginx.conf
install -d /etc/nginx/sites-available /etc/nginx/sites-enabled /etc/nginx/snippets /etc/nginx/modules-isy /etc/nginx/modules-isy-http
install -m 644 ops/nginx-rwsys.conf /etc/nginx/sites-available/rwsys.my.id
ln -sf /etc/nginx/sites-available/rwsys.my.id /etc/nginx/sites-enabled/rwsys.my.id
install -m 644 ops/nginx-tuning.conf /etc/nginx/conf.d/00-rwsys-tuning.conf
install -m 644 ops/nginx-security.conf /etc/nginx/snippets/rwsys-sec.conf
install -m 644 ops/nginx-proxy.conf /etc/nginx/snippets/rwsys-proxy.conf
install -m 755 ops/nginx-isy-modules.sh /usr/local/sbin/nginx-isy-modules
# modul tambahan hanya diaktifkan bila sudah dibangun untuk versi nginx yang terpasang
NV=$(nginx -v 2>&1 | sed -n 's|.*nginx/\([0-9.]*\).*|\1|p')
if [ "$(cat /usr/lib/nginx/modules/.isy-version 2>/dev/null)" = "$NV" ]; then
  install -m 644 ops/nginx-modules-load.conf /etc/nginx/modules-isy/load.conf
  install -m 644 ops/nginx-modules-http.conf /etc/nginx/modules-isy-http/extras.conf
fi
nginx -t -q

# 5) restart API (panggilan aktif akan tersambung ulang otomatis) & cek kesehatan
systemctl restart rwsys
for i in $(seq 1 20); do
  curl -fs -o /dev/null http://127.0.0.1:8080/api/health && break
  sleep 0.5
  [ "$i" = 20 ] && { echo "API tidak sehat setelah restart"; journalctl -u rwsys -n 30 --no-pager; exit 1; }
done
systemctl reload nginx   # juga mengosongkan open_file_cache agar index.html baru langsung tersaji
echo "deploy OK"
