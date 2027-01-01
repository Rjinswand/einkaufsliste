import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LIST_CATEGORIES,
  assignListCategory,
  createListCategoryId,
  groupListsByCategory,
  loadState,
  moveListToCategoryAndOrder,
  reorderListsInCategory,
  saveListCategories,
  saveListEntry,
} from '../public/js/storage.js';

function createMockLocalStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

beforeEach(() => {
  globalThis.localStorage = createMockLocalStorage();
});

describe('storage module (browser-local categories: Einkaufen, To-do, custom)', () => {
  it('seeds Einkaufen and To-do as editable default categories', () => {
    const state = loadState();
    assert.equal(state.listCategories.length, DEFAULT_LIST_CATEGORIES.length);
    assert.deepEqual(
      state.listCategories.map((c) => c.label),
      ['Einkaufen', 'To-do']
    );
  });

  it('assigns lists freely to Einkaufen, To-do, or custom categories and filters by category', () => {
    const urlaubId = createListCategoryId('Urlaub');
    const current = loadState();
    saveListCategories([
      ...current.listCategories,
      { id: urlaubId, label: 'Urlaub', emoji: '🏖️', order: 2 },
    ]);

    saveListEntry({
      listId: 'list_supermarkt_111111',
      masterKey: 'k'.repeat(43),
      doc: { schema: 2, title: 'Supermarkt', items: [] },
      listCategoryId: 'lcat-einkaufen',
      addedAt: 100,
    });
    saveListEntry({
      listId: 'list_discounter_111111',
      masterKey: 'd'.repeat(43),
      doc: { schema: 2, title: 'Discounter', items: [] },
      listCategoryId: 'lcat-einkaufen',
      addedAt: 110,
    });
    saveListEntry({
      listId: 'list_montag_1111111111',
      masterKey: 'm'.repeat(43),
      doc: { schema: 2, title: 'Montag', items: [] },
      listCategoryId: 'lcat-todo',
      addedAt: 200,
    });
    saveListEntry({
      listId: 'list_packliste_1111111',
      masterKey: 'p'.repeat(43),
      doc: { schema: 2, title: 'Packliste', items: [] },
      listCategoryId: urlaubId,
      addedAt: 300,
    });

    // Reassign a list to another category freely
    const moved = assignListCategory('list_packliste_1111111', 'lcat-einkaufen');
    assert.equal(moved.listCategoryId, 'lcat-einkaufen');

    const loaded = loadState();
    const allGroups = groupListsByCategory(loaded.lists, loaded.listCategories, 'all');
    assert.deepEqual(
      allGroups.map((g) => g.category.label),
      ['Einkaufen', 'To-do']
    );
    assert.equal(allGroups[0].entries.length, 3);
    assert.equal(allGroups[1].entries.length, 1);

    const onlyTodo = groupListsByCategory(loaded.lists, loaded.listCategories, 'lcat-todo');
    assert.equal(onlyTodo.length, 1);
    assert.equal(onlyTodo[0].entries[0].doc.title, 'Montag');
  });

  it('moves lists to Ohne Kategorie when categories are deleted and never resurrects deleted defaults', () => {
    saveListEntry({
      listId: 'list_3333333333333333',
      masterKey: 'x'.repeat(43),
      doc: { schema: 2, title: 'Drogerie', items: [] },
      listCategoryId: 'lcat-einkaufen',
      addedAt: 300,
    });

    const afterDelete = saveListCategories([]);
    assert.deepEqual(afterDelete.listCategories, []);
    assert.equal(afterDelete.lists['list_3333333333333333'].listCategoryId, null);

    const reloaded = loadState();
    assert.deepEqual(reloaded.listCategories, []);

    const groups = groupListsByCategory(reloaded.lists, reloaded.listCategories, 'all');
    assert.equal(groups.length, 1);
    assert.equal(groups[0].category.label, 'Ohne Kategorie');
    assert.equal(groups[0].entries[0].doc.title, 'Drogerie');
  });

  it('reorders lists within a category and preserves sortOrder on reload and updates', () => {
    saveListEntry({
      listId: 'list_supermarkt',
      masterKey: 'a'.repeat(43),
      doc: { schema: 2, title: 'Supermarkt', items: [] },
      listCategoryId: 'lcat-einkaufen',
      addedAt: 100,
    });
    saveListEntry({
      listId: 'list_discounter',
      masterKey: 'b'.repeat(43),
      doc: { schema: 2, title: 'Discounter', items: [] },
      listCategoryId: 'lcat-einkaufen',
      addedAt: 200,
    });
    saveListEntry({
      listId: 'list_drogerie',
      masterKey: 'c'.repeat(43),
      doc: { schema: 2, title: 'Drogerie', items: [] },
      listCategoryId: 'lcat-einkaufen',
      addedAt: 300,
    });
    saveListEntry({
      listId: 'list_montag',
      masterKey: 'd'.repeat(43),
      doc: { schema: 2, title: 'Montag', items: [] },
      listCategoryId: 'lcat-todo',
      addedAt: 400,
    });

    // Default order is newest first
    const before = groupListsByCategory(loadState().lists, loadState().listCategories, 'lcat-einkaufen');
    assert.deepEqual(
      before[0].entries.map((e) => e.listId),
      ['list_drogerie', 'list_discounter', 'list_supermarkt']
    );

    // Custom drag-and-drop order
    reorderListsInCategory(['list_supermarkt', 'list_drogerie', 'list_discounter']);

    // Saving updated doc without explicit sortOrder keeps existing sortOrder
    const existing = loadState().lists['list_supermarkt'];
    saveListEntry({ ...existing, doc: { schema: 2, title: 'Supermarkt Neu', items: [] } });

    const reloaded = loadState();
    const after = groupListsByCategory(reloaded.lists, reloaded.listCategories, 'lcat-einkaufen');
    assert.deepEqual(
      after[0].entries.map((e) => e.listId),
      ['list_supermarkt', 'list_drogerie', 'list_discounter']
    );
    assert.equal(reloaded.lists['list_montag'].sortOrder, undefined);
  });

  it('moves a list across categories by drag-and-drop and supports pill drops into empty categories', () => {
    const emptyId = createListCategoryId('Urlaub');
    const cur = loadState();
    saveListCategories([
      ...cur.listCategories,
      { id: emptyId, label: 'Urlaub', emoji: '🏖️', order: 2 },
    ]);

    saveListEntry({ listId: 'l_a', masterKey: 'a'.repeat(43), doc: { schema: 2, title: 'A', items: [] }, listCategoryId: 'lcat-einkaufen', sortOrder: 0, addedAt: 10 });
    saveListEntry({ listId: 'l_b', masterKey: 'b'.repeat(43), doc: { schema: 2, title: 'B', items: [] }, listCategoryId: 'lcat-todo', sortOrder: 0, addedAt: 20 });
    saveListEntry({ listId: 'l_c', masterKey: 'c'.repeat(43), doc: { schema: 2, title: 'C', items: [] }, listCategoryId: 'lcat-todo', sortOrder: 1, addedAt: 30 });

    // Drag l_a into To-do between l_b and l_c
    moveListToCategoryAndOrder('l_a', 'lcat-todo', ['l_b', 'l_a', 'l_c']);
    const todoGroup = groupListsByCategory(loadState().lists, loadState().listCategories, 'lcat-todo');
    assert.deepEqual(
      todoGroup[0].entries.map((e) => e.listId),
      ['l_b', 'l_a', 'l_c']
    );

    // Drag l_c onto empty "Urlaub" pill
    moveListToCategoryAndOrder('l_c', emptyId, null);
    const urlaubGroup = groupListsByCategory(loadState().lists, loadState().listCategories, emptyId);
    assert.deepEqual(
      urlaubGroup[0].entries.map((e) => e.listId),
      ['l_c']
    );
  });
});
