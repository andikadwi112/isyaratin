#!/bin/sh
install -o turnserver -g turnserver -m 600 /etc/letsencrypt/live/rwsys.my.id/fullchain.pem /etc/coturn/certs/fullchain.pem
install -o turnserver -g turnserver -m 600 /etc/letsencrypt/live/rwsys.my.id/privkey.pem /etc/coturn/certs/privkey.pem
systemctl restart coturn 2>/dev/null || true
