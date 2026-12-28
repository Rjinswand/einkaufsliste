import { fetchRemoteList } from './api.js';
import { FALLBACK_CATEGORY, getListKindMeta, resolveListCategories } from './categories.js';
import { decryptListPayload, deriveSecrets, parseShareBundleInput } from './crypto.js';

const PAGE_SIZE = 50;
// Relative API base: the app may be served under a subpath behind a reverse
// proxy (e.g. https://example.org/listen/admin.html -> ./api/admin/...).
const ADMIN_API_BASE = './api/admin';
const PRIORITY_LABELS = { high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };

const el = {};
for (const id of [
  'topbar-user',
  'login-view', 'setup-view', 'dashboard-view',
  'setup-hint', 'login-form', 'login-username', 'login-password', 'login-error',
  'setup-form', 'setup-username', 'setup-password', 'setup-password-confirm', 'setup-error',
  'btn-logout', 'btn-toggle-change-password',
  'change-password-form', 'current-password', 'new-password', 'new-password-confirm',
  'change-password-error', 'change-password-success',
  'stats-grid', 'stats-error',
  'lists-body', 'lists-error', 'lists-total', 'page-info', 'btn-prev-page', 'btn-next-page',
  'content-view', 'content-list-meta', 'secret-form', 'secret-input', 'content-error', 'content-result',
]) {
  el[id] = document.getElementById(id);
}

let currentList = null; // { id, version, sizeBytes, updatedAt } selected for content view
let pageOffset = 0;
let totalLists = 0;

function showView(name) {
  el['login-view'].classList.toggle('hidden', name !== 'login');
  el['setup-view'].classList.toggle('hidden', name !== 'setup');
  el['dashboard-view'].classList.toggle('hidden', name !== 'dashboard');
}

function showError(node, message) {
  node.textContent = message || '';
  node.classList.toggle('hidden', !message);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    // empty or non-JSON body (e.g. 204)
  }
  return { status: res.status, data };
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '–';
  const value = Number(bytes);
  if (!Number.isFinite(value)) return '–';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(ts) {
  if (!ts) return '–';
  return new Date(ts).toLocaleString('de-DE');
}

function statCard(label, value, sub) {
  const card = document.createElement('div');
  card.className = 'stat-card';
  const labelEl = document.createElement('div');
  labelEl.className = 'stat-label';
  labelEl.textContent = label;
  const valueEl = document.createElement('div');
  valueEl.className = 'stat-value';
  valueEl.textContent = value;
  card.append(labelEl, valueEl);
  if (sub) {
    const subEl = document.createElement('div');
    subEl.className = 'stat-sub';
    subEl.textContent = sub;
    card.appendChild(subEl);
  }
  return card;
}

async function loadStats() {
  showError(el['stats-error'], '');
  const { status, data } = await api(`${ADMIN_API_BASE}/stats`);
  if (status === 401) {
    showView('login');
    return;
  }
  if (status !== 200 || !data) {
    showError(el['stats-error'], data?.error || 'Statistiken konnten nicht geladen werden.');
    return;
  }
  const grid = el['stats-grid'];
  grid.replaceChildren(
    statCard('Listen gesamt', String(data.lists.total),
      data.lists.total > 0 ? `Größte Liste: ${formatBytes(data.lists.maxBytes)}` : ''),
    statCard('Speicher (Ciphertext)', formatBytes(data.lists.totalBytes),
      data.lists.total > 0 ? `Ø ${formatBytes(data.lists.avgBytes)} pro Liste` : ''),
    statCard('Datenbank-Größe', formatBytes(data.databaseBytes), ''),
    statCard('Aktualisiert (24 h)', String(data.activity.updated24h),
      `7 Tage: ${data.activity.updated7d}`),
    statCard('Neu erstellt (7 Tage)', String(data.activity.created7d),
      `24 h: ${data.activity.created24h}`),
    statCard('Inaktiv (> 30 Tage)', String(data.activity.inactive30d),
      data.period.firstCreatedAt ? `Älteste Liste: ${formatDate(data.period.firstCreatedAt)}` : ''),
    statCard('Zuletzt geändert', formatDate(data.period.lastUpdatedAt), '')
  );
}

async function loadLists(offset) {
  pageOffset = Math.max(0, offset);
  showError(el['lists-error'], '');
  const { status, data } = await api(`${ADMIN_API_BASE}/lists?limit=${PAGE_SIZE}&offset=${pageOffset}`);
  if (status === 401) {
    showView('login');
    return;
  }
  if (status !== 200 || !data) {
    showError(el['lists-error'], data?.error || 'Listen konnten nicht geladen werden.');
    return;
  }

  totalLists = data.total;
  const tbody = el['lists-body'];
  tbody.replaceChildren();

  if (!data.lists || data.lists.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'empty-cell';
    td.textContent = 'Keine Listen vorhanden.';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    for (const row of data.lists) {
      const tr = document.createElement('tr');

      const idCell = document.createElement('td');
      idCell.className = 'list-id-cell';
      idCell.title = row.id;
      idCell.textContent = row.id.length > 14 ? `${row.id.slice(0, 8)}…${row.id.slice(-4)}` : row.id;

      const versionCell = document.createElement('td');
      versionCell.textContent = String(row.version);

      const sizeCell = document.createElement('td');
      sizeCell.textContent = formatBytes(row.sizeBytes);

      const createdCell = document.createElement('td');
      createdCell.textContent = formatDate(row.createdAt);

      const updatedCell = document.createElement('td');
      updatedCell.textContent = formatDate(row.updatedAt);

      const actionCell = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = 'Inhalt anzeigen';
      btn.addEventListener('click', () => selectListForContent(row));
      actionCell.appendChild(btn);

      tr.append(idCell, versionCell, sizeCell, createdCell, updatedCell, actionCell);
      tbody.appendChild(tr);
    }
  }

  const pages = Math.max(1, Math.ceil(totalLists / PAGE_SIZE));
  const currentPage = Math.floor(pageOffset / PAGE_SIZE) + 1;
  el['lists-total'].textContent = totalLists > 0 ? `(${totalLists})` : '';
  el['page-info'].textContent =
    totalLists > 0 ? `Seite ${currentPage} von ${pages} · ${totalLists} Listen` : 'Keine Listen';
  el['btn-prev-page'].disabled = pageOffset <= 0;
  el['btn-next-page'].disabled = pageOffset + PAGE_SIZE >= totalLists;
}

function selectListForContent(row) {
  currentList = row;
  el['content-view'].classList.remove('hidden');
  el['content-list-meta'].textContent =
    `ID: ${row.id} · Version ${row.version} · ${formatBytes(row.sizeBytes)} · ` +
    `zuletzt geändert ${formatDate(row.updatedAt)}`;
  el['secret-input'].value = '';
  el['content-result'].replaceChildren();
  showError(el['content-error'], '');
  el['secret-input'].focus();
  el['content-view'].scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function extractMasterKey(value, listId) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return null;
  const pair = parseShareBundleInput(trimmed).find((p) => p.listId === listId);
  if (pair) return pair.masterKey;
  if (/^[A-Za-z0-9_-]{43}$/.test(trimmed)) return trimmed;
  return null;
}

function renderContent(doc, fetched) {
  const result = el['content-result'];
  result.replaceChildren();

  const heading = document.createElement('h3');
  heading.textContent = `${doc.emoji || ''} ${doc.title || '(ohne Titel)'}`.trim();
  result.appendChild(heading);

  const kindMeta = getListKindMeta(doc.kind);
  const meta = document.createElement('p');
  meta.className = 'muted';
  meta.textContent =
    `Typ: ${kindMeta.label} · Version ${fetched.version} · ` +
    `zuletzt geändert ${formatDate(fetched.updatedAt)}`;
  result.appendChild(meta);

  const categories = resolveListCategories(doc);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const active = (doc.items || []).filter((i) => i.deletedAt === null && i.name);
  const covered = new Set();

  function renderGroup(category, items) {
    if (items.length === 0) return;
    for (const item of items) covered.add(item.id);

    const title = document.createElement('h4');
    title.className = 'content-group-title';
    title.textContent = `${category.emoji || ''} ${category.label} (${items.length})`.trim();

    const list = document.createElement('ul');
    list.className = 'content-items';
    for (const item of items) {
      const li = document.createElement('li');
      if (item.checked) li.className = 'done';

      const parts = [`${item.checked ? '☑' : '☐'} `];
      if (item.qty) parts.push(`(${item.qty}) `);
      parts.push(item.name);
      li.appendChild(document.createTextNode(parts.join('')));

      const prioLabel = PRIORITY_LABELS[item.priority];
      if (prioLabel) {
        const prio = document.createElement('span');
        prio.className = 'prio';
        prio.textContent = ` · ${prioLabel}`;
        li.appendChild(prio);
      }
      if (item.note) {
        const note = document.createElement('span');
        note.className = 'muted';
        note.textContent = ` — ${item.note}`;
        li.appendChild(note);
      }
      list.appendChild(li);
    }
    result.append(title, list);
  }

  for (const category of categories) {
    renderGroup(category, active.filter((i) => i.category === category.id));
  }
  renderGroup(FALLBACK_CATEGORY, active.filter((i) => !covered.has(i.id)));

  const deletedCount = (doc.items || []).filter((i) => i.deletedAt !== null).length;
  if (deletedCount > 0) {
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = `Gelöschte Einträge (Tombstones): ${deletedCount}`;
    result.appendChild(note);
  }

  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Rohdaten (JSON)';
  const pre = document.createElement('pre');
  pre.className = 'raw-json';
  pre.textContent = JSON.stringify(doc, null, 2);
  details.append(summary, pre);
  result.appendChild(details);
}

async function handleSecretSubmit(event) {
  event.preventDefault();
  showError(el['content-error'], '');
  if (!currentList) return;

  const masterKey = extractMasterKey(el['secret-input'].value, currentList.id);
  if (!masterKey) {
    showError(el['content-error'], 'Secret ungültig oder passt nicht zu dieser Liste.');
    return;
  }

  try {
    const secrets = await deriveSecrets(masterKey);
    const fetched = await fetchRemoteList({
      listId: currentList.id,
      authToken: secrets.authToken,
    });
    if (fetched.notModified) {
      showError(el['content-error'], 'Keine Daten erhalten.');
      return;
    }
    const doc = await decryptListPayload(secrets.encKey, currentList.id, fetched.data);
    renderContent(doc, fetched.data);
  } catch (err) {
    if (err?.status === 404) {
      showError(el['content-error'], 'Diese Liste existiert nicht mehr auf dem Server.');
    } else if (err?.status === 403) {
      showError(el['content-error'], 'Secret passt nicht zu dieser Liste.');
    } else {
      showError(el['content-error'], 'Entschlüsselung fehlgeschlagen. Bitte Secret prüfen.');
    }
  }
}

function showSetup(username) {
  el['setup-username'].value = username || 'admin';
  el['setup-password'].value = '';
  el['setup-password-confirm'].value = '';
  showError(el['setup-error'], '');
  showView('setup');
  el['topbar-user'].classList.add('hidden');
}

function enterDashboard(username) {
  el['topbar-user'].textContent = username ? `👤 ${username}` : '';
  el['topbar-user'].classList.toggle('hidden', !username);
  showView('dashboard');
  void loadStats();
  void loadLists(0);
}

async function init() {
  try {
    const { status, data } = await api(`${ADMIN_API_BASE}/status`);
    if (status === 200 && data) {
      if (data.authenticated) {
        enterDashboard(data.username);
        return;
      }
      if (data.setupPending) {
        showSetup(data.setupUsername);
        return;
      }
      el['setup-hint'].classList.toggle('hidden', !data.needsSetup);
    }
  } catch {
    // Server unreachable: show the login form; submitting will surface the error.
  }
  showView('login');
}

el['login-form'].addEventListener('submit', async (event) => {
  event.preventDefault();
  showError(el['login-error'], '');
  try {
    const { status, data } = await api(`${ADMIN_API_BASE}/login`, {
      method: 'POST',
      body: { username: el['login-username'].value.trim(), password: el['login-password'].value },
    });
    if (status !== 200 || !data) {
      showError(el['login-error'], data?.error || 'Anmeldung fehlgeschlagen.');
      return;
    }
    if (data.needsPasswordSetup) {
      showSetup(data.username);
      return;
    }
    enterDashboard(data.username);
  } catch {
    showError(el['login-error'], 'Server nicht erreichbar.');
  }
});

el['setup-form'].addEventListener('submit', async (event) => {
  event.preventDefault();
  showError(el['setup-error'], '');
  const password = el['setup-password'].value;
  if (password !== el['setup-password-confirm'].value) {
    showError(el['setup-error'], 'Die Passwörter stimmen nicht überein.');
    return;
  }
  try {
    const { status, data } = await api(`${ADMIN_API_BASE}/set-password`, {
      method: 'POST',
      body: { password },
    });
    if (status !== 200 || !data) {
      showError(el['setup-error'], data?.error || 'Passwort konnte nicht gespeichert werden.');
      return;
    }
    enterDashboard(data.username);
  } catch {
    showError(el['setup-error'], 'Server nicht erreichbar.');
  }
});

el['btn-toggle-change-password'].addEventListener('click', () => {
  el['change-password-form'].classList.toggle('hidden');
});

el['change-password-form'].addEventListener('submit', async (event) => {
  event.preventDefault();
  showError(el['change-password-error'], '');
  showError(el['change-password-success'], '');
  const newPassword = el['new-password'].value;
  if (newPassword !== el['new-password-confirm'].value) {
    showError(el['change-password-error'], 'Die neuen Passwörter stimmen nicht überein.');
    return;
  }
  try {
    const { status, data } = await api(`${ADMIN_API_BASE}/change-password`, {
      method: 'POST',
      body: { currentPassword: el['current-password'].value, newPassword },
    });
    if (status !== 200) {
      showError(el['change-password-error'], data?.error || 'Passwortwechsel fehlgeschlagen.');
      return;
    }
    el['current-password'].value = '';
    el['new-password'].value = '';
    el['new-password-confirm'].value = '';
    showError(el['change-password-success'], 'Passwort wurde geändert. Andere Sitzungen wurden abgemeldet.');
  } catch {
    showError(el['change-password-error'], 'Server nicht erreichbar.');
  }
});

el['btn-logout'].addEventListener('click', async () => {
  try {
    await api(`${ADMIN_API_BASE}/logout`, { method: 'POST' });
  } catch {
    // Cookie is cleared by reload below in any case.
  }
  window.location.reload();
});

el['btn-prev-page'].addEventListener('click', () => void loadLists(pageOffset - PAGE_SIZE));
el['btn-next-page'].addEventListener('click', () => void loadLists(pageOffset + PAGE_SIZE));
el['secret-form'].addEventListener('submit', (event) => void handleSecretSubmit(event));

void init();
