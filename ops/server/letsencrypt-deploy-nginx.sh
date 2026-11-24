#!/bin/sh
# muat ulang nginx setelah sertifikat diperpanjang agar sertifikat baru langsung dipakai
nginx -t -q && systemctl reload nginx
