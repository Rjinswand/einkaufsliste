#!/bin/sh
# Rendert die nginx-Serverkonfiguration zur Laufzeit:
#   - TLS-Zertifikat + Schlüssel vorhanden  -> HTTPS (443, HTTP -> HTTPS-Redirect)
#   - sonst                                -> HTTP-only Fallback (Port 80)
# Standardpfade (per docker-compose/.env ueberschreibbar):
#   TLS_CERT_FILE=/etc/nginx/certs/fullchain.pem
#   TLS_KEY_FILE=/etc/nginx/certs/privkey.pem
#   SERVER_NAME=_  (Catch-all; z. B. "einkaufsliste.example.com")
set -eu

SERVER_NAME="${SERVER_NAME:-_}"
TLS_CERT_FILE="${TLS_CERT_FILE:-/etc/nginx/certs/fullchain.pem}"
TLS_KEY_FILE="${TLS_KEY_FILE:-/etc/nginx/certs/privkey.pem}"
export SERVER_NAME TLS_CERT_FILE TLS_KEY_FILE

TEMPLATES_DIR="/etc/nginx/templates-custom"
OUTPUT_FILE="/etc/nginx/conf.d/default.conf"
# Nur die obigen Variablen ersetzen – nginx-Variablen ($host, $scheme, ...) bleiben!
SUBST_VARS='$SERVER_NAME $TLS_CERT_FILE $TLS_KEY_FILE'

if [ -f "$TLS_CERT_FILE" ] && [ -f "$TLS_KEY_FILE" ]; then
    echo "[nginx] TLS aktiviert: cert=$TLS_CERT_FILE key=$TLS_KEY_FILE server_name=$SERVER_NAME"
    envsubst "$SUBST_VARS" < "$TEMPLATES_DIR/https.conf.template" > "$OUTPUT_FILE"
else
    echo "[nginx] WARNUNG: Kein TLS-Zertifikat/Schluessel unter $TLS_CERT_FILE / $TLS_KEY_FILE gefunden – HTTP-only Modus."
    echo "[nginx] Fuer HTTPS: fullchain.pem + privkey.pem nach ./certs legen (siehe .env.example) und Container neu starten."
    envsubst "$SUBST_VARS" < "$TEMPLATES_DIR/http.conf.template" > "$OUTPUT_FILE"
fi
