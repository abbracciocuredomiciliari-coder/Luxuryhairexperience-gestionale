#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# Setup una tantum del VPS Aruba per Luxury Hair Experience
# Ubuntu 22.04/24.04 — installa Node 20, MongoDB, PM2, nginx, certbot.
# Si rilancia senza danni (idempotente).
#
# Uso:  bash setup-server.sh <DOMINIO>
# Es:   bash setup-server.sh luxuryhairexperience.it
# ═══════════════════════════════════════════════════════════════════════
set -euo pipefail

DOMAIN="${1:-}"
APP_DIR=/var/www/luxury-backend
echo "==> Setup Luxury su $(lsb_release -ds 2>/dev/null || echo 'Linux') — dominio: ${DOMAIN:-'(non ancora impostato)'}"

# ── 1. Pacchetti base ───────────────────────────────────────────────────
apt-get update -y
apt-get install -y curl gnupg ca-certificates nginx ufw

# ── 2. Node.js 20 LTS ───────────────────────────────────────────────────
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]; then
  echo "==> Installo Node.js 20..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
echo "    node $(node -v) · npm $(npm -v)"

# ── 3. Swap (VPS 1 GB RAM: senza swap MongoDB+Node vanno in OOM) ────────
if ! swapon --show | grep -q swapfile; then
  echo "==> Creo swap 2 GB (RAM 1 GB: necessaria per MongoDB)..."
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10 >/dev/null
  grep -q 'vm.swappiness' /etc/sysctl.conf || echo 'vm.swappiness=10' >> /etc/sysctl.conf
fi
free -h | grep -i swap

# ── 4. MongoDB (repo ufficiale, cache ridotta per 1 GB RAM) ─────────────
if ! command -v mongod >/dev/null && ! systemctl list-unit-files | grep -q mongod; then
  echo "==> Installo MongoDB..."
  CODENAME="$(lsb_release -cs)"
  curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | gpg --dearmor -o /usr/share/keyrings/mongodb-server-8.0.gpg
  case "$CODENAME" in
    noble)  REPO="noble"  ;;
    jammy)  REPO="jammy"  ;;
    *)      REPO="jammy"  ;;
  esac
  echo "deb [ signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu ${REPO}/mongodb-org/8.0 multiverse" \
    > /etc/apt/sources.list.d/mongodb-org-8.0.list
  apt-get update -y
  apt-get install -y mongodb-org
fi
# Cache WiredTiger contenuta: su 1 GB RAM il default (~0.5 GB) lascia troppo poco
if ! grep -q 'wiredTigerCacheSizeGB' /etc/mongod.conf; then
  sed -i 's/^storage:/storage:\n  wiredTiger:\n    engineConfig:\n      cacheSizeGB: 0.25/' /etc/mongod.conf
fi
systemctl enable --now mongod
sleep 2
mongod --version | head -1

# ── 4. PM2 ──────────────────────────────────────────────────────────────
command -v pm2 >/dev/null || npm install -g pm2
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

# ── 5. Struttura app + .env produzione (non sovrascrive se esiste) ──────
mkdir -p "$APP_DIR/backend" "$APP_DIR/frontend"
if [ ! -f "$APP_DIR/backend/.env" ]; then
  JWT=$(openssl rand -hex 32)
  cat > "$APP_DIR/backend/.env" <<ENVEOF
PORT=4100
MONGODB_URI=mongodb://127.0.0.1:27017/luxury_gestionale
JWT_SECRET=${JWT}
ADMIN_PASSWORD=$(openssl rand -hex 6)
CORS_ORIGINS=${DOMAIN:+https://${DOMAIN}}
PUBLIC_SITE_URL=${DOMAIN:+https://${DOMAIN}}
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=Luxury Hair Experience <info@luxuryhairexperience.it>
ENVEOF
  echo "    .env produzione creato (ADMIN_PASSWORD generata — vedi file sul server)"
else
  echo "    .env esistente — non toccato"
fi

# ── 6. nginx ─────────────────────────────────────────────────────────────
cat > /etc/nginx/sites-available/luxury <<NGXEOF
server {
    listen 80;
    server_name ${DOMAIN:-_};

    root ${APP_DIR}/frontend/dist;
    index index.html;

    # API backend luxury
    location /api/ {
        proxy_pass http://127.0.0.1:4100;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        client_max_body_size 60m;
    }

    # Media caricati dal gestionale (foto/video sito)
    location /uploads/ {
        proxy_pass http://127.0.0.1:4100;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        expires 30d;
    }

    # SPA: tutto il resto → index.html
    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
NGXEOF
ln -sf /etc/nginx/sites-available/luxury /etc/nginx/sites-enabled/luxury
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

# ── 7. Firewall ──────────────────────────────────────────────────────────
ufw allow 22/tcp >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true

# ── 8. HTTPS (solo se il dominio è passato e punta già qui) ─────────────
if [ -n "$DOMAIN" ]; then
  if ! command -v certbot >/dev/null; then
    apt-get install -y certbot python3-certbot-nginx
  fi
  echo "==> Certbot per ${DOMAIN} (richiede il DNS già puntato su questo server)"
  certbot --nginx -d "$DOMAIN" -d "www.${DOMAIN}" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
    || echo "⚠ Certbot fallito (DNS non ancora propagato?): rilancia 'certbot --nginx -d ${DOMAIN} -d www.${DOMAIN}' dopo che il dominio punta qui"
fi

echo ""
echo "✅ Setup completato. Prossimi passi:"
echo "   1. Lancia il deploy dal PC (deploy.cjs) — carica codice + build"
echo "   2. Il primo deploy esegue anche il seed (admin + listino)"
echo "   3. Password admin iniziale: ${APP_DIR}/backend/.env → ADMIN_PASSWORD"
