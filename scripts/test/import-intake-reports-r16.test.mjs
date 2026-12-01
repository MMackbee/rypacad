import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as report from '../lib/intake-report.mjs';
import { namePairs, mayBeVerified } from './intake-name-pairs.mjs';

const { nameGrade, parseCsv, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan } = report;
const wordsOf = (household) => report.familySurnameWords?.(household);

// A name is verified only when it is the portal's whole name and ends with the family's surname as the portal has it.
const HOUSE = { id: 'h-pike', guardian: { name: 'Dana Pike' }, name: 'Pike family' };
const FAMILY = ['pike'];
const NOT_FAMILY = "the surname is not the family's name on the portal";
const SUFFIX_ONLY = 'only a suffix where the surname should be';

test('item 1: the family surname words are the guardian name after its first word and the household name without "family", comparable, two letters or more, no digit', () => {
  assert.deepEqual(wordsOf(HOUSE), ['pike']);
  assert.deepEqual(wordsOf({ guardian: { name: ' dana  O’BRIEN-Lee ' }, name: 'Pike FAMILY' }), ["o'brien-lee", 'pike']);
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana Q. Stone Jr' }, name: 'The Stone family 2' }), ['stone', 'jr', 'the']);
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana Pike' } }), ['pike'], 'a household with no name');
  assert.deepEqual(wordsOf({ name: 'Pike family' }), ['pike'], 'a household with no guardian');
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana' } }), [], 'a guardian of one word and no household name');
  assert.deepEqual(wordsOf({}), []);
  assert.deepEqual(wordsOf(null), []);
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana P 7 x1' }, name: '王 family' }), [], 'one letter and a digit are dropped');
});

test("item 7: the guardian's first word is not a surname word, even when the household name carries it", () => {
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana' }, name: 'Dana family' }), [], 'a one-word guardian gives no family words');
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana Pike' }, name: 'Pike family' }), ['pike']);
  assert.deepEqual(wordsOf({ name: 'Pike family' }), ['pike'], 'no guardian: there is no first word to leave out');
  assert.deepEqual(wordsOf({ guardian: { name: '' }, name: 'Pike family' }), ['pike']);
  assert.deepEqual(wordsOf({ guardian: { name: 'Dana Dana' }, name: 'Dana family' }), ['dana'], "the guardian's own second word still counts");
  assert.deepEqual(wordsOf({ guardian: { name: ' DANA ' }, name: 'dana Pike family' }), ['pike'], 'compared as the names are, so case does not matter');
  const one = wordsOf({ guardian: { name: 'Dana' }, name: 'Dana family' });
  assert.equal(nameGrade('Max Dana', 'Max Dana', one).grade, 'held');
  assert.ok(nameGrade('Max Dana', 'Max Dana', one).why.includes(NOT_FAMILY));
  assert.equal(nameGrade('Max Pike', 'Max Pike', wordsOf({ guardian: { name: 'Dana Pike' }, name: 'Pike family' })).grade, 'verified');
  assert.equal(nameGrade('Max Dana', 'Max Dana', wordsOf({ guardian: { name: 'Dana Dana' }, name: 'Dana family' })).grade, 'verified', "a family word by the guardian's second word");
});

// [sheet cell, athlete's name on the portal, grade, a piece of the reason when it is held]
const TABLE = [
  ['Max Pike', 'Max Pike', 'verified'],
  ['Max Pike Jr', 'Max Pike Jr', 'verified'],
  ['Max Pike Jnr', 'Max Pike Jnr', 'verified'],
  ['Max Pike VI', 'Max Pike VI', 'verified'],
  ['Max Pike 5th', 'Max Pike 5th', 'verified'],
  ['Max Jr', 'Max Jr', 'held', SUFFIX_ONLY],
  ['Max Jnr', 'Max Jnr', 'held', SUFFIX_ONLY],
  ['Max Snr', 'Max Snr', 'held', SUFFIX_ONLY],
  ['Max VI', 'Max VI', 'held', SUFFIX_ONLY],
  ['Max 5th', 'Max 5th', 'held', SUFFIX_ONLY],
  ['Max J.R.', 'Max J.R.', 'held', SUFFIX_ONLY],
  ['Max Jr/Sr', 'Max Jr/Sr', 'held', SUFFIX_ONLY],
  ['Max Esq', 'Max Esq', 'held', NOT_FAMILY],
  ['Max TBD', 'Max TBD', 'held', NOT_FAMILY],
  ['Max Stone', 'Max Stone', 'held', NOT_FAMILY],
  ['Max Stone', 'Max Pike', 'refused'],
];

test('item 4: with a family named Pike, only a name that ends with the family surname is verified, and every suffix-only name is held', () => {
  for (const [cell, record, grade, why] of TABLE) {
    const g = nameGrade(cell, record, FAMILY);
    assert.equal(g.grade, grade, `"${cell}" against "${record}": ${JSON.stringify(g)}`);
    if (why) assert.ok(g.why.includes(why), `"${cell}" against "${record}": "${g.why}" holds "${why}"`);
  }
});

test('item 4: with no family surname words (a guardian of one word, no guardian, no household name) nothing is verified and every match is held', () => {
  for (const household of [{ guardian: { name: 'Dana' } }, { name: '' }, {}, { guardian: { name: '' }, name: 'family' }]) {
    const words = wordsOf(household);
    assert.deepEqual(words, [], JSON.stringify(household));
    for (const [cell, record, grade] of TABLE) {
      if (grade === 'refused') continue;
      assert.equal(nameGrade(cell, record, words).grade, 'held', `"${cell}" against "${record}"`);
    }
  }
  assert.equal(nameGrade('Max Pike', 'Max Pike').grade, 'held', 'called without family words');
  assert.ok(nameGrade('Max Pike', 'Max Pike').why.includes(NOT_FAMILY));
});

test('item 4: a verified name needs a family word after the first word, with only other words after it', () => {
  assert.equal(nameGrade('Pike Max', 'Pike Max', FAMILY).grade, 'held', 'the family word is the first word');
  assert.equal(nameGrade('Max Pike Esq', 'Max Pike Esq', FAMILY).grade, 'verified', 'a word that is not a family word may follow the surname');
  assert.equal(nameGrade('Max Pike Ann Stone', 'Max Pike Ann Stone', FAMILY).grade, 'verified', 'only non-family words follow the family word');
  assert.equal(nameGrade('Max Stone Ann', 'Max Stone Ann', FAMILY).grade, 'held', 'no family word at all');
});

// ---- the plan: the held row shows the family's words, a confirmed row is written ---------------------------------------

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const rowsOf = (names) => readRows([HEAD, ...names.map((name, i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': 'dana@example.com', Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? '')))], INDEX).rows;
const ATHLETES = [
  { id: 'pike-max', name: 'Max Pike', householdId: 'h-pike' },
  { id: 'pike-sky', name: 'Sky Stone', householdId: 'h-pike' },
];
const familyFor = async () => ({ household: HOUSE, athletes: ATHLETES });
const planFor = async (names, confirm = new Set()) => {
  const rows = rowsOf(names);
  return buildPlan({ rows, lookups: await lookupReadyRows(rows, familyFor), stored: new Map(), allowTestFamily: false, confirm });
};

test('item 6: a child whose surname is not the family surname is held with the family words on its line, and written only when confirmed', async () => {
  const plan = await planFor(['Max Pike', 'Sky Stone']);
  assert.deepEqual(plan.accepted.map((a) => a.athlete.id), ['pike-max'], 'the family surname verifies Max, not Sky');
  assert.deepEqual(plan.held.map((h) => h.athlete.id), ['pike-sky']);
  assert.ok(plan.held[0].why.includes(NOT_FAMILY));
  const text = formatPlan(plan);
  assert.match(text, /row 3 {2}sheet "Sky Stone" {2}athlete Sky Stone, Pike family {2}family surname words: pike {2}id pike-sky/);
  const confirmed = await planFor(['Max Pike', 'Sky Stone'], new Set([plan.held[0].words]));
  assert.deepEqual(confirmed.accepted.map((a) => a.athlete.id), ['pike-max', 'pike-sky']);
  assert.equal(confirmed.accepted[1].confirmed, true);
});

test('item 6: a household with no surname words shows "none" on a held line', async () => {
  const bare = async () => ({ household: { id: 'h-x', name: '' }, athletes: ATHLETES });
  const rows = rowsOf(['Max Pike']);
  const plan = buildPlan({ rows, lookups: await lookupReadyRows(rows, bare), stored: new Map(), allowTestFamily: false, confirm: new Set() });
  assert.equal(plan.accepted.length, 0);
  assert.match(formatPlan(plan), /family surname words: none/);
});

// ---- the property ------------------------------------------------------------------------------------------------------

test('item 4: over 200000 generated pairs and families (seed 20261201), a pair is verified only if the words are equal, two or more, and a family word stands after the first with only other words after it', () => {
  let count = 0;
  let verified = 0;
  let allowedButHeld = 0;
  for (const { a, b, cell, athlete, household, family } of namePairs(200000, 20261201)) {
    const want = mayBeVerified(a, b, family);
    const got = nameGrade(cell, athlete, wordsOf(household)).grade === 'verified';
    if (got && !want) assert.fail(`"${cell}" against "${athlete}" with ${JSON.stringify(household)} (${JSON.stringify(a)} against ${JSON.stringify(b)}, family ${[...family]}): verified, and the rule says it must not be`);
    count++;
    if (got) verified++;
    else if (want) allowedButHeld++;
  }
  assert.equal(count, 200000);
  assert.ok(verified > 10000, `the generator reaches verified pairs (${verified})`);
  assert.ok(allowedButHeld < verified, `the pairs the rule allows but the grading holds are few (${allowedButHeld} against ${verified})`);
});

test('item 4: the rule itself bites: it refuses a surname that is not the family\'s and accepts one that is', () => {
  const pike = new Set(['pike']);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pike'], pike), true);
  assert.equal(mayBeVerified(['max', 'pike', 'jnr'], ['max', 'pike', 'jnr'], pike), true);
  assert.equal(mayBeVerified(['max', 'stone'], ['max', 'stone'], pike), false);
  assert.equal(mayBeVerified(['max', 'jnr'], ['max', 'jnr'], pike), false);
  assert.equal(mayBeVerified(['pike', 'max'], ['pike', 'max'], pike), false);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pine'], pike), false);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pike'], new Set()), false);
});
