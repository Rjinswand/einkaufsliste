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
  'lists-body', 'lists-error', 'lists-success', 'lists-total', 'page-info', 'btn-prev-page', 'btn-next-page',
  'check-all-lists', 'bulk-bar', 'bulk-count', 'btn-delete-selected', 'btn-clear-selection',
  'content-view', 'content-list-meta', 'secret-form', 'secret-input', 'lookup-id', 'content-error', 'content-result',
  'confirm-overlay', 'confirm-text', 'confirm-error', 'btn-confirm-delete', 'btn-cancel-delete',
]) {
  el[id] = document.getElementById(id);
}

let currentList = null; // { id, version, sizeBytes, updatedAt } selected for content view
let pageOffset = 0;
let totalLists = 0;
let sortField = 'updatedAt';
let sortOrder = 'desc';
const selectedIds = new Set(); // survives pagination
let currentPageIds = [];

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

function updateSortIndicators() {
  document.querySelectorAll('.sort-btn').forEach((btn) => {
    const indicator = btn.querySelector('.sort-indicator');
    const active = btn.dataset.sort === sortField;
    if (indicator) indicator.textContent = active ? (sortOrder === 'asc' ? '▲' : '▼') : '';
    const th = btn.closest('th');
    if (th) th.setAttribute('aria-sort', active ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none');
  });
}

function updateBulkBar() {
  const count = selectedIds.size;
  el['bulk-bar'].classList.toggle('hidden', count === 0);
  el['bulk-count'].textContent =
    count === 1 ? '1 Liste ausgewählt' : `${count} Listen ausgewählt`;
  el['btn-delete-selected'].disabled = count === 0;

  const checkAll = el['check-all-lists'];
  const pageSelected = currentPageIds.filter((id) => selectedIds.has(id)).length;
  checkAll.checked = currentPageIds.length > 0 && pageSelected === currentPageIds.length;
  checkAll.indeterminate = pageSelected > 0 && pageSelected < currentPageIds.length;
}

async function loadLists(offset) {
  pageOffset = Math.max(0, offset);
  showError(el['lists-error'], '');
  const { status, data } = await api(
    `${ADMIN_API_BASE}/lists?limit=${PAGE_SIZE}&offset=${pageOffset}&sort=${sortField}&order=${sortOrder}`
  );
  if (status === 401) {
    showView('login');
    return;
  }
  if (status !== 200 || !data) {
    showError(el['lists-error'], data?.error || 'Listen konnten nicht geladen werden.');
    return;
  }

  totalLists = data.total;
  currentPageIds = (data.lists || []).map((row) => row.id);

  // Page vanished after deletions: step back to the previous page.
  if (currentPageIds.length === 0 && totalLists > 0 && pageOffset > 0) {
    return loadLists(pageOffset - PAGE_SIZE);
  }

  const tbody = el['lists-body'];
  tbody.replaceChildren();

  if (!data.lists || data.lists.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.className = 'empty-cell';
    td.textContent = 'Keine Listen vorhanden.';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    for (const row of data.lists) {
      const tr = document.createElement('tr');

      const checkCell = document.createElement('td');
      checkCell.className = 'check-cell';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'list-checkbox';
      checkbox.checked = selectedIds.has(row.id);
      checkbox.setAttribute('aria-label', `Liste ${row.id} auswählen`);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedIds.add(row.id);
        else selectedIds.delete(row.id);
        updateBulkBar();
      });
      checkCell.appendChild(checkbox);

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

      tr.append(checkCell, idCell, versionCell, sizeCell, createdCell, updatedCell, actionCell);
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
  updateSortIndicators();
  updateBulkBar();
}

function selectListForContent(row) {
  currentList = row;
  el['content-view'].classList.remove('hidden');
  el['lookup-id'].value = row.id;
  el['content-list-meta'].textContent =
    `ID: ${row.id} · Version ${row.version} · ${formatBytes(row.sizeBytes)} · ` +
    `zuletzt geändert ${formatDate(row.updatedAt)}`;
  el['secret-input'].value = '';
  el['content-result'].replaceChildren();
  showError(el['content-error'], '');
  el['secret-input'].focus();
  el['content-view'].scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderMetaOnly(meta) {
  const result = el['content-result'];
  result.replaceChildren();

  const heading = document.createElement('h3');
  heading.textContent = 'Metadaten der Liste';
  result.appendChild(heading);

  const dl = document.createElement('dl');
  dl.className = 'meta-list';
  const rows = [
    ['Listen-ID', meta.id],
    ['Version', String(meta.version)],
    ['Größe (Ciphertext)', formatBytes(meta.sizeBytes)],
    ['Erstellt', formatDate(meta.createdAt)],
    ['Zuletzt geändert', formatDate(meta.updatedAt)],
  ];
  for (const [label, value] of rows) {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = `${label}: `;
    const dd = document.createElement('dd');
    dd.textContent = value;
    wrap.append(dt, dd);
    dl.appendChild(wrap);
  }
  result.appendChild(dl);

  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent =
    'Nur Metadaten – zur Anzeige des Inhalts bitte den Master-Key oder einen vollständigen Share-Link eingeben.';
  result.appendChild(hint);
}

// Resolves the lookup form inputs to { targetId, masterKey }.
// Accepts: a share link / id.key / bundle fragment in the secret field
// (a typed Listen-ID selects the matching pair of a bundle), or a bare
// master key combined with the Listen-ID field (or a table-selected list).
function resolveLookupTarget(secretRaw, idInput) {
  const secret = String(secretRaw || '').trim();
  const typedId = String(idInput || '').trim();
  const pairs = secret ? parseShareBundleInput(secret) : [];

  if (pairs.length > 0) {
    if (typedId) {
      const pair = pairs.find((p) => p.listId === typedId);
      if (!pair) return { error: 'Der eingegebene Link gehört nicht zur angegebenen Listen-ID.' };
      return { targetId: pair.listId, masterKey: pair.masterKey };
    }
    if (pairs.length === 1) {
      return { targetId: pairs[0].listId, masterKey: pairs[0].masterKey };
    }
    return { error: 'Der Link enthält mehrere Listen. Bitte zusätzlich die Listen-ID angeben.' };
  }

  if (secret && !/^[A-Za-z0-9_-]{43}$/.test(secret)) {
    return { error: 'Secret ungültig. Bitte Master-Key (43 Zeichen) oder einen vollständigen Share-Link eingeben.' };
  }

  const targetId = typedId || currentList?.id || null;
  if (!targetId) {
    return secret
      ? { error: 'Bitte zusätzlich die Listen-ID angeben oder eine Liste in der Tabelle auswählen.' }
      : { error: 'Bitte Share-Link eingeben oder Listen-ID (und Master-Key) angeben.' };
  }
  return { targetId, masterKey: secret || null };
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

async function handleLookupSubmit(event) {
  event.preventDefault();
  showError(el['content-error'], '');

  const { targetId, masterKey, error } = resolveLookupTarget(
    el['secret-input'].value,
    el['lookup-id'].value
  );
  if (error) {
    showError(el['content-error'], error);
    return;
  }
  el['lookup-id'].value = targetId;

  // Only an ID given (no secret): show the metadata available to the admin.
  if (!masterKey) {
    try {
      const { status, data } = await api(`${ADMIN_API_BASE}/lists/${encodeURIComponent(targetId)}`);
      if (status === 401) {
        showView('login');
        return;
      }
      if (status === 404) {
        showError(el['content-error'], 'Liste nicht gefunden (existiert nicht oder wurde gelöscht).');
        return;
      }
      if (status !== 200 || !data) {
        showError(el['content-error'], data?.error || 'Metadaten konnten nicht geladen werden.');
        return;
      }
      currentList = data;
      el['content-list-meta'].textContent =
        `ID: ${data.id} · Version ${data.version} · ${formatBytes(data.sizeBytes)} · ` +
        `zuletzt geändert ${formatDate(data.updatedAt)}`;
      renderMetaOnly(data);
    } catch {
      showError(el['content-error'], 'Server nicht erreichbar.');
    }
    return;
  }

  try {
    const secrets = await deriveSecrets(masterKey);
    const fetched = await fetchRemoteList({
      listId: targetId,
      authToken: secrets.authToken,
    });
    if (fetched.notModified) {
      showError(el['content-error'], 'Keine Daten erhalten.');
      return;
    }
    const doc = await decryptListPayload(secrets.encKey, targetId, fetched.data);
    currentList = {
      id: targetId,
      version: fetched.data.version,
      sizeBytes: currentList?.id === targetId ? currentList.sizeBytes : undefined,
      updatedAt: fetched.data.updatedAt,
    };
    el['content-list-meta'].textContent =
      `ID: ${targetId} · Version ${fetched.data.version} · zuletzt geändert ${formatDate(fetched.data.updatedAt)}`;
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

function openDeleteConfirm() {
  const count = selectedIds.size;
  if (count === 0) return;
  el['confirm-text'].textContent =
    `${count === 1 ? 'Die ausgewählte Liste wird' : `Die ${count} ausgewählten Listen werden`} ` +
    'endgültig vom Server gelöscht. Alle Besitzer:innen verlieren dadurch sofort ' +
    'den Zugriff – dies lässt sich nicht rückgängig machen.';
  showError(el['confirm-error'], '');
  el['confirm-overlay'].classList.remove('hidden');
}

function closeDeleteConfirm() {
  el['confirm-overlay'].classList.add('hidden');
}

async function confirmDeleteSelected() {
  const ids = [...selectedIds];
  if (ids.length === 0) return;
  showError(el['confirm-error'], '');
  try {
    const { status, data } = await api(`${ADMIN_API_BASE}/lists/delete`, {
      method: 'POST',
      body: { ids },
    });
    if (status === 401) {
      closeDeleteConfirm();
      showView('login');
      return;
    }
    if (status !== 200 || !data) {
      showError(el['confirm-error'], data?.error || 'Löschen fehlgeschlagen.');
      return;
    }

    closeDeleteConfirm();
    for (const id of data.deleted) selectedIds.delete(id);
    if (currentList && data.deleted.includes(currentList.id)) {
      currentList = null;
      el['lookup-id'].value = '';
      el['secret-input'].value = '';
      el['content-list-meta'].textContent = '';
      el['content-result'].replaceChildren();
    }
    const deletedCount = data.deleted.length;
    showError(
      el['lists-success'],
      deletedCount === 1
        ? '1 Liste wurde gelöscht.'
        : `${deletedCount} Listen wurden gelöscht.` +
            (data.missing?.length ? ` ${data.missing.length} waren bereits nicht mehr vorhanden.` : '')
    );
    void loadStats();
    void loadLists(pageOffset);
  } catch {
    showError(el['confirm-error'], 'Server nicht erreichbar.');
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
el['secret-form'].addEventListener('submit', (event) => void handleLookupSubmit(event));

document.querySelectorAll('.sort-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const field = btn.dataset.sort;
    if (field === sortField) {
      sortOrder = sortOrder === 'asc' ? 'desc' : 'asc';
    } else {
      sortField = field;
      sortOrder = 'desc';
    }
    updateSortIndicators();
    void loadLists(0);
  });
});

el['check-all-lists'].addEventListener('change', () => {
  const checkAll = el['check-all-lists'];
  for (const id of currentPageIds) {
    if (checkAll.checked) selectedIds.add(id);
    else selectedIds.delete(id);
  }
  document.querySelectorAll('.list-checkbox').forEach((box) => {
    box.checked = checkAll.checked;
  });
  updateBulkBar();
});

el['btn-clear-selection'].addEventListener('click', () => {
  selectedIds.clear();
  document.querySelectorAll('.list-checkbox').forEach((box) => {
    box.checked = false;
  });
  updateBulkBar();
});

el['btn-delete-selected'].addEventListener('click', openDeleteConfirm);
el['btn-cancel-delete'].addEventListener('click', closeDeleteConfirm);
el['btn-confirm-delete'].addEventListener('click', () => void confirmDeleteSelected());
el['confirm-overlay'].addEventListener('click', (event) => {
  if (event.target === el['confirm-overlay']) closeDeleteConfirm();
});

void init();
