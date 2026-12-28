# Docker – Running Einkaufsliste behind an nginx reverse proxy

🌐 English | [Deutsch](README-docker-de.md)

Guide to running the app in containers: the Node app runs in its own container
**internal only** (no host port), with an nginx container in front listening on
ports 80/443 – optionally with TLS, HTTP→HTTPS redirect, and HTTP/2.

```
Browser ──80/443──► nginx (docker/nginx/) ──app:3000──► Node app (src/server.js)
                        │                                    │
                        ├─ TLS certificates: ../certs/       └─ SQLite: ../data/einkaufsliste.sqlite
                        └─ ACME webroot:     ../certbot/www/
```

All Docker files live in the [`docker/`](docker/) directory:

| File | Purpose |
| :--- | :--- |
| [`docker/Dockerfile`](docker/Dockerfile) | App image (`node:24-alpine`, no npm dependencies, runs as the `node` user) |
| [`docker/docker-compose.yml`](docker/docker-compose.yml) | The `app` and `nginx` services |
| [`docker/.env.example`](docker/.env.example) | Configuration template (copy to `docker/.env`) |
| [`docker/nginx/nginx.conf`](docker/nginx/nginx.conf) | Main nginx configuration |
| [`docker/nginx/templates/`](docker/nginx/templates/) | Server blocks for HTTP and HTTPS modes |
| [`docker/nginx/entrypoint.d/10-render-config.sh`](docker/nginx/entrypoint.d/10-render-config.sh) | Automatically selects HTTPS at startup when certificate + key exist, otherwise HTTP-only |
| [`./.dockerignore`](.dockerignore) | Excludes tests, data, certificates, etc. from the app image (located in the repo root = build context) |

> **Paths:** The compose file lives in `docker/`, so relative paths refer to
> `docker/`. Data (`../data`), certificates (`../certs`), and the ACME webroot
> (`../certbot/www`) sit one level up in the repo root. The `.env` file is
> expected at `docker/.env`.

## Prerequisites

- Docker incl. Compose v2 (`docker compose …`). On older installations the
  command is `docker-compose …` – the examples work analogously.
- Using the PWA on smartphones requires **HTTPS** (secure context for
  Web Crypto/service workers, see [README.md](README.md)).

## Running under a subpath

All frontend paths are relative, so the app also works under a subpath behind
another reverse proxy (e.g. `https://example.org/listen/`). The terminating
proxy must strip the subpath prefix before forwarding (standard behaviour,
e.g. nginx `location /listen/ { proxy_pass http://<upstream>/; }`), so the
bundled nginx and the app always see root-relative paths (`/`, `/api/...`).
Share links generated in the UI automatically include the subpath.

## Quick start (HTTP-only, for local testing/LAN)

From the repo root:

```bash
cp docker/.env.example docker/.env   # optional: adjust SERVER_NAME, ports
docker compose -f docker/docker-compose.yml up -d --build
```

The app is then reachable at `http://<host>:80`. As long as no TLS certificates
are provided, nginx runs in HTTP-only mode and prints a corresponding warning
at startup – this is intended.

Status, logs, and health check:

```bash
docker compose -f docker/docker-compose.yml ps        # app must be (healthy)
docker compose -f docker/docker-compose.yml logs -f
curl http://127.0.0.1/api/health                      # -> {"ok":true}
```

If you prefer working inside the `docker/` directory, run `cd docker` and then
use the commands without `-f docker/docker-compose.yml`
(`docker compose up -d --build`, etc.).

## With HTTPS

HTTPS is active as soon as **both** files exist (default paths):
`certs/fullchain.pem` and `certs/privkey.pem` in the repo root. The nginx
container detects them at startup, redirects port 80 to HTTPS (443) (only the
ACME challenge under `/.well-known/acme-challenge/` remains reachable), and
enables HTTP/2 and HSTS. After replacing certificates, restarting the nginx
container is sufficient:

```bash
docker compose -f docker/docker-compose.yml restart nginx
```

### Option A: Own certificates in `certs/`

```bash
mkdir -p certs
cp /path/to/fullchain.pem certs/fullchain.pem
cp /path/to/privkey.pem   certs/privkey.pem
docker compose -f docker/docker-compose.yml up -d   # or restart nginx
```

### Option B: Let's Encrypt with host certbot (webroot)

```bash
mkdir -p certbot/www
sudo certbot certonly --webroot -w "$PWD/certbot/www" -d example.com
```

Then set in `docker/.env` (mount the **whole** `/etc/letsencrypt`, not just
`live/<domain>` – certbot places symlinks to `../../archive/…` there, which
only resolve inside the complete directory):

```ini
CERTS_DIR=/etc/letsencrypt
TLS_CERT_FILE=/etc/letsencrypt/live/example.com/fullchain.pem
TLS_KEY_FILE=/etc/letsencrypt/live/example.com/privkey.pem
```

After every certificate renewal, nginx must be reloaded/restarted to pick up
the new files: `docker compose -f docker/docker-compose.yml restart nginx`
(can be automated via a certbot renew hook, for example).

### Option C: Self-signed (testing only)

```bash
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout certs/privkey.pem -out certs/fullchain.pem \
  -days 365 -subj "/CN=example.com"
docker compose -f docker/docker-compose.yml restart nginx
```

Browsers will warn about self-signed certificates – unsuitable for production.

## Configuration (`docker/.env`)

Template: [`docker/.env.example`](docker/.env.example) – copy to `docker/.env`
and adjust. The file is excluded via `.gitignore`; never commit it.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SERVER_NAME` | `example.com` (example) / `_` | Domain of the app; `_` accepts any domain (testing/LAN only) |
| `HTTP_PORT` / `HTTPS_PORT` | `80` / `443` | Host ports of the nginx container (e.g. `18080`/`18443` if taken) |
| `CERTS_DIR` | `../certs` | Host directory holding the certificates (relative to `docker/`, absolute paths possible) |
| `TLS_CERT_FILE` / `TLS_KEY_FILE` | `/etc/nginx/certs/fullchain.pem` / `…/privkey.pem` | Paths **inside** the nginx container |
| `RATE_LIMIT_MAX` | `180` | Max. API requests per IP within the window (`0` = disabled) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window in ms |
| `RETENTION_DAYS` | `0` | Delete inactive lists after N days (`0` = disabled) |

## Data and backup

The SQLite database is bind-mounted in the repo root:
`data/einkaufsliste.sqlite` (including the WAL files `*.sqlite-wal`/`*.sqlite-shm`).
It survives `docker compose down` – the existing file continues to be used.
To back it up, copy the file (preferably with the app stopped, or using a
SQLite backup):

```bash
docker compose -f docker/docker-compose.yml stop app
cp data/einkaufsliste.sqlite data/backup-$(date +%F).sqlite
docker compose -f docker/docker-compose.yml start app
```

Alternatively, a named Docker volume can be used instead of the bind mount –
replace the `app` service's volume line in `docker/docker-compose.yml` with
`app-data:/app/data` and add `volumes: { app-data: }` below
(see the comments in the compose file).

## App without nginx (standalone container)

For internal testing only – the app listens on port 3000 and `TRUST_PROXY`
stays disabled:

```bash
docker build -f docker/Dockerfile -t einkaufsliste .
docker run -d --name einkaufsliste -p 3000:3000 \
  -v "$PWD/data:/app/data" einkaufsliste
curl http://127.0.0.1:3000/api/health
```

## Day-to-day operations

```bash
# Start (rebuild after code changes with --build)
docker compose -f docker/docker-compose.yml up -d --build

# Restart a single component (e.g. nginx after a certificate change)
docker compose -f docker/docker-compose.yml restart nginx

# Logs (follow live with -f)
docker compose -f docker/docker-compose.yml logs -f

# Stop – containers removed, data in ../data remains
docker compose -f docker/docker-compose.yml down
```

Notes on how things fit together:

- The app is **not reachable directly** from the host (no `ports:` on the
  compose `app` service) – only via nginx. This way traffic always goes
  through the reverse proxy, and the app trusts `X-Forwarded-For`/`X-Forwarded-Proto`
  (`TRUST_PROXY=1`).
- The SSE endpoint (`/api/lists/:id/events`) is configured separately in nginx
  (unbuffered, long timeouts) so live updates arrive without delay.
- nginx resolves the upstream name `app` at startup. If only the app container
  is recreated, run `restart nginx` if needed.

## Troubleshooting

| Problem | Solution |
| :--- | :--- |
| Port 80/443 already in use | Set `HTTP_PORT`/`HTTPS_PORT` to free ports in `docker/.env` (e.g. `18080`/`18443`) |
| App fails to start, `SQLITE_CANTOPEN`/permission errors | `data/` must be writable by the container user (uid 1000, `node`): `chown 1000:1000 data` or check write permissions |
| Still in HTTP mode despite certificates | Check `docker compose … logs nginx` – paths from `TLS_CERT_FILE`/`TLS_KEY_FILE` and `CERTS_DIR` must match the files; then `restart nginx`. Validate the configuration: `docker exec einkaufsliste-nginx nginx -t` |
| nginx returns `502` after `restart app` | `docker compose … restart nginx` (upstream resolution) |
| App on the phone doesn't work / can't be installed | Use HTTPS (secure context) – self-signed certificates only with a browser exception |
| `docker compose` unknown (v1 installation) | Use the `docker-compose` command; parameters are the same |

## Security notes

- Never commit private keys or `docker/.env` (both are already excluded via
  `.gitignore`; `.dockerignore` also keeps them out of the image).
- For publicly reachable deployments, use HTTPS with a valid certificate and
  set `SERVER_NAME` to the real domain.
- The app stores exclusively encrypted blobs – see the "Transparent security
  boundaries" section in [README.md](README.md).
