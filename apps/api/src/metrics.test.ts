import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMapping, normPlatform, parseDay, previewCsv } from './metrics.ts';
import { parseCsv } from './rules.ts';

test('dates in the formats Tableau and spreadsheets export', () => {
  assert.equal(parseDay('2026-11-03'), '2026-11-03');
  assert.equal(parseDay('3 Nov 2026'), '2026-11-03');
  assert.equal(parseDay('November 3, 2026'), '2026-11-03');
  assert.equal(parseDay('03/11/2026', 'dmy'), '2026-11-03');
  assert.equal(parseDay('11/03/2026', 'mdy'), '2026-11-03');
  assert.equal(parseDay('not a date'), null);
});

test('platform names are normalised', () => {
  assert.equal(normPlatform('Android'), 'android');
  assert.equal(normPlatform('iPhone'), 'ios');
  assert.equal(normPlatform('Desktop Web'), 'web');
  assert.equal(normPlatform('(All)'), 'all');
});

test('guesses a Tableau "Measure Names / Measure Values" export', () => {
  const p = previewCsv('Day of Date,Platform,Measure Names,Measure Values\n1 Nov 2026,Android,Cart,900\n1 Nov 2026,iOS,Cart,"1,200"\n');
  assert.deepEqual(p.guess, { format: 'long', step: 'Measure Names', value: 'Measure Values', date: 'Day of Date', platform: 'Platform' });
  assert.equal(p.total, 2);
});

test('guesses one column per step, tab separated', () => {
  const rows = parseCsv('Day\tCart\tPaid\n2026-11-01\t100\t40\n', { keepCase: true });
  assert.deepEqual(guessMapping(Object.keys(rows[0]), rows), { format: 'wide', steps: ['Cart', 'Paid'], date: 'Day', platform: null });
});
