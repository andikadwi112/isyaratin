#!/bin/bash
# Deploy di server: build frontend, pra-kompres aset, publikasikan, restart API.
set -euo pipefail
cd /opt/rwsys/server && npm install --omit=dev --no-audit --no-fund --silent
cd /opt/rwsys/web && npm install --no-audit --no-fund --silent && npm run build --silent
# gzip_static: Nginx langsung kirim .gz tanpa kompres ulang tiap request
find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.wasm' -o -name '*.json' \) -size +1k -exec gzip -kf -9 {} \;
mkdir -p /var/www/rwsys
rsync -a --delay-updates dist/ /var/www/rwsys/
# hapus aset build lama (>1 hari) agar tab yang masih terbuka tidak langsung rusak
find /var/www/rwsys/assets -type f -mtime +1 -delete 2>/dev/null || true
systemctl restart rwsys
systemctl reload nginx   # kosongkan open_file_cache agar index.html baru langsung tersaji
echo "deploy OK"
