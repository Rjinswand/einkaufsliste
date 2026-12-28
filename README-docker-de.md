# Docker – Einkaufsliste mit nginx-Reverse-Proxy betreiben

🌐 Deutsch | [English](README-docker.md)

Anleitung für den Container-Betrieb: Die Node-App läuft in einem eigenen Container
**nur intern** (kein Host-Port), davor übernimmt ein nginx-Container die
Ports 80/443 – optional mit TLS, HTTP→HTTPS-Redirect und HTTP/2.

```
Browser ──80/443──► nginx (docker/nginx/) ──app:3000──► Node-App (src/server.js)
                        │                                    │
                        ├─ TLS-Zertifikate: ../certs/        └─ SQLite: ../data/einkaufsliste.sqlite
                        └─ ACME-Webroot:    ../certbot/www/
```

Alle Docker-Dateien liegen im Ordner [`docker/`](docker/):

| Datei | Zweck |
| :--- | :--- |
| [`docker/Dockerfile`](docker/Dockerfile) | App-Image (`node:24-alpine`, keine npm-Abhängigkeiten, läuft als `node`-User) |
| [`docker/docker-compose.yml`](docker/docker-compose.yml) | Die beiden Services `app` und `nginx` |
| [`docker/.env.example`](docker/.env.example) | Vorlage für die Konfiguration (nach `docker/.env` kopieren) |
| [`docker/nginx/nginx.conf`](docker/nginx/nginx.conf) | nginx-Hauptkonfiguration |
| [`docker/nginx/templates/`](docker/nginx/templates/) | Server-Blöcke für HTTP- und HTTPS-Modus |
| [`docker/nginx/entrypoint.d/10-render-config.sh`](docker/nginx/entrypoint.d/10-render-config.sh) | Wählt beim Start automatisch HTTPS, wenn Zertifikat + Schlüssel vorhanden sind, sonst HTTP-only |
| [`./.dockerignore`](.dockerignore) | Schließt Tests, Daten, Zertifikate etc. vom App-Image aus (liegt im Repo-Root = Build-Kontext) |

> **Pfade:** Die Compose-Datei liegt in `docker/`, daher beziehen sich relative
> Pfade auf `docker/`. Daten (`../data`), Zertifikate (`../certs`) und das
> ACME-Webroot (`../certbot/www`) liegen eine Ebene höher im Repo-Root.
> Die `.env`-Datei wird in `docker/.env` erwartet.

## Voraussetzungen

- Docker inkl. Compose v2 (`docker compose …`). Bei älteren Installationen
  lautet der Befehl `docker-compose …` – die Beispiele funktionieren analog.
- Für die PWA-Nutzung auf Smartphones ist **HTTPS erforderlich**
  (sicherer Kontext für Web Crypto/Service Worker, siehe [README.md](README.md)).

## Betrieb unter einem Unterpfad

Alle Frontend-Pfade sind relativ, sodass die App auch unter einem Unterpfad
hinter einem weiteren Reverse Proxy funktioniert (z. B.
`https://example.org/listen/`). Der terminierende Proxy muss das
Unterpfad-Präfix vor dem Weiterleiten entfernen (Standardverhalten, z. B.
nginx `location /listen/ { proxy_pass http://<upstream>/; }`), damit der
mitgelieferte nginx und die App immer wurzelrelative Pfade sehen (`/`,
`/api/...`). In der Oberfläche erzeugte Share-Links enthalten den Unterpfad
automatisch.

## Schnellstart (HTTP-only, für lokales Testen/LAN)

Aus dem Repo-Root:

```bash
cp docker/.env.example docker/.env   # optional: SERVER_NAME, Ports anpassen
docker compose -f docker/docker-compose.yml up -d --build
```

Danach ist die App über `http://<host>:80` erreichbar. Solange keine
TLS-Zertifikate eingebunden sind, läuft nginx im HTTP-only-Modus und gibt
beim Start eine entsprechende Warnung aus – das ist so vorgesehen.

Status, Logs und Healthcheck:

```bash
docker compose -f docker/docker-compose.yml ps        # app muss (healthy) sein
docker compose -f docker/docker-compose.yml logs -f
curl http://127.0.0.1/api/health                      # -> {"ok":true}
```

Wer lieber im `docker/`-Ordner arbeitet, kann `cd docker` ausführen und danach
die Befehle ohne `-f docker/docker-compose.yml` verwenden
(`docker compose up -d --build` usw.).

## Mit HTTPS

HTTPS ist aktiv, sobald **beide** Dateien existieren (Standardpfade):
`certs/fullchain.pem` und `certs/privkey.pem` im Repo-Root. Der nginx-Container
erkennt sie beim Start, leitet Port 80 auf HTTPS (443) um (nur die
ACME-Challenge unter `/.well-known/acme-challenge/` bleibt erreichbar) und
aktiviert HTTP/2 sowie HSTS. Nach dem Austausch der Zertifikate genügt ein
Neustart des nginx-Containers:

```bash
docker compose -f docker/docker-compose.yml restart nginx
```

### Variante A: Eigene Zertifikate in `certs/`

```bash
mkdir -p certs
cp /pfad/zu/fullchain.pem certs/fullchain.pem
cp /pfad/zu/privkey.pem   certs/privkey.pem
docker compose -f docker/docker-compose.yml up -d   # oder restart nginx
```

### Variante B: Let's Encrypt mit Host-certbot (Webroot)

```bash
mkdir -p certbot/www
sudo certbot certonly --webroot -w "$PWD/certbot/www" -d example.com
```

Dann in `docker/.env` eintragen (das **ganze** `/etc/letsencrypt` mounten,
nicht nur `live/<domain>` – Certbot legt dort Symlinks auf
`../../archive/…` an, die nur innerhalb des kompletten Verzeichnisses auflösbar sind):

```ini
CERTS_DIR=/etc/letsencrypt
TLS_CERT_FILE=/etc/letsencrypt/live/example.com/fullchain.pem
TLS_KEY_FILE=/etc/letsencrypt/live/example.com/privkey.pem
```

Nach jeder Erneuerung der Zertifikate muss nginx neu geladen/restartet werden,
damit sie verwendet werden: `docker compose -f docker/docker-compose.yml restart nginx`
 (z. B. per Certbot-Renew-Hook automatisierbar).

### Variante C: Self-signed (nur zum Testen)

```bash
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout certs/privkey.pem -out certs/fullchain.pem \
  -days 365 -subj "/CN=example.com"
docker compose -f docker/docker-compose.yml restart nginx
```

Der Browser wird bei self-signed Zertifikaten warnen – für Produktion ungeeignet.

## Konfiguration (`docker/.env`)

Vorlage: [`docker/.env.example`](docker/.env.example) – nach `docker/.env` kopieren
und anpassen. Die Datei ist per `.gitignore` ausgeschlossen, niemals committen.

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `SERVER_NAME` | `example.com` (Beispiel) / `_` | Domain der App; `_` nimmt jede Domain an (nur Test/LAN) |
| `HTTP_PORT` / `HTTPS_PORT` | `80` / `443` | Host-Ports des nginx-Containers (z. B. `18080`/`18443`, wenn belegt) |
| `CERTS_DIR` | `../certs` | Host-Ordner mit den Zertifikaten (relativ zu `docker/`, absolut möglich) |
| `TLS_CERT_FILE` / `TLS_KEY_FILE` | `/etc/nginx/certs/fullchain.pem` / `…/privkey.pem` | Pfade **innerhalb** des nginx-Containers |
| `RATE_LIMIT_MAX` | `180` | Max. API-Anfragen pro IP im Zeitfenster (`0` = aus) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Zeitfenster des Rate-Limits in ms |
| `RETENTION_DAYS` | `0` | Inaktive Listen nach N Tagen löschen (`0` = aus) |

## Daten und Backup

Die SQLite-Datenbank liegt als Bind-Mount im Repo-Root:
`data/einkaufsliste.sqlite` (inkl. WAL-Dateien `*.sqlite-wal`/`*.sqlite-shm`).
Sie bleibt bei `docker compose down` erhalten – die vorhandene Datei wird
weiterverwendet. Für ein Backup die Datei kopieren (am besten bei gestoppter
App oder mit SQLite-Backup):

```bash
docker compose -f docker/docker-compose.yml stop app
cp data/einkaufsliste.sqlite data/backup-$(date +%F).sqlite
docker compose -f docker/docker-compose.yml start app
```

Alternativ kann ein benanntes Docker-Volume statt des Bind-Mounts verwendet
werden – dazu in `docker/docker-compose.yml` bei `app` die Volume-Zeile durch
`app-data:/app/data` ersetzen und unten `volumes: { app-data: }` eintragen
(anliegende Kommentare in der Compose-Datei beachten).

## App ohne nginx (Standalone-Container)

Nur für interne Tests – die App hört auf Port 3000, `TRUST_PROXY` bleibt aus:

```bash
docker build -f docker/Dockerfile -t einkaufsliste .
docker run -d --name einkaufsliste -p 3000:3000 \
  -v "$PWD/data:/app/data" einkaufsliste
curl http://127.0.0.1:3000/api/health
```

## Betrieb im Alltag

```bash
# Starten (nach Code-Änderungen mit --build neu bauen)
docker compose -f docker/docker-compose.yml up -d --build

# Nur eine Komponente neu starten (z. B. nginx nach Zertifikatswechsel)
docker compose -f docker/docker-compose.yml restart nginx

# Logs (mit -f live folgen)
docker compose -f docker/docker-compose.yml logs -f

# Stoppen – Container weg, Daten in ../data bleiben
docker compose -f docker/docker-compose.yml down
```

Hinweise zum Zusammenspiel:

- Die App ist vom Host aus **nicht direkt** erreichbar (kein `ports:` im
  Compose-Service `app`) – nur über nginx. Dadurch greift immer der Reverse
  Proxy, und die App vertraut `X-Forwarded-For`/`X-Forwarded-Proto`
  (`TRUST_PROXY=1`).
- Der SSE-Endpoint (`/api/lists/:id/events`) ist in nginx gesondert
  konfiguriert (ungepuffert, lange Timeouts), damit Live-Updates ohne
  Verzögerung durchkommen.
- nginx löst den Upstream-Namen `app` beim Start auf. Wird nur der
  App-Container neu erstellt, bei Bedarf kurz `restart nginx` ausführen.

## Fehlerbehebung

| Problem | Lösung |
| :--- | :--- |
| Port 80/443 bereits belegt | In `docker/.env` `HTTP_PORT`/`HTTPS_PORT` auf freie Ports setzen (z. B. `18080`/`18443`) |
| App startet nicht, `SQLITE_CANTOPEN`/Permission-Fehler | `data/` muss für den Container-User (uid 1000, `node`) schreibbar sein: `chown 1000:1000 data` bzw. Schreibrechte prüfen |
| Läuft weiter im HTTP-Modus trotz Zertifikaten | `docker compose … logs nginx` prüfen – Pfade aus `TLS_CERT_FILE`/`TLS_KEY_FILE` und `CERTS_DIR` müssen mit den Dateien übereinstimmen; danach `restart nginx`. Konfiguration prüfen: `docker exec einkaufsliste-nginx nginx -t` |
| Nach `restart app` hängt nginx mit `502` | `docker compose … restart nginx` (Upstream-Auflösung) |
| App auf dem Handy ohne Funktion / keine Installation | HTTPS verwenden (Secure Context) – self-signed nur mit Browser-Ausnahme |
| `docker compose` unbekannt (v1-Installation) | Befehl `docker-compose` verwenden, Parameter sind gleich |

## Sicherheitshinweise

- Private Schlüssel und `docker/.env` niemals committen (beide sind bereits
  per `.gitignore` ausgeschlossen; `.dockerignore` hält sie auch aus dem Image heraus).
- Für öffentliche Erreichbarkeit HTTPS mit gültigem Zertifikat verwenden und
  `SERVER_NAME` auf die echte Domain setzen.
- Die App speichert ausschließlich verschlüsselte Blobs – siehe Abschnitt
  „Transparente Sicherheitsgrenzen“ in der [README.md](README.md).
