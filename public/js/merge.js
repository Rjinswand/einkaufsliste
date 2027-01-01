import {
  FALLBACK_CATEGORY,
  getDefaultPresetForKind,
  normalizeListKind,
  resolveListCategories,
} from './categories.js';

const TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function createItemId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createEmptyListDoc(
  title = 'Einkaufsliste',
  emoji = null,
  now = Date.now(),
  kind = 'shopping'
) {
  const safeKind = normalizeListKind(kind);
  const defaultEmoji = safeKind === 'todo' ? '✅' : '🛒';
  const defaultTitle = safeKind === 'todo' ? 'To-do-Liste' : 'Einkaufsliste';
  return {
    schema: 2,
    kind: safeKind,
    kindUpdatedAt: now,
    title: String(title || defaultTitle).trim().slice(0, 80) || defaultTitle,
    titleUpdatedAt: now,
    emoji: String(emoji || defaultEmoji).slice(0, 8),
    emojiUpdatedAt: now,
    customCategories: getDefaultPresetForKind(safeKind, now),
    items: [],
  };
}

export function normalizeCategory(raw, fallbackOrder = 0) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) {
    return null;
  }
  const id = raw.id.trim().slice(0, 48);
  const label = String(raw.label ?? '').trim().slice(0, 40);
  if (!label) return null;

  return {
    id,
    label,
    emoji: String(raw.emoji ?? '🏷️').trim().slice(0, 8) || '🏷️',
    order: Number.isFinite(raw.order) ? raw.order : fallbackOrder,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    deletedAt: Number.isFinite(raw.deletedAt) ? raw.deletedAt : null,
  };
}

export const PRIORITY_VALUES = ['high', 'medium', 'low'];

export function normalizePriority(value) {
  return PRIORITY_VALUES.includes(value) ? value : null;
}

export function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    return null;
  }
  const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
  const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
  const deletedAt = Number.isFinite(raw.deletedAt) ? raw.deletedAt : null;
  const sortOrder = Number.isFinite(raw.sortOrder) ? raw.sortOrder : createdAt;
  const priority = normalizePriority(raw.priority);

  return {
    id: raw.id,
    name: String(raw.name ?? '').trim().slice(0, 140),
    qty: String(raw.qty ?? '').trim().slice(0, 40),
    category: String(raw.category ?? 'other').trim().slice(0, 48) || 'other',
    note: String(raw.note ?? '').trim().slice(0, 240),
    checked: Boolean(raw.checked),
    priority,
    sortOrder,
    createdAt,
    updatedAt,
    deletedAt,
  };
}

export function compareItems(a, b) {
  const ao = Number.isFinite(a?.sortOrder) ? a.sortOrder : a?.createdAt ?? 0;
  const bo = Number.isFinite(b?.sortOrder) ? b.sortOrder : b?.createdAt ?? 0;
  if (ao !== bo) return ao - bo;
  const ac = Number.isFinite(a?.createdAt) ? a.createdAt : 0;
  const bc = Number.isFinite(b?.createdAt) ? b.createdAt : 0;
  if (ac !== bc) return ac - bc;
  return String(a?.id ?? '').localeCompare(String(b?.id ?? ''));
}

export function normalizeListDoc(raw) {
  if (!raw || typeof raw !== 'object') {
    return createEmptyListDoc();
  }
  const kind = normalizeListKind(raw.kind);
  const customCategories = Array.isArray(raw.customCategories)
    ? raw.customCategories.map((c, idx) => normalizeCategory(c, idx)).filter(Boolean)
    : [];
  const items = Array.isArray(raw.items) ? raw.items.map(normalizeItem).filter(Boolean) : [];
  const defaultTitle = kind === 'todo' ? 'To-do-Liste' : 'Einkaufsliste';
  const defaultEmoji = kind === 'todo' ? '✅' : '🛒';

  return {
    schema: customCategories.length > 0 || raw.schema === 2 ? 2 : 1,
    kind,
    kindUpdatedAt: Number.isFinite(raw.kindUpdatedAt) ? raw.kindUpdatedAt : 0,
    title: String(raw.title ?? defaultTitle).trim().slice(0, 80) || defaultTitle,
    titleUpdatedAt: Number.isFinite(raw.titleUpdatedAt) ? raw.titleUpdatedAt : 0,
    emoji: String(raw.emoji ?? defaultEmoji).trim().slice(0, 8) || defaultEmoji,
    emojiUpdatedAt: Number.isFinite(raw.emojiUpdatedAt) ? raw.emojiUpdatedAt : 0,
    customCategories,
    items,
  };
}

function pickLwwValue(aVal, aTs, bVal, bTs) {
  if (aTs > bTs) return { value: aVal, ts: aTs };
  if (bTs > aTs) return { value: bVal, ts: bTs };
  return aVal >= bVal ? { value: aVal, ts: aTs } : { value: bVal, ts: bTs };
}

function pickWinningRecord(a, b, extraTieBreak = null) {
  if (a.updatedAt > b.updatedAt) return a;
  if (b.updatedAt > a.updatedAt) return b;

  const aDeleted = a.deletedAt !== null;
  const bDeleted = b.deletedAt !== null;
  if (aDeleted !== bDeleted) {
    return aDeleted ? a : b;
  }
  if (extraTieBreak) {
    const decided = extraTieBreak(a, b);
    if (decided) return decided;
  }
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function mergeById(listA, listB, cutoff, extraTieBreak = null) {
  const byId = new Map();
  for (const entry of listA) {
    const existing = byId.get(entry.id);
    byId.set(entry.id, existing ? pickWinningRecord(existing, entry, extraTieBreak) : entry);
  }
  for (const entry of listB) {
    const existing = byId.get(entry.id);
    byId.set(entry.id, existing ? pickWinningRecord(existing, entry, extraTieBreak) : entry);
  }
  return Array.from(byId.values()).filter((e) => e.deletedAt === null || e.deletedAt > cutoff);
}

export function mergeListDocuments(localRaw, remoteRaw, now = Date.now()) {
  const local = normalizeListDoc(localRaw);
  const remote = normalizeListDoc(remoteRaw);

  const kind = pickLwwValue(local.kind, local.kindUpdatedAt, remote.kind, remote.kindUpdatedAt);
  const title = pickLwwValue(local.title, local.titleUpdatedAt, remote.title, remote.titleUpdatedAt);
  const emoji = pickLwwValue(local.emoji, local.emojiUpdatedAt, remote.emoji, remote.emojiUpdatedAt);

  const cutoff = now - TOMBSTONE_MAX_AGE_MS;

  const customCategories = mergeById(local.customCategories, remote.customCategories, cutoff).sort(
    (a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return a.id.localeCompare(b.id);
    }
  );

  const items = mergeById(local.items, remote.items, cutoff, (a, b) => {
    if (a.checked !== b.checked) return a.checked ? a : b;
    return null;
  }).sort(compareItems);

  return {
    schema: customCategories.length > 0 || local.schema === 2 || remote.schema === 2 ? 2 : 1,
    kind: kind.value,
    kindUpdatedAt: kind.ts,
    title: title.value,
    titleUpdatedAt: title.ts,
    emoji: emoji.value,
    emojiUpdatedAt: emoji.ts,
    customCategories,
    items,
  };
}

export function getActiveItems(doc) {
  return (doc?.items || []).filter((item) => item.deletedAt === null && item.name.length > 0);
}

function normalizeCategoryLabel(label) {
  return String(label ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Category resolution for move/copy between lists: keep the source category
// when the target list has it (by id, or – for custom categories whose ids are
// generated per list – by label, preferring an emoji match). Otherwise the
// item ends up without a category ('other').
function resolveTransferCategory(categoryId, targetCategories, sourceCategories = null) {
  const safe = String(categoryId ?? 'other').trim() || 'other';
  if (!Array.isArray(targetCategories) || targetCategories.length === 0) {
    return safe;
  }
  if (targetCategories.some((c) => c?.id === safe)) {
    return safe;
  }

  const sourceCat = Array.isArray(sourceCategories)
    ? sourceCategories.find((c) => c?.id === safe)
    : null;
  const sourceLabel = normalizeCategoryLabel(sourceCat?.label);
  if (sourceLabel) {
    const byLabelAndEmoji = targetCategories.find(
      (c) =>
        normalizeCategoryLabel(c?.label) === sourceLabel &&
        String(c?.emoji ?? '') === String(sourceCat?.emoji ?? '')
    );
    if (byLabelAndEmoji) return byLabelAndEmoji.id;
    const byLabel = targetCategories.find(
      (c) => normalizeCategoryLabel(c?.label) === sourceLabel
    );
    if (byLabel) return byLabel.id;
  }
  return 'other';
}

// History autocomplete for the add-item input: finds items across all
// locally known lists whose name contains the query anywhere
// (case-insensitive substring, e.g. "tom" matches "Tomate" and
// "Bio Tomaten"). Checked and tombstoned items count as history;
// items that are currently open in the target list are excluded.
// The returned categoryId is already resolved against the target list
// (by id, or by label for custom categories – see resolveTransferCategory).
// Results are de-duplicated (name+qty+source category, newest wins) and
// sorted by most recently used first.
export function collectHistorySuggestions({
  entries,
  query,
  currentListId = null,
  currentCategories = null,
  limit = 8,
} = {}) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle || !Array.isArray(entries)) return [];

  const currentEntry = entries.find((e) => e?.listId === currentListId) || null;
  const targetCategories =
    currentCategories ||
    (currentEntry?.doc ? resolveListCategories(currentEntry.doc) : null);
  const targetById = new Map((targetCategories || []).map((c) => [c.id, c]));

  const openKeys = new Set();
  if (currentEntry?.doc) {
    for (const item of currentEntry.doc.items || []) {
      if (item.deletedAt === null && !item.checked && item.name) {
        openKeys.add(`${item.name.toLowerCase()}|${item.category || 'other'}`);
      }
    }
  }

  const byKey = new Map();
  for (const entry of entries) {
    const doc = entry?.doc;
    if (!doc || !Array.isArray(doc.items)) continue;
    const sourceCategories = resolveListCategories(doc);
    for (const item of doc.items) {
      if (!item?.name || !item.name.toLowerCase().includes(needle)) continue;

      const categoryId = targetCategories
        ? resolveTransferCategory(item.category, targetCategories, sourceCategories)
        : item.category || 'other';
      if (openKeys.has(`${item.name.toLowerCase()}|${categoryId}`)) {
        continue; // already open (unchecked) in the target list
      }

      const ts = Number.isFinite(item.updatedAt)
        ? item.updatedAt
        : Number.isFinite(item.createdAt)
          ? item.createdAt
          : 0;
      const key = `${item.name.toLowerCase()}|${item.qty || ''}|${item.category || 'other'}`;
      const existing = byKey.get(key);
      if (existing && existing.updatedAt >= ts) continue;

      const catMeta = targetById.get(categoryId) || FALLBACK_CATEGORY;
      byKey.set(key, {
        name: item.name,
        qty: item.qty || '',
        categoryId,
        categoryLabel: catMeta.label,
        categoryEmoji: catMeta.emoji || '',
        sourceListId: entry.listId || null,
        sourceListTitle: doc.title || '',
        updatedAt: ts,
      });
    }
  }

  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit) || 8));
  return [...byKey.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name, 'de'))
    .slice(0, safeLimit);
}

export function applyReorderItems(docRaw, orderedIds, now = Date.now()) {
  const doc = normalizeListDoc(docRaw);
  const validIds = Array.isArray(orderedIds) ? orderedIds : [];
  if (validIds.length < 2) {
    return { doc, changed: false };
  }

  const byId = new Map(doc.items.map((item) => [item.id, item]));
  const targets = validIds.map((id) => byId.get(id)).filter((item) => item && item.deletedAt === null);
  if (targets.length < 2) {
    return { doc, changed: false };
  }

  // Reuse existing minimum sortOrder and step sequentially so newly added items (sortOrder = Date.now())
  // still appear at the bottom of the category.
  const currentOrders = targets.map((item) =>
    Number.isFinite(item.sortOrder) ? item.sortOrder : item.createdAt ?? 0
  );
  const minOrder = Math.min(...currentOrders);

  // If all existing values have distinct room, ensure strictly increasing values
  let changed = false;
  targets.forEach((item, index) => {
    const nextOrder = minOrder + index;
    if (item.sortOrder !== nextOrder) {
      item.sortOrder = nextOrder;
      item.updatedAt = now;
      changed = true;
    }
  });

  if (changed) {
    doc.items.sort(compareItems);
  }
  return { doc, changed };
}

export function applyMoveItemToCategory(
  docRaw,
  itemId,
  targetCategoryId,
  orderedTargetIds = null,
  now = Date.now()
) {
  const doc = normalizeListDoc(docRaw);
  const target = doc.items.find((item) => item.id === itemId && item.deletedAt === null);
  if (!target) {
    return { doc, previousCategory: null, changed: false };
  }

  const nextCategory = String(targetCategoryId ?? 'other').trim().slice(0, 48) || 'other';
  const previousCategory = target.category;
  let changed = false;

  if (target.category !== nextCategory) {
    target.category = nextCategory;
    target.updatedAt = now;
    changed = true;
  }

  if (Array.isArray(orderedTargetIds) && orderedTargetIds.length >= 2) {
    const byId = new Map(doc.items.map((item) => [item.id, item]));
    const groupTargets = orderedTargetIds
      .map((id) => byId.get(id))
      .filter((item) => item && item.deletedAt === null);
    if (groupTargets.length >= 2) {
      const orders = groupTargets
        .filter((item) => item.id !== itemId)
        .map((item) => (Number.isFinite(item.sortOrder) ? item.sortOrder : item.createdAt ?? 0));
      const minOrder = orders.length > 0 ? Math.min(...orders) : 0;
      groupTargets.forEach((item, index) => {
        const nextOrder = minOrder + index;
        if (item.sortOrder !== nextOrder) {
          item.sortOrder = nextOrder;
          item.updatedAt = now;
          changed = true;
        }
      });
    }
  } else if (changed) {
    // Dropped onto an empty/filtered category pill -> place at the bottom of that category
    target.sortOrder = now;
  }

  if (changed) {
    doc.items.sort(compareItems);
  }
  return { doc, previousCategory, changed };
}

export function applySetCategory(docRaw, itemIds, categoryId, now = Date.now()) {
  const doc = normalizeListDoc(docRaw);
  const idSet = new Set(Array.isArray(itemIds) ? itemIds : []);
  const nextCategory = String(categoryId ?? 'other').trim().slice(0, 48) || 'other';
  const previous = [];

  for (const item of doc.items) {
    if (!idSet.has(item.id) || item.deletedAt !== null) continue;
    if (item.category === nextCategory) continue;
    previous.push({ id: item.id, category: item.category });
    item.category = nextCategory;
    item.updatedAt = now;
  }

  return { doc, previous, changed: previous.length > 0 };
}

export function applySetPriority(docRaw, itemIds, priority, now = Date.now()) {
  const doc = normalizeListDoc(docRaw);
  const idSet = new Set(Array.isArray(itemIds) ? itemIds : []);
  const nextPriority = normalizePriority(priority);
  const previous = [];

  for (const item of doc.items) {
    if (!idSet.has(item.id) || item.deletedAt !== null) continue;
    if (item.priority === nextPriority) continue;
    previous.push({ id: item.id, priority: item.priority });
    item.priority = nextPriority;
    item.updatedAt = now;
  }

  return { doc, previous, changed: previous.length > 0 };
}

export function applyCopyItems(sourceRaw, targetRaw, itemIds, now = Date.now(), targetCategories = null) {
  const source = normalizeListDoc(sourceRaw);
  const target = normalizeListDoc(targetRaw);
  const sourceCategories = resolveListCategories(source);
  const idSet = new Set(Array.isArray(itemIds) ? itemIds : []);
  const copiedItems = [];

  for (const item of source.items) {
    if (!idSet.has(item.id) || item.deletedAt !== null) continue;
    const clone = {
      id: createItemId(),
      name: item.name,
      qty: item.qty,
      category: resolveTransferCategory(item.category, targetCategories, sourceCategories),
      note: item.note,
      checked: false,
      priority: normalizePriority(item.priority),
      sortOrder: now + copiedItems.length,
      createdAt: now + copiedItems.length,
      updatedAt: now,
      deletedAt: null,
    };
    target.items.push(clone);
    copiedItems.push(clone);
  }

  return {
    nextTargetDoc: target,
    createdTargetIds: copiedItems.map((i) => i.id),
    count: copiedItems.length,
  };
}

export function applyMoveItems(sourceRaw, targetRaw, itemIds, now = Date.now(), targetCategories = null) {
  const source = normalizeListDoc(sourceRaw);
  const target = normalizeListDoc(targetRaw);
  const sourceCategories = resolveListCategories(source);
  const idSet = new Set(Array.isArray(itemIds) ? itemIds : []);
  const movedSourceIds = [];
  const createdTargetIds = [];

  for (const item of source.items) {
    if (!idSet.has(item.id) || item.deletedAt !== null) continue;
    item.deletedAt = now;
    item.updatedAt = now;
    movedSourceIds.push(item.id);

    const clone = {
      id: createItemId(),
      name: item.name,
      qty: item.qty,
      category: resolveTransferCategory(item.category, targetCategories, sourceCategories),
      note: item.note,
      checked: item.checked,
      priority: normalizePriority(item.priority),
      sortOrder: now + createdTargetIds.length,
      createdAt: now + createdTargetIds.length,
      updatedAt: now,
      deletedAt: null,
    };
    target.items.push(clone);
    createdTargetIds.push(clone.id);
  }

  return {
    nextSourceDoc: source,
    nextTargetDoc: target,
    movedSourceIds,
    createdTargetIds,
    count: createdTargetIds.length,
  };
}
