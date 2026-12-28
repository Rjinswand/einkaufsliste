import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateListCredentials } from '../public/js/crypto.js';
import { buildBackup, buildPlaintextExport, parseBackup } from '../public/js/backup.js';

const NOW = 1700000000000; // 2023-11-14T22:13:20.000Z
const NOW_ISO = '2023-11-14T22:13:20.000Z';

describe('backup module (buildBackup / parseBackup / buildPlaintextExport)', () => {
  it('builds a backup with only valid, de-duplicated credential pairs', () => {
    const a = generateListCredentials();
    const b = generateListCredentials();
    const backup = buildBackup(
      [
        { listId: a.listId, masterKey: a.masterKey },
        { listId: a.listId, masterKey: a.masterKey }, // exact duplicate
        { listId: 'short', masterKey: a.masterKey }, // invalid listId
        { listId: b.listId, masterKey: 'too-short' }, // invalid master key
        { listId: b.listId, masterKey: b.masterKey },
        null,
        'nonsense',
      ],
      NOW
    );

    assert.equal(backup.format, 'einkaufsliste-backup');
    assert.equal(backup.version, 1);
    assert.equal(backup.exportedAt, NOW_ISO);
    assert.deepEqual(backup.lists, [
      { listId: a.listId, masterKey: a.masterKey },
      { listId: b.listId, masterKey: b.masterKey },
    ]);
  });

  it('round-trips a backup through parseBackup', () => {
    const a = generateListCredentials();
    const b = generateListCredentials();
    const backup = buildBackup(
      [
        { listId: a.listId, masterKey: a.masterKey },
        { listId: b.listId, masterKey: b.masterKey },
      ],
      NOW
    );
    const parsed = parseBackup(backup);
    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(parsed.credentials, backup.lists);
  });

  it('parseBackup accepts plain arrays and id/key aliases', () => {
    const a = generateListCredentials();
    const parsed = parseBackup([{ id: a.listId, key: a.masterKey }]);
    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(parsed.credentials, [{ listId: a.listId, masterKey: a.masterKey }]);

    const parsed2 = parseBackup({ entries: [{ listId: a.listId, masterKey: a.masterKey }] });
    assert.deepEqual(parsed2.credentials, [{ listId: a.listId, masterKey: a.masterKey }]);
  });

  it('parseBackup reports invalid entries and keeps the first key per list', () => {
    const a = generateListCredentials();
    const otherKey = generateListCredentials().masterKey;
    const parsed = parseBackup({
      format: 'einkaufsliste-backup',
      lists: [
        { listId: a.listId, masterKey: a.masterKey },
        { listId: a.listId, masterKey: a.masterKey }, // exact duplicate: silent
        { listId: a.listId, masterKey: otherKey }, // conflicting key: error, first wins
        { listId: 'invalid!', masterKey: a.masterKey },
        { listId: a.listId, masterKey: 'short' },
        42,
      ],
    });
    assert.deepEqual(parsed.credentials, [{ listId: a.listId, masterKey: a.masterKey }]);
    assert.equal(parsed.errors.length, 4);
    assert.ok(parsed.errors.some((e) => e.includes('widersprüchlicher')));
  });

  it('parseBackup throws on wholly invalid data', () => {
    assert.throws(() => parseBackup('nope'));
    assert.throws(() => parseBackup(42));
    assert.throws(() => parseBackup(null));
    assert.throws(() => parseBackup({ foo: 1 }));
  });

  it('builds a plaintext export with the full normalized document per list', () => {
    const a = generateListCredentials();
    const out = buildPlaintextExport(
      [
        {
          listId: a.listId,
          version: 3,
          doc: {
            title: 'Wocheneinkauf',
            items: [{ id: 'i1', name: 'Milch' }],
          },
        },
        null,
        { version: 1, doc: { title: 'ohne ID' } },
      ],
      NOW
    );

    assert.equal(out.format, 'einkaufsliste-export');
    assert.equal(out.version, 1);
    assert.equal(out.exportedAt, NOW_ISO);
    assert.equal(out.lists.length, 1);
    assert.equal(out.lists[0].listId, a.listId);
    assert.equal(out.lists[0].version, 3);
    assert.equal(out.lists[0].doc.title, 'Wocheneinkauf');
    assert.equal(out.lists[0].doc.items[0].name, 'Milch');
    assert.equal(out.lists[0].doc.items[0].checked, false);
  });
});
