const STORAGE_KEY = 'einkaufsliste_e2ee_state_v1';

export const DEFAULT_LIST_CATEGORIES = [
  { id: 'lcat-einkaufen', label: 'Einkaufen', emoji: '🛒', order: 0 },
  { id: 'lcat-todo', label: 'To-do', emoji: '✅', order: 1 },
];

export function cloneDefaultListCategories() {
  return DEFAULT_LIST_CATEGORIES.map((c) => ({ ...c }));
}

export function createListCategoryId(label = '') {
  const slug = String(label)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const rand =
    globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function'
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(3)), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('')
      : Math.random().toString(16).slice(2, 8);
  return slug ? `lcat-${slug}-${rand}` : `lcat-${rand}`;
}

export function normalizeListCategory(raw, fallbackOrder = 0) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) {
    return null;
  }
  const label = String(raw.label ?? '').trim().slice(0, 40);
  if (!label) return null;
  return {
    id: raw.id.trim().slice(0, 48),
    label,
    emoji: String(raw.emoji ?? '📁').trim().slice(0, 8) || '📁',
    order: Number.isFinite(raw.order) ? raw.order : fallbackOrder,
  };
}

export function sortListCategories(categories) {
  return [...(Array.isArray(categories) ? categories : [])].sort((a, b) => {
    const ao = Number.isFinite(a.order) ? a.order : 0;
    const bo = Number.isFinite(b.order) ? b.order : 0;
    if (ao !== bo) return ao - bo;
    return String(a.label).localeCompare(String(b.label), 'de');
  });
}

const defaultState = () => ({
  activeListId: null,
  theme: 'auto',
  lang: null,
  listCategories: cloneDefaultListCategories(),
  lists: {},
});

let memoryFallback = defaultState();

function readRawState() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultState();

    const listCategories = Array.isArray(parsed.listCategories)
      ? sortListCategories(
          parsed.listCategories
            .map((c, idx) => normalizeListCategory(c, idx))
            .filter(Boolean)
        )
      : cloneDefaultListCategories();

    const lists = parsed.lists && typeof parsed.lists === 'object' ? parsed.lists : {};
    for (const key of Object.keys(lists)) {
      if (lists[key] && typeof lists[key] === 'object') {
        lists[key] = {
          ...lists[key],
          listCategoryId:
            typeof lists[key].listCategoryId === 'string' && lists[key].listCategoryId.trim()
              ? lists[key].listCategoryId.trim()
              : null,
        };
      }
    }

    return {
      activeListId: typeof parsed.activeListId === 'string' ? parsed.activeListId : null,
      theme: ['auto', 'light', 'dark'].includes(parsed.theme) ? parsed.theme : 'auto',
      lang: parsed.lang === 'de' || parsed.lang === 'en' ? parsed.lang : null,
      listCategories,
      lists,
    };
  } catch {
    return memoryFallback;
  }
}

function writeRawState(state) {
  memoryFallback = state;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadState() {
  return readRawState();
}

export function compareListEntries(a, b) {
  const aHasOrder = Number.isFinite(a?.sortOrder);
  const bHasOrder = Number.isFinite(b?.sortOrder);
  if (aHasOrder && bHasOrder && a.sortOrder !== b.sortOrder) {
    return a.sortOrder - b.sortOrder;
  }
  if (aHasOrder !== bHasOrder) {
    return aHasOrder ? -1 : 1;
  }
  const timeDiff = (b?.addedAt || 0) - (a?.addedAt || 0);
  if (timeDiff !== 0) return timeDiff;
  return String(a?.listId || '').localeCompare(String(b?.listId || ''));
}

export function saveListEntry(entry) {
  const state = readRawState();
  const existing = state.lists[entry.listId];
  const sortOrder = Number.isFinite(entry.sortOrder)
    ? entry.sortOrder
    : Number.isFinite(existing?.sortOrder)
      ? existing.sortOrder
      : null;

  state.lists[entry.listId] = {
    listId: entry.listId,
    masterKey: entry.masterKey,
    doc: entry.doc,
    version: entry.version ?? 0,
    dirty: Boolean(entry.dirty),
    existsOnServer: Boolean(entry.existsOnServer),
    deletedOnServer: Boolean(entry.deletedOnServer),
    lastSyncedAt: entry.lastSyncedAt ?? null,
    addedAt: entry.addedAt ?? Date.now(),
    listCategoryId:
      typeof entry.listCategoryId === 'string' && entry.listCategoryId.trim()
        ? entry.listCategoryId.trim()
        : null,
    ...(sortOrder !== null ? { sortOrder } : {}),
  };
  writeRawState(state);
  return state.lists[entry.listId];
}

export function reorderListsInCategory(orderedListIds) {
  const state = readRawState();
  if (!Array.isArray(orderedListIds) || orderedListIds.length < 2) {
    return state;
  }
  let idx = 0;
  for (const listId of orderedListIds) {
    const entry = state.lists[listId];
    if (!entry) continue;
    entry.sortOrder = idx;
    idx += 1;
  }
  writeRawState(state);
  return state;
}

export function moveListToCategoryAndOrder(listId, targetCategoryId, orderedTargetIds = null) {
  const state = readRawState();
  const entry = state.lists[listId];
  if (!entry) return state;

  const normalizedCatId =
    typeof targetCategoryId === 'string' && targetCategoryId.trim()
      ? targetCategoryId.trim()
      : null;

  entry.listCategoryId = normalizedCatId;

  if (Array.isArray(orderedTargetIds) && orderedTargetIds.length > 0) {
    let idx = 0;
    for (const id of orderedTargetIds) {
      const targetEntry = state.lists[id];
      if (!targetEntry) continue;
      targetEntry.sortOrder = idx;
      idx += 1;
    }
  } else {
    // Dropped onto a category pill (e.g. empty category) -> place at end of that category
    const maxOrder = Object.values(state.lists)
      .filter((e) => e.listId !== listId && e.listCategoryId === normalizedCatId && Number.isFinite(e.sortOrder))
      .reduce((max, e) => Math.max(max, e.sortOrder), -1);
    entry.sortOrder = maxOrder + 1;
  }

  writeRawState(state);
  return state;
}

export function assignListCategory(listId, listCategoryId) {
  const state = readRawState();
  const entry = state.lists[listId];
  if (!entry) return null;
  entry.listCategoryId =
    typeof listCategoryId === 'string' && listCategoryId.trim()
      ? listCategoryId.trim()
      : null;
  writeRawState(state);
  return entry;
}

export function saveListCategories(categories) {
  const state = readRawState();
  const normalized = sortListCategories(
    (Array.isArray(categories) ? categories : [])
      .map((c, idx) => normalizeListCategory(c, idx))
      .filter(Boolean)
  ).map((c, idx) => ({ ...c, order: idx }));

  const validIds = new Set(normalized.map((c) => c.id));
  for (const entry of Object.values(state.lists)) {
    if (entry.listCategoryId && !validIds.has(entry.listCategoryId)) {
      entry.listCategoryId = null;
    }
  }

  state.listCategories = normalized;
  writeRawState(state);
  return state;
}

export function removeListEntry(listId) {
  const state = readRawState();
  delete state.lists[listId];
  if (state.activeListId === listId) {
    const remaining = Object.keys(state.lists);
    state.activeListId = remaining.length > 0 ? remaining[0] : null;
  }
  writeRawState(state);
  return state;
}

export function setActiveListId(listId) {
  const state = readRawState();
  state.activeListId = listId;
  writeRawState(state);
}

export function setThemePreference(theme) {
  const state = readRawState();
  state.theme = ['auto', 'light', 'dark'].includes(theme) ? theme : 'auto';
  writeRawState(state);
}

export function setLanguagePreference(lang) {
  const state = readRawState();
  state.lang = lang === 'de' || lang === 'en' ? lang : null;
  writeRawState(state);
}

export function groupListsByCategory(entries, listCategories, categoryFilterId = 'all') {
  const sortedCats = sortListCategories(listCategories);
  const validIds = new Set(sortedCats.map((c) => c.id));
  const allEntries = Object.values(entries || {}).sort(compareListEntries);

  const groups = [];

  for (const cat of sortedCats) {
    if (categoryFilterId !== 'all' && categoryFilterId !== cat.id) continue;
    const items = allEntries.filter((e) => e.listCategoryId === cat.id);
    if (items.length > 0) {
      groups.push({ category: cat, entries: items });
    }
  }

  if (categoryFilterId === 'all' || categoryFilterId === 'none') {
    const unassigned = allEntries.filter(
      (e) => !e.listCategoryId || !validIds.has(e.listCategoryId)
    );
    if (unassigned.length > 0) {
      groups.push({
        category: { id: null, label: 'Ohne Kategorie', emoji: '📁' },
        entries: unassigned,
      });
    }
  }

  return groups;
}
