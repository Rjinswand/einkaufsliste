# Performance Tester

A Python load/performance tester for the Einkaufsliste E2EE server
([../README.md](../README.md)). It does not just hammer the HTTP endpoints –
it speaks the **exact encrypted client protocol** of the web app
([../public/js/crypto.js](../public/js/crypto.js),
[../public/js/api.js](../public/js/api.js)):

- Per list, it generates a `listId` (16 random bytes) and a `masterKey`
  (32 random bytes), both base64url-encoded.
- HKDF-SHA256 derives the AES-256-GCM encryption key and the auth token
  (identical salts/infos as the browser client).
- List documents are JSON (schema 2, same shape as `createEmptyListDoc`),
  padded to 256-byte blocks and encrypted with AES-256-GCM using the
  `listId` as AAD.

Test lists are therefore indistinguishable from real client traffic – and
could even be opened in the web app.

## How it works

- **Virtual persons (clients):** `--clients` concurrent threads, each with
  its own HTTP session and its own **local replica** (document + version)
  per list, just like a real browser client.
- **Shared lists:** Before the run, `--lists` lists are created. Each list
  is shared between 1–5 persons (`--min-members`/`--max-members`, always
  including its creator). All members act on the same lists concurrently.
- **Realistic races:** Because members write based on their local replica
  version, concurrent edits produce genuine optimistic-concurrency
  conflicts (HTTP 409) and races (an item is checked/deleted by a peer, a
  list is deleted while another client is editing it). Conflicts are
  resolved the same way the app does: fetch the current server state,
  re-apply the operation, retry.
- **Every response is verified:** status codes, response shape
  (`id`/`version`/`updatedAt`), ETag ↔ version consistency, version
  increments of exactly +1 per write — and after every mutation the tester
  fetches the list again, decrypts it, and checks that the intended effect
  actually happened (item created/checked/deleted, list gone, …).

## Requirements

- Python ≥ 3.9 (developed and tested on 3.11)
- A running Einkaufsliste server (Node.js ≥ 24, see the main
  [README](../README.md))
- Python packages from [`requirements.txt`](requirements.txt):
  `requests` and `cryptography`

Setup with a virtual environment (recommended):

```bash
cd perftest
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
# Windows: .venv\Scripts\pip install -r requirements.txt
```

## Important server setting

The server rate-limits `/api/*` requests **per IP** (default:
180 requests/minute). All virtual clients run on one host and therefore
share one IP – this limit would dominate any load test. Start the test
server with the limit disabled (and preferably a throwaway database),
e.g. from the repo root:

```bash
RATE_LIMIT_MAX=0 DB_PATH=/tmp/perftest.sqlite npm start
```

HTTP 429 responses are handled by the tester (Retry-After backoff + retry)
and counted separately, but meaningful throughput numbers require the
limit to be off or raised on the server side.

## Usage

```bash
# 10 clients, ~20 actions/s in total, 30 seconds (defaults for the rest)
python3 perf_test.py --clients 10 --duration 30 --rate-per-client 2

# Item-heavy workload without list creation/deletion, JSON report
python3 perf_test.py --clients 5 --lists 4 --duration 60 --rate-per-client 10 \
    --w-create-list 0 --w-delete-list 0 \
    --w-create-item 50 --w-check-item 30 --w-delete-item 20 \
    --json-report report.json

# List churn (create/delete lists), reproducible seed
python3 perf_test.py --clients 4 --duration 20 --rate-per-client 5 --seed 7 \
    --w-create-list 30 --w-delete-list 30 --w-create-item 20 \
    --w-check-item 10 --w-delete-item 10
```

At the end of a run, all test lists created by the tester are deleted
again (unless `--keep-lists` is given).

### Options

Run `python3 perf_test.py --help` for the full list. The most important ones:

| Option | Default | Description |
| :--- | :--- | :--- |
| `--base-url` | `http://127.0.0.1:3000` | Server base URL |
| `--clients` | `10` | Number of concurrent virtual clients/persons |
| `--lists` | `20` | Shared lists created before the run |
| `--duration` | `30` | Test duration in seconds |
| `--rate-per-client` | `2` | Target actions/second per client (`0` = unthrottled); global target = clients × rate |
| `--min-members` / `--max-members` | `1` / `5` | Persons sharing each list (range 1–5) |
| `--w-create-list` | `5` | Relative weight: create list |
| `--w-delete-list` | `2` | Relative weight: delete list |
| `--w-create-item` | `40` | Relative weight: create item |
| `--w-check-item` | `30` | Relative weight: check off item |
| `--w-delete-item` | `23` | Relative weight: delete item |
| `--seed` | `1` | Base random seed (reproducible action/membership choices) |
| `--timeout` | `10` | HTTP timeout in seconds |
| `--conflict-retries` | `8` | Max re-applications per action after HTTP 409 |
| `--max-retries-429` | `5` | Max retries after HTTP 429 |
| `--keep-lists` | off | Do not delete test lists at the end |
| `--json-report PATH` | – | Additionally write a machine-readable JSON report |

The action weights are **relative** – only their proportions matter
(e.g. `--w-create-item 50 --w-check-item 30 --w-delete-item 20` results in
50 % / 30 % / 20 % of item actions). At least one weight must be > 0;
actions with weight 0 never run.

## Reading the report

```
action         attempted     ok  raced  skipped failed  conflicts  429s   latency ms avg/p50/p95/p99/max
create_item           62      62      0        0      0         34     0   21.8/20.2/38.6/42.0/44.3
```

| Field | Meaning |
| :--- | :--- |
| `attempted` | How often the action was started |
| `ok` | Finished successfully *and* verified (response shape + fresh GET showed the intended effect) |
| `raced` | Overtaken by a concurrent client (item already checked/deleted by a peer, list deleted meanwhile, …). Expected under sharing – **not an error** |
| `skipped` | Not currently applicable (e.g. no open item exists for `check_item`, or the client is momentarily not a member of any existing list) – also **not an error** |
| `failed` | Real verification failures (unexpected status, wrong version/ETag progression, decryption failure, intended effect missing). These make the exit code 1; the first samples are listed below the table |
| `conflicts` | HTTP 409 responses seen while applying this action (resolved by re-fetch + re-apply) |
| `429s` | HTTP 429 responses (server rate limit), retried after backoff |
| `latency ms avg/p50/p95/p99/max` | End-to-end action duration in milliseconds, including the verification GET: average, median, 95th/99th percentile, maximum |

`attempted = ok + raced + skipped + failed`. `conflicts` and `429s` count
intermediate events inside an action and therefore do not add up in that
sum.

### Exit codes

| Code | Meaning |
| :--- | :--- |
| `0` | Run finished, no verification failures |
| `1` | Run finished, but at least one action failed verification |
| `2` | Setup/parameter error (e.g. invalid arguments, server unreachable) |

## Notes

- The verification GET after each mutation is part of the measured action
  latency and HTTP request count – this intentionally reflects
  "verify everything" rather than raw server throughput. The server's own
  throughput can be derived from the total HTTP request count and the
  report duration.
- `skipped` actions perform a fresh fetch before being declared
  inapplicable, so a high skip rate usually means the workload mix is
  unbalanced (e.g. deleting items faster than they are created).
- Ctrl+C stops the workers gracefully; the report (and cleanup of test
  lists) still runs.
- Generated artifacts such as `report.json` are output files – they are
  not needed by the tester itself.
