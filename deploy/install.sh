#!/usr/bin/env bash
# Avtopark web: VPS'ga o'rnatish / yangilash (Ubuntu yoki Debian).
# Ishlatish: sudo bash install.sh avtopark-web.tar.gz [domen]
#
# Serverdagi boshqa ilovalarga tegmaydi:
#  - tizimdagi Node.js'ni almashtirmaydi (kerak bo'lsa alohida /opt/avtopark/node ga qo'yadi);
#  - boshqa nginx saytlarini o'chirmaydi va o'zgartirmaydi;
#  - band portlarni ishlatmaydi (bo'sh portni o'zi tanlaydi);
#  - nginx sozlamasi xato bo'lsa, o'z faylini olib tashlab, nginx'ni avvalgi holida qoldiradi.
# Tanlangan portlar /etc/avtopark.env da saqlanadi va yangilashda o'sha qiymatlar ishlatiladi.
set -euo pipefail

PKG="${1:?tar.gz fayl manzilini bering}"
DOMAIN="${2:-}"
APP_DIR=/opt/avtopark
DATA_DIR=/var/lib/avtopark
ENV_FILE=/etc/avtopark.env
SITE=/etc/nginx/sites-available/avtopark

[ "$(id -u)" -eq 0 ] || { echo "root yoki sudo bilan ishga tushiring"; exit 1; }
[ -f "$PKG" ] || { echo "Fayl topilmadi: $PKG"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

# Oldingi o'rnatishdagi portlar (yangilashda o'zgarmasin)
APP_PORT=""; HTTP_PORT=""
# shellcheck disable=SC1090
[ -f "$ENV_FILE" ] && . "$ENV_FILE"

port_busy() { ss -Hltn "( sport = :$1 )" 2>/dev/null | grep -q .; }
port_owner() { ss -Hltnp "( sport = :$1 )" 2>/dev/null | grep -o 'users:(("[^"]*' | head -1 | sed 's/users:(("//'; }

command -v ss >/dev/null 2>&1 || { apt-get update -y; apt-get install -y iproute2; }
command -v curl >/dev/null 2>&1 || { apt-get update -y; apt-get install -y curl ca-certificates; }

# ---------- Node.js (tizimdagisiga tegmaymiz) ----------
NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  OK=$(node -e 'const [a,b]=process.versions.node.split(".").map(Number);console.log(a>22||(a===22&&b>=13)?"ok":"old")' 2>/dev/null || echo old)
  [ "$OK" = "ok" ] && NODE_BIN=$(command -v node)
fi
if [ -z "$NODE_BIN" ]; then
  if [ -x "$APP_DIR/node/bin/node" ]; then
    NODE_BIN="$APP_DIR/node/bin/node"
  else
    echo ">> Avtopark uchun alohida Node.js 22 yuklanmoqda (tizimdagi Node o'zgarmaydi)"
    case "$(uname -m)" in
      x86_64) ARCH=x64 ;; aarch64|arm64) ARCH=arm64 ;; *) echo "Noma'lum protsessor: $(uname -m)"; exit 1 ;;
    esac
    BASE=https://nodejs.org/dist/latest-v22.x
    TARBALL=$(curl -fsSL "$BASE/SHASUMS256.txt" | awk '{print $2}' | grep "linux-$ARCH.tar.xz$" | head -1)
    [ -n "$TARBALL" ] || { echo "Node.js yuklab bo'lmadi"; exit 1; }
    command -v xz >/dev/null 2>&1 || apt-get install -y xz-utils
    TMP=$(mktemp -d)
    curl -fsSL "$BASE/$TARBALL" -o "$TMP/$TARBALL"
    (cd "$TMP" && curl -fsSL "$BASE/SHASUMS256.txt" | grep " $TARBALL\$" | sha256sum -c -)
    mkdir -p "$APP_DIR/node"
    tar -xJf "$TMP/$TARBALL" -C "$APP_DIR/node" --strip-components=1
    rm -rf "$TMP"
    NODE_BIN="$APP_DIR/node/bin/node"
  fi
fi
echo ">> Node: $NODE_BIN ($("$NODE_BIN" -v))"

# ---------- Dastur porti (faqat 127.0.0.1 ichida) ----------
if [ -z "$APP_PORT" ]; then
  APP_PORT=3000
  while port_busy "$APP_PORT"; do APP_PORT=$((APP_PORT + 1)); done
fi

# ---------- Fayllar ----------
id avtopark >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin avtopark
mkdir -p "$APP_DIR" "$DATA_DIR"
chown avtopark:avtopark "$DATA_DIR"
chmod 750 "$DATA_DIR"

echo ">> Dastur fayllari yangilanmoqda"
if [ -f "$DATA_DIR/avtopark.db" ]; then
  # To'liq nusxa: WAL ichidagi oxirgi o'zgarishlar ham kirishi uchun VACUUM INTO
  mkdir -p "$DATA_DIR/backups"
  BK="$DATA_DIR/backups/avtopark-$(date +%Y-%m-%d_%H%M)-yangilashdan-oldin.db"
  rm -f "$BK"
  "$NODE_BIN" --disable-warning=ExperimentalWarning -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]);d.exec("PRAGMA busy_timeout=5000");d.exec("VACUUM INTO \x27"+process.argv[2].replace(/\x27/g,"\x27\x27")+"\x27");d.close()' "$DATA_DIR/avtopark.db" "$BK" \
    || { echo "!! Zaxira nusxa olinmadi, yangilash to'xtatildi"; exit 1; }
  chown -R avtopark:avtopark "$DATA_DIR/backups"
  echo ">> Zaxira: $BK ($(du -h "$BK" | cut -f1))"
fi
rm -rf "$APP_DIR/server.new"
mkdir -p "$APP_DIR/server.new"
tar -xzf "$PKG" -C "$APP_DIR/server.new"
rm -rf "$APP_DIR/server.old"
[ -d "$APP_DIR/server" ] && mv "$APP_DIR/server" "$APP_DIR/server.old"
mv "$APP_DIR/server.new" "$APP_DIR/server"
chown -R root:root "$APP_DIR/server"

cat > /etc/systemd/system/avtopark.service <<UNIT
[Unit]
Description=Avtopark web
After=network.target

[Service]
User=avtopark
Group=avtopark
WorkingDirectory=$APP_DIR/server
Environment=NODE_ENV=production
Environment=AVTOPARK_DATA=$DATA_DIR
Environment=PORT=$APP_PORT
Environment=HOST=127.0.0.1
ExecStart=$NODE_BIN --disable-warning=ExperimentalWarning src/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA_DIR
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable avtopark >/dev/null
systemctl restart avtopark

UP=0
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then UP=1; break; fi
  sleep 1
done
if [ "$UP" != 1 ]; then
  echo "!! Dastur ishga tushmadi. Jurnal:"
  journalctl -u avtopark -n 30 --no-pager || true
  exit 1
fi

# ---------- Tashqi kirish (nginx) ----------
NGINX_NEW=0
if ! command -v nginx >/dev/null 2>&1; then
  if port_busy 80 && [ -z "$HTTP_PORT" ]; then
    echo ">> 80-port boshqa dastur ($(port_owner 80)) tomonidan band, nginx 8080 da ishlaydi"
  fi
  echo ">> nginx o'rnatilmoqda"
  # 80-port band bo'lsa, o'rnatish paytida nginx ishga tushmasligi uchun
  if port_busy 80; then
    mkdir -p /usr/sbin && printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d && chmod +x /usr/sbin/policy-rc.d
    apt-get update -y; apt-get install -y nginx
    rm -f /usr/sbin/policy-rc.d
    rm -f /etc/nginx/sites-enabled/default
  else
    apt-get update -y; apt-get install -y nginx
  fi
  NGINX_NEW=1
fi

if [ -z "$HTTP_PORT" ]; then
  OWNER80=$(port_owner 80 || true)
  OTHER_SITES=$(ls /etc/nginx/sites-enabled 2>/dev/null | grep -v -x -e avtopark -e default || true)
  if [ -n "$DOMAIN" ] && { [ -z "$OWNER80" ] || [ "$OWNER80" = "nginx" ]; }; then
    HTTP_PORT=80            # domen bo'yicha ajratiladi, boshqa saytlarga tegmaydi
  elif [ -z "$OWNER80" ] || { [ "$NGINX_NEW" = 1 ] && [ "$OWNER80" = "nginx" ]; } \
       || { [ "$OWNER80" = "nginx" ] && [ -z "$OTHER_SITES" ] && [ ! -e /etc/nginx/sites-enabled/default ] \
            && ! grep -Rqs 'listen' /etc/nginx/conf.d; }; then
    HTTP_PORT=80            # serverda boshqa sayt yo'q
  else
    HTTP_PORT=8080          # 80-port boshqa sayt bilan band: unga tegmaymiz
    while port_busy "$HTTP_PORT" && [ "$(port_owner "$HTTP_PORT")" != "nginx" ]; do HTTP_PORT=$((HTTP_PORT + 1)); done
  fi
fi

SERVER_NAME="${DOMAIN:-_}"
cat > "$SITE" <<NGINX
server {
    listen $HTTP_PORT;
    listen [::]:$HTTP_PORT;
    server_name $SERVER_NAME;
    client_max_body_size 500m;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    location / {
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }
}
NGINX
ln -sf "$SITE" /etc/nginx/sites-enabled/avtopark

if ! nginx -t; then
  echo "!! nginx sozlamasi xato. Avtopark sayti olib tashlandi, boshqa saytlar avvalgidek ishlayveradi."
  rm -f /etc/nginx/sites-enabled/avtopark
  exit 1
fi
if systemctl is-active --quiet nginx; then systemctl reload nginx; else systemctl start nginx; fi

cat > "$ENV_FILE" <<ENV
APP_PORT=$APP_PORT
HTTP_PORT=$HTTP_PORT
ENV

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "$HTTP_PORT/tcp" >/dev/null || true
  [ -n "$DOMAIN" ] && ufw allow 443/tcp >/dev/null || true
fi

if [ -n "$DOMAIN" ] && [ "$HTTP_PORT" = 80 ]; then
  echo ">> HTTPS sertifikati ($DOMAIN)"
  command -v certbot >/dev/null 2>&1 || apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
    || echo "!! Sertifikat olinmadi: domen shu serverga yo'naltirilganini tekshiring"
fi

rm -rf "$APP_DIR/server.old"
IP=$(hostname -I | awk '{print $1}')
echo ">> TAYYOR. Dastur ishlayapti."
if [ -n "$DOMAIN" ] && [ "$HTTP_PORT" = 80 ]; then echo "   Manzil: https://$DOMAIN"
elif [ "$HTTP_PORT" = 80 ]; then echo "   Manzil: http://$IP"
else echo "   Manzil: http://$IP:$HTTP_PORT   (80-port boshqa saytingizda qoldi)"
fi
