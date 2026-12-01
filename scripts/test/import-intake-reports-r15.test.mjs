import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameGrade } from '../lib/intake-report.mjs';
import { namePairs, mayBeVerified } from './intake-name-pairs.mjs';

// Verified needs a real surname on both sides: the last word once suffix words are set aside, of two or more letters, and not the first word.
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
    const g = nameGrade(cell, record);
    assert.equal(g.grade, grade, `"${cell}" against "${record}"`);
    if (why) assert.ok(g.why.includes(why), `"${cell}" against "${record}": "${g.why}" holds "${why}"`);
  }
});

test('item 2: over 200000 generated pairs, a pair is verified only if the words are equal and a real surname stands before any suffix words', () => {
  let count = 0;
  let verified = 0;
  let sameWordsHeld = 0;
  for (const { a, b, cell, athlete } of namePairs(200000, 20261201)) {
    const want = mayBeVerified(a, b);
    const got = nameGrade(cell, athlete).grade === 'verified';
    if (got !== want) assert.fail(`"${cell}" against "${athlete}" (${JSON.stringify(a)} against ${JSON.stringify(b)}): verified ${got}, the rule says ${want}`);
    count++;
    if (got) verified++;
    else if (a.length === b.length && a.every((w, i) => w === b[i])) sameWordsHeld++;
  }
  assert.equal(count, 200000);
  assert.ok(verified > 10000, `the generator reaches verified pairs (${verified})`);
  assert.ok(sameWordsHeld > 10000, `the generator reaches same-word pairs with no real surname (${sameWordsHeld})`);
});

test('item 2: the rule itself bites: it refuses a suffix-only name and accepts a name with a surname', () => {
  assert.equal(mayBeVerified(['max', 'jr'], ['max', 'jr']), false);
  assert.equal(mayBeVerified(['max', 'jr', 'sr'], ['max', 'jr', 'sr']), false);
  assert.equal(mayBeVerified(['max', 'pike', 'jr'], ['max', 'pike', 'jr']), true);
  assert.equal(mayBeVerified(['max', 'p', 'jr'], ['max', 'p', 'jr']), false);
  assert.equal(mayBeVerified(['max'], ['max']), false);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pine']), false);
});
