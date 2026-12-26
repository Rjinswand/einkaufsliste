# Contributing to Listen

Thanks for your interest in contributing! This document explains how to report
bugs, propose features, and submit code. Whether you fix a typo, improve the
UI, or work on the sync/crypto logic – every contribution is welcome.

By participating, you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Bugs & feature ideas:** Open a [GitHub Issue](../../issues) on the
  repository. Brief, reproducible reports help the most (see below).
- **Code & documentation:** Fork the repository, create a branch, and open a
  pull request against `main` (see [Development workflow](#development-workflow)).

## Prerequisites

- **Node.js ≥ 24.0.0** – the server uses the built-in `node:sqlite` module.
  No `npm install` is needed: the project intentionally has **zero runtime
  dependencies**.
- Git. Docker is only needed if you work on the `docker/` setup.

## Getting started

```bash
git clone https://github.com/<your-username>/<repo>.git
cd <repo>
npm start        # http://127.0.0.1:3000
```

Useful scripts defined in `package.json`:

| Script | Description |
| :--- | :--- |
| `npm start` | Start the server (`node src/server.js`) |
| `npm run dev` | Start with `--watch` for automatic restarts during development |
| `npm test` | Run the test suite (`node --test test/*.test.js`) |

Note: The Web Crypto API and service workers only work in a secure context.
`http://127.0.0.1`/`http://localhost` is fine locally; for real devices use
HTTPS (see the Docker documentation in
[README-docker.md](README-docker.md)).

## Project structure

| Path | Contents |
| :--- | :--- |
| `src/` | Server: `server.js` (HTTP server, static files, SSE), `db.js` (SQLite store), `validation.js` |
| `public/` | Web app: `index.html`, `styles.css`, and the ES modules in `public/js/` (`app.js`, `crypto.js`, `api.js`, `storage.js`, `merge.js`, `categories.js`, `qrcode.js`) |
| `test/` | Tests (`node:test`), one file per area |
| `docker/` | Dockerfile, compose stack, and the nginx reverse proxy |
| `screenshots/` | Screenshots embedded in the READMEs |
| `data/` | Local SQLite database – generated at runtime, never committed |

## Development guidelines

### General principles

- **Zero dependencies:** Please do not add runtime dependencies. Prefer
  Node.js built-ins (`node:http`, `node:sqlite`, `node:crypto`, `node:test`)
  and native web APIs (Web Crypto, `fetch`, service workers). If a dependency
  seems unavoidable, discuss it in an issue first.
- **Zero-knowledge by design:** The server must never see list contents or
  keys – only encrypted blobs. Never log share links, tokens, or plaintext
  content, and keep tokens out of URLs (the app uses `fetch` streaming for
  SSE for exactly this reason).
- **No build step:** Plain ES modules, no framework. Keep it that way.

### Code style

- Follow the style of the surrounding code (ES modules, single quotes,
  semicolons, two-space indentation).
- Keep comments concise and meaningful; explain *why*, not *what*.
- Keep changes focused: one topic per pull request.

### Tests

- Run `npm test` before opening a PR – all tests must pass.
- Add tests for new behavior and regression tests for bug fixes where
  practical (see `test/` for examples: `server`, `crypto`, `merge`,
  `categories`, `storage`, `qrcode`).

### Documentation

Documentation exists in parallel English/German pairs – keep them in sync
when you change one of them:

- `README.md` ↔ `README-de.md`
- `README-docker.md` ↔ `README-docker-de.md`

If your change alters the UI, please also update the affected images in
`screenshots/` (same filenames) so the READMEs stay accurate.

### Commit messages

Write short, descriptive one-line summaries in the imperative mood, e.g.
`fix SSE reconnect after tab switch` or `add priority colors to bulk bar`.
A body with details is welcome for larger changes.

## Pull request process

1. Fork the repo and create a branch from `main`
   (e.g. `fix/description-of-fix`, `feat/description-of-feature`).
2. Make your changes, add/update tests, and run `npm test`.
3. Update documentation (see above) and screenshots if applicable.
4. Open the pull request against `main` and describe:
   - what you changed and why,
   - how you tested it (manual steps and/or `npm test` result).
5. A maintainer will review your PR. Be ready to discuss and iterate –
   review comments are about the code, not about you.

## Reporting bugs

Please include:

- steps to reproduce, expected vs. actual behavior,
- browser + OS (and whether you tested on `localhost` or HTTPS),
- relevant server/browser console output – **without** share links, keys, or
  tokens (a share link *is* the key!).

### Security vulnerabilities

Please do **not** open a public issue for vulnerabilities that could expose
list contents or keys. Instead, contact the maintainer at
`reg.github.com@rjinswand.de` so the issue can be fixed responsibly first.

## License

By contributing, you agree that your contributions are licensed under the
MIT License (see [LICENSE.md](LICENSE.md)).
