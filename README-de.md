# Listen – Einkaufs- & To-do-App (Zero-Knowledge E2EE-PWA)

🌐 Deutsch | [English](README.md)

Eine schlanke, **ohne Login** nutzbare **Einkaufs- und To-do-Listen-App** für **Web, Android und iOS** (installierbare Progressive Web App). Einzelne Listen werden per Link mit Schlüssel im URL-Fragment (`#...`) geteilt. Der Server speichert ausschließlich **Ende-zu-Ende-verschlüsselte Blobs** und kann weder Listeninhalt noch Listentyp oder Kategorien lesen.

Keine externen Laufzeit-Abhängigkeiten: basiert komplett auf Node.js 24 (`node:http`, `node:sqlite`, `node:crypto`, `node:test`) und nativen Web-Standards (ES-Module, Web Crypto API, Service Worker).

## Screenshots

<p align="center">
  <img src="screenshots/02-shopping-list.png" alt="Einkaufsliste mit Mengen, einem Eintrag mit hoher Priorität und Erledigt-Bereich" width="820">
</p>

<table>
  <tr>
    <td><img src="screenshots/03-todo-list.png" alt="To-do-Liste mit offenen und erledigten Aufgaben" width="100%"><br><sub>To-do-Liste</sub></td>
    <td><img src="screenshots/01-welcome.png" alt="Willkommensansicht ohne Listen" width="100%"><br><sub>Willkommensansicht (noch keine Listen)</sub></td>
  </tr>
  <tr>
    <td><img src="screenshots/06-mobile-list.png" alt="Einkaufsliste auf dem Smartphone" width="100%"><br><sub>Einkaufsliste (mobil)</sub></td>
    <td><img src="screenshots/04-lists-drawer.png" alt="Listen-Drawer auf dem Smartphone" width="100%"><br><sub>Meine Listen (mobil)</sub></td>
  </tr>
</table>

<p align="center">
  <img src="screenshots/05-share-dialog.png" alt="Teilen-Dialog mit lokal erzeugtem QR-Code und Verschlüsselungsdetails" width="640"><br>
  <sub>Teilen &amp; Sicherheit – QR-Code wird lokal im Browser erzeugt</sub>
</p>

<p align="center">
  <img src="screenshots/07-shopping-list-dark.png" alt="Einkaufsliste im Dunkelmodus" width="820">
</p>

## Features

- **Frei wählbare Listen-Kategorien (nur im Browser gespeichert):**
  - Standardmäßig sind **`🛒 Einkaufen`** und **`✅ To-do`** angelegt – sie können über *„Meine Listen → ⚙ Kategorien verwalten“* (oder per `⚙`-Button beim Anlegen/Bearbeiten einer Liste) völlig frei umbenannt, sortiert (`↑`/`↓`), gelöscht oder um eigene Kategorien (z. B. *Urlaub*, *Haushalt*, *Arbeit*) ergänzt werden.
  - Jede Liste (z. B. *Supermarkt*, *Discounter*, *Drogerie* → **Einkaufen**; *Montag*, *Dienstag*, *Mittwoch* → **To-do**) lässt sich über das dezente **`⋯`**-Symbol in der Listenübersicht (oder beim Tippen auf den Titel im Kopf) einer beliebigen Kategorie (oder *Ohne Kategorie*) zuordnen – und innerhalb der Kategorie per **Drag & Drop** (`⋮⋮`) oder Pfeiltasten (`↑`/`↓`) sortieren.
  - Die Filter-Leiste im Seitenmenü passt sich dynamisch an deine Kategorien an. Da alles lokal in `localStorage` liegt, erfährt der Server nichts davon.
- **Optionaler Eingabe-Helfer & Bereiche pro Liste:**
  - Beim Anlegen/Bearbeiten einer Liste lässt sich wählen, ob führende Mengen automatisch erkannt werden (*Einkaufen*: `2 L Milch`) oder der Text unverändert als Aufgabe übernommen wird (*To-do*: `3 E-Mails beantworten`).
  - Innerhalb einer einzelnen Liste können Einträge zusätzlich über **Bereiche** gruppiert und gefiltert werden.
- **Mehrfachauswahl & Aktionen pro Eintrag:**
  - Links in jeder Zeile befindet sich ein runder Auswahl-Button (Mehrfachauswahl ohne direktes `×`-Löschen), rechts die Checkbox für **Erledigt**.
  - Offene Einträge lassen sich innerhalb eines Bereichs per **Drag & Drop** über den Griff (`⋮⋮`) – oder per Tastatur (`↑`/`↓`) – umsortieren; die Reihenfolge wird verschlüsselt synchronisiert.
  - Sobald mindestens ein Eintrag ausgewählt ist, erscheint unten eine Aktionsleiste zum Vergeben einer **Priorität** (*Hoch*, *Mittel*, *Niedrig* oder *Keine* – farblich markiert mit Seitenstreifen und Badge) sowie zum **Löschen**, **Verschieben** oder **Kopieren** in eine andere Liste (jeweils mit **Rückgängig**-Funktion und direkter E2EE-Synchronisation).
- **Smart-Parsing:**
  - Einkaufen: `2 L Milch`, `Drogerie: 2x Shampoo`, `Aldi: 500g Haferflocken`
  - To-do: `Montag: Arzt anrufen`, `Di 3 E-Mails beantworten` (führende Zahlen bleiben bei To-dos erhalten).

- **Web, Android & iOS:** Responsives Mobile-first-Design inkl. Light/Dark Mode, iOS Safe-Area-Unterstützung, `manifest.webmanifest`, PNG-Icons (`192×192`, `512×512`, `apple-touch-icon` `180×180`) und Offline-Service-Worker.
- **Ohne Konto:** Beim Anlegen einer Liste werden zufällige `listId` (128 Bit) und `masterKey` (256 Bit) direkt im Browser erzeugt.
- **Teilen per Link mit Schlüssel & Offline-QR-Code:** Format `https://<host>/#<listId>.<masterKey>` – oder **mehrere Listen auf einmal** als Sammel-Link (`https://<host>/#bundle=<id1>.<key1>,<id2>.<key2>,...`) bzw. als Einzel-Links im Text (über *„Meine Listen → Mehrere teilen“*, inkl. Schnellauswahl pro Kategorie). Sowohl für Einzel- als auch für Sammel-Links wird **direkt im Browser** ein **QR-Code** (SVG, ohne externen Dienst) erzeugt. Das `#`-Fragment wird von Browsern **nie** an den Server gesendet.
- **Zero-Knowledge-Server:**
  - **AES-256-GCM** mit zufälligem 12-Byte-IV pro Schreibvorgang und `listId` als **AAD** (Additional Authenticated Data).
  - **HKDF-SHA256** trennt `encKey` (nur lokal), `authToken` (Bearer-Auth) und `fingerprint` (Prüfcode).
  - Der Server speichert nur `SHA-256(authToken)` (Vergleich über `crypto.timingSafeEqual`). Wer nur die `listId` kennt, kann weder lesen noch überschreiben oder löschen.
  - **256-Byte-Block-Padding**, damit kleine Inhaltsänderungen nicht direkt an der Byte-Länge ablesbar sind.
- **Konfliktfreie Echtzeit-Synchronisation:** Optimistic Concurrency (`version` / HTTP `409`) mit automatischem LWW-/Tombstone-Merge sowie inhaltsfreien Live-Benachrichtigungen per Server-Sent Events (`fetch`-Streaming, damit kein Token in URLs/Logs erscheint).
- **Offline-fähig:** Lokale Zwischenspeicherung & Sync-Warteschlange; automatisches Nachsynchronisieren bei Rückkehr ins Netz.
- **Alltags-UX:** Deutsches Smart-Parsing (z. B. `2 L Milch`, `500g Äpfel`), automatische Kategoriegruppierung, Inline-Bearbeitung, Rückgängig-Toast, manuelles „Link öffnen“ (ideal für installierte iOS-PWAs), JSON-Backup-Export und Löschen („Nur hier“ vs. „Für alle“).

## Schnellstart (lokal)

Voraussetzung: **Node.js ≥ 24.0.0** (nutzt das eingebaute `node:sqlite`).

```bash
npm start
```

Dann im Browser öffnen: `http://127.0.0.1:3000`

### Tests ausführen

```bash
npm test
```

## Konfiguration (Umgebungsvariablen)

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP-Port des Servers |
| `HOST` | `127.0.0.1` | Bind-Adresse (z. B. `0.0.0.0` hinter Reverse Proxy/Container) |
| `DB_PATH` | `./data/einkaufsliste.sqlite` | Pfad zur SQLite-Datenbank |
| `RATE_LIMIT_MAX` | `180` | Max. `/api/*`-Anfragen pro IP im Zeitfenster (`0` = aus) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Zeitfenster für Rate-Limiting in ms |
| `RETENTION_DAYS` | `0` | Optionales Löschen inaktiver Listen nach *N* Tagen (`0` = deaktiviert) |
| `TRUST_PROXY` | `0` | Auf `1` setzen, wenn ein vertrauenswürdiger Reverse Proxy `X-Forwarded-For` setzt |
| `ADMIN_INITIAL_PASSWORD` | *(zufällig)* | Optionales Einmal-Passwort für die erste Admin-Anmeldung unter `/admin.html`; wird nur beim Start verwendet, solange kein Admin-Benutzer in der DB existiert (ansonsten wird ein zufälliges generiert und auf der Konsole ausgegeben, und der Benutzer vergibt beim ersten Login sein eigenes Passwort) |

## Nutzung auf Android & iOS (HTTPS wichtig!)

Die **Web Crypto API** (`crypto.subtle`) und **Service Worker** funktionieren aus Sicherheitsgründen nur in einem *Secure Context*:

- `http://localhost` / `http://127.0.0.1` (lokales Testen am Rechner)
- **`https://...`** (für Smartphones / produktive Nutzung – z. B. hinter Caddy, Nginx, Traefik oder Cloudflare Tunnel)

**Installieren als App:**
- **Android (Chrome/Edge/Firefox):** Menü → *„App installieren“* bzw. *„Zum Startbildschirm hinzufügen“* (oder direkt über den Button im Listen-Menü).
- **iOS (Safari):** Teilen-Symbol → *„Zum Home-Bildschirm“*. Geteilte Links lassen sich im Zweifel auch direkt in der installierten App über *Menü → „Link öffnen“* einfügen.

### Optional: Echte Store-Apps (Android/iOS)
Wenn später native Store-Pakete benötigt werden, lässt sich das Verzeichnis `public/` ohne Umschreiben der Krypto- oder UI-Logik z. B. mit **Capacitor** verpacken.

## API-Übersicht (nur Ciphertext)

Alle Endpunkte (außer `/api/health`) erwarten `Authorization: Bearer <authToken>`.

| Methode & Pfad | Beschreibung |
| :--- | :--- |
| `GET /api/health` | Statusprüfung (`{ "ok": true }`) |
| `POST /api/lists` | Neue Liste anlegen (`{ id, iv, ciphertext }`) → `201` / `409` |
| `GET /api/lists/:id` | Verschlüsselten Blob abrufen (inkl. `ETag` / `304`) |
| `PUT /api/lists/:id` | Update mit `{ expectedVersion, iv, ciphertext }` → `200` / `409` (inkl. `current`) |
| `DELETE /api/lists/:id` | Liste endgültig vom Server löschen → `204` |
| `GET /api/lists/:id/events` | SSE-Stream: sendet nur `ready`, `update` (`version`, `updatedAt`) und `deleted` |

## Transparente Sicherheitsgrenzen

- **Metadaten:** Der Server sieht keinen Listeninhalt und keinen Schlüssel, aber zwangsläufig `listId`, den Zeitstempel der letzten Änderung, die (auf 256 Bytes gepaddete) Blob-Größe sowie Verbindungsmetadaten (z. B. IP-Adresse auf Netzwerkebene).
- **Lokaler Gerätespeicher:** Damit die App ohne Login funktioniert, liegen Listen-ID und Schlüssel lokal im Browser (`localStorage`). Wer Zugriff auf dein entsperrtes Gerät/Browserprofil hat, kann die dort gespeicherten Listen öffnen.
- **Link-Sicherheit:** Der Share-Link *ist* der Schlüssel. Teile ihn nur über vertrauenswürdige Kanäle (z. B. Ende-zu-Ende-verschlüsselte Messenger).
- **Schlüsselverlust:** Da der Server den Schlüssel nie kennt, gibt es kein „Passwort vergessen“ – ist der Link auf allen Geräten gelöscht, ist die Liste nicht wiederherstellbar.

## Lizenz

Dieses Projekt steht unter der MIT-Lizenz – siehe [LICENSE.md](LICENSE.md).
