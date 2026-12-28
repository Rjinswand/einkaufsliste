#!/usr/bin/env python3
"""Performance / load tester for the Einkaufsliste E2EE API server.

The tester speaks the exact client protocol of the web app (see
``public/js/crypto.js`` and ``public/js/api.js``):

* per list: random ``listId`` (16 bytes) + ``masterKey`` (32 bytes), base64url
* HKDF-SHA256 derives the AES-256-GCM encryption key and the auth token
* documents are JSON, padded to 256-byte blocks and encrypted with
  AES-256-GCM (AAD = listId), exactly like the browser client

Every response is verified (status code, response shape, ETag/version
progression, and – after each mutation – a fresh GET whose decrypted
document must show the intended effect). Virtual clients share lists
(1-5 persons per list) and keep local replicas, so stale versions produce
realistic optimistic-concurrency conflicts (HTTP 409), which are counted
and resolved by re-fetching and re-applying the operation.

Requirements: ``pip install requests cryptography``

Server note: the server's per-IP rate limit (RATE_LIMIT_MAX, default
180/min) is counted per API *request*. For meaningful load tests start the
server with the limit disabled or raised, e.g.::

    RATE_LIMIT_MAX=0 npm start

Examples::

    # 10 clients, shared lists, ~20 actions/s in total, 30 seconds
    python3 perf_test.py --clients 10 --duration 30 --rate-per-client 2

    # item-heavy workload, no list creation/deletion
    python3 perf_test.py --clients 5 --lists 4 --duration 60 \
        --rate-per-client 10 --w-create-list 0 --w-delete-list 0 \
        --w-create-item 50 --w-check-item 30 --w-delete-item 20

    # list churn
    python3 perf_test.py --clients 4 --duration 20 --rate-per-client 5 \
        --w-create-list 30 --w-delete-list 30 --w-create-item 20 \
        --w-check-item 10 --w-delete-item 10 --json-report report.json
"""

from __future__ import annotations

import argparse
import copy
import json
import os
import random
import struct
import sys
import threading
import time
import uuid
from dataclasses import dataclass, field

import requests
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

# --------------------------------------------------------------------------
# Protocol constants (mirror public/js/crypto.js)
# --------------------------------------------------------------------------

HKDF_SALT = b"einkaufsliste-e2ee-v1"
ENC_INFO = b"enc-aes-256-gcm"
AUTH_INFO = b"auth-token"
PADDING_BLOCK_BYTES = 256
LENGTH_PREFIX_BYTES = 4
IV_BYTES = 12

ACTIONS = ("create_list", "delete_list", "create_item", "check_item", "delete_item")

SHOPPING_CATEGORIES = [
    ("supermarkt", "Supermarkt", "🏪"),
    ("discounter", "Discounter", "🛒"),
    ("drogerie", "Drogerie", "🧴"),
]
TODO_CATEGORIES = [
    ("montag", "Montag", "📅"),
    ("dienstag", "Dienstag", "📅"),
    ("mittwoch", "Mittwoch", "📅"),
]


def b64u_encode(data: bytes) -> str:
    import base64

    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64u_decode(text: str) -> bytes:
    import base64

    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def now_ms() -> int:
    return int(time.time() * 1000)


def derive_secrets(master_key_b64: str):
    """Mirror deriveSecrets() in crypto.js -> (enc_key bytes, auth_token str)."""
    master = b64u_decode(master_key_b64)
    if len(master) != 32:
        raise ValueError("invalid master key length")
    enc_key = HKDF(hashes.SHA256(), 32, HKDF_SALT, ENC_INFO).derive(master)
    auth = HKDF(hashes.SHA256(), 32, HKDF_SALT, AUTH_INFO).derive(master)
    return enc_key, b64u_encode(auth)


def encrypt_doc(enc_key: bytes, list_id: str, doc: dict) -> tuple[str, str]:
    plain = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    padded_total = max(
        PADDING_BLOCK_BYTES,
        ((LENGTH_PREFIX_BYTES + len(plain) + PADDING_BLOCK_BYTES - 1)
         // PADDING_BLOCK_BYTES) * PADDING_BLOCK_BYTES,
    )
    padded = struct.pack(">I", len(plain)) + plain
    padded = padded + b"\x00" * (padded_total - len(padded))
    iv = os.urandom(IV_BYTES)
    ct = AESGCM(enc_key).encrypt(iv, padded, list_id.encode("utf-8"))
    return b64u_encode(iv), b64u_encode(ct)


def decrypt_doc(enc_key: bytes, list_id: str, iv_b64: str, ct_b64: str) -> dict:
    plain_padded = AESGCM(enc_key).decrypt(
        b64u_decode(iv_b64), b64u_decode(ct_b64), list_id.encode("utf-8")
    )
    (length,) = struct.unpack(">I", plain_padded[:LENGTH_PREFIX_BYTES])
    plain = plain_padded[LENGTH_PREFIX_BYTES:LENGTH_PREFIX_BYTES + length]
    return json.loads(plain.decode("utf-8"))


# --------------------------------------------------------------------------
# Document factories (mirror createEmptyListDoc / normalizeItem in merge.js)
# --------------------------------------------------------------------------

def empty_doc(title: str, kind: str, now: int) -> dict:
    presets = SHOPPING_CATEGORIES if kind == "shopping" else TODO_CATEGORIES
    return {
        "schema": 2,
        "kind": kind,
        "kindUpdatedAt": now,
        "title": title,
        "titleUpdatedAt": now,
        "emoji": "🛒" if kind == "shopping" else "✅",
        "emojiUpdatedAt": now,
        "customCategories": [
            {"id": cid, "label": label, "emoji": emoji, "order": i,
             "updatedAt": now, "deletedAt": None}
            for i, (cid, label, emoji) in enumerate(presets)
        ],
        "items": [],
    }


def make_item(name: str, qty: str, category: str, now: int, checked: bool = False) -> dict:
    return {
        "id": str(uuid.uuid4()),
        "name": name,
        "qty": qty,
        "category": category,
        "note": "",
        "checked": checked,
        "priority": None,
        "sortOrder": now,
        "createdAt": now,
        "updatedAt": now,
        "deletedAt": None,
    }


def active_items(doc: dict) -> list[dict]:
    return [i for i in doc.get("items", []) if i.get("deletedAt") is None and i.get("name")]


# --------------------------------------------------------------------------
# Errors / outcome sentinels
# --------------------------------------------------------------------------

class VerificationError(Exception):
    """A response did not match what was expected."""


class RacedNoop(Exception):
    """The intended effect was already overtaken by a concurrent client."""


def expect(condition: bool, message: str) -> None:
    if not condition:
        raise VerificationError(message)


# --------------------------------------------------------------------------
# Metrics (thread-safe)
# --------------------------------------------------------------------------

class Metrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stats = {
            a: {"attempted": 0, "ok": 0, "raced": 0, "skipped": 0,
                "failed": 0, "conflicts": 0, "throttled": 0}
            for a in ACTIONS
        }
        self._latencies: dict[str, list[float]] = {a: [] for a in ACTIONS}
        self.requests = 0
        self.failures: list[tuple[str, str]] = []

    def attempted(self, action: str) -> None:
        with self._lock:
            self._stats[action]["attempted"] += 1

    def finish(self, action: str, outcome: str, latency: float) -> None:
        with self._lock:
            self._stats[action][outcome] += 1
            self._latencies[action].append(latency)

    def conflict(self, action: str) -> None:
        with self._lock:
            self._stats[action]["conflicts"] += 1

    def throttled(self, action: str) -> None:
        with self._lock:
            self._stats[action]["throttled"] += 1

    def request_done(self) -> None:
        with self._lock:
            self.requests += 1

    def record_failure(self, action: str, message: str) -> None:
        with self._lock:
            if len(self.failures) < 50:
                self.failures.append((action, message))

    def snapshot_attempted(self) -> int:
        with self._lock:
            return sum(s["attempted"] for s in self._stats.values())

    def summary(self) -> dict:
        with self._lock:
            out = {}
            for action, stats in self._stats.items():
                lat = sorted(self._latencies[action])

                def pct(p: float) -> float:
                    if not lat:
                        return 0.0
                    idx = min(len(lat) - 1, max(0, int(round(p / 100.0 * (len(lat) - 1)))))
                    return lat[idx]

                out[action] = {
                    **stats,
                    "latency_ms": {
                        "avg": round((sum(lat) / len(lat)) * 1000, 2) if lat else 0.0,
                        "p50": round(pct(50) * 1000, 2),
                        "p95": round(pct(95) * 1000, 2),
                        "p99": round(pct(99) * 1000, 2),
                        "max": round(lat[-1] * 1000, 2) if lat else 0.0,
                    },
                }
            return {"actions": out, "total_requests": self.requests,
                    "failures_sample": self.failures[:20]}


# --------------------------------------------------------------------------
# Shared list pool and per-client state
# --------------------------------------------------------------------------

@dataclass
class SharedList:
    list_id: str
    master_key: str
    enc_key: bytes
    auth_token: str
    title: str
    kind: str
    members: set[int]
    created_by: int


class ListPool:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._lists: dict[str, SharedList] = {}
        self.ever_created: dict[str, SharedList] = {}

    def add(self, handle: SharedList) -> None:
        with self._lock:
            self._lists[handle.list_id] = handle
            self.ever_created[handle.list_id] = handle

    def remove(self, list_id: str) -> SharedList | None:
        with self._lock:
            return self._lists.pop(list_id, None)

    def get(self, list_id: str) -> SharedList | None:
        with self._lock:
            return self._lists.get(list_id)

    def member_lists(self, client_id: int) -> list[SharedList]:
        with self._lock:
            return [h for h in self._lists.values() if client_id in h.members]

    def all_created(self) -> list[SharedList]:
        with self._lock:
            return list(self.ever_created.values())


@dataclass
class ClientContext:
    client_id: int
    session: requests.Session
    rng: random.Random
    replica: dict[str, dict] = field(default_factory=dict)  # list_id -> {"doc":..., "version":...}
    item_counter: int = 0
    current_action: str = ""


# --------------------------------------------------------------------------
# HTTP layer with verification (one instance per tester, stateless)
# --------------------------------------------------------------------------

class Api:
    def __init__(self, base_url: str, timeout: float, max_retries: int, metrics: Metrics):
        self.base = base_url.rstrip("/")
        self.timeout = timeout
        self.max_retries = max_retries
        self.metrics = metrics

    # -- low level ------------------------------------------------------
    def _request(self, ctx: ClientContext, method: str, path: str,
                 token: str | None = None, json_body=None, etag: str | None = None):
        headers = {"Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if etag:
            headers["If-None-Match"] = etag
        url = self.base + path
        retries = 0
        while True:
            try:
                resp = ctx.session.request(
                    method, url, headers=headers, json=json_body,
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:
                raise VerificationError(f"{method} {path}: transport error: {exc}") from exc
            self.metrics.request_done()
            if resp.status_code == 429:
                self.metrics.throttled(ctx.current_action)
                if retries >= self.max_retries:
                    raise VerificationError(
                        f"{method} {path}: still rate-limited (429) after {retries} retries")
                retries += 1
                wait = _retry_after_seconds(resp, default=min(2.0 ** retries, 30.0))
                time.sleep(wait)
                continue
            return resp

    @staticmethod
    def _json(resp: requests.Response, context: str) -> dict:
        try:
            data = resp.json()
        except ValueError as exc:
            raise VerificationError(f"{context}: response is not JSON (HTTP {resp.status_code})") from exc
        expect(isinstance(data, dict), f"{context}: JSON response is not an object")
        return data

    # -- endpoints --------------------------------------------------------
    def health(self) -> None:
        resp = self._request(_HEALTH_CTX, "GET", "/api/health")
        expect(resp.status_code == 200, f"health check: expected 200, got {resp.status_code}")
        data = self._json(resp, "health check")
        expect(data.get("ok") is True, f"health check: expected ok=true, got {data!r}")

    def create_list(self, ctx: ClientContext, handle: SharedList, doc: dict) -> int:
        iv, ct = encrypt_doc(handle.enc_key, handle.list_id, doc)
        resp = self._request(ctx, "POST", "/api/lists", token=handle.auth_token,
                             json_body={"id": handle.list_id, "iv": iv, "ciphertext": ct})
        expect(resp.status_code == 201,
               f"create list {handle.list_id}: expected 201, got {resp.status_code}: {resp.text[:200]}")
        data = self._json(resp, "create list")
        expect(data.get("id") == handle.list_id, f"create list: id mismatch {data!r}")
        expect(data.get("version") == 1, f"create list: expected version 1, got {data.get('version')!r}")
        expect(isinstance(data.get("updatedAt"), int), f"create list: updatedAt missing in {data!r}")
        _expect_etag(resp, 1, "create list")
        return 1

    def fetch(self, ctx: ClientContext, handle: SharedList, etag: str | None = None):
        """Returns (status, doc_or_None, version_or_None). Decrypts + verifies shape."""
        resp = self._request(ctx, "GET", f"/api/lists/{handle.list_id}",
                             token=handle.auth_token, etag=etag)
        if resp.status_code == 304:
            return 304, None, None
        if resp.status_code == 404:
            return 404, None, None
        expect(resp.status_code == 200,
               f"fetch list {handle.list_id}: expected 200, got {resp.status_code}: {resp.text[:200]}")
        data = self._json(resp, "fetch list")
        expect(data.get("id") == handle.list_id, f"fetch list: id mismatch {data!r}")
        version = data.get("version")
        expect(isinstance(version, int) and version >= 1,
               f"fetch list: invalid version {version!r}")
        _expect_etag(resp, version, "fetch list")
        expect(isinstance(data.get("iv"), str) and isinstance(data.get("ciphertext"), str),
               "fetch list: iv/ciphertext missing")
        try:
            doc = decrypt_doc(handle.enc_key, handle.list_id, data["iv"], data["ciphertext"])
        except Exception as exc:
            raise VerificationError(f"fetch list {handle.list_id}: decryption failed: {exc}") from exc
        _verify_doc_shape(doc, handle)
        return 200, doc, version

    def put(self, ctx: ClientContext, handle: SharedList, doc: dict, expected_version: int):
        """Returns (status, new_version_or_None, current_or_None)."""
        iv, ct = encrypt_doc(handle.enc_key, handle.list_id, doc)
        resp = self._request(
            ctx, "PUT", f"/api/lists/{handle.list_id}", token=handle.auth_token,
            json_body={"expectedVersion": expected_version, "iv": iv, "ciphertext": ct},
        )
        if resp.status_code == 409:
            payload = self._json(resp, "update list (conflict)")
            current = payload.get("current")
            expect(isinstance(current, dict), "update list: 409 without 'current' payload")
            _expect_etag(resp, current.get("version"), "update list (conflict)")
            return 409, None, current
        if resp.status_code == 404:
            return 404, None, None
        expect(resp.status_code == 200,
               f"update list {handle.list_id}: expected 200, got {resp.status_code}: {resp.text[:200]}")
        data = self._json(resp, "update list")
        expect(data.get("id") == handle.list_id, f"update list: id mismatch {data!r}")
        expect(data.get("version") == expected_version + 1,
               f"update list: expected version {expected_version + 1}, got {data.get('version')!r}")
        _expect_etag(resp, expected_version + 1, "update list")
        return 200, expected_version + 1, None

    def delete(self, ctx: ClientContext, handle: SharedList) -> int:
        resp = self._request(ctx, "DELETE", f"/api/lists/{handle.list_id}",
                             token=handle.auth_token)
        return resp.status_code


def _retry_after_seconds(resp: requests.Response, default: float) -> float:
    raw = resp.headers.get("Retry-After")
    if raw:
        try:
            return max(0.0, min(float(raw), 60.0))
        except ValueError:
            pass
    return default


def _expect_etag(resp: requests.Response, version, context: str) -> None:
    etag = resp.headers.get("ETag")
    if etag is not None and isinstance(version, int):
        expect(etag == f'"v{version}"',
               f"{context}: ETag {etag!r} does not match version {version}")


def _verify_doc_shape(doc, handle: SharedList) -> None:
    expect(isinstance(doc, dict), f"list {handle.list_id}: decrypted doc is not an object")
    expect(doc.get("schema") == 2, f"list {handle.list_id}: expected schema 2, got {doc.get('schema')!r}")
    expect(doc.get("title") == handle.title,
           f"list {handle.list_id}: title mismatch {doc.get('title')!r} != {handle.title!r}")
    expect(doc.get("kind") in ("shopping", "todo"),
           f"list {handle.list_id}: invalid kind {doc.get('kind')!r}")
    expect(isinstance(doc.get("items"), list), f"list {handle.list_id}: items is not a list")
    for item in doc["items"]:
        expect(isinstance(item.get("id"), str) and item["id"], "item without id")
        expect(isinstance(item.get("name"), str), f"item {item.get('id')}: name is not a string")
        expect(isinstance(item.get("checked"), bool), f"item {item.get('id')}: checked is not bool")
        expect(item.get("deletedAt") is None or isinstance(item.get("deletedAt"), (int, float)),
               f"item {item.get('id')}: invalid deletedAt")


_HEALTH_CTX = ClientContext(client_id=-1, session=requests.Session(), rng=random.Random(0))


# --------------------------------------------------------------------------
# Tester: shared-list creation, per-client replicas, operations
# --------------------------------------------------------------------------

class PerfTester:
    def __init__(self, args: argparse.Namespace):
        self.args = args
        self.metrics = Metrics()
        self.api = Api(args.base_url, timeout=args.timeout,
                       max_retries=args.max_retries_429, metrics=self.metrics)
        self.pool = ListPool()
        self.stop_event = threading.Event()
        self._requests_at_run_start = 0
        self._title_counter = 0
        self._title_lock = threading.Lock()

    # -- list creation (used by preload and the create_list action) --------
    def create_shared_list(self, creator: ClientContext, seed_items: int) -> SharedList:
        rng = creator.rng
        kind = rng.choice(["shopping", "todo"])
        with self._title_lock:
            self._title_counter += 1
            title = f"PerfList-{self._title_counter}"
        list_id = b64u_encode(os.urandom(16))
        master_key = b64u_encode(os.urandom(32))
        enc_key, auth_token = derive_secrets(master_key)

        now = now_ms()
        doc = empty_doc(title, kind, now)
        cat_ids = [c["id"] for c in doc["customCategories"]]
        for i in range(seed_items):
            doc["items"].append(make_item(
                f"Seed-{creator.client_id}-{i}", rng.choice(["1", "2 kg", "500 g", ""]),
                rng.choice(cat_ids), now + i))

        handle = SharedList(
            list_id=list_id, master_key=master_key, enc_key=enc_key,
            auth_token=auth_token, title=title, kind=kind,
            members=set(), created_by=creator.client_id,
        )
        version = self.api.create_list(creator, handle, doc)
        expect(version == 1, "internal: create_list did not return version 1")

        # Verify by reading the freshly created list back.
        status, fetched, fetched_version = self.api.fetch(creator, handle)
        expect(status == 200, f"verify created list: expected 200, got {status}")
        expect(fetched_version == 1, f"verify created list: expected version 1, got {fetched_version}")
        fetched_names = {i["name"] for i in active_items(fetched)}
        seed_names = {i["name"] for i in doc["items"]}
        expect(seed_names <= fetched_names,
               f"verify created list: seed items missing after fetch: {seed_names - fetched_names}")

        # Membership: between min_members and max_members persons (1..5),
        # always including the creator.
        max_members = min(self.args.max_members, self.args.clients)
        size = rng.randint(self.args.min_members, max_members)
        others = [c for c in range(self.args.clients) if c != creator.client_id]
        rng.shuffle(others)
        handle.members = {creator.client_id, *others[: size - 1]}

        self.pool.add(handle)
        creator.replica[list_id] = {"doc": copy.deepcopy(doc), "version": 1}
        return handle

    def preload(self, contexts: list[ClientContext]) -> None:
        total = self.args.lists
        for i in range(total):
            creator = contexts[i % len(contexts)]
            creator.current_action = "create_list"
            self.create_shared_list(creator, seed_items=3)
        print(f"Preloaded {total} shared lists (members: {self.args.min_members}.."
              f"{min(self.args.max_members, self.args.clients)} persons each).", flush=True)

    # -- replica helpers ----------------------------------------------------
    def _fetch_into_replica(self, ctx: ClientContext, handle: SharedList) -> str:
        """Fetch fresh state. Returns 'ok', 'gone' or raises VerificationError."""
        status, doc, version = self.api.fetch(ctx, handle)
        if status == 404:
            self.pool.remove(handle.list_id)
            ctx.replica.pop(handle.list_id, None)
            return "gone"
        if status == 304:  # cannot happen without ETag, but be tolerant
            return "ok" if handle.list_id in ctx.replica else "gone"
        ctx.replica[handle.list_id] = {"doc": doc, "version": version}
        return "ok"

    def _ensure_replica(self, ctx: ClientContext, handle: SharedList) -> str:
        if handle.list_id not in ctx.replica:
            return self._fetch_into_replica(ctx, handle)
        return "ok"

    # -- generic optimistic-concurrency mutation -----------------------------
    def mutate(self, ctx: ClientContext, handle: SharedList, action: str,
               mutator, verifier) -> str:
        """Apply mutator(doc)->result on the (possibly stale) replica and PUT.

        On 409: count conflict, fetch server state, re-apply. After a
        successful PUT, verify by fetching + decrypting again.
        Returns 'ok' or 'raced'; raises VerificationError on real mismatch.
        """
        for _attempt in range(self.args.conflict_retries + 1):
            if self._ensure_replica(ctx, handle) == "gone":
                return "raced"
            replica = ctx.replica[handle.list_id]
            doc_copy = copy.deepcopy(replica["doc"])
            try:
                result = mutator(doc_copy)
            except RacedNoop:
                return "raced"

            status, new_version, current = self.api.put(
                ctx, handle, doc_copy, replica["version"])
            if status == 404:
                self.pool.remove(handle.list_id)
                ctx.replica.pop(handle.list_id, None)
                return "raced"
            if status == 409:
                self.metrics.conflict(action)
                remote_doc = self._decrypt_current(handle, current)
                ctx.replica[handle.list_id] = {
                    "doc": remote_doc, "version": current["version"]}
                continue

            # PUT succeeded -> persist locally, then verify via fresh GET.
            ctx.replica[handle.list_id] = {"doc": doc_copy, "version": new_version}
            vstatus, fresh_doc, fresh_version = self.api.fetch(ctx, handle)
            if vstatus == 404:
                self.pool.remove(handle.list_id)
                ctx.replica.pop(handle.list_id, None)
                return "raced"
            expect(vstatus == 200, f"verify after PUT: expected 200, got {vstatus}")
            expect(fresh_version >= new_version,
                   f"verify after PUT: version went backwards {fresh_version} < {new_version}")
            ctx.replica[handle.list_id] = {"doc": fresh_doc, "version": fresh_version}
            verdict = verifier(fresh_doc, result)
            if verdict == "raced":
                return "raced"
            expect(verdict is True, f"effect verification failed for action {action}")
            return "ok"
        raise VerificationError(
            f"{action} on list {handle.list_id}: too many version conflicts "
            f"(>{self.args.conflict_retries} retries)")

    def _decrypt_current(self, handle: SharedList, current: dict) -> dict:
        try:
            doc = decrypt_doc(handle.enc_key, handle.list_id,
                              current["iv"], current["ciphertext"])
        except Exception as exc:
            raise VerificationError(f"decrypt conflict payload failed: {exc}") from exc
        _verify_doc_shape(doc, handle)
        expect(isinstance(current.get("version"), int),
               "conflict payload without numeric version")
        return doc

    # -- actions ---------------------------------------------------------------
    def act_create_list(self, ctx: ClientContext) -> str:
        self.create_shared_list(ctx, seed_items=2)
        return "ok"

    def act_delete_list(self, ctx: ClientContext) -> str:
        candidates = self.pool.member_lists(ctx.client_id)
        if not candidates:
            return "skipped"
        handle = ctx.rng.choice(candidates)
        removed = self.pool.remove(handle.list_id)
        if removed is None:
            return "raced"  # another client deleted it first
        ctx.replica.pop(handle.list_id, None)

        status = self.api.delete(ctx, handle)
        expect(status in (204, 404),
               f"delete list {handle.list_id}: expected 204/404, got {status}")
        # The list must really be gone.
        vstatus, _, _ = self.api.fetch(ctx, handle)
        expect(vstatus == 404,
               f"delete list {handle.list_id}: still fetchable (HTTP {vstatus}) after DELETE {status}")
        return "ok" if status == 204 else "raced"

    def _pick_member_list(self, ctx: ClientContext) -> SharedList | None:
        candidates = self.pool.member_lists(ctx.client_id)
        return ctx.rng.choice(candidates) if candidates else None

    def act_create_item(self, ctx: ClientContext) -> str:
        handle = self._pick_member_list(ctx)
        if handle is None:
            return "skipped"
        ctx.item_counter += 1
        name = f"Item-{ctx.client_id}-{ctx.item_counter}"
        qty = ctx.rng.choice(["", "1", "2", "500 g", "2 kg", "1 L"])

        def mutator(doc):
            cat_ids = [c["id"] for c in doc.get("customCategories", [])] or ["other"]
            item = make_item(name, qty, ctx.rng.choice([*cat_ids, "other"]), now_ms())
            doc["items"].append(item)
            return item["id"]

        def verifier(fresh_doc, item_id):
            for item in fresh_doc["items"]:
                if item["id"] == item_id:
                    if item.get("deletedAt") is not None:
                        return "raced"  # someone deleted it right away
                    expect(item["name"] == name and item["qty"] == qty,
                           f"created item mismatch: {item!r}")
                    if item["checked"] is True:
                        return "raced"  # a peer checked it off immediately
                    return True
            raise VerificationError("created item missing in verify fetch (never tombstoned)")

        return self.mutate(ctx, handle, "create_item", mutator, verifier)

    def _act_on_item(self, ctx: ClientContext, action: str, mode: str) -> str:
        # mode "check": act on an open (unchecked) item and check it off.
        # mode "delete": act on any active item and tombstone it.
        def eligible(doc: dict) -> list[dict]:
            items = active_items(doc)
            if mode == "check":
                return [i for i in items if not i["checked"]]
            return items

        handle = self._pick_member_list(ctx)
        if handle is None:
            return "skipped"
        if self._ensure_replica(ctx, handle) == "gone":
            return "raced"
        if not eligible(ctx.replica[handle.list_id]["doc"]):
            # One fresh look before declaring the action not applicable.
            if self._fetch_into_replica(ctx, handle) == "gone":
                return "raced"
            if not eligible(ctx.replica[handle.list_id]["doc"]):
                return "skipped"

        def mutator(doc):
            candidates = eligible(doc)
            if not candidates:
                raise RacedNoop("no eligible item in freshest doc")
            target = ctx.rng.choice(candidates)
            now = now_ms()
            if mode == "check":
                target["checked"] = True
            else:
                target["deletedAt"] = now
            target["updatedAt"] = now
            return target["id"]

        def verifier(fresh_doc, item_id):
            item = next((i for i in fresh_doc["items"] if i["id"] == item_id), None)
            expect(item is not None, f"target item {item_id} vanished without tombstone")
            if mode == "check":
                if item.get("deletedAt") is not None:
                    return "raced"
                return item["checked"] is True
            return item.get("deletedAt") is not None

        return self.mutate(ctx, handle, action, mutator, verifier)

    def act_check_item(self, ctx: ClientContext) -> str:
        return self._act_on_item(ctx, "check_item", mode="check")

    def act_delete_item(self, ctx: ClientContext) -> str:
        return self._act_on_item(ctx, "delete_item", mode="delete")

    # -- worker ---------------------------------------------------------------
    def worker(self, ctx: ClientContext, weights: list[tuple[str, float]], end_time: float) -> None:
        actions = [a for a, _ in weights]
        probs = [w for _, w in weights]
        rate = self.args.rate_per_client
        interval = (1.0 / rate) if rate and rate > 0 else 0.0
        next_slot = time.monotonic()

        dispatch = {
            "create_list": self.act_create_list,
            "delete_list": self.act_delete_list,
            "create_item": self.act_create_item,
            "check_item": self.act_check_item,
            "delete_item": self.act_delete_item,
        }

        while not self.stop_event.is_set() and time.monotonic() < end_time:
            action = ctx.rng.choices(actions, weights=probs, k=1)[0]
            ctx.current_action = action
            self.metrics.attempted(action)
            started = time.monotonic()
            try:
                outcome = dispatch[action](ctx)
                if outcome not in ("ok", "raced", "skipped"):
                    raise VerificationError(f"internal: unknown outcome {outcome!r}")
            except VerificationError as exc:
                outcome = "failed"
                self.metrics.record_failure(action, str(exc))
            except Exception as exc:  # never let a worker thread die silently
                outcome = "failed"
                self.metrics.record_failure(action, f"unexpected {type(exc).__name__}: {exc}")
            self.metrics.finish(action, outcome, time.monotonic() - started)

            if interval > 0:
                next_slot += interval
                now = time.monotonic()
                if next_slot < now:  # lagging behind: don't burst to catch up
                    next_slot = now + interval
                delay = next_slot - now
                if delay > 0:
                    time.sleep(delay)

    # -- cleanup ---------------------------------------------------------------
    def cleanup(self) -> None:
        session = requests.Session()
        ctx = ClientContext(client_id=-1, session=session, rng=random.Random(0))
        errors = 0
        for handle in self.pool.all_created():
            try:
                status = self.api.delete(ctx, handle)
                if status not in (204, 404):
                    errors += 1
            except Exception:
                errors += 1
        print(f"Cleanup: deleted {len(self.pool.all_created())} test lists "
              f"({errors} errors, already-deleted lists are fine).", flush=True)

    # -- main run ----------------------------------------------------------------
    def run(self) -> int:
        self.api.health()
        print(f"Health check OK against {self.args.base_url}", flush=True)

        contexts: list[ClientContext] = []
        for cid in range(self.args.clients):
            session = requests.Session()
            rng = random.Random((self.args.seed or 0) ^ (cid * 0x9E3779B9))
            contexts.append(ClientContext(client_id=cid, session=session, rng=rng))

        self.preload(contexts)

        weights = [
            ("create_list", self.args.w_create_list),
            ("delete_list", self.args.w_delete_list),
            ("create_item", self.args.w_create_item),
            ("check_item", self.args.w_check_item),
            ("delete_item", self.args.w_delete_item),
        ]
        weights = [(a, w) for a, w in weights if w > 0]

        duration = self.args.duration
        self._requests_at_run_start = self.metrics.requests
        started = time.monotonic()
        end_time = started + duration
        threads = [
            threading.Thread(target=self.worker, args=(ctx, weights, end_time),
                             name=f"client-{ctx.client_id}", daemon=True)
            for ctx in contexts
        ]
        for t in threads:
            t.start()

        try:
            while any(t.is_alive() for t in threads):
                for t in threads:
                    t.join(timeout=5.0)
                if any(t.is_alive() for t in threads):
                    elapsed = time.monotonic() - started
                    done = self.metrics.snapshot_attempted()
                    print(f"  ... {elapsed:6.1f}s / {duration:.0f}s  actions so far: {done}",
                          flush=True)
        except KeyboardInterrupt:
            print("\nInterrupted – stopping workers...", flush=True)
            self.stop_event.set()
            for t in threads:
                t.join(timeout=10.0)

        actual_duration = time.monotonic() - started
        return self._report(actual_duration)

    def _report(self, actual_duration: float) -> int:
        summary = self.metrics.summary()
        summary["total_requests"] -= self._requests_at_run_start
        total_attempts = sum(v["attempted"] for v in summary["actions"].values())
        total_ok = sum(v["ok"] for v in summary["actions"].values())
        total_failed = sum(v["failed"] for v in summary["actions"].values())
        target_global = self.args.clients * self.args.rate_per_client \
            if self.args.rate_per_client > 0 else 0.0

        print("\n" + "=" * 100)
        print("PERFORMANCE TEST REPORT")
        print("=" * 100)
        print(f"Base URL:          {self.args.base_url}")
        print(f"Clients:           {self.args.clients}")
        print(f"Duration:          {actual_duration:.1f}s (target {self.args.duration:.1f}s)")
        print(f"Target rate:       {self.args.rate_per_client}/client/s"
              f" ({target_global:.1f}/s global)" if target_global
              else "Target rate:       unthrottled")
        print(f"Actions attempted: {total_attempts}  |  ok: {total_ok}  |  failed: {total_failed}")
        print(f"Throughput:        {total_attempts / actual_duration:.2f} actions/s"
              f"  ({summary['total_requests']} HTTP requests)")
        print()
        header = (f"{'action':<14}{'attempted':>10}{'ok':>7}{'raced':>7}{'skipped':>9}"
                  f"{'failed':>7}{'conflicts':>11}{'429s':>6}   latency ms avg/p50/p95/p99/max")
        print(header)
        print("-" * len(header))
        for action in ACTIONS:
            s = summary["actions"][action]
            lat = s["latency_ms"]
            print(f"{action:<14}{s['attempted']:>10}{s['ok']:>7}{s['raced']:>7}"
                  f"{s['skipped']:>9}{s['failed']:>7}{s['conflicts']:>11}{s['throttled']:>6}"
                  f"   {lat['avg']:.1f}/{lat['p50']:.1f}/{lat['p95']:.1f}/{lat['p99']:.1f}/{lat['max']:.1f}")

        if summary["failures_sample"]:
            print("\nFailure samples (first ones):")
            for action, message in summary["failures_sample"][:10]:
                print(f"  [{action}] {message}")

        if self.args.json_report:
            report = {
                "base_url": self.args.base_url,
                "clients": self.args.clients,
                "duration_target_s": self.args.duration,
                "duration_actual_s": round(actual_duration, 3),
                "rate_per_client": self.args.rate_per_client,
                "throughput_actions_per_s": round(total_attempts / actual_duration, 3)
                if actual_duration > 0 else 0,
                "total_http_requests": summary["total_requests"],
                "actions": summary["actions"],
                "failures_sample": summary["failures_sample"],
            }
            with open(self.args.json_report, "w", encoding="utf-8") as fh:
                json.dump(report, fh, indent=2, ensure_ascii=False)
            print(f"\nJSON report written to {self.args.json_report}")

        if not self.args.keep_lists:
            self.cleanup()

        return 1 if total_failed > 0 else 0


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="perf_test.py",
        description="Performance/load tester for the Einkaufsliste E2EE server. "
                    "Speaks the real encrypted client protocol, shares lists "
                    "between 1-5 clients (race conditions included) and verifies "
                    "every response.",
        epilog="Examples:\n"
               "  %(prog)s --clients 10 --duration 30 --rate-per-client 2\n"
               "  %(prog)s --clients 5 --lists 4 --duration 60 --rate-per-client 10 "
               "--w-create-list 0 --w-delete-list 0 --json-report report.json\n\n"
               "Note: start the server with RATE_LIMIT_MAX=0 for load tests, "
               "otherwise its per-IP limit (default 180 req/min) dominates.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("--base-url", default="http://127.0.0.1:3000",
                   help="server base URL (default: %(default)s)")
    p.add_argument("--clients", type=int, default=10,
                   help="number of concurrent virtual clients/persons (default: %(default)s)")
    p.add_argument("--lists", type=int, default=20,
                   help="number of shared lists created before the run (default: %(default)s)")
    p.add_argument("--duration", type=float, default=30.0,
                   help="test duration in seconds (default: %(default)s)")
    p.add_argument("--rate-per-client", type=float, default=2.0,
                   help="target actions per second per client; 0 = unthrottled "
                        "(default: %(default)s)")
    p.add_argument("--min-members", type=int, default=1,
                   help="minimum persons sharing a list, 1-5 (default: %(default)s)")
    p.add_argument("--max-members", type=int, default=5,
                   help="maximum persons sharing a list, 1-5 (default: %(default)s)")
    p.add_argument("--w-create-list", type=float, default=5.0,
                   help="relative weight: create list (default: %(default)s)")
    p.add_argument("--w-delete-list", type=float, default=2.0,
                   help="relative weight: delete list (default: %(default)s)")
    p.add_argument("--w-create-item", type=float, default=40.0,
                   help="relative weight: create item (default: %(default)s)")
    p.add_argument("--w-check-item", type=float, default=30.0,
                   help="relative weight: check off item (default: %(default)s)")
    p.add_argument("--w-delete-item", type=float, default=23.0,
                   help="relative weight: delete item (default: %(default)s)")
    p.add_argument("--seed", type=int, default=1,
                   help="base random seed for reproducible runs (default: %(default)s)")
    p.add_argument("--timeout", type=float, default=10.0,
                   help="HTTP timeout in seconds (default: %(default)s)")
    p.add_argument("--conflict-retries", type=int, default=8,
                   help="max re-applications after HTTP 409 per action (default: %(default)s)")
    p.add_argument("--max-retries-429", type=int, default=5,
                   help="max retries after HTTP 429 (rate limited) (default: %(default)s)")
    p.add_argument("--keep-lists", action="store_true",
                   help="do not delete the created test lists at the end")
    p.add_argument("--json-report", default="",
                   help="optional path to write a JSON report to")
    return p


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)

    errors = []
    if args.clients < 1:
        errors.append("--clients must be >= 1")
    if args.lists < 1:
        errors.append("--lists must be >= 1")
    if args.duration <= 0:
        errors.append("--duration must be > 0")
    if args.rate_per_client < 0:
        errors.append("--rate-per-client must be >= 0")
    if not (1 <= args.min_members <= 5):
        errors.append("--min-members must be between 1 and 5")
    if not (1 <= args.max_members <= 5):
        errors.append("--max-members must be between 1 and 5")
    if args.min_members > args.max_members:
        errors.append("--min-members must be <= --max-members")
    weights = [args.w_create_list, args.w_delete_list, args.w_create_item,
               args.w_check_item, args.w_delete_item]
    if any(w < 0 for w in weights):
        errors.append("action weights must be >= 0")
    if sum(weights) <= 0:
        errors.append("at least one action weight must be > 0")
    if errors:
        for err in errors:
            print(f"error: {err}", file=sys.stderr)
        return 2

    tester = PerfTester(args)
    try:
        return tester.run()
    except VerificationError as exc:
        print(f"setup failed: {exc}", file=sys.stderr)
        print("Is the server running? Start it with e.g.:  RATE_LIMIT_MAX=0 npm start",
              file=sys.stderr)
        return 2
    except requests.RequestException as exc:
        print(f"setup failed: cannot reach server at {args.base_url}: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
