import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOPPING_STORE_PRESET,
  TODO_SHORT_WEEK_PRESET,
  guessCategory,
  parseItemInput,
  resolveListCategories,
} from '../public/js/categories.js';

describe('categories & smart input parser (shopping + todo)', () => {
  it('routes shopping items to Supermarkt / Discounter / Drogerie presets', () => {
    const storeCats = [...SHOPPING_STORE_PRESET, { id: 'other', label: 'Sonstiges', emoji: '📌' }];

    assert.deepEqual(parseItemInput('2 L Milch', { kind: 'shopping', categories: storeCats }), {
      name: 'Milch',
      qty: '2 L',
      category: 'supermarkt',
    });
    assert.deepEqual(
      parseItemInput('Drogerie: 2x Shampoo', { kind: 'shopping', categories: storeCats }),
      {
        name: 'Shampoo',
        qty: '2x',
        category: 'drogerie',
      }
    );
    assert.deepEqual(
      parseItemInput('Aldi: 500g Haferflocken', { kind: 'shopping', categories: storeCats }),
      {
        name: 'Haferflocken',
        qty: '500g',
        category: 'discounter',
      }
    );
    assert.deepEqual(parseItemInput('Zahnpasta', { kind: 'shopping', categories: storeCats }), {
      name: 'Zahnpasta',
      qty: '',
      category: 'drogerie',
    });
  });

  it('routes TODO items to Montag / Dienstag / Mittwoch and preserves leading numbers', () => {
    const todoCats = [...TODO_SHORT_WEEK_PRESET, { id: 'other', label: 'Sonstiges', emoji: '📌' }];

    assert.deepEqual(
      parseItemInput('Montag: Arzt anrufen', { kind: 'todo', categories: todoCats }),
      {
        name: 'Arzt anrufen',
        qty: '',
        category: 'montag',
      }
    );
    assert.deepEqual(
      parseItemInput('Di 3 E-Mails beantworten', { kind: 'todo', categories: todoCats }),
      {
        name: 'Di 3 E-Mails beantworten',
        qty: '',
        category: 'dienstag',
      }
    );
    assert.deepEqual(
      parseItemInput('3 E-Mails beantworten', { kind: 'todo', categories: todoCats }),
      {
        name: '3 E-Mails beantworten',
        qty: '',
        category: 'other',
      }
    );
    assert.deepEqual(
      parseItemInput('Mittwoch Wäsche waschen', { kind: 'todo', categories: todoCats }),
      {
        name: 'Mittwoch Wäsche waschen',
        qty: '',
        category: 'mittwoch',
      }
    );
  });

  it('keeps backwards compatibility with legacy aisle-based shopping parsing', () => {
    assert.deepEqual(parseItemInput('2 L Milch'), {
      name: 'Milch',
      qty: '2 L',
      category: 'dairy',
    });
    assert.deepEqual(parseItemInput('500g Äpfel'), {
      name: 'Äpfel',
      qty: '500g',
      category: 'produce',
    });
    assert.deepEqual(parseItemInput('1,5 kg Kartoffeln'), {
      name: 'Kartoffeln',
      qty: '1,5 kg',
      category: 'produce',
    });
    assert.deepEqual(parseItemInput('3x Brötchen'), {
      name: 'Brötchen',
      qty: '3x',
      category: 'bakery',
    });
    const legacyCats = resolveListCategories({ schema: 1, kind: 'shopping', customCategories: [] });
    assert.ok(legacyCats.some((c) => c.id === 'produce'));
    assert.ok(legacyCats.some((c) => c.id === 'dairy'));
  });

  it('avoids short substring false positives and supports German compounds', () => {
    assert.equal(guessCategory('Geheimzutat XYZ'), 'other');
    assert.equal(guessCategory('Reis'), 'pantry');
    assert.equal(guessCategory('Bio-Eier'), 'dairy');
    assert.equal(guessCategory('6 Eier'), 'dairy');
    assert.equal(guessCategory('Kamillentee'), 'drinks');
    assert.equal(guessCategory('Rapsöl'), 'pantry');
    assert.equal(guessCategory('Schwarzer Tee'), 'drinks');
    assert.deepEqual(parseItemInput('   '), { name: '', qty: '', category: 'other' });
  });
});
