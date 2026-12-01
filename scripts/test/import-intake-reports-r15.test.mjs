import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameGrade } from '../lib/intake-report.mjs';

// Verified needs a real surname on both sides (the last word once listed suffix words are set aside, of two or more letters, not the first word), here with the family's surname word "pike".
// [sheet cell, athlete's name on the portal, grade, a piece of the reason when it is held]
const TABLE = [
  ['Max Jr', 'Max Jr', 'held', 'only a suffix where the surname should be'],
  ['Max II', 'Max II', 'held', 'only a suffix where the surname should be'],
  ['Max Junior', 'Max Junior', 'held', 'only a suffix where the surname should be'],
  ['Max Jr Sr', 'Max Jr Sr', 'held', 'only a suffix where the surname should be'],
  ['max jr.', 'MAX JR', 'held', 'only a suffix where the surname should be'],
  ['Max Pike Jr', 'Max Pike Jr', 'verified'],
  ['Max Pike', 'Max Pike', 'verified'],
  ['Max Jr', 'Max Pike Jr', 'held', 'suffix'],
  ['Max P Jr', 'Max P Jr', 'held', 'initial'],
];

test('item 1: a pair that is the same words with no surname, only a suffix, is held', () => {
  for (const [cell, record, grade, why] of TABLE) {
    const g = nameGrade(cell, record, ['pike']);
    assert.equal(g.grade, grade, `"${cell}" against "${record}"`);
    if (why) assert.ok(g.why.includes(why), `"${cell}" against "${record}": "${g.why}" holds "${why}"`);
  }
});
