import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCopyItems,
  applyMoveItemToCategory,
  applyMoveItems,
  collectHistorySuggestions,
  applyReorderItems,
  applySetCategory,
  applySetPriority,
  compareItems,
  createEmptyListDoc,
  getActiveItems,
  mergeListDocuments,
  normalizeListDoc,
  normalizePriority,
} from '../public/js/merge.js';

describe('merge module (schema 2: kind + customCategories + items)', () => {
  it('initializes shopping lists with Supermarkt/Discounter/Drogerie and todo lists with Mo/Di/Mi', () => {
    const shopping = createEmptyListDoc('Woche', null, 1000, 'shopping');
    assert.equal(shopping.schema, 2);
    assert.equal(shopping.kind, 'shopping');
    assert.deepEqual(
      shopping.customCategories.map((c) => c.label),
      ['Supermarkt', 'Discounter', 'Drogerie']
    );

    const todo = createEmptyListDoc('Aufgaben', null, 1000, 'todo');
    assert.equal(todo.schema, 2);
    assert.equal(todo.kind, 'todo');
    assert.deepEqual(
      todo.customCategories.map((c) => c.label),
      ['Montag', 'Dienstag', 'Mittwoch']
    );
  });

  it('normalizes legacy schema-1 lists seamlessly', () => {
    const legacy = normalizeListDoc({
      schema: 1,
      title: 'Altliste',
      titleUpdatedAt: 100,
      emoji: '🛒',
      emojiUpdatedAt: 100,
      items: [{ id: '1', name: 'Milch', category: 'dairy', createdAt: 10, updatedAt: 10 }],
    });
    assert.equal(legacy.kind, 'shopping');
    assert.deepEqual(legacy.customCategories, []);
    assert.equal(legacy.items[0].category, 'dairy');
  });

  it('merges concurrently added items, list kind, and custom categories', () => {
    const base = createEmptyListDoc('Woche', '✅', 1000, 'todo');
    const devA = {
      ...base,
      kind: 'todo',
      kindUpdatedAt: 1000,
      customCategories: [
        ...base.customCategories,
        { id: 'donnerstag', label: 'Donnerstag', emoji: '📅', order: 3, updatedAt: 1500, deletedAt: null },
      ],
      items: [
        { id: 'a1', name: 'Steuer', qty: '', category: 'montag', note: '', checked: false, createdAt: 1001, updatedAt: 1001, deletedAt: null },
      ],
    };
    const devB = {
      ...base,
      kind: 'todo',
      kindUpdatedAt: 1000,
      customCategories: [
        ...base.customCategories,
        { id: 'freitag', label: 'Freitag', emoji: '📅', order: 4, updatedAt: 1600, deletedAt: null },
      ],
      items: [
        { id: 'b1', name: 'Arzt', qty: '', category: 'dienstag', note: '', checked: false, createdAt: 1002, updatedAt: 1002, deletedAt: null },
      ],
    };

    const ab = mergeListDocuments(devA, devB, 2000);
    const ba = mergeListDocuments(devB, devA, 2000);

    assert.deepEqual(ab, ba);
    assert.equal(getActiveItems(ab).length, 2);
    assert.deepEqual(
      ab.customCategories.map((c) => c.id),
      ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag']
    );
  });

  it('uses LWW timestamps for edits, check state, and title changes', () => {
    const docA = {
      schema: 2,
      kind: 'shopping',
      kindUpdatedAt: 1000,
      title: 'Alt',
      titleUpdatedAt: 1000,
      emoji: '🛒',
      emojiUpdatedAt: 1000,
      customCategories: [],
      items: [
        { id: 'x', name: 'Äpfel', qty: '1 kg', category: 'supermarkt', note: '', checked: true, createdAt: 900, updatedAt: 2000, deletedAt: null },
      ],
    };
    const docB = {
      schema: 2,
      kind: 'shopping',
      kindUpdatedAt: 1000,
      title: 'Grillabend',
      titleUpdatedAt: 1500,
      emoji: '🔥',
      emojiUpdatedAt: 1500,
      customCategories: [],
      items: [
        { id: 'x', name: 'Äpfel', qty: '500g', category: 'supermarkt', note: '', checked: false, createdAt: 900, updatedAt: 1200, deletedAt: null },
      ],
    };

    const ab = mergeListDocuments(docA, docB, 2500);
    const ba = mergeListDocuments(docB, docA, 2500);

    assert.equal(ab.title, 'Grillabend');
    assert.equal(ab.emoji, '🔥');
    assert.equal(ab.items[0].checked, true);
    assert.equal(ab.items[0].qty, '1 kg');
    assert.deepEqual(ab, ba);
  });

  it('respects newer tombstones and prunes expired tombstones', () => {
    const now = 40 * 24 * 60 * 60 * 1000;
    const oldDeleted = now - 35 * 24 * 60 * 60 * 1000;
    const freshDeleted = now - 1000;

    const docA = {
      schema: 2,
      kind: 'todo',
      kindUpdatedAt: 1,
      title: 'Test',
      titleUpdatedAt: 1,
      emoji: '✅',
      emojiUpdatedAt: 1,
      customCategories: [
        { id: 'old-cat', label: 'Alt', emoji: '🏷️', order: 0, updatedAt: oldDeleted, deletedAt: oldDeleted },
        { id: 'fresh-cat', label: 'Weg', emoji: '🏷️', order: 1, updatedAt: freshDeleted, deletedAt: freshDeleted },
      ],
      items: [
        { id: 'old', name: 'Weg', qty: '', category: 'other', note: '', checked: false, createdAt: 1, updatedAt: oldDeleted, deletedAt: oldDeleted },
        { id: 'fresh', name: 'Gerade gelöscht', qty: '', category: 'other', note: '', checked: false, createdAt: 2, updatedAt: freshDeleted, deletedAt: freshDeleted },
      ],
    };
    const docB = {
      schema: 2,
      kind: 'todo',
      kindUpdatedAt: 1,
      title: 'Test',
      titleUpdatedAt: 1,
      emoji: '✅',
      emojiUpdatedAt: 1,
      customCategories: [
        { id: 'fresh-cat', label: 'Weg', emoji: '🏷️', order: 1, updatedAt: 500, deletedAt: null },
      ],
      items: [
        { id: 'fresh', name: 'Gerade gelöscht', qty: '', category: 'other', note: '', checked: false, createdAt: 2, updatedAt: 500, deletedAt: null },
      ],
    };

    const merged = mergeListDocuments(docA, docB, now);
    assert.equal(merged.items.length, 1);
    assert.equal(merged.items[0].id, 'fresh');
    assert.equal(merged.items[0].deletedAt, freshDeleted);
    assert.equal(merged.customCategories.length, 1);
    assert.equal(merged.customCategories[0].id, 'fresh-cat');
    assert.equal(merged.customCategories[0].deletedAt, freshDeleted);
    assert.equal(getActiveItems(merged).length, 0);
  });

  it('copies selected items with fresh IDs, resets checked, and maps unknown categories to other', () => {
    const source = {
      ...createEmptyListDoc('Quelle', '🛒', 1000, 'shopping'),
      items: [
        { id: 's1', name: 'Milch', qty: '2 L', category: 'supermarkt', note: 'Bio', checked: true, createdAt: 1, updatedAt: 1, deletedAt: null },
        { id: 's2', name: 'Shampoo', qty: '1', category: 'drogerie', note: '', checked: false, createdAt: 2, updatedAt: 2, deletedAt: null },
        { id: 's3', name: 'Gelöscht', qty: '', category: 'supermarkt', note: '', checked: false, createdAt: 3, updatedAt: 3, deletedAt: 50 },
      ],
    };
    const target = createEmptyListDoc('Ziel', '✅', 1000, 'todo');
    const targetCats = [{ id: 'montag', label: 'Montag', emoji: '📅' }, { id: 'other', label: 'Sonstiges', emoji: '📌' }];

    const res = applyCopyItems(source, target, ['s1', 's2', 's3'], 2000, targetCats);
    assert.equal(res.count, 2);
    assert.equal(res.createdTargetIds.length, 2);
    assert.equal(getActiveItems(source).length, 2); // source untouched

    const copied = getActiveItems(res.nextTargetDoc);
    assert.equal(copied.length, 2);
    assert.notEqual(copied[0].id, 's1');
    assert.equal(copied[0].name, 'Milch');
    assert.equal(copied[0].checked, false);
    assert.equal(copied[0].category, 'other');
    assert.equal(copied[1].category, 'other'); // 'drogerie' does not exist in the target list
    assert.equal(copied[0].note, 'Bio');
  });

  it('moves selected items by tombstoning source and preserving checked state and valid category', () => {
    const source = {
      ...createEmptyListDoc('Supermarkt', '🛒', 1000, 'shopping'),
      items: [
        { id: 'm1', name: 'Äpfel', qty: '1 kg', category: 'supermarkt', note: 'rot', checked: true, createdAt: 1, updatedAt: 1, deletedAt: null },
        { id: 'm2', name: 'Käse', qty: '', category: 'supermarkt', note: '', checked: false, createdAt: 2, updatedAt: 2, deletedAt: null },
      ],
    };
    const target = createEmptyListDoc('Discounter', '🛒', 1000, 'shopping');
    const targetCats = [{ id: 'supermarkt', label: 'Supermarkt', emoji: '🏪' }, { id: 'discounter', label: 'Discounter', emoji: '🛒' }];

    const res = applyMoveItems(source, target, ['m1'], 3000, targetCats);
    assert.equal(res.count, 1);
    assert.deepEqual(res.movedSourceIds, ['m1']);
    assert.equal(getActiveItems(res.nextSourceDoc).length, 1);
    assert.equal(getActiveItems(res.nextSourceDoc)[0].id, 'm2');
    assert.equal(res.nextSourceDoc.items.find((i) => i.id === 'm1').deletedAt, 3000);

    const moved = getActiveItems(res.nextTargetDoc);
    assert.equal(moved.length, 1);
    assert.notEqual(moved[0].id, 'm1');
    assert.equal(moved[0].name, 'Äpfel');
    assert.equal(moved[0].checked, true);
    assert.equal(moved[0].category, 'supermarkt');
  });

  it('keeps a custom category on copy/move when the target has the same label under a different id, otherwise drops to other', () => {
    const source = {
      ...createEmptyListDoc('Quelle', '🛒', 1000, 'shopping'),
      customCategories: [
        { id: 'supermarkt', label: 'Supermarkt', emoji: '🏪', order: 0, updatedAt: 1, deletedAt: null },
        { id: 'urlaub-a1b2c3', label: 'Urlaub', emoji: '🏖️', order: 1, updatedAt: 1, deletedAt: null },
        { id: 'arbeit-x9y8z7', label: 'Arbeit', emoji: '💼', order: 2, updatedAt: 1, deletedAt: null },
      ],
      items: [
        { id: 'u1', name: 'Sonnencreme', qty: '', category: 'urlaub-a1b2c3', note: '', checked: false, createdAt: 1, updatedAt: 1, deletedAt: null },
        { id: 'u2', name: 'Laptop', qty: '', category: 'arbeit-x9y8z7', note: '', checked: true, createdAt: 2, updatedAt: 2, deletedAt: null },
      ],
    };
    const target = createEmptyListDoc('Ziel', '🛒', 1000, 'shopping');
    // Target list has its own "Urlaub" category (different id, two emoji
    // variants) but no "Arbeit" at all.
    const targetCats = [
      { id: 'urlaub-alt01', label: 'Urlaub', emoji: '🧳' },
      { id: 'urlaub-z9y8x7', label: 'urlaub', emoji: '🏖️' },
      { id: 'other', label: 'Sonstiges', emoji: '📌' },
    ];

    const copied = applyCopyItems(source, target, ['u1', 'u2'], 4000, targetCats);
    const copiedItems = getActiveItems(copied.nextTargetDoc);
    assert.equal(copiedItems.find((i) => i.name === 'Sonnencreme').category, 'urlaub-z9y8x7');
    assert.equal(copiedItems.find((i) => i.name === 'Laptop').category, 'other');

    const moved = applyMoveItems(source, target, ['u1', 'u2'], 5000, targetCats);
    const movedItems = getActiveItems(moved.nextTargetDoc);
    assert.equal(movedItems.find((i) => i.name === 'Sonnencreme').category, 'urlaub-z9y8x7');
    assert.equal(movedItems.find((i) => i.name === 'Laptop').category, 'other');
    assert.equal(movedItems.find((i) => i.name === 'Laptop').checked, true);
  });

  it('reorders items within a group and keeps newly added items at the end', () => {
    const doc = {
      ...createEmptyListDoc('Supermarkt', '🛒', 1000, 'shopping'),
      items: [
        { id: 'a', name: 'Erstes', qty: '', category: 'supermarkt', note: '', checked: false, createdAt: 100, updatedAt: 100, deletedAt: null },
        { id: 'b', name: 'Zweites', qty: '', category: 'supermarkt', note: '', checked: false, createdAt: 200, updatedAt: 200, deletedAt: null },
        { id: 'c', name: 'Drittes', qty: '', category: 'supermarkt', note: '', checked: false, createdAt: 300, updatedAt: 300, deletedAt: null },
        { id: 'other', name: 'Anderer Bereich', qty: '', category: 'drogerie', note: '', checked: false, createdAt: 150, updatedAt: 150, deletedAt: null },
      ],
    };

    const reordered = applyReorderItems(doc, ['c', 'a', 'b'], 5000);
    assert.equal(reordered.changed, true);

    const groupAfter = getActiveItems(reordered.doc)
      .filter((i) => i.category === 'supermarkt')
      .sort(compareItems);
    assert.deepEqual(
      groupAfter.map((i) => i.id),
      ['c', 'a', 'b']
    );

    // Other category item remains untouched
    const otherItem = reordered.doc.items.find((i) => i.id === 'other');
    assert.equal(otherItem.updatedAt, 150);

    // Reordering to same order reports changed: false
    const noop = applyReorderItems(reordered.doc, ['c', 'a', 'b'], 6000);
    assert.equal(noop.changed, false);

    // Newly added item with sortOrder = Date.now() lands after reordered items
    reordered.doc.items.push({
      id: 'd',
      name: 'Viertes',
      qty: '',
      category: 'supermarkt',
      note: '',
      checked: false,
      sortOrder: 7000,
      createdAt: 7000,
      updatedAt: 7000,
      deletedAt: null,
    });
    const withNew = getActiveItems(reordered.doc)
      .filter((i) => i.category === 'supermarkt')
      .sort(compareItems);
    assert.deepEqual(
      withNew.map((i) => i.id),
      ['c', 'a', 'b', 'd']
    );

    // Merge preserves reordered order deterministically
    const merged = mergeListDocuments(reordered.doc, doc, 8000);
    const mergedGroup = getActiveItems(merged)
      .filter((i) => i.category === 'supermarkt')
      .sort(compareItems);
    assert.deepEqual(
      mergedGroup.map((i) => i.id),
      ['c', 'a', 'b', 'd']
    );
  });

  it('sets, clears, normalizes, and preserves item priorities on copy/move', () => {
    assert.equal(normalizePriority('high'), 'high');
    assert.equal(normalizePriority('medium'), 'medium');
    assert.equal(normalizePriority('low'), 'low');
    assert.equal(normalizePriority('urgent'), null);
    assert.equal(normalizePriority(''), null);

    const doc = {
      ...createEmptyListDoc('To-do', '✅', 1000, 'todo'),
      items: [
        { id: 'p1', name: 'Arzt', qty: '', category: 'montag', note: '', checked: false, priority: 'low', createdAt: 10, updatedAt: 10, deletedAt: null },
        { id: 'p2', name: 'Steuer', qty: '', category: 'montag', note: '', checked: false, priority: 'high', createdAt: 20, updatedAt: 20, deletedAt: null },
        { id: 'p3', name: 'Gelöscht', qty: '', category: 'montag', note: '', checked: false, priority: null, createdAt: 30, updatedAt: 30, deletedAt: 40 },
      ],
    };

    const res = applySetPriority(doc, ['p1', 'p2', 'p3'], 'high', 5000);
    assert.equal(res.changed, true);
    assert.deepEqual(res.previous, [{ id: 'p1', priority: 'low' }]);
    assert.equal(res.doc.items.find((i) => i.id === 'p1').priority, 'high');
    assert.equal(res.doc.items.find((i) => i.id === 'p2').updatedAt, 20); // unchanged
    assert.equal(res.doc.items.find((i) => i.id === 'p3').priority, null); // deleted ignored

    // Clear priority
    const cleared = applySetPriority(res.doc, ['p1'], null, 6000);
    assert.equal(cleared.changed, true);
    assert.equal(cleared.doc.items.find((i) => i.id === 'p1').priority, null);

    // Copy & move preserve priority
    const target = createEmptyListDoc('Ziel', '🛒', 1000, 'shopping');
    const copied = applyCopyItems(res.doc, target, ['p2'], 7000);
    assert.equal(copied.nextTargetDoc.items[0].priority, 'high');

    const moved = applyMoveItems(res.doc, target, ['p1'], 8000);
    assert.equal(moved.nextTargetDoc.items[0].priority, 'high');
  });

  it('sets category for multiple selected items and records undo snapshot', () => {
    const doc = {
      ...createEmptyListDoc('Woche', '🛒', 1000, 'shopping'),
      items: [
        { id: 'c1', name: 'Äpfel', qty: '', category: 'other', note: '', checked: false, createdAt: 10, updatedAt: 10, deletedAt: null },
        { id: 'c2', name: 'Wasser', qty: '', category: 'drinks', note: '', checked: false, createdAt: 20, updatedAt: 20, deletedAt: null },
        { id: 'c3', name: 'Gelöscht', qty: '', category: 'other', note: '', checked: false, createdAt: 30, updatedAt: 30, deletedAt: 40 },
      ],
    };

    const res = applySetCategory(doc, ['c1', 'c2', 'c3'], 'drinks', 5000);
    assert.equal(res.changed, true);
    assert.deepEqual(res.previous, [{ id: 'c1', category: 'other' }]);
    assert.equal(res.doc.items.find((i) => i.id === 'c1').category, 'drinks');
    assert.equal(res.doc.items.find((i) => i.id === 'c2').updatedAt, 20); // unchanged
    assert.equal(res.doc.items.find((i) => i.id === 'c3').category, 'other'); // deleted ignored
  });

  it('moves an item into another category with exact target order or pill drop', () => {
    const doc = {
      ...createEmptyListDoc('Woche', '🛒', 1000, 'shopping'),
      items: [
        { id: 's1', name: 'Brot', qty: '', category: 'supermarkt', note: '', checked: false, sortOrder: 100, createdAt: 100, updatedAt: 100, deletedAt: null },
        { id: 'd1', name: 'Shampoo', qty: '', category: 'drogerie', note: '', checked: false, sortOrder: 200, createdAt: 200, updatedAt: 200, deletedAt: null },
        { id: 'd2', name: 'Seife', qty: '', category: 'drogerie', note: '', checked: false, sortOrder: 210, createdAt: 210, updatedAt: 210, deletedAt: null },
      ],
    };

    // Drop s1 between d1 and d2
    const moved = applyMoveItemToCategory(doc, 's1', 'drogerie', ['d1', 's1', 'd2'], 5000);
    assert.equal(moved.changed, true);
    assert.equal(moved.previousCategory, 'supermarkt');
    assert.equal(moved.doc.items.find((i) => i.id === 's1').category, 'drogerie');
    const drogerieAfter = getActiveItems(moved.doc)
      .filter((i) => i.category === 'drogerie')
      .sort(compareItems);
    assert.deepEqual(
      drogerieAfter.map((i) => i.id),
      ['d1', 's1', 'd2']
    );

    // Drop onto an empty category pill (orderedTargetIds = null)
    const toEmpty = applyMoveItemToCategory(moved.doc, 's1', 'discounter', null, 6000);
    assert.equal(toEmpty.changed, true);
    assert.equal(toEmpty.previousCategory, 'drogerie');
    assert.equal(toEmpty.doc.items.find((i) => i.id === 's1').category, 'discounter');
    assert.equal(toEmpty.doc.items.find((i) => i.id === 's1').sortOrder, 6000);
  });

  it('finds history suggestions by substring anywhere across all lists, most recent first', () => {
    const item = (overrides) => ({
      id: 'x', name: '', qty: '', category: 'other', note: '', checked: false,
      priority: null, sortOrder: 0, createdAt: 0, updatedAt: 0, deletedAt: null,
      ...overrides,
    });
    const currentDoc = {
      ...createEmptyListDoc('Aktuell', '🛒', 1000, 'shopping'),
      customCategories: [
        { id: 'supermarkt', label: 'Supermarkt', emoji: '🏪', order: 0, updatedAt: 1, deletedAt: null },
        { id: 'urlaub-z9', label: 'Urlaub', emoji: '🏖️', order: 1, updatedAt: 1, deletedAt: null },
      ],
      items: [
        item({ id: 'c1', name: 'Tomate', qty: '500 g', category: 'supermarkt', checked: true, createdAt: 10, updatedAt: 100 }),
        item({ id: 'c2', name: 'Milch', qty: '1 L', category: 'supermarkt', checked: false, createdAt: 10, updatedAt: 100 }),
      ],
    };
    const otherDoc = {
      ...createEmptyListDoc('Discounter', '🛒', 1000, 'shopping'),
      customCategories: [
        { id: 'urlaub-a1', label: 'Urlaub', emoji: '🏖️', order: 0, updatedAt: 1, deletedAt: null },
        { id: 'arbeit-q7', label: 'Arbeit', emoji: '💼', order: 1, updatedAt: 1, deletedAt: null },
      ],
      items: [
        item({ id: 'o1', name: 'Bio Tomaten', qty: '400 g', category: 'supermarkt', createdAt: 10, updatedAt: 200 }),
        item({ id: 'o2', name: 'Sonnencreme', category: 'urlaub-a1', createdAt: 10, updatedAt: 300, deletedAt: 400 }),
        item({ id: 'o3', name: 'Tomatenmark', category: 'arbeit-q7', createdAt: 10, updatedAt: 250 }),
        item({ id: 'o4', name: 'Milch', qty: '1 L', category: 'supermarkt', createdAt: 10, updatedAt: 260 }),
        item({ id: 'o5', name: 'Tomate', qty: '500 g', category: 'supermarkt', checked: true, createdAt: 10, updatedAt: 500 }),
      ],
    };
    const entries = [
      { listId: 'current', doc: currentDoc },
      { listId: 'other', doc: otherDoc },
    ];
    const currentCategories = [
      { id: 'supermarkt', label: 'Supermarkt', emoji: '🏪' },
      { id: 'urlaub-z9', label: 'Urlaub', emoji: '🏖️' },
      { id: 'other', label: 'Sonstiges', emoji: '📌' },
    ];
    const query = (q, extra = {}) =>
      collectHistorySuggestions({ entries, query: q, currentListId: 'current', currentCategories, ...extra });

    // "TOM" matches in the middle of names, case-insensitively, across lists.
    // The duplicate Tomate (o5, newer) wins the dedupe; order is by recency.
    const tom = query('TOM');
    assert.deepEqual(tom.map((s) => s.name), ['Tomate', 'Tomatenmark', 'Bio Tomaten']);
    assert.equal(tom[0].updatedAt, 500);
    assert.equal(tom[0].categoryId, 'supermarkt');
    assert.equal(tom[1].categoryId, 'other'); // 'Arbeit' does not exist in the current list
    assert.equal(tom[1].categoryLabel, 'Sonstiges');
    assert.equal(tom[2].sourceListTitle, 'Discounter');

    // Custom category with same label but different id in the target list.
    const sonne = query('sonne');
    assert.equal(sonne.length, 1);
    assert.equal(sonne[0].categoryId, 'urlaub-z9');
    assert.equal(sonne[0].categoryLabel, 'Urlaub');

    // Already-open items of the current list (incl. cross-list duplicates
    // resolving to the same category) are not suggested again.
    assert.deepEqual(query('milch'), []);

    // Limit and empty queries.
    assert.equal(query('tom', { limit: 2 }).length, 2);
    assert.deepEqual(query('  '), []);
    assert.deepEqual(query('gibtsnicht'), []);
  });
});
