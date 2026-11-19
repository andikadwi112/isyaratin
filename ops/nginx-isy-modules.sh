#!/bin/bash
# /usr/local/sbin/nginx-isy-modules
# Menjaga modul tambahan nginx (headers-more, brotli) cocok dengan versi nginx yang terpasang.
# Dipanggil otomatis oleh apt setelah setiap instal/upgrade (lihat /etc/apt/apt.conf.d/99nginx-isy-modules).
# Bila membangun ulang gagal, modul dinonaktifkan agar nginx tetap berjalan dengan konfigurasi inti.
set -uo pipefail
LOG=/var/log/nginx-isy-modules.log
exec >>"$LOG" 2>&1
command -v nginx >/dev/null || exit 0
V=$(nginx -v 2>&1 | sed -n 's|.*nginx/\([0-9.]*\).*|\1|p')
MODDIR=/usr/lib/nginx/modules
MARK=$MODDIR/.isy-version
SRC=/usr/local/src/ngx
[ -n "$V" ] || exit 0
if [ -f "$MARK" ] && [ "$(cat "$MARK")" = "$V" ] && [ -f /etc/nginx/modules-isy/load.conf ]; then exit 0; fi
echo "== $(date -Is) nginx $V: membangun ulang modul (sebelumnya: $(cat "$MARK" 2>/dev/null || echo -))"

disable_modules() {
  echo "!! gagal ($1): modul tambahan dinonaktifkan sementara"
  mv -f /etc/nginx/modules-isy/load.conf /etc/nginx/modules-isy/load.conf.disabled 2>/dev/null
  mv -f /etc/nginx/modules-isy-http/extras.conf /etc/nginx/modules-isy-http/extras.conf.disabled 2>/dev/null
  nginx -t && systemctl restart nginx
  exit 0
}

build() {
  cd "$SRC" || return 1
  [ -f "nginx-$V.tar.gz" ] || curl -fsSLO "https://nginx.org/download/nginx-$V.tar.gz" || return 1
  curl -fsSLO "https://nginx.org/download/nginx-$V.tar.gz.asc" || return 1
  gpg --no-default-keyring --keyring /usr/share/keyrings/nginx-dev.gpg --verify "nginx-$V.tar.gz.asc" "nginx-$V.tar.gz" || return 1
  rm -rf "nginx-$V" && tar xzf "nginx-$V.tar.gz" || return 1
  cd "nginx-$V" || return 1
  ARGS=$(nginx -V 2>&1 | sed -n 's/^configure arguments: //p')
  eval ./configure $ARGS --add-dynamic-module=../headers-more --add-dynamic-module=../ngx_brotli >/dev/null || return 1
  nice make -j"$(nproc)" modules >/dev/null || return 1
  install -m 644 objs/ngx_http_headers_more_filter_module.so objs/ngx_http_brotli_filter_module.so objs/ngx_http_brotli_static_module.so "$MODDIR/" || return 1
}

build || disable_modules "build"
# aktifkan (kembali) modul & uji
[ -f /etc/nginx/modules-isy/load.conf.disabled ] && mv -f /etc/nginx/modules-isy/load.conf.disabled /etc/nginx/modules-isy/load.conf
[ -f /etc/nginx/modules-isy-http/extras.conf.disabled ] && mv -f /etc/nginx/modules-isy-http/extras.conf.disabled /etc/nginx/modules-isy-http/extras.conf
nginx -t || disable_modules "nginx -t"
echo "$V" > "$MARK"
systemctl restart nginx && echo "OK nginx $V dengan modul tambahan"
