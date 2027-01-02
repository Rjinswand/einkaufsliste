import {
  buildBundleShareUrl,
  buildShareUrl,
  decryptListPayload,
  deriveSecrets,
  encryptListPayload,
  generateListCredentials,
  isWebCryptoAvailable,
  parseShareBundleInput,
} from './crypto.js';
import { renderQrSvgElement } from './qrcode.js';
import {
  CATEGORY_PRESETS,
  createCategoryId,
  getCategoryMeta,
  getListKindMeta,
  normalizeListKind,
  parseItemInput,
  resolveListCategories,
} from './categories.js';
import {
  applyCopyItems,
  applyMoveItemToCategory,
  applyMoveItems,
  applyReorderItems,
  applySetCategory,
  applySetPriority,
  collectHistorySuggestions,
  compareItems,
  createEmptyListDoc,
  createItemId,
  getActiveItems,
  mergeListDocuments,
  normalizeListDoc,
  normalizePriority,
} from './merge.js';
import { buildBackup, buildPlaintextExport, parseBackup } from './backup.js';
import {
  applyStaticTranslations,
  detectLanguage,
  getLanguage,
  setLanguage,
  translate as t,
} from './i18n.js';
import {
  cloneDefaultListCategories,
  createListCategoryId,
  groupListsByCategory,
  loadState,
  moveListToCategoryAndOrder,
  removeListEntry,
  reorderListsInCategory,
  saveListCategories,
  saveListEntry,
  setActiveListId,
  setLanguagePreference,
  setThemePreference,
} from './storage.js';
import {
  createRemoteList,
  deleteRemoteList,
  fetchRemoteList,
  subscribeListEvents,
  updateRemoteList,
} from './api.js';

const LIST_EMOJIS = ['🛒', '✅', '🥦', '🏠', '📋', '🎉', '🏕️', '🧺', '💊', '⭐'];
const CATEGORY_EMOJIS = ['🏪', '🛒', '🧴', '📅', '🌤️', '☀️', '🏠', '💼', '🎯', '🥦', '🥖', '🥛', '🥤', '💊', '🏷️', '⭐'];

const state = {
  entries: {}, // listId -> stored entry
  listCategories: [], // browser-local freely definable categories (e.g. Einkaufen, To-do, ...)
  drawerCategoryFilter: 'all', // 'all' | 'none' | listCategoryId
  activeListId: null,
  activeCategoryFilter: 'all', // 'all' or item section id
  theme: 'auto',
  lang: 'de',
  completedExpanded: true,
  syncState: 'idle',
  syncText: '',
  syncTextKey: 'ready',
  syncTextParams: null,
  editingItemId: null,
  listMetaMode: 'create', // 'create' | 'rename'
  editingListId: null,
  selectedKind: 'shopping',
  selectedEmoji: '🛒',
  multiShareSelectedIds: new Set(),
  selectedItemIds: new Set(),
  transferMode: 'move', // 'move' | 'copy'
  deferredInstallPrompt: null,
};

const secretsCache = new Map(); // masterKey -> { encKey, authToken, fingerprint }
let activeSseController = null;
let sseReconnectTimer = null;
let sseBackoffMs = 1500;
let syncInFlight = false;
let syncRequestedAgain = false;
let historySuggestions = [];
let historyActiveIndex = -1;
const backgroundSyncInFlight = new Set(); // listIds currently synced in the background (startup sync of inactive lists)
let toastTimer = null;
let debouncePushTimer = null;

// DOM elements
const el = {
  cryptoWarning: document.getElementById('crypto-warning'),
  deletedBanner: document.getElementById('server-deleted-banner'),
  btnReupload: document.getElementById('btn-reupload-list'),
  btnOpenDrawer: document.getElementById('btn-open-drawer'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
  drawer: document.getElementById('lists-drawer'),
  drawerFilterPills: document.getElementById('drawer-filter-pills'),
  drawerLists: document.getElementById('drawer-lists'),
  btnDrawerNewList: document.getElementById('btn-drawer-new-list'),
  btnDrawerImport: document.getElementById('btn-drawer-import'),
  btnDrawerListCats: document.getElementById('btn-drawer-list-cats'),
  btnDrawerShareMulti: document.getElementById('btn-drawer-share-multi'),
  btnInstallPwa: document.getElementById('btn-install-pwa'),
  btnToggleBackup: document.getElementById('btn-toggle-backup'),
  backupSection: document.getElementById('backup-section'),
  btnBackupDownload: document.getElementById('btn-backup-download'),
  btnBackupImport: document.getElementById('btn-backup-import'),
  backupImportFile: document.getElementById('backup-import-file'),
  btnPlaintextExport: document.getElementById('btn-plaintext-export'),
  backupStatus: document.getElementById('backup-status'),
  btnEditTitle: document.getElementById('btn-edit-title'),
  btnToggleSettings: document.getElementById('btn-toggle-settings'),
  settingsSection: document.getElementById('settings-section'),
  btnSettingsSections: document.getElementById('btn-settings-sections'),
  activeEmoji: document.getElementById('active-list-emoji'),
  activeTitle: document.getElementById('active-list-title'),
  syncStatus: document.getElementById('sync-status'),
  syncStatusText: document.getElementById('sync-status-text'),
  btnShare: document.getElementById('btn-share'),
  welcomeView: document.getElementById('welcome-view'),
  btnWelcomeCreateList: document.getElementById('btn-welcome-create-list'),
  btnWelcomeImport: document.getElementById('btn-welcome-import'),
  listView: document.getElementById('list-view'),
  addForm: document.getElementById('add-item-form'),
  addInput: document.getElementById('add-item-input'),
  addCategorySelect: document.getElementById('add-category-select'),
  addSuggestions: document.getElementById('add-suggestions'),
  filterBar: document.getElementById('category-filter-bar'),
  itemsEmpty: document.getElementById('items-empty'),
  itemsEmptySub: document.getElementById('items-empty-sub'),
  openGroups: document.getElementById('open-groups'),
  completedSection: document.getElementById('completed-section'),
  btnToggleCompleted: document.getElementById('btn-toggle-completed'),
  completedCount: document.getElementById('completed-count'),
  btnClearCompleted: document.getElementById('btn-clear-completed'),
  completedList: document.getElementById('completed-list'),
  modalListMeta: document.getElementById('modal-list-meta'),
  modalListMetaTitle: document.getElementById('modal-list-meta-title'),
  formListMeta: document.getElementById('form-list-meta'),
  inputListTitle: document.getElementById('input-list-title'),
  selectListCategory: document.getElementById('select-list-category'),
  btnMetaManageListCats: document.getElementById('btn-meta-manage-list-cats'),
  emojiPicker: document.getElementById('emoji-picker'),
  btnMetaOpenCategories: document.getElementById('btn-meta-open-categories'),
  modalListCategories: document.getElementById('modal-list-categories'),
  listCatManagerList: document.getElementById('list-cat-manager-list'),
  formAddListCategory: document.getElementById('form-add-list-category'),
  inputNewListCatEmoji: document.getElementById('input-new-list-cat-emoji'),
  inputNewListCatLabel: document.getElementById('input-new-list-cat-label'),
  btnRestoreDefaultListCats: document.getElementById('btn-restore-default-list-cats'),
  modalCategories: document.getElementById('modal-categories'),
  categoryPresets: document.getElementById('category-presets'),
  categoryManagerList: document.getElementById('category-manager-list'),
  formAddCategory: document.getElementById('form-add-category'),
  inputNewCatEmoji: document.getElementById('input-new-cat-emoji'),
  inputNewCatLabel: document.getElementById('input-new-cat-label'),
  modalImport: document.getElementById('modal-import'),
  formImport: document.getElementById('form-import'),
  inputImportLink: document.getElementById('input-import-link'),
  importError: document.getElementById('import-error'),
  modalShare: document.getElementById('modal-share'),
  shareUrlInput: document.getElementById('share-url-input'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnNativeShare: document.getElementById('btn-native-share'),
  shareQrWrap: document.getElementById('share-qr-wrap'),
  shareQr: document.getElementById('share-qr'),
  shareQrHint: document.getElementById('share-qr-hint'),
  btnOpenShareMultiFromShare: document.getElementById('btn-open-share-multi-from-share'),
  shareKindLabel: document.getElementById('share-kind-label'),
  shareFingerprint: document.getElementById('share-fingerprint'),
  shareVersion: document.getElementById('share-version'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnRemoveLocal: document.getElementById('btn-remove-local'),
  btnDeleteServer: document.getElementById('btn-delete-server'),
  modalShareMulti: document.getElementById('modal-share-multi'),
  multiShareQuickSelect: document.getElementById('multi-share-quick-select'),
  multiShareList: document.getElementById('multi-share-list'),
  multiShareCount: document.getElementById('multi-share-count'),
  multiShareUrlInput: document.getElementById('multi-share-url-input'),
  btnCopyBundleLink: document.getElementById('btn-copy-bundle-link'),
  btnNativeShareBundle: document.getElementById('btn-native-share-bundle'),
  btnCopyIndividualLinks: document.getElementById('btn-copy-individual-links'),
  multiShareQrWrap: document.getElementById('multi-share-qr-wrap'),
  multiShareQr: document.getElementById('multi-share-qr'),
  multiShareQrHint: document.getElementById('multi-share-qr-hint'),
  modalEditItem: document.getElementById('modal-edit-item'),
  editItemModalTitle: document.getElementById('edit-item-modal-title'),
  editItemNameLabel: document.getElementById('edit-item-name-label'),
  editItemQtyLabel: document.getElementById('edit-item-qty-label'),
  formEditItem: document.getElementById('form-edit-item'),
  editItemName: document.getElementById('edit-item-name'),
  editItemQty: document.getElementById('edit-item-qty'),
  editItemCategory: document.getElementById('edit-item-category'),
  editItemPriority: document.getElementById('edit-item-priority'),
  editItemNote: document.getElementById('edit-item-note'),
  btnDeleteItem: document.getElementById('btn-delete-item'),
  modalTransferItems: document.getElementById('modal-transfer-items'),
  transferModalTitle: document.getElementById('transfer-modal-title'),
  transferModalDesc: document.getElementById('transfer-modal-desc'),
  transferTargetList: document.getElementById('transfer-target-list'),
  transferEmptyHint: document.getElementById('transfer-empty-hint'),
  btnTransferCreateList: document.getElementById('btn-transfer-create-list'),
  bulkActionBar: document.getElementById('bulk-action-bar'),
  bulkSelectionCount: document.getElementById('bulk-selection-count'),
  btnBulkSelectAll: document.getElementById('btn-bulk-select-all'),
  btnBulkClearSelection: document.getElementById('btn-bulk-clear-selection'),
  bulkCategorySelect: document.getElementById('bulk-category-select'),
  btnBulkApplyCategory: document.getElementById('btn-bulk-apply-category'),
  btnBulkDelete: document.getElementById('btn-bulk-delete'),
  btnBulkMove: document.getElementById('btn-bulk-move'),
  btnBulkCopy: document.getElementById('btn-bulk-copy'),
  toast: document.getElementById('toast'),
  toastMessage: document.getElementById('toast-message'),
  toastAction: document.getElementById('toast-action'),
};

function getActiveEntry() {
  if (!state.activeListId) return null;
  return state.entries[state.activeListId] || null;
}

function getActiveCategories() {
  const entry = getActiveEntry();
  if (!entry) return [];
  return resolveListCategories(entry.doc);
}

async function getSecrets(masterKey) {
  let cached = secretsCache.get(masterKey);
  if (!cached) {
    cached = await deriveSecrets(masterKey);
    secretsCache.set(masterKey, cached);
  }
  return cached;
}

function getListCategoryMeta(categoryId) {
  if (!categoryId) return null;
  return state.listCategories.find((c) => c.id === categoryId) || null;
}

function setSyncStatus(status, text, textKey = null, textParams = null) {
  state.syncState = status;
  if (textKey) {
    state.syncTextKey = textKey;
    state.syncTextParams = textParams;
    state.syncText = t(textKey, textParams);
  } else {
    state.syncTextKey = null;
    state.syncTextParams = null;
    state.syncText = text;
  }
  el.syncStatus.dataset.state = status;
  const entry = getActiveEntry();
  const listCat = entry ? getListCategoryMeta(entry.listCategoryId) : null;
  const display = state.syncTextKey ? t(state.syncTextKey, state.syncTextParams) : state.syncText;
  el.syncStatusText.textContent = listCat ? `${listCat.emoji} ${listCat.label} · ${display}` : display;
}

function getKindLabel(kind) {
  return normalizeListKind(kind) === 'todo' ? t('kindTodo') : t('kindShopping');
}

function getKindItemSingular(kind) {
  return normalizeListKind(kind) === 'todo' ? t('itemSingularTodo') : t('itemSingularShopping');
}

function getKindPlaceholder(kind) {
  return normalizeListKind(kind) === 'todo' ? t('addPlaceholderTodo') : t('addPlaceholderShopping');
}

function getKindEmptySub(kind) {
  return normalizeListKind(kind) === 'todo' ? t('emptySubTodo') : t('emptySubShopping');
}

function getPriorityLabel(priority) {
  if (priority === 'high') return t('prioHigh');
  if (priority === 'medium') return t('prioMedium');
  if (priority === 'low') return t('prioLow');
  return '';
}

function formatCategoryLabel(cat) {
  if (!cat) return t('otherSection');
  if (cat.id === 'other') return t('otherSection');
  if (cat.id === null) return t('noCategory');
  return cat.label;
}

function applyLanguage(lang) {
  const active = setLanguage(lang);
  state.lang = active;
  document.querySelectorAll('[data-lang-setting]').forEach((btn) => {
    const isActive = btn.dataset.langSetting === active;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
  applyStaticTranslations(document);
  applyTheme(state.theme);
  setSyncStatus(state.syncState, state.syncText, state.syncTextKey, state.syncTextParams);
  renderActiveList();
  if (el.modalListCategories?.open) renderListCategoryManager();
  if (el.modalCategories?.open) renderCategoryManager();
  if (el.modalShareMulti?.open) renderMultiShareModal();
  if (el.modalShare?.open) {
    const entry = getActiveEntry();
    if (entry) {
      el.shareKindLabel.textContent = getKindLabel(entry.doc?.kind);
      el.shareVersion.textContent = entry.version > 0 ? `v${entry.version}` : t('secLocalOnly');
    }
  }
  if (el.modalListMeta?.open) {
    el.modalListMetaTitle.textContent =
      state.listMetaMode === 'rename' ? t('editListTitle') : t('newListTitle');
    populateListCategorySelect(el.selectListCategory.value || null);
  }
  if (el.modalEditItem?.open) {
    const entry = getActiveEntry();
    if (entry) {
      const itemSingular = getKindItemSingular(entry.doc.kind);
      el.editItemModalTitle.textContent = t('editItemTitle', { item: itemSingular });
      el.editItemNameLabel.textContent = itemSingular;
      el.editItemQtyLabel.textContent =
        normalizeListKind(entry.doc.kind) === 'todo' ? t('qtyLabelTodo') : t('qtyLabelShopping');
      el.editItemQty.placeholder =
        normalizeListKind(entry.doc.kind) === 'todo'
          ? t('qtyPlaceholderTodo')
          : t('qtyPlaceholderShopping');
    }
  }
  if (el.modalTransferItems?.open) {
    const count = state.selectedItemIds.size;
    el.transferModalTitle.textContent =
      state.transferMode === 'copy'
        ? count === 1
          ? t('transferTitleCopyOne')
          : t('transferTitleCopyMany', { count })
        : count === 1
          ? t('transferTitleMoveOne')
          : t('transferTitleMoveMany', { count });
    el.transferModalDesc.textContent =
      state.transferMode === 'copy' ? t('transferDescCopy') : t('transferDescMove');
  }
}

function setLanguageMode(lang) {
  if (lang === getLanguage()) return;
  setLanguagePreference(lang);
  applyLanguage(lang);
  showToast(t('langSwitchedToast'), { durationMs: 2000 });
}

function showToast(message, { actionLabel = null, onAction = null, durationMs = 3600 } = {}) {
  clearTimeout(toastTimer);
  el.toastMessage.textContent = message;
  if (actionLabel && onAction) {
    el.toastAction.textContent = actionLabel;
    el.toastAction.classList.remove('hidden');
    el.toastAction.onclick = () => {
      el.toast.classList.add('hidden');
      onAction();
    };
  } else {
    el.toastAction.classList.add('hidden');
    el.toastAction.onclick = null;
  }
  el.toast.classList.remove('hidden');
  toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, durationMs);
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-theme-setting]').forEach((btn) => {
    const active = btn.dataset.themeSetting === theme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function setThemeMode(theme) {
  if (!['auto', 'light', 'dark'].includes(theme)) return;
  setThemePreference(theme);
  applyTheme(theme);
  const labelKey = { auto: 'themeModeAuto', light: 'themeModeLight', dark: 'themeModeDark' }[theme];
  showToast(t('themeToast', { label: t(labelKey) }), { durationMs: 2000 });
}

function updateAddressHash(entry) {
  if (!entry) {
    if (location.hash) {
      history.replaceState(null, '', location.pathname);
    }
    return;
  }
  const targetHash = `#${entry.listId}.${entry.masterKey}`;
  if (location.hash !== targetHash) {
    history.replaceState(null, '', targetHash);
  }
}

function populateNewCategoryEmojiSelect() {
  el.inputNewCatEmoji.textContent = '';
  el.inputNewListCatEmoji.textContent = '';
  for (const emoji of CATEGORY_EMOJIS) {
    const opt = document.createElement('option');
    opt.value = emoji;
    opt.textContent = emoji;
    el.inputNewCatEmoji.appendChild(opt);

    const optList = document.createElement('option');
    optList.value = emoji;
    optList.textContent = emoji;
    el.inputNewListCatEmoji.appendChild(optList);
  }
}

function populateListCategorySelect(selectedId = null) {
  el.selectListCategory.textContent = '';

  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = t('noCategoryOption');
  el.selectListCategory.appendChild(noneOpt);

  for (const cat of state.listCategories) {
    const opt = document.createElement('option');
    opt.value = cat.id;
    opt.textContent = `${cat.emoji} ${cat.label}`;
    el.selectListCategory.appendChild(opt);
  }

  el.selectListCategory.value =
    selectedId && state.listCategories.some((c) => c.id === selectedId) ? selectedId : '';
}

function syncCategorySelects(categories) {
  const prevAddVal = el.addCategorySelect.value;
  el.addCategorySelect.textContent = '';

  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = t('autoOption');
  el.addCategorySelect.appendChild(autoOpt);

  el.editItemCategory.textContent = '';

  for (const cat of categories) {
    const label = formatCategoryLabel(cat);
    const optAdd = document.createElement('option');
    optAdd.value = cat.id;
    optAdd.textContent = `${cat.emoji} ${label}`;
    el.addCategorySelect.appendChild(optAdd);

    const optEdit = document.createElement('option');
    optEdit.value = cat.id;
    optEdit.textContent = `${cat.emoji} ${label}`;
    el.editItemCategory.appendChild(optEdit);
  }

  if (state.activeCategoryFilter !== 'all' && categories.some((c) => c.id === state.activeCategoryFilter)) {
    el.addCategorySelect.value = state.activeCategoryFilter;
  } else if (prevAddVal === 'auto' || categories.some((c) => c.id === prevAddVal)) {
    el.addCategorySelect.value = prevAddVal;
  } else {
    el.addCategorySelect.value = 'auto';
  }
}

function renderEmojiPicker(selected) {
  state.selectedEmoji = selected;
  el.emojiPicker.textContent = '';
  for (const emoji of LIST_EMOJIS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = emoji === selected ? 'emoji-choice selected' : 'emoji-choice';
    btn.textContent = emoji;
    btn.addEventListener('click', () => renderEmojiPicker(emoji));
    el.emojiPicker.appendChild(btn);
  }
}

function renderKindButtons(kind) {
  state.selectedKind = normalizeListKind(kind);
  for (const btn of document.querySelectorAll('.kind-btn')) {
    const btnKind = btn.getAttribute('data-kind');
    btn.classList.toggle('selected', btnKind === state.selectedKind);
  }
}

function persistEntry(entry) {
  state.entries[entry.listId] = saveListEntry(entry);
}

function renderDrawerFilterPills() {
  if (
    state.drawerCategoryFilter !== 'all' &&
    state.drawerCategoryFilter !== 'none' &&
    !state.listCategories.some((c) => c.id === state.drawerCategoryFilter)
  ) {
    state.drawerCategoryFilter = 'all';
  }

  el.drawerFilterPills.textContent = '';

  const allPill = document.createElement('button');
  allPill.type = 'button';
  allPill.className = state.drawerCategoryFilter === 'all' ? 'drawer-pill active' : 'drawer-pill';
  allPill.textContent = t('filterAll');
  allPill.addEventListener('click', () => {
    state.drawerCategoryFilter = 'all';
    renderDrawer();
  });
  el.drawerFilterPills.appendChild(allPill);

  for (const cat of state.listCategories) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.dataset.drawerCategoryId = cat.id;
    pill.className =
      state.drawerCategoryFilter === cat.id ? 'drawer-pill active' : 'drawer-pill';
    pill.textContent = `${cat.emoji} ${cat.label}`;
    pill.addEventListener('click', () => {
      state.drawerCategoryFilter = cat.id;
      renderDrawer();
    });
    el.drawerFilterPills.appendChild(pill);
  }
}

function renderDrawer() {
  renderDrawerFilterPills();

  el.drawerLists.textContent = '';
  const groups = groupListsByCategory(
    state.entries,
    state.listCategories,
    state.drawerCategoryFilter
  );

  if (groups.length === 0) {
    const p = document.createElement('p');
    p.className = 'drawer-item-meta';
    p.textContent =
      Object.keys(state.entries).length === 0
        ? t('drawerEmpty')
        : t('drawerEmptyCategory');
    el.drawerLists.appendChild(p);
    return;
  }

  const canDragAcrossListCats = state.listCategories.length > 0;

  for (const group of groups) {
    const groupCatAttr = group.category.id ?? '__none__';
    const section = document.createElement('div');
    section.className = 'drawer-group';
    section.dataset.listCategoryId = groupCatAttr;
    const heading = document.createElement('div');
    heading.className = 'drawer-group-title';
    heading.textContent = `${group.category.emoji} ${formatCategoryLabel(group.category)}`;
    section.appendChild(heading);

    const ul = document.createElement('ul');
    ul.className = 'drawer-list';
    ul.dataset.listCategoryId = groupCatAttr;

    for (const entry of group.entries) {
      const li = document.createElement('li');
      li.dataset.listId = entry.listId;
      li.className =
        entry.listId === state.activeListId ? 'drawer-list-row active' : 'drawer-list-row';

      const canReorderLists = group.entries.length >= 2 || canDragAcrossListCats;
      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = canReorderLists
        ? 'drag-handle drawer-drag-handle'
        : 'drag-handle drawer-drag-handle is-placeholder';
      dragHandle.textContent = '⋮⋮';
      if (canReorderLists) {
        dragHandle.title = t('drawerDragTitle');
        dragHandle.setAttribute(
          'aria-label',
          t('drawerDragAria', { title: entry.doc?.title || t('appName') })
        );
        dragHandle.addEventListener('pointerdown', (ev) =>
          startVerticalPointerDrag({
            event: ev,
            row: li,
            handle: dragHandle,
            listSelector: 'ul.drawer-list',
            idKey: 'listId',
            groupSelector: '.drawer-group[data-list-category-id]',
            groupIdKey: 'listCategoryId',
            pillSelector: '.drawer-pill[data-drawer-category-id]',
            pillIdKey: 'drawerCategoryId',
            onReorder: reorderDrawerCategoryLists,
            onMoveToGroup: moveDrawerListToCategory,
          })
        );
        dragHandle.addEventListener('keydown', (ev) => {
          const listEl = li.closest('ul.drawer-list');
          if (!listEl) return;
          if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
            ev.preventDefault();
            const order = Array.from(listEl.children).map((r) => r.dataset.listId);
            const idx = order.indexOf(entry.listId);
            const swapIdx = idx + (ev.key === 'ArrowUp' ? -1 : 1);
            if (idx === -1 || swapIdx < 0 || swapIdx >= order.length) return;
            [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
            reorderDrawerCategoryLists(order);
            document
              .querySelector(
                `.drawer-list-row[data-list-id="${CSS.escape(entry.listId)}"] .drawer-drag-handle`
              )
              ?.focus();
          }
        });
      } else {
        dragHandle.tabIndex = -1;
        dragHandle.setAttribute('aria-hidden', 'true');
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-list-btn';

      const emojiSpan = document.createElement('span');
      emojiSpan.className = 'list-emoji';
      emojiSpan.textContent = entry.doc?.emoji || '📋';

      const info = document.createElement('span');
      info.className = 'drawer-item-info';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'drawer-item-title';
      titleSpan.textContent = entry.doc?.title || t('sharedListFallback');

      const activeItems = getActiveItems(entry.doc);
      const openCount = activeItems.filter((item) => !item.checked).length;
      const metaSpan = document.createElement('span');
      metaSpan.className = 'drawer-item-meta';
      metaSpan.textContent = entry.deletedOnServer
        ? t('drawerDeletedOnServer')
        : openCount === 0
          ? t('drawerNoOpen')
          : t('drawerOpenCount', { count: openCount });

      info.append(titleSpan, metaSpan);
      btn.append(emojiSpan, info);
      btn.addEventListener('click', () => {
        closeDrawer();
        selectList(entry.listId);
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'drawer-row-edit-btn';
      editBtn.textContent = '⋯';
      editBtn.title = t('editListTitle');
      editBtn.setAttribute(
        'aria-label',
        t('drawerEditListAria', { title: entry.doc?.title || t('appName') })
      );
      editBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeDrawer();
        openListMetaModal('rename', entry.listId);
      });

      li.append(dragHandle, btn, editBtn);
      ul.appendChild(li);
    }

    section.appendChild(ul);
    el.drawerLists.appendChild(section);
  }
}

function renderFilterBar(categories, openItems) {
  el.filterBar.textContent = '';

  const counts = new Map();
  for (const item of openItems) {
    const resolvedId = categories.some((c) => c.id === item.category) ? item.category : 'other';
    counts.set(resolvedId, (counts.get(resolvedId) || 0) + 1);
  }

  const allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = state.activeCategoryFilter === 'all' ? 'filter-chip active' : 'filter-chip';
  allChip.setAttribute('role', 'tab');
  allChip.setAttribute('aria-selected', String(state.activeCategoryFilter === 'all'));
  const allLabel = document.createElement('span');
  allLabel.textContent = t('filterAll');
  const allCount = document.createElement('span');
  allCount.className = 'filter-chip-count';
  allCount.textContent = String(openItems.length);
  allChip.append(allLabel, allCount);
  allChip.addEventListener('click', () => {
    state.activeCategoryFilter = 'all';
    el.addCategorySelect.value = 'auto';
    renderActiveList();
  });
  el.filterBar.appendChild(allChip);

  for (const cat of categories) {
    const count = counts.get(cat.id) || 0;
    // Hide empty fallback "Sonstiges" chip unless currently filtered to it
    if (cat.id === 'other' && count === 0 && state.activeCategoryFilter !== 'other') {
      continue;
    }

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.dataset.categoryId = cat.id;
    const isActive = state.activeCategoryFilter === cat.id;
    chip.className = isActive ? 'filter-chip active' : 'filter-chip';
    chip.setAttribute('role', 'tab');
    chip.setAttribute('aria-selected', String(isActive));

    const labelSpan = document.createElement('span');
    labelSpan.textContent = `${cat.emoji} ${formatCategoryLabel(cat)}`;
    const countSpan = document.createElement('span');
    countSpan.className = 'filter-chip-count';
    countSpan.textContent = String(count);
    chip.append(labelSpan, countSpan);

    chip.addEventListener('click', () => {
      state.activeCategoryFilter = isActive ? 'all' : cat.id;
      el.addCategorySelect.value = state.activeCategoryFilter === 'all' ? 'auto' : cat.id;
      renderActiveList();
    });
    el.filterBar.appendChild(chip);
  }

  const manageChip = document.createElement('button');
  manageChip.type = 'button';
  manageChip.className = 'filter-chip filter-chip-manage';
  manageChip.textContent = t('filterSectionsBtn');
  manageChip.addEventListener('click', openCategoryManager);
  el.filterBar.appendChild(manageChip);
}

function reorderDrawerCategoryLists(orderedListIds) {
  const nextState = reorderListsInCategory(orderedListIds);
  state.entries = nextState.lists;
  renderDrawer();
}

function moveDrawerListToCategory({ id, targetGroupId, orderedTargetIds }) {
  const normalizedTarget = targetGroupId === '__none__' ? null : targetGroupId;
  const entry = state.entries[id];
  if (!entry) return;
  const nextState = moveListToCategoryAndOrder(id, normalizedTarget, orderedTargetIds);
  state.entries = nextState.lists;
  setSyncStatus(state.syncState, state.syncText);
  renderDrawer();
  const catMeta = getListCategoryMeta(normalizedTarget);
  const title = entry.doc?.title || t('appName');
  showToast(
    catMeta
      ? `„${title}“ → ${catMeta.emoji} ${catMeta.label}`
      : `„${title}“ → ${t('noCategory')}`,
    { durationMs: 2200 }
  );
}

let activeDragCleanup = null;

function startVerticalPointerDrag({
  event,
  row,
  listSelector,
  idKey,
  groupSelector = null,
  groupIdKey = null,
  pillSelector = null,
  pillIdKey = null,
  onReorder,
  onMoveToGroup = null,
}) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const initialListEl = row.closest(listSelector);
  if (!initialListEl) return;

  const allowCrossGroup = Boolean(onMoveToGroup && groupSelector && groupIdKey);
  const initialGroupEl = groupSelector ? row.closest(groupSelector) : null;
  const initialGroupId = initialGroupEl && groupIdKey ? initialGroupEl.dataset[groupIdKey] : null;
  const initialRows = Array.from(initialListEl.children);
  if (initialRows.length < 2 && !allowCrossGroup) return;

  // Ensure any previous interrupted drag is cleaned up first
  if (activeDragCleanup) {
    activeDragCleanup(false);
  }

  const initialOrder = initialRows.map((r) => r.dataset[idKey]);
  const draggedId = row.dataset[idKey];
  if (!draggedId) return;

  event.preventDefault();

  const rowRect = row.getBoundingClientRect();
  const startX = event.clientX;
  const startY = event.clientY;
  const pointerId = event.pointerId;

  // Floating visual ghost (never moves the real row/handle in the DOM during drag!)
  const ghost = row.cloneNode(true);
  ghost.classList.remove('selected', 'dragging');
  ghost.classList.add('drag-ghost');
  ghost.style.left = `${rowRect.left}px`;
  ghost.style.top = `${rowRect.top}px`;
  ghost.style.width = `${rowRect.width}px`;
  ghost.style.height = `${rowRect.height}px`;
  ghost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghost);

  // Drop insertion line indicator
  const dropIndicator = document.createElement('div');
  dropIndicator.className = 'drop-indicator hidden';
  dropIndicator.setAttribute('aria-hidden', 'true');
  document.body.appendChild(dropIndicator);

  row.classList.add('drag-source');
  document.body.classList.add('is-dragging-any');

  let hoveredPillEl = null;
  let hoveredGroupEl = null;
  let pendingDrop = null;
  let finished = false;

  const setHoveredPill = (nextPill) => {
    if (hoveredPillEl === nextPill) return;
    hoveredPillEl?.classList.remove('drag-over');
    hoveredPillEl = nextPill;
    hoveredPillEl?.classList.add('drag-over');
  };

  const setHoveredGroup = (nextGroup) => {
    if (hoveredGroupEl === nextGroup) return;
    hoveredGroupEl?.classList.remove('drag-over');
    hoveredGroupEl = nextGroup;
    hoveredGroupEl?.classList.add('drag-over');
  };

  const hideIndicator = () => {
    dropIndicator.classList.add('hidden');
  };

  const showIndicator = (listRect, y) => {
    dropIndicator.style.left = `${listRect.left + 8}px`;
    dropIndicator.style.width = `${Math.max(40, listRect.width - 16)}px`;
    dropIndicator.style.top = `${y - 1.5}px`;
    dropIndicator.classList.remove('hidden');
  };

  const cleanup = (commit) => {
    if (finished) return;
    finished = true;
    activeDragCleanup = null;

    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerCancel, true);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('keydown', onKeyDown, true);

    setHoveredPill(null);
    setHoveredGroup(null);
    ghost.remove();
    dropIndicator.remove();
    row.classList.remove('drag-source');
    document.body.classList.remove('is-dragging-any');

    if (!commit || !pendingDrop) return;

    if (pendingDrop.kind === 'pill' && allowCrossGroup) {
      if (pendingDrop.targetGroupId && pendingDrop.targetGroupId !== initialGroupId) {
        onMoveToGroup({
          id: draggedId,
          targetGroupId: pendingDrop.targetGroupId,
          orderedTargetIds: null,
          sourceGroupId: initialGroupId,
        });
      }
      return;
    }

    if (pendingDrop.kind === 'list') {
      const { targetGroupId, targetListEl, insertIndex } = pendingDrop;
      const siblingIds = Array.from(targetListEl.children)
        .map((r) => r.dataset[idKey])
        .filter((id) => id && id !== draggedId);
      const clampedIndex = Math.max(0, Math.min(siblingIds.length, insertIndex));
      const nextOrder = [
        ...siblingIds.slice(0, clampedIndex),
        draggedId,
        ...siblingIds.slice(clampedIndex),
      ];

      if (allowCrossGroup && targetGroupId && targetGroupId !== initialGroupId) {
        onMoveToGroup({
          id: draggedId,
          targetGroupId,
          orderedTargetIds: nextOrder,
          sourceGroupId: initialGroupId,
        });
        return;
      }

      const changed =
        nextOrder.length === initialOrder.length &&
        nextOrder.some((id, idx) => id !== initialOrder[idx]);
      if (changed) {
        onReorder(nextOrder);
      }
    }
  };

  const updateDropTarget = (clientX, clientY) => {
    const underPointer =
      typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(clientX, clientY)
        : null;

    // 1. Category filter pill target (works even for empty/hidden categories)
    if (allowCrossGroup && pillSelector && pillIdKey) {
      const pill = underPointer?.closest?.(pillSelector) || null;
      if (pill && pill.dataset[pillIdKey] !== initialGroupId) {
        setHoveredPill(pill);
        setHoveredGroup(null);
        hideIndicator();
        pendingDrop = { kind: 'pill', targetGroupId: pill.dataset[pillIdKey] };
        return;
      }
      setHoveredPill(null);
    }

    // 2. Category group card / drawer group target
    let targetGroup = null;
    let targetListEl = null;
    let targetGroupId = initialGroupId;

    if (allowCrossGroup && groupSelector && groupIdKey) {
      targetGroup = underPointer?.closest?.(groupSelector) || null;
      if (targetGroup) {
        targetGroupId = targetGroup.dataset[groupIdKey];
        targetListEl = targetGroup.querySelector(listSelector);
        setHoveredGroup(targetGroupId !== initialGroupId ? targetGroup : null);
      } else {
        setHoveredGroup(null);
      }
    } else {
      targetListEl = initialListEl;
    }

    if (!targetListEl) {
      hideIndicator();
      pendingDrop = null;
      return;
    }

    const listRect = targetListEl.getBoundingClientRect();
    const siblings = Array.from(targetListEl.children).filter((r) => r !== row);
    let insertIndex = siblings.length;
    let indicatorY = listRect.bottom;

    if (siblings.length > 0) {
      indicatorY = siblings[siblings.length - 1].getBoundingClientRect().bottom;
      for (let i = 0; i < siblings.length; i += 1) {
        const rect = siblings[i].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          insertIndex = i;
          indicatorY = rect.top;
          break;
        }
      }
    }

    showIndicator(listRect, indicatorY);
    pendingDrop = {
      kind: 'list',
      targetGroupId,
      targetListEl,
      insertIndex,
    };
  };

  const onPointerMove = (moveEvent) => {
    if (moveEvent.pointerId !== pointerId) return;
    moveEvent.preventDefault();
    const dx = allowCrossGroup ? moveEvent.clientX - startX : 0;
    const dy = moveEvent.clientY - startY;
    ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    updateDropTarget(moveEvent.clientX, moveEvent.clientY);
  };

  const onPointerUp = (upEvent) => {
    if (upEvent.pointerId !== pointerId) return;
    updateDropTarget(upEvent.clientX, upEvent.clientY);
    cleanup(true);
  };

  const onPointerCancel = (cancelEvent) => {
    if (cancelEvent.pointerId !== pointerId) return;
    cleanup(false);
  };

  const onWindowBlur = () => cleanup(false);

  const onKeyDown = (keyEvent) => {
    if (keyEvent.key === 'Escape') {
      keyEvent.preventDefault();
      cleanup(false);
    }
  };

  activeDragCleanup = cleanup;
  window.addEventListener('pointermove', onPointerMove, { passive: false, capture: true });
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerCancel, true);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('keydown', onKeyDown, true);
}

function startItemPointerDrag(event, li, handle) {
  startVerticalPointerDrag({
    event,
    row: li,
    handle,
    listSelector: 'ul.item-list',
    idKey: 'itemId',
    groupSelector: 'section.group-card[data-category-id]',
    groupIdKey: 'categoryId',
    pillSelector: '.filter-chip[data-category-id]',
    pillIdKey: 'categoryId',
    onReorder: reorderActiveGroup,
    onMoveToGroup: moveActiveItemToCategory,
  });
}

function moveActiveItemToCategory({ id, targetGroupId, orderedTargetIds }) {
  const entry = getActiveEntry();
  if (!entry) return;
  const targetItem = entry.doc.items.find((i) => i.id === id && i.deletedAt === null);
  if (!targetItem) return;
  const itemName = targetItem.name;
  const categories = resolveListCategories(entry.doc);
  const catMeta = getCategoryMeta(targetGroupId, categories);

  let previousCategory = null;
  let didChange = false;
  mutateActiveDoc((doc, now) => {
    const res = applyMoveItemToCategory(doc, id, targetGroupId, orderedTargetIds, now);
    if (res.changed) {
      doc.items = res.doc.items;
      previousCategory = res.previousCategory;
      didChange = true;
    }
  });

  if (!didChange || !previousCategory || previousCategory === targetGroupId) return;

  showToast(
    t('draggedToCategory', {
      name: itemName,
      cat: `${catMeta.emoji} ${formatCategoryLabel(catMeta)}`,
    }),
    {
      actionLabel: t('undo'),
    onAction: () => {
      mutateActiveDoc((doc, now) => {
        const item = doc.items.find((i) => i.id === id);
        if (item) {
          item.category = previousCategory;
          item.updatedAt = now;
        }
      });
    },
  });
}

function reorderActiveGroup(orderedIds) {
  mutateActiveDoc((doc, now) => {
    const { doc: updated, changed } = applyReorderItems(doc, orderedIds, now);
    if (changed) {
      doc.items = updated.items;
    }
  });
}

function moveItemByOffset(itemId, direction, listEl) {
  const rows = Array.from(listEl.children);
  const order = rows.map((r) => r.dataset.itemId);
  const idx = order.indexOf(itemId);
  const swapIdx = idx + direction;
  if (idx === -1 || swapIdx < 0 || swapIdx >= order.length) return;
  [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
  reorderActiveGroup(order);
  const refocused = document.querySelector(
    `.item-row[data-item-id="${CSS.escape(itemId)}"] .drag-handle`
  );
  refocused?.focus();
}

const PRIORITY_LABELS = {
  high: 'Hoch',
  medium: 'Mittel',
  low: 'Niedrig',
};

function createItemRow(item, { allowReorder = false, showDragPlaceholder = false } = {}) {
  const isSelected = state.selectedItemIds.has(item.id);
  const priority = normalizePriority(item.priority);
  const li = document.createElement('li');
  li.dataset.itemId = item.id;
  const classes = ['item-row'];
  if (item.checked) classes.push('checked');
  if (isSelected) classes.push('selected');
  if (priority) classes.push(`prio-${priority}`);
  li.className = classes.join(' ');

  // Left: round radio-style multi-select toggle
  const selectBtn = document.createElement('button');
  selectBtn.type = 'button';
  selectBtn.className = 'select-btn';
  selectBtn.setAttribute('role', 'checkbox');
  selectBtn.setAttribute('aria-checked', String(isSelected));
  selectBtn.setAttribute(
    'aria-label',
    isSelected ? t('deselectItem', { name: item.name }) : t('selectItem', { name: item.name })
  );
  const radioDot = document.createElement('span');
  radioDot.className = 'select-radio';
  radioDot.setAttribute('aria-hidden', 'true');
  selectBtn.appendChild(radioDot);
  selectBtn.addEventListener('click', () => toggleItemSelected(item.id));

  // Middle: tap to edit item details
  const bodyBtn = document.createElement('button');
  bodyBtn.type = 'button';
  bodyBtn.className = 'item-body';
  bodyBtn.addEventListener('click', () => openEditItemModal(item.id));

  const mainLine = document.createElement('span');
  mainLine.className = 'item-main-line';

  if (item.qty) {
    const qtyBadge = document.createElement('span');
    qtyBadge.className = 'item-qty';
    qtyBadge.textContent = item.qty;
    mainLine.appendChild(qtyBadge);
  }

  const nameSpan = document.createElement('span');
  nameSpan.className = 'item-name';
  nameSpan.textContent = item.name;
  mainLine.appendChild(nameSpan);

  if (priority) {
    const prioLabel = getPriorityLabel(priority);
    if (prioLabel) {
      const prioBadge = document.createElement('span');
      prioBadge.className = `item-prio-badge prio-${priority}`;
      prioBadge.textContent = prioLabel;
      mainLine.appendChild(prioBadge);
    }
  }

  bodyBtn.appendChild(mainLine);

  if (item.note) {
    const noteSpan = document.createElement('span');
    noteSpan.className = 'item-note';
    noteSpan.textContent = item.note;
    bodyBtn.appendChild(noteSpan);
  }

  // Right: checkbox for "erledigt"
  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'check-btn';
  checkBtn.setAttribute('role', 'checkbox');
  checkBtn.setAttribute('aria-checked', String(Boolean(item.checked)));
  checkBtn.setAttribute(
    'aria-label',
    item.checked ? t('markOpen', { name: item.name }) : t('markDone', { name: item.name })
  );
  const box = document.createElement('span');
  box.className = 'check-box';
  box.setAttribute('aria-hidden', 'true');
  box.textContent = item.checked ? '✓' : '';
  checkBtn.appendChild(box);
  checkBtn.addEventListener('click', () => toggleItemChecked(item.id));

  if (allowReorder || showDragPlaceholder) {
    const dragHandle = document.createElement('button');
    dragHandle.type = 'button';
    dragHandle.className = allowReorder ? 'drag-handle' : 'drag-handle is-placeholder';
    dragHandle.textContent = '⋮⋮';
    if (allowReorder) {
      dragHandle.title = t('dragItemTitle');
      dragHandle.setAttribute('aria-label', t('dragItemAria', { name: item.name }));
      dragHandle.addEventListener('pointerdown', (ev) => startItemPointerDrag(ev, li, dragHandle));
      dragHandle.addEventListener('keydown', (ev) => {
        const listEl = li.closest('ul.item-list');
        if (!listEl) return;
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          moveItemByOffset(item.id, -1, listEl);
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          moveItemByOffset(item.id, 1, listEl);
        }
      });
    } else {
      dragHandle.tabIndex = -1;
      dragHandle.setAttribute('aria-hidden', 'true');
    }
    li.append(selectBtn, bodyBtn, dragHandle, checkBtn);
  } else {
    li.append(selectBtn, bodyBtn, checkBtn);
  }

  return li;
}

function getVisibleActiveItemsForSelection() {
  const entry = getActiveEntry();
  if (!entry) return [];
  const categories = resolveListCategories(entry.doc);
  const items = getActiveItems(entry.doc);
  if (state.activeCategoryFilter === 'all') return items;
  return items.filter((item) => {
    const resolvedId = categories.some((c) => c.id === item.category) ? item.category : 'other';
    return resolvedId === state.activeCategoryFilter;
  });
}

function renderBulkActionBar() {
  const entry = getActiveEntry();
  if (!entry) {
    state.selectedItemIds.clear();
  } else {
    const activeIds = new Set(getActiveItems(entry.doc).map((i) => i.id));
    for (const id of Array.from(state.selectedItemIds)) {
      if (!activeIds.has(id)) {
        state.selectedItemIds.delete(id);
      }
    }
  }

  const count = state.selectedItemIds.size;
  const visible = count > 0;
  el.bulkActionBar.classList.toggle('hidden', !visible);
  document.body.classList.toggle('has-selection', visible);

  if (visible) {
    el.bulkSelectionCount.textContent =
      count === 1 ? t('selectedOne') : t('selectedMany', { count });
    const visibleItems = getVisibleActiveItemsForSelection();
    const allSelected =
      visibleItems.length > 0 && visibleItems.every((i) => state.selectedItemIds.has(i.id));
    el.btnBulkSelectAll.textContent = allSelected ? t('filterNone') : t('filterAll');

    if (entry) {
      const categories = resolveListCategories(entry.doc);
      const prevValue = el.bulkCategorySelect.value;
      el.bulkCategorySelect.textContent = '';
      for (const cat of categories) {
        const opt = document.createElement('option');
        opt.value = cat.id;
        opt.textContent = `${cat.emoji} ${formatCategoryLabel(cat)}`;
        el.bulkCategorySelect.appendChild(opt);
      }
      if (categories.some((c) => c.id === prevValue)) {
        el.bulkCategorySelect.value = prevValue;
      } else if (
        state.activeCategoryFilter !== 'all' &&
        categories.some((c) => c.id === state.activeCategoryFilter)
      ) {
        el.bulkCategorySelect.value = state.activeCategoryFilter;
      }
    }
  }
}

function toggleItemSelected(itemId) {
  if (state.selectedItemIds.has(itemId)) {
    state.selectedItemIds.delete(itemId);
  } else {
    state.selectedItemIds.add(itemId);
  }
  renderActiveList();
}

function clearItemSelection() {
  if (state.selectedItemIds.size === 0) return;
  state.selectedItemIds.clear();
  renderActiveList();
}

function toggleSelectAllVisibleItems() {
  const visibleItems = getVisibleActiveItemsForSelection();
  if (visibleItems.length === 0) return;
  const allSelected = visibleItems.every((i) => state.selectedItemIds.has(i.id));
  if (allSelected) {
    for (const item of visibleItems) {
      state.selectedItemIds.delete(item.id);
    }
  } else {
    for (const item of visibleItems) {
      state.selectedItemIds.add(item.id);
    }
  }
  renderActiveList();
}

function setCategoryForSelectedItems() {
  const entry = getActiveEntry();
  const ids = Array.from(state.selectedItemIds);
  const categoryId = el.bulkCategorySelect.value;
  if (!entry || ids.length === 0 || !categoryId) return;

  const categories = resolveListCategories(entry.doc);
  const catMeta = getCategoryMeta(categoryId, categories);

  let previousSnapshot = [];
  state.selectedItemIds.clear();
  mutateActiveDoc((doc, now) => {
    const res = applySetCategory(doc, ids, categoryId, now);
    if (res.changed) {
      doc.items = res.doc.items;
      previousSnapshot = res.previous;
    }
  });

  if (previousSnapshot.length === 0) return;

  const catText = `${catMeta.emoji} ${formatCategoryLabel(catMeta)}`;
  const countText =
    previousSnapshot.length === 1
      ? t('catMovedOne', { cat: catText })
      : t('catMovedMany', { count: previousSnapshot.length, cat: catText });

  showToast(countText, {
    actionLabel: t('undo'),
    onAction: () => {
      const prevMap = new Map(previousSnapshot.map((p) => [p.id, p.category]));
      mutateActiveDoc((doc, now) => {
        for (const item of doc.items) {
          if (prevMap.has(item.id)) {
            item.category = prevMap.get(item.id);
            item.updatedAt = now;
          }
        }
      });
    },
  });
}

function setPriorityForSelectedItems(rawPriority) {
  const ids = Array.from(state.selectedItemIds);
  if (ids.length === 0) return;
  const priority = normalizePriority(rawPriority);

  let previousSnapshot = [];
  state.selectedItemIds.clear();
  mutateActiveDoc((doc, now) => {
    const res = applySetPriority(doc, ids, priority, now);
    if (res.changed) {
      doc.items = res.doc.items;
      previousSnapshot = res.previous;
    }
  });

  if (previousSnapshot.length === 0) return;

  const prefix =
    previousSnapshot.length === 1
      ? t('oneEntryPrefix')
      : t('manyEntriesPrefix', { count: previousSnapshot.length });
  const countText = priority
    ? t('prioToastSet', { prefix, label: getPriorityLabel(priority) })
    : t('prioToastCleared', { prefix });

  showToast(countText, {
    actionLabel: t('undo'),
    onAction: () => {
      const prevMap = new Map(previousSnapshot.map((p) => [p.id, p.priority]));
      mutateActiveDoc((doc, now) => {
        for (const item of doc.items) {
          if (prevMap.has(item.id)) {
            item.priority = prevMap.get(item.id);
            item.updatedAt = now;
          }
        }
      });
    },
  });
}

function deleteSelectedItemsWithUndo() {
  const ids = Array.from(state.selectedItemIds);
  if (ids.length === 0) return;

  state.selectedItemIds.clear();
  mutateActiveDoc((doc, now) => {
    for (const item of doc.items) {
      if (ids.includes(item.id)) {
        item.deletedAt = now;
        item.updatedAt = now;
      }
    }
  });

  showToast(ids.length === 1 ? t('removedOne') : t('removedMany', { count: ids.length }), {
    actionLabel: t('undo'),
    onAction: () => {
      mutateActiveDoc((doc, now) => {
        for (const item of doc.items) {
          if (ids.includes(item.id)) {
            item.deletedAt = null;
            item.updatedAt = now;
          }
        }
      });
    },
  });
}

async function pushEntryToServer(listId) {
  const entry = state.entries[listId];
  if (!entry || !isWebCryptoAvailable() || !navigator.onLine) return;

  // For the active list reuse standard syncActiveList()
  if (listId === state.activeListId) {
    await syncActiveList();
    return;
  }

  try {
    const secrets = await getSecrets(entry.masterKey);
    if (!entry.existsOnServer) {
      const blob = await encryptListPayload(secrets.encKey, listId, entry.doc);
      const createRes = await createRemoteList({
        listId,
        authToken: secrets.authToken,
        iv: blob.iv,
        ciphertext: blob.ciphertext,
      });
      if (createRes.created) {
        entry.version = createRes.data.version;
        entry.existsOnServer = true;
        entry.deletedOnServer = false;
        entry.dirty = false;
        entry.lastSyncedAt = createRes.data.updatedAt;
        persistEntry(entry);
        return;
      }
      entry.existsOnServer = true;
      entry.deletedOnServer = false;
      persistEntry(entry);
    }

    let attempts = 0;
    while (attempts < 5) {
      attempts += 1;
      const latest = state.entries[listId];
      if (!latest) return;
      const blob = await encryptListPayload(secrets.encKey, listId, latest.doc);
      const putRes = await updateRemoteList({
        listId,
        authToken: secrets.authToken,
        expectedVersion: Math.max(1, latest.version || 1),
        iv: blob.iv,
        ciphertext: blob.ciphertext,
      });
      if (putRes.ok) {
        latest.version = putRes.data.version;
        latest.dirty = false;
        latest.existsOnServer = true;
        latest.deletedOnServer = false;
        latest.lastSyncedAt = putRes.data.updatedAt;
        persistEntry(latest);
        return;
      }
      if (putRes.conflict && putRes.current) {
        const remoteDoc = await decryptListPayload(secrets.encKey, listId, putRes.current);
        latest.doc = mergeListDocuments(latest.doc, remoteDoc);
        latest.version = putRes.current.version;
        persistEntry(latest);
        continue;
      }
      return;
    }
  } catch {
    // Target entry stays marked dirty and will sync when opened or back online
  }
}

function openTransferModal(mode) {
  const ids = Array.from(state.selectedItemIds);
  if (ids.length === 0) return;

  state.transferMode = mode === 'copy' ? 'copy' : 'move';
  el.transferModalTitle.textContent =
    state.transferMode === 'copy'
      ? ids.length === 1
        ? t('transferTitleCopyOne')
        : t('transferTitleCopyMany', { count: ids.length })
      : ids.length === 1
        ? t('transferTitleMoveOne')
        : t('transferTitleMoveMany', { count: ids.length });
  el.transferModalDesc.textContent =
    state.transferMode === 'copy' ? t('transferDescCopy') : t('transferDescMove');

  const targets = Object.values(state.entries)
    .filter((e) => e.listId !== state.activeListId && !e.deletedOnServer)
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));

  el.transferTargetList.textContent = '';
  el.transferEmptyHint.classList.toggle('hidden', targets.length > 0);
  el.transferTargetList.classList.toggle('hidden', targets.length === 0);

  for (const target of targets) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'transfer-target-btn';

    const emojiSpan = document.createElement('span');
    emojiSpan.className = 'list-emoji';
    emojiSpan.textContent = target.doc?.emoji || '📋';

    const info = document.createElement('span');
    info.className = 'drawer-item-info';

    const title = document.createElement('span');
    title.className = 'drawer-item-title';
    title.textContent = target.doc?.title || t('sharedListFallback');

    const catMeta = getListCategoryMeta(target.listCategoryId);
    const openCount = getActiveItems(target.doc).filter((i) => !i.checked).length;
    const meta = document.createElement('span');
    meta.className = 'drawer-item-meta';
    meta.textContent = catMeta
      ? `${catMeta.emoji} ${catMeta.label} · ${t('drawerOpenCount', { count: openCount })}`
      : `${t('noCategory')} · ${t('drawerOpenCount', { count: openCount })}`;

    info.append(title, meta);
    btn.append(emojiSpan, info);
    btn.addEventListener('click', () => executeTransferToList(target.listId));
    li.appendChild(btn);
    el.transferTargetList.appendChild(li);
  }

  el.modalTransferItems.showModal();
}

function executeTransferToList(targetListId) {
  const sourceEntry = getActiveEntry();
  const targetEntry = state.entries[targetListId];
  if (!sourceEntry || !targetEntry || sourceEntry.listId === targetEntry.listId) return;

  const ids = Array.from(state.selectedItemIds);
  if (ids.length === 0) return;

  const targetCategories = resolveListCategories(targetEntry.doc);
  const now = Date.now();
  const mode = state.transferMode;
  const sourceListId = sourceEntry.listId;
  const targetTitle = targetEntry.doc?.title || 'Zielliste';

  el.modalTransferItems.close();

  if (mode === 'copy') {
    const res = applyCopyItems(sourceEntry.doc, targetEntry.doc, ids, now, targetCategories);
    if (res.count === 0) return;
    targetEntry.doc = res.nextTargetDoc;
    targetEntry.dirty = true;
    persistEntry(targetEntry);
    state.selectedItemIds.clear();
    renderActiveList();
    pushEntryToServer(targetListId);

    showToast(
      res.count === 1
        ? t('copiedOne', { title: targetTitle })
        : t('copiedMany', { count: res.count, title: targetTitle }),
      {
        actionLabel: t('undo'),
        onAction: () => {
          const tEntry = state.entries[targetListId];
          if (!tEntry) return;
          const undoNow = Date.now();
          const tDoc = normalizeListDoc(structuredClone(tEntry.doc));
          for (const item of tDoc.items) {
            if (res.createdTargetIds.includes(item.id)) {
              item.deletedAt = undoNow;
              item.updatedAt = undoNow;
            }
          }
          tEntry.doc = tDoc;
          tEntry.dirty = true;
          persistEntry(tEntry);
          renderDrawer();
          pushEntryToServer(targetListId);
        },
      }
    );
    return;
  }

  // Move mode
  const res = applyMoveItems(sourceEntry.doc, targetEntry.doc, ids, now, targetCategories);
  if (res.count === 0) return;
  sourceEntry.doc = res.nextSourceDoc;
  sourceEntry.dirty = true;
  persistEntry(sourceEntry);

  targetEntry.doc = res.nextTargetDoc;
  targetEntry.dirty = true;
  persistEntry(targetEntry);

  state.selectedItemIds.clear();
  renderActiveList();
  schedulePush();
  pushEntryToServer(targetListId);

  showToast(
    res.count === 1
      ? t('movedOne', { title: targetTitle })
      : t('movedMany', { count: res.count, title: targetTitle }),
    {
      actionLabel: t('undo'),
      onAction: () => {
        const undoNow = Date.now();
        const sEntry = state.entries[sourceListId];
        if (sEntry) {
          const sDoc = normalizeListDoc(structuredClone(sEntry.doc));
          for (const item of sDoc.items) {
            if (res.movedSourceIds.includes(item.id)) {
              item.deletedAt = null;
              item.updatedAt = undoNow;
            }
          }
          sEntry.doc = sDoc;
          sEntry.dirty = true;
          persistEntry(sEntry);
          pushEntryToServer(sourceListId);
        }
        const tEntry = state.entries[targetListId];
        if (tEntry) {
          const tDoc = normalizeListDoc(structuredClone(tEntry.doc));
          for (const item of tDoc.items) {
            if (res.createdTargetIds.includes(item.id)) {
              item.deletedAt = undoNow;
              item.updatedAt = undoNow;
            }
          }
          tEntry.doc = tDoc;
          tEntry.dirty = true;
          persistEntry(tEntry);
          pushEntryToServer(targetListId);
        }
        renderActiveList();
      },
    }
  );
}

function renderActiveList() {
  const entry = getActiveEntry();
  if (!entry) {
    el.welcomeView.classList.remove('hidden');
    el.listView.classList.add('hidden');
    el.deletedBanner.classList.add('hidden');
    el.activeEmoji.textContent = '📋';
    el.activeTitle.textContent = t('appName');
    el.btnShare.disabled = true;
    el.btnEditTitle.disabled = true;
    setSyncStatus('idle', '', 'encryptedNoLogin');
    renderBulkActionBar();
    renderDrawer();
    return;
  }

  const kindMeta = getListKindMeta(entry.doc?.kind);
  const categories = resolveListCategories(entry.doc);

  if (
    state.activeCategoryFilter !== 'all' &&
    !categories.some((c) => c.id === state.activeCategoryFilter)
  ) {
    state.activeCategoryFilter = 'all';
  }

  el.welcomeView.classList.add('hidden');
  el.listView.classList.remove('hidden');
  el.btnShare.disabled = false;
  el.btnEditTitle.disabled = false;
  el.deletedBanner.classList.toggle('hidden', !entry.deletedOnServer);

  el.activeEmoji.textContent = entry.doc?.emoji || kindMeta.emoji;
  el.activeTitle.textContent = entry.doc?.title || getKindLabel(entry.doc?.kind);
  setSyncStatus(state.syncState, state.syncText, state.syncTextKey, state.syncTextParams);
  el.addInput.placeholder = getKindPlaceholder(entry.doc?.kind);
  el.itemsEmptySub.textContent = getKindEmptySub(entry.doc?.kind);

  syncCategorySelects(categories);

  const items = getActiveItems(entry.doc);
  const openItems = items.filter((item) => !item.checked);
  const completedItems = items
    .filter((item) => item.checked)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  renderFilterBar(categories, openItems);

  const visibleOpenItems =
    state.activeCategoryFilter === 'all'
      ? openItems
      : openItems.filter((item) => {
          const resolvedId = categories.some((c) => c.id === item.category) ? item.category : 'other';
          return resolvedId === state.activeCategoryFilter;
        });

  const visibleCompletedItems =
    state.activeCategoryFilter === 'all'
      ? completedItems
      : completedItems.filter((item) => {
          const resolvedId = categories.some((c) => c.id === item.category) ? item.category : 'other';
          return resolvedId === state.activeCategoryFilter;
        });

  el.itemsEmpty.classList.toggle(
    'hidden',
    visibleOpenItems.length > 0 || visibleCompletedItems.length > 0
  );
  el.openGroups.textContent = '';

  const grouped = new Map();
  for (const item of visibleOpenItems) {
    const key = categories.some((c) => c.id === item.category) ? item.category : 'other';
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = [];
      grouped.set(key, bucket);
    }
    bucket.push(item);
  }

  for (const cat of categories) {
    const catItems = grouped.get(cat.id);
    if (!catItems || catItems.length === 0) continue;

    catItems.sort(compareItems);

    const card = document.createElement('section');
    card.className = 'group-card';
    card.dataset.categoryId = cat.id;

    const header = document.createElement('div');
    header.className = 'group-header';
    const catEmoji = document.createElement('span');
    catEmoji.textContent = cat.emoji;
    const catLabel = document.createElement('span');
    catLabel.textContent = formatCategoryLabel(cat);
    const count = document.createElement('span');
    count.className = 'count-pill';
    count.textContent = String(catItems.length);
    header.append(catEmoji, catLabel, count);

    const ul = document.createElement('ul');
    ul.className = 'item-list';
    ul.dataset.categoryId = cat.id;
    const canReorderGroup = catItems.length >= 2 || categories.length >= 2;
    for (const item of catItems) {
      ul.appendChild(
        createItemRow(item, {
          allowReorder: canReorderGroup,
          showDragPlaceholder: !canReorderGroup,
        })
      );
    }

    card.append(header, ul);
    el.openGroups.appendChild(card);
  }

  if (visibleCompletedItems.length > 0) {
    el.completedSection.classList.remove('hidden');
    el.completedCount.textContent = String(visibleCompletedItems.length);
    el.btnToggleCompleted.setAttribute('aria-expanded', String(state.completedExpanded));
    el.completedList.classList.toggle('hidden', !state.completedExpanded);
    el.completedList.textContent = '';
    for (const item of visibleCompletedItems) {
      el.completedList.appendChild(createItemRow(item));
    }
  } else {
    el.completedSection.classList.add('hidden');
  }

  renderBulkActionBar();
  renderDrawer();
}

function mutateActiveDoc(mutator) {
  const entry = getActiveEntry();
  if (!entry) return;
  const doc = normalizeListDoc(structuredClone(entry.doc));
  mutator(doc, Date.now());
  entry.doc = doc;
  entry.dirty = true;
  persistEntry(entry);
  renderActiveList();
  schedulePush();
}

function schedulePush(delayMs = 220) {
  clearTimeout(debouncePushTimer);
  debouncePushTimer = setTimeout(() => {
    syncActiveList();
  }, delayMs);
}

// --- History autocomplete for the add-item input ---------------------------
// While typing, items from the history of all lists whose name contains the
// typed text anywhere are offered. Selecting one fills the input with the
// historic name and presets the historic category (resolved against the
// current list); quantity is *not* taken over and can be typed/edited.

function hideHistorySuggestions() {
  historySuggestions = [];
  historyActiveIndex = -1;
  el.addSuggestions.classList.add('hidden');
  el.addSuggestions.replaceChildren();
}

function renderHistorySuggestions() {
  const box = el.addSuggestions;
  box.replaceChildren();
  if (historySuggestions.length === 0) {
    box.classList.add('hidden');
    return;
  }

  historySuggestions.forEach((suggestion, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion-item' + (index === historyActiveIndex ? ' active' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(index === historyActiveIndex));

    if (suggestion.qty) {
      const qty = document.createElement('span');
      qty.className = 'item-qty';
      qty.textContent = suggestion.qty;
      btn.appendChild(qty);
    }

    const name = document.createElement('span');
    name.className = 'suggestion-name';
    name.textContent = suggestion.name;
    btn.appendChild(name);

    const meta = document.createElement('span');
    meta.className = 'suggestion-meta';
    const catText = `${suggestion.categoryEmoji || ''} ${suggestion.categoryLabel || ''}`.trim();
    meta.textContent =
      suggestion.sourceListId && suggestion.sourceListId !== state.activeListId && suggestion.sourceListTitle
        ? `${catText} · ${suggestion.sourceListTitle}`
        : catText;
    btn.appendChild(meta);

    btn.addEventListener('mousedown', (event) => {
      event.preventDefault();
      selectHistorySuggestion(index);
    });
    btn.addEventListener('mouseenter', () => {
      if (historyActiveIndex !== index) {
        historyActiveIndex = index;
        renderHistorySuggestions();
      }
    });

    box.appendChild(btn);
  });
  box.classList.remove('hidden');
}

function updateHistorySuggestions() {
  const entry = getActiveEntry();
  if (!entry || !el.addInput.value.trim()) {
    hideHistorySuggestions();
    return;
  }
  historyActiveIndex = -1;
  historySuggestions = collectHistorySuggestions({
    entries: Object.values(state.entries),
    query: el.addInput.value,
    currentListId: entry.listId,
    currentCategories: resolveListCategories(entry.doc),
  });
  renderHistorySuggestions();
}

function selectHistorySuggestion(index) {
  const suggestion = historySuggestions[index];
  if (!suggestion) return;

  // Only name + category are taken over; quantity stays empty/editable.
  el.addInput.value = suggestion.name;
  const hasOption = [...el.addCategorySelect.options].some((o) => o.value === suggestion.categoryId);
  el.addCategorySelect.value = hasOption ? suggestion.categoryId : 'auto';

  hideHistorySuggestions();
  el.addInput.focus();
  try {
    const len = el.addInput.value.length;
    el.addInput.setSelectionRange(len, len);
  } catch {
    // ignore (input types without selection API)
  }
}

function handleAddInputKeydown(event) {
  if (el.addSuggestions.classList.contains('hidden') || historySuggestions.length === 0) return;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    historyActiveIndex =
      event.key === 'ArrowDown'
        ? Math.min(historyActiveIndex + 1, historySuggestions.length - 1)
        : Math.max(historyActiveIndex - 1, -1);
    renderHistorySuggestions();
    el.addSuggestions.querySelector('.suggestion-item.active')?.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter' && historyActiveIndex >= 0) {
    event.preventDefault();
    selectHistorySuggestion(historyActiveIndex);
  } else if (event.key === 'Escape') {
    hideHistorySuggestions();
  }
}

function addItemFromInput(event) {
  event.preventDefault();
  const entry = getActiveEntry();
  if (!entry) return;

  const raw = el.addInput.value.trim();
  if (!raw) return;

  const categories = resolveListCategories(entry.doc);
  const parsed = parseItemInput(raw, {
    kind: entry.doc.kind,
    categories,
  });
  if (!parsed.name) return;

  const chosenCat = el.addCategorySelect.value;
  const category = chosenCat === 'auto' ? parsed.category : chosenCat;

  mutateActiveDoc((doc, now) => {
    doc.items.push({
      id: createItemId(),
      name: parsed.name,
      qty: parsed.qty,
      category,
      note: '',
      checked: false,
      priority: null,
      sortOrder: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  });

  hideHistorySuggestions();
  el.addInput.value = '';
  if (state.activeCategoryFilter === 'all') {
    el.addCategorySelect.value = 'auto';
  } else {
    el.addCategorySelect.value = state.activeCategoryFilter;
  }
  el.addInput.focus();
}

function toggleItemChecked(itemId) {
  mutateActiveDoc((doc, now) => {
    const item = doc.items.find((i) => i.id === itemId && i.deletedAt === null);
    if (!item) return;
    item.checked = !item.checked;
    item.updatedAt = now;
  });
}

function deleteItemWithUndo(itemId) {
  const entry = getActiveEntry();
  if (!entry) return;
  const target = entry.doc.items.find((i) => i.id === itemId && i.deletedAt === null);
  if (!target) return;
  const snapshotName = target.name;

  mutateActiveDoc((doc, now) => {
    const item = doc.items.find((i) => i.id === itemId);
    if (!item) return;
    item.deletedAt = now;
    item.updatedAt = now;
  });

  showToast(t('removedNamed', { name: snapshotName }), {
    actionLabel: t('undo'),
    onAction: () => {
      mutateActiveDoc((doc, now) => {
        const item = doc.items.find((i) => i.id === itemId);
        if (!item) return;
        item.deletedAt = null;
        item.updatedAt = now;
      });
    },
  });
}

function clearCompletedItems() {
  const entry = getActiveEntry();
  if (!entry) return;
  const idsToDelete = getActiveItems(entry.doc)
    .filter((i) => i.checked)
    .map((i) => i.id);
  if (idsToDelete.length === 0) return;

  mutateActiveDoc((doc, now) => {
    for (const item of doc.items) {
      if (idsToDelete.includes(item.id)) {
        item.deletedAt = now;
        item.updatedAt = now;
      }
    }
  });

  showToast(t('removedCompletedMany', { count: idsToDelete.length }), {
    actionLabel: t('undo'),
    onAction: () => {
      mutateActiveDoc((doc, now) => {
        for (const item of doc.items) {
          if (idsToDelete.includes(item.id)) {
            item.deletedAt = null;
            item.updatedAt = now;
          }
        }
      });
    },
  });
}

function openEditItemModal(itemId) {
  const entry = getActiveEntry();
  if (!entry) return;
  const item = entry.doc.items.find((i) => i.id === itemId && i.deletedAt === null);
  if (!item) return;

  const kindMeta = getListKindMeta(entry.doc.kind);
  const itemSingular = getKindItemSingular(entry.doc.kind);
  const categories = resolveListCategories(entry.doc);
  syncCategorySelects(categories);

  el.editItemModalTitle.textContent = t('editItemTitle', { item: itemSingular });
  el.editItemNameLabel.textContent = itemSingular;
  el.editItemQtyLabel.textContent =
    normalizeListKind(entry.doc.kind) === 'todo' ? t('qtyLabelTodo') : t('qtyLabelShopping');
  el.editItemQty.placeholder =
    normalizeListKind(entry.doc.kind) === 'todo'
      ? t('qtyPlaceholderTodo')
      : t('qtyPlaceholderShopping');

  state.editingItemId = itemId;
  el.editItemName.value = item.name;
  el.editItemQty.value = item.qty || '';
  el.editItemCategory.value = getCategoryMeta(item.category, categories).id;
  el.editItemPriority.value = normalizePriority(item.priority) || '';
  el.editItemNote.value = item.note || '';
  el.modalEditItem.showModal();
}

function saveEditedItem(event) {
  event.preventDefault();
  const itemId = state.editingItemId;
  const name = el.editItemName.value.trim();
  if (!itemId || !name) return;

  mutateActiveDoc((doc, now) => {
    const item = doc.items.find((i) => i.id === itemId);
    if (!item) return;
    item.name = name.slice(0, 140);
    item.qty = el.editItemQty.value.trim().slice(0, 40);
    item.category = el.editItemCategory.value || 'other';
    item.priority = normalizePriority(el.editItemPriority.value);
    item.note = el.editItemNote.value.trim().slice(0, 240);
    item.updatedAt = now;
  });

  state.editingItemId = null;
  el.modalEditItem.close();
}

// --- List Categories Manager (device-local folders for lists) ---
function applyListCategoriesUpdate(nextCategories) {
  const nextState = saveListCategories(nextCategories);
  state.listCategories = nextState.listCategories;
  state.entries = nextState.lists;
  renderListCategoryManager();
  populateListCategorySelect(el.selectListCategory.value || null);
  setSyncStatus(state.syncState, state.syncText, state.syncTextKey, state.syncTextParams);
  renderDrawer();
}

function renderListCategoryManager() {
  el.listCatManagerList.textContent = '';

  if (state.listCategories.length === 0) {
    const li = document.createElement('li');
    li.className = 'drawer-item-meta';
    li.textContent = t('manageListCatsEmpty');
    el.listCatManagerList.appendChild(li);
    return;
  }

  state.listCategories.forEach((cat, idx) => {
    const li = document.createElement('li');
    li.className = 'cat-manager-row';

    const emojiSpan = document.createElement('span');
    emojiSpan.textContent = cat.emoji || '📁';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cat-manager-label';
    input.value = cat.label;
    input.maxLength = 40;
    input.setAttribute('aria-label', t('renameCatAria', { label: cat.label }));
    input.addEventListener('change', () => {
      const nextLabel = input.value.trim();
      if (!nextLabel) {
        input.value = cat.label;
        return;
      }
      const next = state.listCategories.map((c) =>
        c.id === cat.id ? { ...c, label: nextLabel.slice(0, 40) } : c
      );
      applyListCategoriesUpdate(next);
    });

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'cat-order-btn';
    upBtn.textContent = '↑';
    upBtn.title = t('moveUp');
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => moveListCategory(cat.id, -1));

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'cat-order-btn';
    downBtn.textContent = '↓';
    downBtn.title = t('moveDown');
    downBtn.disabled = idx === state.listCategories.length - 1;
    downBtn.addEventListener('click', () => moveListCategory(cat.id, 1));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'cat-delete-btn';
    delBtn.textContent = '✕';
    delBtn.title = t('deleteCatTitle');
    delBtn.setAttribute('aria-label', t('deleteCatAria', { label: cat.label }));
    delBtn.addEventListener('click', () => {
      const next = state.listCategories.filter((c) => c.id !== cat.id);
      applyListCategoriesUpdate(next);
    });

    li.append(emojiSpan, input, upBtn, downBtn, delBtn);
    el.listCatManagerList.appendChild(li);
  });
}

function moveListCategory(catId, direction) {
  const list = [...state.listCategories];
  const idx = list.findIndex((c) => c.id === catId);
  const swapIdx = idx + direction;
  if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return;
  [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
  applyListCategoriesUpdate(list.map((c, i) => ({ ...c, order: i })));
}

function openListCategoryManager() {
  renderListCategoryManager();
  el.modalListCategories.showModal();
}

function addListCategoryFromForm(event) {
  event.preventDefault();
  const label = el.inputNewListCatLabel.value.trim();
  if (!label) return;
  const emoji = el.inputNewListCatEmoji.value || '📁';
  const next = [
    ...state.listCategories,
    {
      id: createListCategoryId(label),
      label: label.slice(0, 40),
      emoji,
      order: state.listCategories.length,
    },
  ];
  applyListCategoriesUpdate(next);
  el.inputNewListCatLabel.value = '';
}

function restoreDefaultListCategories() {
  const defaults = cloneDefaultListCategories();
  const existingIds = new Set(state.listCategories.map((c) => c.id));
  const merged = [...state.listCategories];
  for (const def of defaults) {
    if (!existingIds.has(def.id)) {
      merged.push({ ...def, order: merged.length });
    }
  }
  applyListCategoriesUpdate(merged);
  showToast(t('defaultCatsRestored'), { durationMs: 2000 });
}

// --- Category Manager ---
function ensureEditableCustomCategories(doc, now) {
  if (!Array.isArray(doc.customCategories) || doc.customCategories.length === 0) {
    const seed = resolveListCategories(doc).filter((c) => c.id !== 'other');
    doc.customCategories = seed.map((c, idx) => ({
      id: c.id,
      label: c.label,
      emoji: c.emoji || '🏷️',
      order: idx,
      updatedAt: now,
      deletedAt: null,
    }));
    doc.schema = 2;
  }
}

function getActiveCustomCategoryRecords(doc) {
  const effective = resolveListCategories(doc).filter((c) => c.id !== 'other');
  return effective;
}

function renderCategoryManager() {
  const entry = getActiveEntry();
  if (!entry) return;
  const kind = normalizeListKind(entry.doc.kind);

  // Presets
  el.categoryPresets.textContent = '';
  const presets = CATEGORY_PRESETS[kind] || CATEGORY_PRESETS.shopping;
  for (const preset of presets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    const presetLabelMap = {
      'shopping-stores': 'presetShoppingStores',
      'shopping-aisles': 'presetShoppingAisles',
      'todo-short-week': 'presetTodoShort',
      'todo-full-week': 'presetTodoFull',
    };
    btn.textContent = presetLabelMap[preset.id] ? t(presetLabelMap[preset.id]) : preset.label;
    btn.addEventListener('click', () => applyCategoryPreset(preset.items));
    el.categoryPresets.appendChild(btn);
  }

  // Active categories list
  el.categoryManagerList.textContent = '';
  const activeCats = getActiveCustomCategoryRecords(entry.doc);

  if (activeCats.length === 0) {
    const li = document.createElement('li');
    li.className = 'drawer-item-meta';
    li.textContent = t('manageSectionsEmpty');
    el.categoryManagerList.appendChild(li);
    return;
  }

  activeCats.forEach((cat, idx) => {
    const li = document.createElement('li');
    li.className = 'cat-manager-row';

    const emojiSpan = document.createElement('span');
    emojiSpan.textContent = cat.emoji || '🏷️';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cat-manager-label';
    input.value = cat.label;
    input.maxLength = 40;
    input.setAttribute('aria-label', t('renameCatAria', { label: cat.label }));
    input.addEventListener('change', () => {
      const nextLabel = input.value.trim();
      if (!nextLabel) {
        input.value = cat.label;
        return;
      }
      mutateActiveDoc((doc, now) => {
        ensureEditableCustomCategories(doc, now);
        const target = doc.customCategories.find((c) => c.id === cat.id);
        if (!target) return;
        target.label = nextLabel.slice(0, 40);
        target.updatedAt = now;
      });
      renderCategoryManager();
    });

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'cat-order-btn';
    upBtn.textContent = '↑';
    upBtn.title = 'Nach oben';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => moveCategory(cat.id, -1));

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'cat-order-btn';
    downBtn.textContent = '↓';
    downBtn.title = 'Nach unten';
    downBtn.disabled = idx === activeCats.length - 1;
    downBtn.addEventListener('click', () => moveCategory(cat.id, 1));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'cat-delete-btn';
    delBtn.textContent = '✕';
    delBtn.title = t('deleteCatTitle');
    delBtn.setAttribute('aria-label', t('deleteCatAria', { label: cat.label }));
    delBtn.addEventListener('click', () => deleteCategory(cat.id));

    li.append(emojiSpan, input, upBtn, downBtn, delBtn);
    el.categoryManagerList.appendChild(li);
  });

  el.inputNewCatLabel.placeholder =
    kind === 'todo' ? t('manageSectionsPlaceholderTodo') : t('manageSectionsPlaceholderShopping');
}

function openCategoryManager() {
  if (!getActiveEntry()) return;
  renderCategoryManager();
  el.modalCategories.showModal();
}

function moveCategory(catId, direction) {
  mutateActiveDoc((doc, now) => {
    ensureEditableCustomCategories(doc, now);
    const active = doc.customCategories
      .filter((c) => c.deletedAt === null)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const idx = active.findIndex((c) => c.id === catId);
    const swapIdx = idx + direction;
    if (idx === -1 || swapIdx < 0 || swapIdx >= active.length) return;
    [active[idx], active[swapIdx]] = [active[swapIdx], active[idx]];
    active.forEach((c, i) => {
      c.order = i;
      c.updatedAt = now;
    });
  });
  renderCategoryManager();
}

function deleteCategory(catId) {
  mutateActiveDoc((doc, now) => {
    ensureEditableCustomCategories(doc, now);
    const target = doc.customCategories.find((c) => c.id === catId);
    if (!target) return;
    target.deletedAt = now;
    target.updatedAt = now;
  });
  if (state.activeCategoryFilter === catId) {
    state.activeCategoryFilter = 'all';
  }
  renderCategoryManager();
}

function addCategoryFromForm(event) {
  event.preventDefault();
  const label = el.inputNewCatLabel.value.trim();
  if (!label) return;
  const emoji = el.inputNewCatEmoji.value || '🏷️';

  mutateActiveDoc((doc, now) => {
    ensureEditableCustomCategories(doc, now);
    const maxOrder = doc.customCategories
      .filter((c) => c.deletedAt === null)
      .reduce((acc, c) => Math.max(acc, Number.isFinite(c.order) ? c.order : 0), -1);
    doc.customCategories.push({
      id: createCategoryId(label),
      label: label.slice(0, 40),
      emoji,
      order: maxOrder + 1,
      updatedAt: now,
      deletedAt: null,
    });
    doc.schema = 2;
  });

  el.inputNewCatLabel.value = '';
  renderCategoryManager();
}

function applyCategoryPreset(presetItems) {
  mutateActiveDoc((doc, now) => {
    ensureEditableCustomCategories(doc, now);
    const presetIds = new Set(presetItems.map((p) => p.id));

    // Soft-delete categories not in chosen preset (items stay safely under "Sonstiges")
    for (const existing of doc.customCategories) {
      if (!presetIds.has(existing.id) && existing.deletedAt === null) {
        existing.deletedAt = now;
        existing.updatedAt = now;
      }
    }

    presetItems.forEach((p, idx) => {
      const existing = doc.customCategories.find((c) => c.id === p.id);
      if (existing) {
        existing.label = p.label;
        existing.emoji = p.emoji;
        existing.order = idx;
        existing.deletedAt = null;
        existing.updatedAt = now;
      } else {
        doc.customCategories.push({
          id: p.id,
          label: p.label,
          emoji: p.emoji,
          order: idx,
          updatedAt: now,
          deletedAt: null,
        });
      }
    });
    doc.schema = 2;
  });
  state.activeCategoryFilter = 'all';
  renderCategoryManager();
  showToast(t('presetApplied'), { durationMs: 2000 });
}

// --- Sync & SSE ---
function stopSse() {
  clearTimeout(sseReconnectTimer);
  sseReconnectTimer = null;
  if (activeSseController) {
    activeSseController.abort();
    activeSseController = null;
  }
}

async function startSse() {
  stopSse();
  const entry = getActiveEntry();
  if (!entry || !entry.existsOnServer || entry.deletedOnServer || !navigator.onLine) {
    return;
  }
  if (!isWebCryptoAvailable()) return;

  const listId = entry.listId;
  const controller = new AbortController();
  activeSseController = controller;

  let secrets;
  try {
    secrets = await getSecrets(entry.masterKey);
  } catch {
    return;
  }

  let fatalError = false;
  await subscribeListEvents({
    listId,
    authToken: secrets.authToken,
    signal: controller.signal,
    onReady: (data) => {
      sseBackoffMs = 1500;
      const current = state.entries[listId];
      if (current && data?.version > current.version) {
        syncActiveList();
      }
    },
    onUpdate: (data) => {
      const current = state.entries[listId];
      if (current && data?.version > current.version) {
        syncActiveList();
      }
    },
    onDeleted: () => {
      fatalError = true;
      const current = state.entries[listId];
      if (current) {
        current.existsOnServer = false;
        current.deletedOnServer = true;
        persistEntry(current);
        renderActiveList();
        setSyncStatus('error', '', 'syncDeleted');
      }
    },
    onError: (err) => {
      if (err?.status === 403 || err?.status === 404) {
        fatalError = true;
        if (err.status === 404) {
          const current = state.entries[listId];
          if (current) {
            current.existsOnServer = false;
            current.deletedOnServer = true;
            persistEntry(current);
            renderActiveList();
          }
        }
      }
    },
  });

  if (controller.signal.aborted || fatalError || state.activeListId !== listId) {
    return;
  }

  sseReconnectTimer = setTimeout(() => {
    if (state.activeListId === listId && navigator.onLine) {
      startSse();
    }
  }, sseBackoffMs);
  sseBackoffMs = Math.min(sseBackoffMs * 1.8, 30_000);
}

// --- Backup / Restore / plaintext export (drawer) --------------------------

function setBackupStatus(message) {
  el.backupStatus.textContent = message || '';
  el.backupStatus.classList.toggle('hidden', !message);
}

function downloadJsonFile(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function handleBackupDownload() {
  const backup = buildBackup(Object.values(state.entries));
  if (backup.lists.length === 0) {
    setBackupStatus(t('backupNoListsSave'));
    return;
  }
  downloadJsonFile(`einkaufsliste-backup-${new Date().toISOString().slice(0, 10)}.json`, backup);
  setBackupStatus(
    backup.lists.length === 1
      ? t('backupSavedOne')
      : t('backupSavedMany', { count: backup.lists.length })
  );
}

function handlePlaintextExport() {
  const entries = Object.values(state.entries)
    .filter((e) => e?.doc)
    .map((e) => ({ listId: e.listId, version: e.version, doc: e.doc }));
  if (entries.length === 0) {
    setBackupStatus(t('backupNoListsExport'));
    return;
  }
  const data = buildPlaintextExport(entries);
  downloadJsonFile(`einkaufsliste-export-${new Date().toISOString().slice(0, 10)}.json`, data);
  setBackupStatus(
    entries.length === 1
      ? t('exportSavedOne')
      : t('exportSavedMany', { count: entries.length })
  );
}

// Restores one { listId, masterKey } pair from a backup.
// Returns { outcome: 'restored' | 'synced' } or { outcome: 'failed', reason }.
async function restoreBackupCredential({ listId, masterKey }) {
  const existing = state.entries[listId];
  if (existing && existing.masterKey !== masterKey) {
    return { outcome: 'failed', reason: t('backupWrongKey') };
  }

  const secrets = await deriveSecrets(masterKey);

  if (existing) {
    // Allow re-upload in case the server previously reported this list as
    // deleted – the backup is the source of truth for restoring it.
    existing.deletedOnServer = false;
    await syncBackgroundEntry(existing);
    if (existing.deletedOnServer) {
      return { outcome: 'failed', reason: t('backupMissingServerLong') };
    }
    if (existing.listId === state.activeListId) renderActiveList();
    return { outcome: 'synced' };
  }

  const fetched = await fetchRemoteList({ listId, authToken: secrets.authToken });
  if (fetched.notModified) {
    return { outcome: 'failed', reason: t('backupNoData') };
  }
  const doc = await decryptListPayload(secrets.encKey, listId, fetched.data);
  const entry = {
    listId,
    masterKey,
    doc: normalizeListDoc(doc),
    version: fetched.data.version,
    dirty: false,
    existsOnServer: true,
    deletedOnServer: false,
    lastSyncedAt: fetched.data.updatedAt,
    addedAt: Date.now(),
    listCategoryId: null,
  };
  state.entries[listId] = entry;
  persistEntry(entry);
  return { outcome: 'restored' };
}

async function handleBackupImport(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;

  let parsed;
  try {
    parsed = parseBackup(JSON.parse(await file.text()));
  } catch (err) {
    const message = t('backupReadError', { error: err.message });
    setBackupStatus(message);
    showToast(message);
    return;
  }
  if (parsed.credentials.length === 0) {
    setBackupStatus(t('backupNoValid'));
    return;
  }

  const failures = [...parsed.errors];
  let restored = 0;
  let synced = 0;
  let done = 0;
  for (const credential of parsed.credentials) {
    done += 1;
    setBackupStatus(t('backupRestoring', { done, total: parsed.credentials.length }));
    try {
      const result = await restoreBackupCredential(credential);
      if (result.outcome === 'restored') restored += 1;
      else if (result.outcome === 'synced') synced += 1;
      else failures.push(`${credential.listId.slice(0, 8)}…: ${result.reason}`);
    } catch (err) {
      failures.push(
        `${credential.listId.slice(0, 8)}…: ${
          err?.status === 404
            ? t('backupMissingServer')
            : err?.message || t('backupGenericError')
        }`
      );
    }
  }

  if (!getActiveEntry()) {
    const first = Object.values(state.entries)[0];
    if (first) {
      state.activeListId = first.listId;
      state.activeCategoryFilter = 'all';
      setActiveListId(first.listId);
      updateAddressHash(first);
    }
  }
  renderActiveList();
  renderDrawer();
  if (getActiveEntry()) startSse();

  const summary = t('backupDone', { restored, synced, failed: failures.length });
  setBackupStatus(
    failures.length
      ? `${summary} ${t('backupDetails', { details: failures.slice(0, 3).join(' ') })}`
      : summary
  );
  showToast(summary);
}

// Syncs one inactive list in the background (no sync-status UI): creates it
// on the server if needed, pushes local changes when dirty, otherwise pulls
// remote changes (ETag/304). Mirrors the core of syncActiveList().
async function syncBackgroundEntry(entry) {
  if (!entry || !isWebCryptoAvailable() || !navigator.onLine) return;
  // Lists known to be deleted on the server are only re-uploaded on demand
  // when opened (same guard as syncActiveList without allowRecreate).
  if (entry.deletedOnServer) return;
  if (backgroundSyncInFlight.has(entry.listId)) return;
  backgroundSyncInFlight.add(entry.listId);

  try {
    const secrets = await getSecrets(entry.masterKey);

    if (!entry.existsOnServer) {
      const blob = await encryptListPayload(secrets.encKey, entry.listId, entry.doc);
      const createRes = await createRemoteList({
        listId: entry.listId,
        authToken: secrets.authToken,
        iv: blob.iv,
        ciphertext: blob.ciphertext,
      });
      if (createRes.created) {
        entry.version = createRes.data.version;
        entry.existsOnServer = true;
        entry.deletedOnServer = false;
        entry.dirty = false;
        entry.lastSyncedAt = createRes.data.updatedAt;
        persistEntry(entry);
        renderDrawer();
        return;
      }
      entry.existsOnServer = true;
      entry.deletedOnServer = false;
      persistEntry(entry);
    }

    if (entry.dirty) {
      await pushEntryToServer(entry.listId);
      renderDrawer();
      return;
    }

    const etag = entry.version > 0 ? `"v${entry.version}"` : null;
    const fetchRes = await fetchRemoteList({
      listId: entry.listId,
      authToken: secrets.authToken,
      etag,
    });
    if (fetchRes.notModified) return;

    const remoteDoc = await decryptListPayload(secrets.encKey, entry.listId, fetchRes.data);
    entry.doc = normalizeListDoc(remoteDoc);
    entry.version = fetchRes.data.version;
    entry.existsOnServer = true;
    entry.deletedOnServer = false;
    entry.lastSyncedAt = fetchRes.data.updatedAt;
    persistEntry(entry);
    renderDrawer();
  } catch (err) {
    if (err?.status === 404) {
      entry.existsOnServer = false;
      entry.deletedOnServer = true;
      persistEntry(entry);
      renderDrawer();
    }
    // 403/network errors: leave the entry untouched – it retries on next
    // startup or when the list is opened (same as pushEntryToServer).
  } finally {
    backgroundSyncInFlight.delete(entry.listId);
    // The user opened this list while its background sync was running:
    // sync it as the active list now that the background sync is done.
    if (state.activeListId === entry.listId) {
      schedulePush(100);
    }
  }
}

// Startup sync: syncs the active list first (with status UI), then every
// other locally stored list in the background – sequentially, so a large
// number of lists does not hammer the rate limit.
async function syncAllLists() {
  if (!isWebCryptoAvailable() || !navigator.onLine) return;
  const listIds = Object.keys(state.entries || {});
  if (listIds.length === 0) return;

  if (state.activeListId && state.entries[state.activeListId]) {
    await syncActiveList();
  }
  for (const listId of listIds) {
    const entry = state.entries[listId];
    if (!entry || listId === state.activeListId) continue;
    await syncBackgroundEntry(entry);
  }
}

async function syncActiveList({ allowRecreate = false } = {}) {
  const entry = getActiveEntry();
  if (!entry || !isWebCryptoAvailable()) return;

  if (!navigator.onLine) {
    setSyncStatus('offline', '', entry.dirty ? 'syncOfflineDirty' : 'syncOffline');
    return;
  }

  const listId = entry.listId;
  if (syncInFlight || backgroundSyncInFlight.has(listId)) {
    syncRequestedAgain = true;
    return;
  }

  syncInFlight = true;
  setSyncStatus('syncing', '', 'syncSyncing');

  try {
    const secrets = await getSecrets(entry.masterKey);

    if (!entry.existsOnServer) {
      if (entry.deletedOnServer && !allowRecreate) {
        setSyncStatus('error', '', 'syncDeleted');
        return;
      }

      const blob = await encryptListPayload(secrets.encKey, listId, entry.doc);
      const createRes = await createRemoteList({
        listId,
        authToken: secrets.authToken,
        iv: blob.iv,
        ciphertext: blob.ciphertext,
      });

      if (createRes.created) {
        entry.version = createRes.data.version;
        entry.existsOnServer = true;
        entry.deletedOnServer = false;
        entry.dirty = false;
        entry.lastSyncedAt = createRes.data.updatedAt;
        persistEntry(entry);
        setSyncStatus('synced', '', 'syncSynced');
        renderActiveList();
        startSse();
        return;
      }

      entry.existsOnServer = true;
      entry.deletedOnServer = false;
      persistEntry(entry);
    }

    if (entry.dirty) {
      let attempts = 0;
      while (attempts < 5) {
        attempts += 1;
        const latestLocal = state.entries[listId];
        if (!latestLocal) return;

        const blob = await encryptListPayload(secrets.encKey, listId, latestLocal.doc);
        const putRes = await updateRemoteList({
          listId,
          authToken: secrets.authToken,
          expectedVersion: Math.max(1, latestLocal.version || 1),
          iv: blob.iv,
          ciphertext: blob.ciphertext,
        });

        if (putRes.ok) {
          latestLocal.version = putRes.data.version;
          latestLocal.dirty = false;
          latestLocal.existsOnServer = true;
          latestLocal.deletedOnServer = false;
          latestLocal.lastSyncedAt = putRes.data.updatedAt;
          persistEntry(latestLocal);
          setSyncStatus('synced', '', 'syncSynced');
          if (!activeSseController) startSse();
          return;
        }

        if (putRes.conflict && putRes.current) {
          const remoteDoc = await decryptListPayload(secrets.encKey, listId, putRes.current);
          latestLocal.doc = mergeListDocuments(latestLocal.doc, remoteDoc);
          latestLocal.version = putRes.current.version;
          persistEntry(latestLocal);
          renderActiveList();
          continue;
        }
      }
      setSyncStatus('error', '', 'syncConflict');
      return;
    }

    const etag = entry.version > 0 ? `"v${entry.version}"` : null;
    const fetchRes = await fetchRemoteList({ listId, authToken: secrets.authToken, etag });

    if (fetchRes.notModified) {
      setSyncStatus('synced', '', 'syncSynced');
      if (!activeSseController) startSse();
      return;
    }

    const remoteDoc = await decryptListPayload(secrets.encKey, listId, fetchRes.data);
    entry.doc = entry.dirty
      ? mergeListDocuments(entry.doc, remoteDoc)
      : normalizeListDoc(remoteDoc);
    entry.version = fetchRes.data.version;
    entry.existsOnServer = true;
    entry.deletedOnServer = false;
    entry.lastSyncedAt = fetchRes.data.updatedAt;
    persistEntry(entry);
    renderActiveList();
    setSyncStatus('synced', '', 'syncSynced');
    if (!activeSseController) startSse();
  } catch (err) {
    if (err?.status === 404) {
      entry.existsOnServer = false;
      entry.deletedOnServer = true;
      persistEntry(entry);
      renderActiveList();
      setSyncStatus('error', '', 'syncDeleted');
      stopSse();
    } else if (err?.status === 403) {
      setSyncStatus('error', '', 'syncInvalidKey');
      stopSse();
    } else if (!navigator.onLine) {
      setSyncStatus('offline', '', entry.dirty ? 'syncOfflineDirty' : 'syncOffline');
    } else {
      setSyncStatus('error', '', 'syncConnError');
    }
  } finally {
    syncInFlight = false;
    if (syncRequestedAgain) {
      syncRequestedAgain = false;
      schedulePush(100);
    }
  }
}

async function selectList(listId) {
  if (!state.entries[listId]) return;
  hideHistorySuggestions();
  stopSse();
  state.activeListId = listId;
  state.activeCategoryFilter = 'all';
  state.selectedItemIds.clear();
  setActiveListId(listId);
  const entry = state.entries[listId];
  updateAddressHash(entry);
  renderActiveList();
  await syncActiveList();
  startSse();
}

async function createNewList(title, emoji, kind, listCategoryId = null) {
  if (!isWebCryptoAvailable()) {
    showToast('Web Crypto API nicht verfügbar (HTTPS erforderlich).');
    return;
  }

  const { listId, masterKey } = generateListCredentials();
  const doc = createEmptyListDoc(title, emoji, Date.now(), kind);
  const entry = {
    listId,
    masterKey,
    doc,
    version: 0,
    dirty: true,
    existsOnServer: false,
    deletedOnServer: false,
    lastSyncedAt: null,
    addedAt: Date.now(),
    listCategoryId: listCategoryId || null,
  };

  persistEntry(entry);
  state.activeListId = listId;
  state.activeCategoryFilter = 'all';
  state.selectedItemIds.clear();
  setActiveListId(listId);
  updateAddressHash(entry);
  renderActiveList();
  await syncActiveList();
}

async function openSharedList(rawInput) {
  if (!isWebCryptoAvailable()) {
    return { ok: false, error: t('importCryptoMissing') };
  }

  const pairs = parseShareBundleInput(rawInput);
  if (pairs.length === 0) {
    return { ok: false, error: t('importInvalid') };
  }

  if (pairs.length === 1) {
    const { listId, masterKey } = pairs[0];
    const existing = state.entries[listId];
    if (existing && existing.masterKey === masterKey) {
      await selectList(listId);
      return { ok: true };
    }
  }

  if (pairs.length > 1) {
    setSyncStatus('syncing', '', 'syncOpeningMany', { count: pairs.length });
  } else {
    setSyncStatus('syncing', '', 'syncDecrypting');
  }

  const results = await Promise.allSettled(
    pairs.map(async ({ listId, masterKey }) => {
      const existing = state.entries[listId];
      if (existing && existing.masterKey === masterKey) {
        return { entry: existing, alreadyExisted: true };
      }
      const secrets = await getSecrets(masterKey);
      const res = await fetchRemoteList({ listId, authToken: secrets.authToken });
      const doc = await decryptListPayload(secrets.encKey, listId, res.data);
      const entry = {
        listId,
        masterKey,
        doc: normalizeListDoc(doc),
        version: res.data.version,
        dirty: false,
        existsOnServer: true,
        deletedOnServer: false,
        lastSyncedAt: res.data.updatedAt,
        addedAt: Date.now(),
        listCategoryId: existing?.listCategoryId ?? null,
      };
      persistEntry(entry);
      return { entry, alreadyExisted: false };
    })
  );

  const succeeded = [];
  let failedCount = 0;
  let lastError = null;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      succeeded.push(r.value.entry);
    } else {
      failedCount += 1;
      lastError = r.reason;
    }
  }

  if (succeeded.length === 0) {
    setSyncStatus('error', '', 'syncOpenError');
    if (lastError?.status === 404) {
      return { ok: false, error: t('importNotFound') };
    }
    if (lastError?.status === 403) {
      return { ok: false, error: t('importWrongKey') };
    }
    return { ok: false, error: t('importLoadError') };
  }

  const first = succeeded[0];
  state.activeListId = first.listId;
  state.activeCategoryFilter = 'all';
  setActiveListId(first.listId);
  updateAddressHash(first);
  renderActiveList();
  setSyncStatus('synced', '', 'syncSynced');
  startSse();

  if (succeeded.length === 1 && failedCount === 0) {
    showToast(t('importOpenedOne', { title: first.doc.title }));
  } else if (failedCount === 0) {
    showToast(t('importOpenedMany', { count: succeeded.length }));
  } else {
    showToast(t('importOpenedPartial', { count: succeeded.length, failed: failedCount }));
  }
  return { ok: true };
}

function getSelectedMultiShareEntries() {
  return Object.values(state.entries)
    .filter((e) => state.multiShareSelectedIds.has(e.listId))
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

function updateMultiShareOutput() {
  const selected = getSelectedMultiShareEntries();
  const total = Object.keys(state.entries).length;
  el.multiShareCount.textContent = t('multiShareCount', {
    selected: selected.length,
    total,
  });

  const hasSelection = selected.length > 0;
  el.btnCopyBundleLink.disabled = !hasSelection;
  el.btnCopyIndividualLinks.disabled = !hasSelection;
  el.btnNativeShareBundle.disabled = !hasSelection;
  el.btnNativeShareBundle.classList.toggle('hidden', typeof navigator.share !== 'function');

  if (!hasSelection) {
    el.multiShareUrlInput.value = '';
    el.btnCopyBundleLink.textContent = t('copyBundleBtn');
    el.multiShareQrWrap.classList.add('hidden');
    return;
  }

  const url = buildBundleShareUrl(getShareBaseUrl(), selected);
  el.multiShareUrlInput.value = url;
  el.btnCopyBundleLink.textContent =
    selected.length === 1
      ? t('copyLink')
      : t('copyBundleBtnCount', { count: selected.length });

  try {
    const qr = renderQrSvgElement(el.multiShareQr, url);
    el.multiShareQr.classList.remove('hidden');
    el.multiShareQrWrap.classList.remove('hidden');
    el.multiShareQrHint.textContent =
      selected.length === 1
        ? t('bundleQrSingle', { version: qr.version, ec: qr.ecLevel })
        : t('bundleQrMany', { count: selected.length, version: qr.version, ec: qr.ecLevel });
  } catch (err) {
    el.multiShareQr.classList.add('hidden');
    el.multiShareQrWrap.classList.remove('hidden');
    el.multiShareQrHint.textContent = err?.message || t('bundleQrTooLarge');
  }
}

function renderMultiShareModal() {
  const allEntries = Object.values(state.entries).sort(
    (a, b) => (b.addedAt || 0) - (a.addedAt || 0)
  );

  // Quick-select buttons (Alle, Keine, and one per browser category that has lists)
  el.multiShareQuickSelect.textContent = '';

  const btnAll = document.createElement('button');
  btnAll.type = 'button';
  btnAll.className = 'btn btn-secondary btn-sm';
  btnAll.textContent = t('filterAll');
  btnAll.addEventListener('click', () => {
    state.multiShareSelectedIds = new Set(allEntries.map((e) => e.listId));
    renderMultiShareModal();
  });
  el.multiShareQuickSelect.appendChild(btnAll);

  const btnNone = document.createElement('button');
  btnNone.type = 'button';
  btnNone.className = 'btn btn-secondary btn-sm';
  btnNone.textContent = t('filterNone');
  btnNone.addEventListener('click', () => {
    state.multiShareSelectedIds.clear();
    renderMultiShareModal();
  });
  el.multiShareQuickSelect.appendChild(btnNone);

  for (const cat of state.listCategories) {
    const catIds = allEntries.filter((e) => e.listCategoryId === cat.id).map((e) => e.listId);
    if (catIds.length === 0) continue;
    const catBtn = document.createElement('button');
    catBtn.type = 'button';
    catBtn.className = 'btn btn-secondary btn-sm';
    catBtn.textContent = `${cat.emoji} ${cat.label} (${catIds.length})`;
    catBtn.addEventListener('click', () => {
      state.multiShareSelectedIds = new Set(catIds);
      renderMultiShareModal();
    });
    el.multiShareQuickSelect.appendChild(catBtn);
  }

  // Checkbox list of all saved lists
  el.multiShareList.textContent = '';
  if (allEntries.length === 0) {
    const li = document.createElement('li');
    li.className = 'drawer-item-meta';
    li.textContent = t('multiShareEmpty');
    el.multiShareList.appendChild(li);
    updateMultiShareOutput();
    return;
  }

  for (const entry of allEntries) {
    const li = document.createElement('li');
    const isSelected = state.multiShareSelectedIds.has(entry.listId);
    const label = document.createElement('label');
    label.className = isSelected ? 'multi-share-row selected' : 'multi-share-row';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'multi-share-checkbox';
    checkbox.checked = isSelected;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        state.multiShareSelectedIds.add(entry.listId);
      } else {
        state.multiShareSelectedIds.delete(entry.listId);
      }
      label.classList.toggle('selected', checkbox.checked);
      updateMultiShareOutput();
    });

    const emojiSpan = document.createElement('span');
    emojiSpan.className = 'list-emoji';
    emojiSpan.textContent = entry.doc?.emoji || '📋';

    const info = document.createElement('span');
    info.className = 'multi-share-info';

    const title = document.createElement('span');
    title.className = 'multi-share-title';
    title.textContent = entry.doc?.title || t('sharedListFallback');

    const catMeta = getListCategoryMeta(entry.listCategoryId);
    const openCount = getActiveItems(entry.doc).filter((i) => !i.checked).length;
    const meta = document.createElement('span');
    meta.className = 'multi-share-meta';
    meta.textContent = catMeta
      ? `${catMeta.emoji} ${catMeta.label} · ${t('drawerOpenCount', { count: openCount })}`
      : `${t('noCategory')} · ${t('drawerOpenCount', { count: openCount })}`;

    info.append(title, meta);
    label.append(checkbox, emojiSpan, info);
    li.appendChild(label);
    el.multiShareList.appendChild(li);
  }

  updateMultiShareOutput();
}

function openMultiShareModal() {
  const allEntries = Object.values(state.entries);
  if (allEntries.length === 0) {
    showToast(t('multiShareNoListsToast'));
    return;
  }

  // Pre-select active drawer category filter, or active list's category, or active list
  if (
    state.drawerCategoryFilter &&
    state.drawerCategoryFilter !== 'all' &&
    state.drawerCategoryFilter !== 'none'
  ) {
    const ids = allEntries
      .filter((e) => e.listCategoryId === state.drawerCategoryFilter)
      .map((e) => e.listId);
    state.multiShareSelectedIds = new Set(ids);
  } else {
    const active = getActiveEntry();
    if (active?.listCategoryId) {
      const sameCatIds = allEntries
        .filter((e) => e.listCategoryId === active.listCategoryId)
        .map((e) => e.listId);
      state.multiShareSelectedIds = new Set(sameCatIds);
    } else if (active) {
      state.multiShareSelectedIds = new Set([active.listId]);
    } else {
      state.multiShareSelectedIds = new Set(allEntries.map((e) => e.listId));
    }
  }

  renderMultiShareModal();
  el.modalShareMulti.showModal();
}

async function copyTextWithFallback(text, inputEl, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    if (inputEl) inputEl.select();
    document.execCommand('copy');
    showToast(successMsg);
  }
}

async function copyBundleShareLink() {
  const url = el.multiShareUrlInput.value;
  if (!url) return;
  const count = getSelectedMultiShareEntries().length;
  await copyTextWithFallback(
    url,
    el.multiShareUrlInput,
    count === 1 ? t('singleLinkCopied') : t('bundleCopied', { count })
  );
}

async function copyIndividualShareLinks() {
  const selected = getSelectedMultiShareEntries();
  if (selected.length === 0) return;
  const baseUrl = getShareBaseUrl();
  const text = selected
    .map(
      (entry) =>
        `${entry.doc?.emoji || '📋'} ${entry.doc?.title || t('sharedListFallback')}\n${buildShareUrl(baseUrl, entry.listId, entry.masterKey)}`
    )
    .join('\n\n');
  await copyTextWithFallback(text, null, t('individualCopied', { count: selected.length }));
}

async function nativeShareBundleLink() {
  const selected = getSelectedMultiShareEntries();
  if (selected.length === 0 || typeof navigator.share !== 'function') return;
  const url = buildBundleShareUrl(getShareBaseUrl(), selected);
  const title =
    selected.length === 1
      ? `${selected[0].doc?.emoji || '📋'} ${selected[0].doc?.title || t('appName')}`
      : t('nativeShareBundleTitle', { count: selected.length });
  const names = selected.map((e) => e.doc?.title || t('appName')).join(', ');
  try {
    await navigator.share({
      title,
      text: t('nativeShareBundleText', { names }),
      url,
    });
  } catch {
    // User cancelled share sheet
  }
}

function getShareBaseUrl() {
  const dirPath = location.pathname.endsWith('/')
    ? location.pathname
    : `${location.pathname.slice(0, location.pathname.lastIndexOf('/') + 1)}`;
  return `${location.origin}${dirPath}`;
}

async function openShareModal() {
  const entry = getActiveEntry();
  if (!entry) return;
  const shareUrl = buildShareUrl(getShareBaseUrl(), entry.listId, entry.masterKey);
  el.shareUrlInput.value = shareUrl;
  el.shareKindLabel.textContent = getKindLabel(entry.doc?.kind);
  el.shareVersion.textContent = entry.version > 0 ? `v${entry.version}` : t('secLocalOnly');
  el.btnNativeShare.classList.toggle('hidden', typeof navigator.share !== 'function');

  try {
    const qr = renderQrSvgElement(el.shareQr, shareUrl);
    el.shareQr.classList.remove('hidden');
    el.shareQrWrap.classList.remove('hidden');
    el.shareQrHint.textContent = t('qrLocalHint', { version: qr.version, ec: qr.ecLevel });
  } catch (err) {
    el.shareQr.classList.add('hidden');
    el.shareQrWrap.classList.remove('hidden');
    el.shareQrHint.textContent = err?.message || t('qrError');
  }

  try {
    const secrets = await getSecrets(entry.masterKey);
    el.shareFingerprint.textContent = secrets.fingerprint;
  } catch {
    el.shareFingerprint.textContent = '----';
  }

  el.modalShare.showModal();
}

async function copyShareLink() {
  const url = el.shareUrlInput.value;
  try {
    await navigator.clipboard.writeText(url);
    showToast(t('linkCopied'));
  } catch {
    el.shareUrlInput.select();
    document.execCommand('copy');
    showToast(t('linkCopyFallback'));
  }
}

async function nativeShareLink() {
  const entry = getActiveEntry();
  if (!entry || typeof navigator.share !== 'function') return;
  const url = buildShareUrl(getShareBaseUrl(), entry.listId, entry.masterKey);
  const kindLabel = getKindLabel(entry.doc?.kind);
  try {
    await navigator.share({
      title: `${entry.doc.emoji} ${entry.doc.title}`,
      text: t('nativeShareText', { kind: kindLabel, title: entry.doc.title }),
      url,
    });
  } catch {
    // User cancelled share sheet
  }
}

function exportActiveListJson() {
  const entry = getActiveEntry();
  if (!entry) return;
  const payload = {
    exportedAt: new Date().toISOString(),
    kind: normalizeListKind(entry.doc.kind),
    title: entry.doc.title,
    emoji: entry.doc.emoji,
    categories: resolveListCategories(entry.doc),
    items: getActiveItems(entry.doc),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${entry.doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').toLowerCase() || 'liste'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(t('jsonBackupToast'));
}

function removeActiveListLocally() {
  const entry = getActiveEntry();
  if (!entry) return;
  stopSse();
  const nextState = removeListEntry(entry.listId);
  state.entries = nextState.lists;
  state.activeListId = nextState.activeListId;
  state.activeCategoryFilter = 'all';
  el.modalShare.close();
  updateAddressHash(getActiveEntry());
  renderActiveList();
  showToast(t('removedLocallyToast'));
  if (state.activeListId) {
    syncActiveList();
    startSse();
  }
}

async function deleteActiveListOnServer() {
  const entry = getActiveEntry();
  if (!entry) return;
  const confirmed = globalThis.confirm(
    t('deleteServerConfirm', { title: entry.doc.title })
  );
  if (!confirmed) return;

  try {
    if (entry.existsOnServer) {
      const secrets = await getSecrets(entry.masterKey);
      await deleteRemoteList({ listId: entry.listId, authToken: secrets.authToken });
    }
    stopSse();
    const nextState = removeListEntry(entry.listId);
    state.entries = nextState.lists;
    state.activeListId = nextState.activeListId;
    state.activeCategoryFilter = 'all';
    el.modalShare.close();
    updateAddressHash(getActiveEntry());
    renderActiveList();
    showToast(t('deletedForAllToast'));
    if (state.activeListId) {
      syncActiveList();
      startSse();
    }
  } catch {
    showToast(t('deleteServerFailed'));
  }
}

const desktopSidebarQuery = window.matchMedia('(min-width: 960px)');

function syncDrawerAccessibility() {
  if (desktopSidebarQuery.matches) {
    el.drawerBackdrop.classList.add('hidden');
    el.drawer.setAttribute('role', 'complementary');
    el.drawer.removeAttribute('aria-modal');
  } else {
    el.drawer.setAttribute('role', 'dialog');
    el.drawer.setAttribute('aria-modal', 'true');
  }
}

function openDrawer() {
  renderDrawer();
  if (desktopSidebarQuery.matches) return;
  el.drawerBackdrop.classList.remove('hidden');
  el.drawer.classList.remove('hidden');
}

function closeDrawer() {
  el.drawerBackdrop.classList.add('hidden');
  if (desktopSidebarQuery.matches) return;
  el.drawer.classList.add('hidden');
}

function pickDefaultListCategoryId() {
  if (
    state.drawerCategoryFilter &&
    state.drawerCategoryFilter !== 'all' &&
    state.drawerCategoryFilter !== 'none' &&
    state.listCategories.some((c) => c.id === state.drawerCategoryFilter)
  ) {
    return state.drawerCategoryFilter;
  }
  return state.listCategories[0]?.id ?? null;
}

function guessKindFromCategoryId(catId) {
  const cat = getListCategoryMeta(catId);
  const label = String(cat?.label || '').toLowerCase();
  if (label.includes('to-do') || label.includes('todo') || label.includes('aufgabe')) {
    return 'todo';
  }
  return 'shopping';
}

function openListMetaModal(mode, targetListId = null) {
  state.listMetaMode = mode;
  if (mode === 'rename') {
    const resolvedId = targetListId || state.activeListId;
    const entry = resolvedId ? state.entries[resolvedId] : null;
    if (!entry) return;
    state.editingListId = entry.listId;
    el.modalListMetaTitle.textContent = t('editListTitle');
    el.inputListTitle.value = entry.doc.title;
    renderKindButtons(entry.doc.kind);
    renderEmojiPicker(entry.doc.emoji || '📋');
    populateListCategorySelect(entry.listCategoryId || null);
    el.btnMetaOpenCategories.classList.toggle('hidden', entry.listId !== state.activeListId);
  } else {
    state.editingListId = null;
    const defaultCatId = pickDefaultListCategoryId();
    const defaultKind = guessKindFromCategoryId(defaultCatId);
    el.modalListMetaTitle.textContent = t('newListTitle');
    el.inputListTitle.value = '';
    renderKindButtons(defaultKind);
    renderEmojiPicker(defaultKind === 'todo' ? '✅' : '🛒');
    populateListCategorySelect(defaultCatId);
    el.btnMetaOpenCategories.classList.add('hidden');
  }
  el.modalListMeta.showModal();
  setTimeout(() => el.inputListTitle.focus(), 40);
}

async function handleListMetaSubmit(event) {
  event.preventDefault();
  const title = el.inputListTitle.value.trim();
  if (!title) return;
  const kind = normalizeListKind(state.selectedKind);
  const emoji = state.selectedEmoji || getListKindMeta(kind).emoji;
  const listCategoryId = el.selectListCategory.value || null;
  const targetListId = state.editingListId || state.activeListId;
  state.editingListId = null;
  el.modalListMeta.close();

  if (state.listMetaMode === 'rename') {
    const target = targetListId ? state.entries[targetListId] : null;
    if (!target) return;
    target.listCategoryId = listCategoryId;
    if (target.listId === state.activeListId) {
      persistEntry(target);
      mutateActiveDoc((doc, now) => {
        doc.title = title.slice(0, 80);
        doc.titleUpdatedAt = now;
        doc.emoji = emoji;
        doc.emojiUpdatedAt = now;
        if (doc.kind !== kind) {
          doc.kind = kind;
          doc.kindUpdatedAt = now;
        }
      });
    } else {
      const now = Date.now();
      const doc = normalizeListDoc(structuredClone(target.doc));
      doc.title = title.slice(0, 80);
      doc.titleUpdatedAt = now;
      doc.emoji = emoji;
      doc.emojiUpdatedAt = now;
      if (doc.kind !== kind) {
        doc.kind = kind;
        doc.kindUpdatedAt = now;
      }
      target.doc = doc;
      target.dirty = true;
      persistEntry(target);
      renderDrawer();
      pushEntryToServer(target.listId);
    }
  } else {
    await createNewList(title, emoji, kind, listCategoryId);
  }
}

function openImportModal() {
  el.inputImportLink.value = '';
  el.importError.classList.add('hidden');
  el.modalImport.showModal();
  setTimeout(() => el.inputImportLink.focus(), 40);
}

async function handleImportSubmit(event) {
  event.preventDefault();
  el.importError.classList.add('hidden');
  const result = await openSharedList(el.inputImportLink.value);
  if (result.ok) {
    el.modalImport.close();
  } else {
    el.importError.textContent = result.error;
    el.importError.classList.remove('hidden');
  }
}

function wireEvents() {
  el.btnOpenDrawer.addEventListener('click', openDrawer);
  el.btnCloseDrawer.addEventListener('click', closeDrawer);
  el.drawerBackdrop.addEventListener('click', closeDrawer);

  el.btnDrawerNewList.addEventListener('click', () => {
    closeDrawer();
    openListMetaModal('create');
  });
  el.btnDrawerImport.addEventListener('click', () => {
    closeDrawer();
    openImportModal();
  });
  el.btnDrawerListCats.addEventListener('click', () => {
    closeDrawer();
    openListCategoryManager();
  });
  el.btnDrawerShareMulti.addEventListener('click', () => {
    closeDrawer();
    openMultiShareModal();
  });

  el.btnMetaManageListCats.addEventListener('click', openListCategoryManager);
  el.formAddListCategory.addEventListener('submit', addListCategoryFromForm);
  el.btnRestoreDefaultListCats.addEventListener('click', restoreDefaultListCategories);
  el.selectListCategory.addEventListener('change', () => {
    if (state.listMetaMode === 'create') {
      const guessed = guessKindFromCategoryId(el.selectListCategory.value || null);
      renderKindButtons(guessed);
      renderEmojiPicker(guessed === 'todo' ? '✅' : '🛒');
    }
  });

  el.btnWelcomeCreateList.addEventListener('click', () => openListMetaModal('create'));
  el.btnWelcomeImport.addEventListener('click', openImportModal);

  el.btnEditTitle.addEventListener('click', () => openListMetaModal('rename'));
  el.btnSettingsSections?.addEventListener('click', openCategoryManager);
  el.btnMetaOpenCategories.addEventListener('click', () => {
    el.modalListMeta.close();
    openCategoryManager();
  });
  el.btnToggleSettings?.addEventListener('click', () => {
    if (!el.settingsSection) return;
    const nowHidden = el.settingsSection.classList.toggle('hidden');
    el.btnToggleSettings.setAttribute('aria-expanded', String(!nowHidden));
  });
  document.querySelectorAll('[data-lang-setting]').forEach((btn) => {
    btn.addEventListener('click', () => setLanguageMode(btn.dataset.langSetting));
  });
  document.querySelectorAll('[data-theme-setting]').forEach((btn) => {
    btn.addEventListener('click', () => setThemeMode(btn.dataset.themeSetting));
  });
  el.btnShare.addEventListener('click', openShareModal);
  el.btnReupload.addEventListener('click', () => syncActiveList({ allowRecreate: true }));

  for (const kindBtn of document.querySelectorAll('.kind-btn')) {
    kindBtn.addEventListener('click', () => {
      const nextKind = normalizeListKind(kindBtn.getAttribute('data-kind'));
      renderKindButtons(nextKind);
      if (state.listMetaMode === 'create') {
        renderEmojiPicker(nextKind === 'todo' ? '✅' : '🛒');
      }
    });
  }

  el.addForm.addEventListener('submit', addItemFromInput);
  el.addInput.addEventListener('input', updateHistorySuggestions);
  el.addInput.addEventListener('keydown', handleAddInputKeydown);
  el.addInput.addEventListener('focus', updateHistorySuggestions);
  el.addInput.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== el.addInput) hideHistorySuggestions();
    }, 150);
  });
  el.formAddCategory.addEventListener('submit', addCategoryFromForm);

  el.btnToggleCompleted.addEventListener('click', () => {
    state.completedExpanded = !state.completedExpanded;
    renderActiveList();
  });
  el.btnClearCompleted.addEventListener('click', clearCompletedItems);

  el.formListMeta.addEventListener('submit', handleListMetaSubmit);
  el.formImport.addEventListener('submit', handleImportSubmit);
  el.formEditItem.addEventListener('submit', saveEditedItem);

  el.btnDeleteItem.addEventListener('click', () => {
    const id = state.editingItemId;
    state.editingItemId = null;
    el.modalEditItem.close();
    if (id) deleteItemWithUndo(id);
  });

  el.btnBulkSelectAll.addEventListener('click', toggleSelectAllVisibleItems);
  el.btnBulkClearSelection.addEventListener('click', clearItemSelection);
  el.btnBulkApplyCategory.addEventListener('click', setCategoryForSelectedItems);
  el.btnBulkDelete.addEventListener('click', deleteSelectedItemsWithUndo);
  el.btnBulkMove.addEventListener('click', () => openTransferModal('move'));
  el.btnBulkCopy.addEventListener('click', () => openTransferModal('copy'));
  for (const prioBtn of document.querySelectorAll('.prio-btn[data-priority]')) {
    prioBtn.addEventListener('click', () => {
      setPriorityForSelectedItems(prioBtn.getAttribute('data-priority') || null);
    });
  }
  el.btnTransferCreateList.addEventListener('click', () => {
    el.modalTransferItems.close();
    openListMetaModal('create');
  });

  el.btnCopyLink.addEventListener('click', copyShareLink);
  el.btnNativeShare.addEventListener('click', nativeShareLink);
  el.btnOpenShareMultiFromShare.addEventListener('click', () => {
    el.modalShare.close();
    openMultiShareModal();
  });
  el.btnCopyBundleLink.addEventListener('click', copyBundleShareLink);
  el.btnCopyIndividualLinks.addEventListener('click', copyIndividualShareLinks);
  el.btnNativeShareBundle.addEventListener('click', nativeShareBundleLink);
  el.btnExportJson.addEventListener('click', exportActiveListJson);
  el.btnRemoveLocal.addEventListener('click', removeActiveListLocally);
  el.btnDeleteServer.addEventListener('click', deleteActiveListOnServer);

  for (const closeBtn of document.querySelectorAll('[data-close-modal]')) {
    closeBtn.addEventListener('click', () => {
      const targetId = closeBtn.getAttribute('data-close-modal');
      document.getElementById(targetId)?.close();
    });
  }

  window.addEventListener('hashchange', async () => {
    if (!location.hash) return;
    const pairs = parseShareBundleInput(location.hash);
    if (pairs.length === 0) return;
    if (pairs.length === 1) {
      const current = getActiveEntry();
      if (current && current.listId === pairs[0].listId && current.masterKey === pairs[0].masterKey) {
        return;
      }
    }
    const result = await openSharedList(location.hash);
    if (!result.ok) showToast(result.error);
  });

  window.addEventListener('online', () => {
    if (getActiveEntry()) {
      syncActiveList();
      startSse();
    }
  });

  window.addEventListener('offline', () => {
    stopSse();
    const entry = getActiveEntry();
    if (entry) {
      setSyncStatus('offline', '', entry.dirty ? 'syncOfflineDirty' : 'syncOffline');
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && getActiveEntry() && navigator.onLine) {
      syncActiveList();
      if (!activeSseController) startSse();
    }
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    el.btnInstallPwa.classList.remove('hidden');
  });

  el.btnInstallPwa.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    el.btnInstallPwa.classList.add('hidden');
  });

  el.btnToggleBackup?.addEventListener('click', () => {
    if (!el.backupSection) return;
    const nowHidden = el.backupSection.classList.toggle('hidden');
    el.btnToggleBackup.setAttribute('aria-expanded', String(!nowHidden));
  });
  el.btnBackupDownload?.addEventListener('click', handleBackupDownload);
  el.btnPlaintextExport?.addEventListener('click', handlePlaintextExport);
  el.btnBackupImport?.addEventListener('click', () => el.backupImportFile?.click());
  el.backupImportFile?.addEventListener('change', (event) => void handleBackupImport(event));
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && isWebCryptoAvailable()) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Service worker registration failed (e.g. non-secure dev origin)
    });
  }
}

async function init() {
  if (!isWebCryptoAvailable()) {
    el.cryptoWarning.classList.remove('hidden');
  }

  populateNewCategoryEmojiSelect();
  syncDrawerAccessibility();
  desktopSidebarQuery.addEventListener?.('change', syncDrawerAccessibility);
  wireEvents();

  const stored = loadState();
  state.entries = stored.lists;
  state.listCategories = stored.listCategories;
  state.activeListId = stored.activeListId;
  state.theme = stored.theme;
  applyLanguage(stored.lang || detectLanguage());

  registerServiceWorker();

  if (location.hash && isWebCryptoAvailable()) {
    const pairs = parseShareBundleInput(location.hash);
    if (pairs.length > 0) {
      if (pairs.length === 1) {
        const existing = state.entries[pairs[0].listId];
        if (existing && existing.masterKey === pairs[0].masterKey) {
          state.activeListId = pairs[0].listId;
          setActiveListId(pairs[0].listId);
          renderActiveList();
          await syncAllLists();
          startSse();
          return;
        }
      }
      const res = await openSharedList(location.hash);
      if (res.ok) {
        await syncAllLists();
        return;
      }
      showToast(res.error);
    } else {
      showToast(t('importInvalidHash'));
    }
  }

  if (state.activeListId && state.entries[state.activeListId]) {
    updateAddressHash(state.entries[state.activeListId]);
    renderActiveList();
    if (isWebCryptoAvailable()) {
      await syncAllLists();
      startSse();
    }
  } else {
    const firstId = Object.keys(state.entries)[0] || null;
    state.activeListId = firstId;
    if (firstId) setActiveListId(firstId);
    renderActiveList();
    if (firstId && isWebCryptoAvailable()) {
      updateAddressHash(state.entries[firstId]);
      await syncAllLists();
      startSse();
    }
  }
}

init();
