# Deployment Guide

This guide covers deploying CarGPT to various environments.

## Table of Contents

1. [Local Development](#local-development)
2. [Enabling the Car Catalog (optional)](#enabling-the-car-catalog-optional)
3. [Production Server (Linux)](#production-server-linux)
4. [Reverse Proxy Setup](#reverse-proxy-setup)
5. [Security Considerations](#security-considerations)

---

## Local Development

Already covered in main README.md. Quick recap:

```bash
# Install Ollama and sign in for the default cloud base model (gpt-oss:120b-cloud)
ollama signin

# Optional: fully local setup instead of the cloud default
# Set OLLAMA_MODEL=ministral-3:3b in apps/server/.env and pull the model:
# ollama pull ministral-3:3b

# Local decision models (judge + image verification)
ollama pull d3:2b

# Start Ollama
ollama serve

# Install dependencies
npm install

# Optional but recommended: build the local car catalog
npm run catalog:all

# Start development
npm run dev
```

---

## Enabling the Car Catalog (optional)

The catalog is a local SQLite database built from pinned open datasets (8,747 models, 450 makes, used/new median prices). It is **generated, not committed**, so every environment builds it once:

```bash
# From the repository root — downloads ~200 MB of sources on the first run
npm run catalog:all
# Output: apps/server/data/catalog/catalog.sqlite (~4.6 MB)
```

Configure `apps/server/.env` and restart the server:

```bash
CATALOG_MODE=tool          # default when unset; off disables, prompt pre-injects candidates
# CATALOG_DB_PATH=         # optional override; defaults to apps/server/data/catalog/catalog.sqlite
```

- **Production**: run `npm run catalog:all` on the host after `npm ci` (or copy only `apps/server/data/catalog/catalog.sqlite` from a build machine — `raw/` and `models.json` are not needed at runtime). The build needs devDependencies (e.g. `hyparquet`), so `npm ci --omit=dev` is not enough, and `catalog:build` runs with `--max-old-space-size=6144`; on small hosts build elsewhere and copy the SQLite file. Make sure the service user can read it, e.g. `sudo chown www-data:www-data apps/server/data/catalog/catalog.sqlite`. The default path is resolved from the server module, so the systemd `WorkingDirectory` does not change where it looks.
- **Missing database**: the server starts normally, logs a message on first use (an info from `CatalogService` and a warning from the suggestion step when the mode is `tool` or `prompt`) and the pipeline falls back to the model's own knowledge (same behaviour as `CATALOG_MODE=off`).
- **Rebuilding and mode changes**: `npm run catalog:all` replaces the database atomically, so rebuilding while the server runs is safe; however the server opens the file lazily once and caches the handle (including a failed open) for the process lifetime, so restart `cargpt` to pick up a new or newly built database. Changing `CATALOG_MODE` (unknown values fall back to `tool`) or `CATALOG_DB_PATH` also requires a restart. The SQLite file is opened read-only.

See [`apps/server/data/catalog/README.md`](../apps/server/data/catalog/README.md) for schema, sources, licences and the `ab:catalog` comparison harness (`cd apps/server && npm run ab:catalog -- --arms off,prompt,tool --queries family-budget-it`; requires the judge model, e.g. `d3:2b`).

---

## Production Server (Linux)

### Prerequisites

- Ubuntu 20.04+ or similar Linux distribution
- Node.js 24.15+
- Ollama 0.40.9+
- Root or sudo access

### Step 1: Install Dependencies

```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Node.js 24.15+
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs

# Verify installation
node --version
npm --version

# Install Ollama
curl -fsSL https://ollama.ai/install.sh | sh

# Sign in for the default cloud base model (gpt-oss:120b-cloud)
ollama signin

# Optional: fully local fallback instead of the cloud default
# ollama pull ministral-3:3b

# Local decision models (judge + image verification)
ollama pull d3:2b
```

### Step 2: Setup Application

```bash
# Create app directory
sudo mkdir -p /var/www/cargpt
sudo chown $USER:$USER /var/www/cargpt

# Clone the repository
git clone https://github.com/lucapalomba/CarGPT.git /var/www/cargpt
cd /var/www/cargpt

# Install dependencies and build the server (emits apps/server/dist/server.js)
npm ci
npm run build -w server

# Create environment file for the server
cat > apps/server/.env << 'EOF'
PORT=3000
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=gpt-oss:120b-cloud
OLLAMA_KEEP_ALIVE=30m
OLLAMA_MODEL_DECISION_JUDGE=d3:2b
OLLAMA_MODEL_DECISION_VISION=d3:2b
CAROUSEL_IMAGES_LENGTH=1
NODE_ENV=production
ALLOWED_ORIGINS=https://cargpt.yourdomain.com
SEQUENTIAL_PROMISE_EXECUTION=false
CATALOG_MODE=tool
# CATALOG_DB_PATH=/var/www/cargpt/apps/server/data/catalog/catalog.sqlite
EOF
```

Build or copy the catalog database into `apps/server/data/catalog/catalog.sqlite` (see [Enabling the Car Catalog](#enabling-the-car-catalog-optional)); on the host, from the repository root:

```bash
npm run catalog:all
```

`ALLOWED_ORIGINS` is mandatory in production (when `APP_ENV` or `NODE_ENV` is `production`): the server fails at startup when it is unset, instead of silently falling back to `http://localhost:3000`. Replace it with the public origin of your SPA. For a fully local server, set `OLLAMA_MODEL=ministral-3:3b` and pull the model with `ollama pull ministral-3:3b`.

The Express server only serves the REST API under `/api` (plus Swagger UI at `/api-docs` outside production). Build and host the SPA from `apps/web/dist` on a static host or via nginx, and point `ALLOWED_ORIGINS` at that SPA origin.

### Step 3: Setup Systemd Service

Create Ollama service:

```bash
sudo nano /etc/systemd/system/ollama.service
```

```ini
[Unit]
Description=Ollama Service
After=network.target

[Service]
Type=simple
User=ollama
Group=ollama
ExecStart=/usr/local/bin/ollama serve
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

Create CarGPT service:

```bash
sudo nano /etc/systemd/system/cargpt.service
```

```ini
[Unit]
Description=CarGPT Application
After=network.target ollama.service
Requires=ollama.service

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/cargpt/apps/server
EnvironmentFile=/var/www/cargpt/apps/server/.env
ExecStart=/usr/bin/node dist/server.js
Restart=always
RestartSec=10
StandardOutput=syslog
StandardError=syslog
SyslogIdentifier=cargpt

[Install]
WantedBy=multi-user.target
```

If Ollama runs under the `ollama` service user, sign in once as that user so the cloud credentials are visible to the service: `sudo -u ollama ollama signin`.

Enable and start services:

```bash
sudo systemctl daemon-reload
sudo systemctl enable ollama
sudo systemctl enable cargpt
sudo systemctl start ollama
sudo systemctl start cargpt

# Check status
sudo systemctl status ollama
sudo systemctl status cargpt
```

---

## Reverse Proxy Setup

### Nginx

Install Nginx:

```bash
sudo apt install nginx
```

Create config:

```bash
sudo nano /etc/nginx/sites-available/cargpt
```

```nginx
server {
    listen 80;
    server_name cargpt.yourdomain.com;

    # Redirect to HTTPS
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name cargpt.yourdomain.com;

    # SSL certificates (use certbot)
    ssl_certificate /etc/letsencrypt/live/cargpt.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/cargpt.yourdomain.com/privkey.pem;

    # SSL configuration
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    ssl_ciphers ECDHE-RSA-AES256-GCM-SHA512:DHE-RSA-AES256-GCM-SHA512:ECDHE-RSA-AES256-GCM-SHA384:DHE-RSA-AES256-GCM-SHA384;

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "no-referrer-when-downgrade" always;

    # Proxy settings
    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;

        # Timeouts for Ollama responses
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }

# Logging
    access_log /var/log/nginx/cargpt-access.log;
    error_log /var/log/nginx/cargpt-error.log;
    
    # Seq Logging (if using Seq)
    location /seq {
        proxy_pass http://localhost:5341;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable site:

```bash
sudo ln -s /etc/nginx/sites-available/cargpt /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### Get SSL Certificate (Let's Encrypt)

```bash
# Install certbot
sudo apt install certbot python3-certbot-nginx

# Get certificate
sudo certbot --nginx -d cargpt.yourdomain.com

# Auto-renewal is configured automatically
sudo certbot renew --dry-run
```

### Caddy (Alternative - Simpler)

Install Caddy:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install caddy
```

Create Caddyfile:

```bash
sudo nano /etc/caddy/Caddyfile
```

```caddy
cargpt.yourdomain.com {
    reverse_proxy localhost:3000
    
    # Automatic HTTPS!
    encode gzip
    
    # Security headers
    header {
        X-Frame-Options "SAMEORIGIN"
        X-Content-Type-Options "nosniff"
        X-XSS-Protection "1; mode=block"
    }
}
```

Reload Caddy:

```bash
sudo systemctl reload caddy
```

---

## Security Considerations

### Environment Variables

Never commit `.env` file. Use environment variables:

```bash
# In production (ALLOWED_ORIGINS is required; startup fails without it)
export NODE_ENV=production
export ALLOWED_ORIGINS=https://cargpt.yourdomain.com
```

### Firewall

```bash
# Allow only necessary ports
sudo ufw allow 22    # SSH
sudo ufw allow 80    # HTTP
sudo ufw allow 443   # HTTPS
sudo ufw enable
```

### Rate Limiting

Rate limiting is built into the server (`apps/server/src/middleware/rateLimiter.ts`) using `express-rate-limit` and `express-slow-down`; there is nothing to add to `server.ts`. Limits are configured through the `RATE_LIMIT_*` environment variables (start from `apps/server/.env.example` or the configuration table in the [README](../README.md)), and `RATE_LIMIT_ENABLED=false` disables them entirely. AI requests are also serialized through the Ollama queue (`OLLAMA_QUEUE_*`). See [RATE_LIMITING.md](RATE_LIMITING.md) for the defaults.

### Monitoring

The systemd service above is the recommended process manager. If you prefer PM2:

```bash
npm install -g pm2

# Start the built server from the apps/server directory
pm2 start dist/server.js --name cargpt --cwd /var/www/cargpt/apps/server

# Setup startup script
pm2 startup
pm2 save

# Monitor
pm2 status
pm2 logs cargpt
pm2 monit
```

---

## Troubleshooting

### Ollama Not Starting

```bash
# Check logs
sudo journalctl -u ollama -f

# Verify installation
which ollama
ollama --version

# Test manually
ollama serve
```

### Catalog Not Being Used

```bash
# Build the database if it is missing (from the repository root)
cd /var/www/cargpt
npm run catalog:all
ls -lh apps/server/data/catalog/catalog.sqlite
sudo chown www-data:www-data apps/server/data/catalog/catalog.sqlite

# Check CATALOG_MODE (tool or prompt enables it, off disables it)
grep CATALOG_MODE /var/www/cargpt/apps/server/.env

# After building the database or editing .env, restart the service
# (the database handle, including a failed open, is cached for the process lifetime)
sudo systemctl restart cargpt
```

In production winston logs go to Seq (`SEQ_URL`, by default `http://localhost:5341`), not to the console/journal; check Seq for `Catalog database not found — catalog features disabled` (emitted at info level only when `CATALOG_MODE` is `tool` or `prompt`). If present, the path configured in `CATALOG_DB_PATH` (or the default `apps/server/data/catalog/catalog.sqlite`) does not exist or is not readable by the service user.

### Application Not Accessible

```bash
# Check if running
sudo systemctl status cargpt

# Check logs
sudo journalctl -u cargpt -f

# Check port
sudo netstat -tulpn | grep 3000

# Test locally
curl http://localhost:3000/api/health
```

### SSL Certificate Issues

```bash
# Check certificate
sudo certbot certificates

# Renew manually
sudo certbot renew --force-renewal

# Check Nginx config
sudo nginx -t
```

---

## Performance Tuning

### Ollama Optimization

```bash
# Use GPU if available (NVIDIA)
# Ollama automatically uses GPU if detected

# Check GPU usage
nvidia-smi
```

### Node.js Optimization

Request bodies are capped at `100kb` in `apps/server/server.ts`; raise that limit there if a deployment needs larger payloads.

### Nginx Caching (Optional)

```nginx
# Add to nginx config
proxy_cache_path /var/cache/nginx levels=1:2 keys_zone=my_cache:10m max_size=1g inactive=60m;

location / {
    proxy_cache my_cache;
    proxy_cache_valid 200 60m;
    # ... rest of config
}
```

---

For more help, see [CONTRIBUTING.md](../CONTRIBUTING.md) or open an issue on GitHub.
