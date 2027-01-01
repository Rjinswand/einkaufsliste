import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MESSAGES,
  getLanguage,
  normalizeLang,
  setLanguage,
  translate,
} from '../public/js/i18n.js';

describe('i18n module (de/en)', () => {
  it('has exactly the same keys in de and en', () => {
    assert.deepEqual(Object.keys(MESSAGES.en).sort(), Object.keys(MESSAGES.de).sort());
  });

  it('has non-empty strings for every key in both languages', () => {
    for (const lang of ['de', 'en']) {
      for (const [key, value] of Object.entries(MESSAGES[lang])) {
        assert.equal(typeof value, 'string', `${lang}.${key} is not a string`);
        assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      }
    }
  });

  it('normalizes language tags', () => {
    assert.equal(normalizeLang('en'), 'en');
    assert.equal(normalizeLang('en-US'), 'en');
    assert.equal(normalizeLang('DE_de'), 'de');
    assert.equal(normalizeLang('fr'), null);
    assert.equal(normalizeLang(''), null);
    assert.equal(normalizeLang(null), null);
    assert.equal(normalizeLang(undefined), null);
    assert.equal(normalizeLang(42), null);
  });

  it('translates with parameter substitution per language', () => {
    assert.equal(translate('syncOpeningMany', { count: 3 }, 'de'), 'Öffne 3 Listen…');
    assert.equal(translate('syncOpeningMany', { count: 3 }, 'en'), 'Opening 3 lists…');
    assert.equal(translate('drawerOpenCount', { count: 5 }, 'en'), '5 open');
    // Missing params keep their placeholder instead of crashing.
    assert.ok(translate('backupDone', { restored: 1 }, 'de').includes('{synced}'));
    // Unknown keys fall back to the key itself.
    assert.equal(translate('doesNotExistKey', null, 'en'), 'doesNotExistKey');
  });

  it('setLanguage switches the active language (and back)', () => {
    assert.equal(setLanguage('en'), 'en');
    assert.equal(getLanguage(), 'en');
    assert.equal(translate('share'), 'Share');
    assert.equal(setLanguage('fr'), 'de'); // unsupported falls back to de
    assert.equal(getLanguage(), 'de');
    assert.equal(translate('share'), 'Teilen');
  });
});
