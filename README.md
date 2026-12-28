# Lists – Shopping & To-do App (Zero-Knowledge E2EE PWA)

🌐 English | [Deutsch](README-de.md)

A lean **shopping and to-do list app** usable **without login**, for **web, Android, and iOS** (installable Progressive Web App). Individual lists are shared via a link with the key in the URL fragment (`#...`). The server stores exclusively **end-to-end encrypted blobs** and cannot read list contents, list types, or categories.

No external runtime dependencies: built entirely on Node.js 24 (`node:http`, `node:sqlite`, `node:crypto`, `node:test`) and native web standards (ES modules, Web Crypto API, service workers).

## Screenshots

<p align="center">
  <img src="screenshots/02-shopping-list.png" alt="Shopping list with quantities, a high-priority item, and a completed section" width="820">
</p>

<table>
  <tr>
    <td><img src="screenshots/03-todo-list.png" alt="To-do list with open and completed tasks" width="100%"><br><sub>To-do list</sub></td>
    <td><img src="screenshots/01-welcome.png" alt="Welcome screen without any lists yet" width="100%"><br><sub>Welcome screen (no lists yet)</sub></td>
  </tr>
  <tr>
    <td><img src="screenshots/06-mobile-list.png" alt="Shopping list on a phone" width="100%"><br><sub>Shopping list (mobile)</sub></td>
    <td><img src="screenshots/04-lists-drawer.png" alt="List drawer on a phone" width="100%"><br><sub>My lists (mobile)</sub></td>
  </tr>
</table>

<p align="center">
  <img src="screenshots/05-share-dialog.png" alt="Share dialog with locally generated QR code and encryption details" width="640"><br>
  <sub>Sharing &amp; security – QR code generated locally in the browser</sub>
</p>

<p align="center">
  <img src="screenshots/07-shopping-list-dark.png" alt="Shopping list in dark mode" width="820">
</p>

## Features

- **Freely choosable list categories (stored only in the browser):**
  - By default, **`🛒 Shopping`** and **`✅ To-do`** are created – they can be freely renamed, reordered (`↑`/`↓`), deleted, or extended with your own categories (e.g. *Vacation*, *Household*, *Work*) via *"My lists → ⚙ Manage categories"* (or via the `⚙` button when creating/editing a list).
  - Every list (e.g. *Supermarket*, *Discount store*, *Drugstore* → **Shopping**; *Monday*, *Tuesday*, *Wednesday* → **To-do**) can be assigned to any category (or *No category*) via the discreet **`⋯`** icon in the list overview (or by tapping the title in the header) – and reordered within the category by **drag & drop** (`⋮⋮`) or arrow keys (`↑`/`↓`).
  - The filter bar in the side menu adapts dynamically to your categories. Since everything is stored locally in `localStorage`, the server learns nothing about it.
- **Optional input helper & sections per list:**
  - When creating/editing a list, you can choose whether leading quantities are detected automatically (*Shopping*: `2 L milk`) or the text is taken over unchanged as a task (*To-do*: `answer 3 emails`).
  - Within a single list, entries can additionally be grouped and filtered by **sections**.
- **Multi-select & actions per entry:**
  - On the left of each row there is a round select button (multi-select without immediately deleting with `×`), on the right the **Done** checkbox.
  - Open entries can be reordered within a section by **drag & drop** using the handle (`⋮⋮`) – or by keyboard (`↑`/`↓`); the order is synchronized in encrypted form.
  - As soon as at least one entry is selected, an action bar appears at the bottom to assign a **priority** (*High*, *Medium*, *Low*, or *None* – colour-coded with a side stripe and badge) and to **delete**, **move**, or **copy** entries to another list (each with an **Undo** function and direct E2EE synchronization).
- **Smart parsing:**
  - Shopping: `2 L milk`, `Drugstore: 2x shampoo`, `Aldi: 500g oat flakes`
  - To-do: `Monday: call the doctor`, `Tue answer 3 emails` (leading numbers are preserved for to-dos).

- **Web, Android & iOS:** Responsive mobile-first design incl. light/dark mode, iOS safe-area support, `manifest.webmanifest`, PNG icons (`192×192`, `512×512`, `apple-touch-icon` `180×180`), and an offline service worker.
- **No account:** When a list is created, a random `listId` (128 bit) and `masterKey` (256 bit) are generated directly in the browser.
- **Sharing via link with key & offline QR code:** Format `https://<host>/#<listId>.<masterKey>` – or **multiple lists at once** as a bundle link (`https://<host>/#bundle=<id1>.<key1>,<id2>.<key2>,...`) or as individual links in text (via *"My lists → Share multiple"*, incl. quick selection per category). For both single and bundle links, a **QR code** (SVG, without an external service) is generated **directly in the browser**. The `#` fragment is **never** sent to the server by browsers.
- **Zero-knowledge server:**
  - **AES-256-GCM** with a random 12-byte IV per write operation and the `listId` as **AAD** (Additional Authenticated Data).
  - **HKDF-SHA256** separates `encKey` (local only), `authToken` (Bearer auth), and `fingerprint` (verification code).
  - The server stores only `SHA-256(authToken)` (comparison via `crypto.timingSafeEqual`). Anyone who knows only the `listId` can neither read nor overwrite or delete.
  - **256-byte block padding**, so that small content changes are not directly readable from the byte length.
- **Conflict-free real-time synchronization:** Optimistic concurrency (`version` / HTTP `409`) with automatic LWW/tombstone merging, plus content-free live notifications via Server-Sent Events (`fetch` streaming, so that no token appears in URLs/logs).
- **Offline-capable:** Local caching & sync queue; automatic resynchronization when back online.
- **Everyday UX:** German smart parsing (e.g. `2 L milk`, `500g apples`), automatic category grouping, inline editing, undo toast, manual "open link" (ideal for installed iOS PWAs), JSON backup export, and deletion ("Only here" vs. "For everyone").

## Quick start (local)

Prerequisite: **Node.js ≥ 24.0.0** (uses the built-in `node:sqlite`).

```bash
npm start
```

Then open in the browser: `http://127.0.0.1:3000`

### Running the tests

```bash
npm test
```

## Configuration (environment variables)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port of the server |
| `HOST` | `127.0.0.1` | Bind address (e.g. `0.0.0.0` behind a reverse proxy/container) |
| `DB_PATH` | `./data/einkaufsliste.sqlite` | Path to the SQLite database |
| `RATE_LIMIT_MAX` | `180` | Max. `/api/*` requests per IP within the time window (`0` = disabled) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Time window for rate limiting in ms |
| `RETENTION_DAYS` | `0` | Optional deletion of inactive lists after *N* days (`0` = disabled) |
| `TRUST_PROXY` | `0` | Set to `1` when a trusted reverse proxy sets `X-Forwarded-For` |
| `ADMIN_INITIAL_PASSWORD` | *(random)* | Optional one-time password for the first admin login at `/admin.html`; only used at startup while no admin user exists in the DB (otherwise a random one is generated and printed to the console, and the user sets their own password at first login) |

## Using on Android & iOS (HTTPS important!)

The **Web Crypto API** (`crypto.subtle`) and **service workers** work only in a *secure context* for security reasons:

- `http://localhost` / `http://127.0.0.1` (local testing on your computer)
- **`https://...`** (for smartphones / productive use – e.g. behind Caddy, Nginx, Traefik, or Cloudflare Tunnel)

**Installing as an app:**
- **Android (Chrome/Edge/Firefox):** Menu → *"Install app"* or *"Add to Home screen"* (or directly via the button in the list menu).
- **iOS (Safari):** Share icon → *"Add to Home Screen"*. If needed, shared links can also be pasted directly into the installed app via *Menu → "Open link"*.

### Optional: Real store apps (Android/iOS)
If native store packages are needed later, the `public/` directory can be packaged, e.g. with **Capacitor**, without rewriting the crypto or UI logic.

## API overview (ciphertext only)

All endpoints (except `/api/health`) expect `Authorization: Bearer <authToken>`.

| Method & path | Description |
| :--- | :--- |
| `GET /api/health` | Health check (`{ "ok": true }`) |
| `POST /api/lists` | Create a new list (`{ id, iv, ciphertext }`) → `201` / `409` |
| `GET /api/lists/:id` | Fetch the encrypted blob (incl. `ETag` / `304`) |
| `PUT /api/lists/:id` | Update with `{ expectedVersion, iv, ciphertext }` → `200` / `409` (incl. `current`) |
| `DELETE /api/lists/:id` | Permanently delete a list from the server → `204` |
| `GET /api/lists/:id/events` | SSE stream: sends only `ready`, `update` (`version`, `updatedAt`), and `deleted` |

## Transparent security boundaries

- **Metadata:** The server sees no list content and no key, but inevitably the `listId`, the timestamp of the last change, the (padded to 256 bytes) blob size, and connection metadata (e.g. IP address at the network level).
- **Local device storage:** So that the app works without login, list ID and key are stored locally in the browser (`localStorage`). Anyone with access to your unlocked device/browser profile can open the lists stored there.
- **Link security:** The share link *is* the key. Share it only via trusted channels (e.g. end-to-end encrypted messengers).
- **Key loss:** Since the server never knows the key, there is no "forgot password" – if the link has been deleted on all devices, the list cannot be recovered.

## License

This project is licensed under the MIT License – see [LICENSE.md](LICENSE.md).
