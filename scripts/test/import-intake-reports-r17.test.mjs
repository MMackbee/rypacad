import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as report from '../lib/intake-report.mjs';
import { confirmWords, parseConfirmFile } from '../lib/intake-match.mjs';
import { namePairs, mayBeVerified, rng, surnameFromWords } from './intake-name-pairs.mjs';

const { nameGrade, parseCsv, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, stopBeforeWrite } = report;
const surnameOf = (household) => report.familySurname?.(household);
const guardian = (name) => ({ guardian: { name } });
const NOT_FAMILY = "the surname is not the family's name on the portal";
const SUFFIX_ONLY = 'only a suffix where the surname should be';

test("item 1: the family's surname is one word, the surname of the guardian's name: its last word that is not a suffix and not its first word", () => {
  assert.equal(surnameOf(guardian('Dana Pike')), 'pike');
  assert.equal(surnameOf(guardian(' dana  O’BRIEN-Lee ')), "o'brien-lee");
  assert.equal(surnameOf(guardian('Dana Pike Jnr')), 'pike', 'a suffix after the surname');
  assert.equal(surnameOf(guardian('Dana Pike Jr')), 'pike');
  assert.equal(surnameOf(guardian('Dana Pike J.R.')), 'pike');
  assert.equal(surnameOf(guardian('Dana Pike Jr/Sr')), 'pike');
  assert.equal(surnameOf(guardian('Dana Pike VI')), 'pike');
  assert.equal(surnameOf(guardian('Dana Pike 5th')), 'pike');
  assert.equal(surnameOf(guardian('Dana Q. Stone')), 'stone', 'an initial before the surname');
  assert.equal(surnameOf(guardian('Dana Stone Pike')), 'pike', 'the last word, not any word');
  assert.equal(surnameOf(guardian('Dana Esq')), 'esq', 'a word that is not a suffix is a surname');
});

test('item 1: no family surname: a one-word guardian, no guardian, suffixes only, an initial or a digit at the end', () => {
  for (const household of [guardian('Dana'), guardian(''), guardian('  '), guardian('Dana Jnr'), guardian('Dana Jr Sr'), guardian('Dana P.'), guardian('Dana Pike P'), guardian('Dana 7'),
    guardian('Dana Pike2'), guardian('王'), {}, null, undefined, { guardian: {} }, { guardian: { name: 7 } }]) {
    assert.equal(surnameOf(household), null, JSON.stringify(household));
  }
});

test('item 1: the household name is not read: a name such as "The Pike Household" gives no surname word', () => {
  assert.equal(surnameOf({ name: 'Pike family' }), null, 'no guardian');
  assert.equal(surnameOf({ guardian: { name: 'Dana' }, name: 'Pike family' }), null);
  const the = { guardian: { name: 'Dana Pike' }, name: 'The Pike Household' };
  assert.equal(surnameOf(the), 'pike');
  assert.equal(surnameOf({ guardian: { name: 'Dana Pike' }, name: 'Stone family' }), 'pike');
  assert.equal(nameGrade('Max The', 'Max The', surnameOf(the)).grade, 'held');
  assert.equal(nameGrade('Max Household', 'Max Household', surnameOf(the)).grade, 'held');
});

// [sheet cell, athlete's name on the portal, the guardian's name, grade, a piece of the reason when it is held]
const TABLE = [
  ['Max Pike', 'Max Pike', 'Dana Pike', 'verified'],
  ['Max Pike Jnr', 'Max Pike Jnr', 'Dana Pike', 'verified'],
  ['Max Pike Jr', 'Max Pike Jr', 'Dana Pike', 'verified'],
  ['Max Pike Jr/Sr', 'Max Pike Jr/Sr', 'Dana Pike', 'verified'],
  ['Max Pike 5th', 'Max Pike 5th', 'Dana Pike', 'verified'],
  ['Max Pike', 'Max Pike', 'Dana Pike Jnr', 'verified'],
  ['Max Pike Jnr', 'Max Pike Jnr', 'Dana Pike Jnr', 'verified'],
  ['Max Pike Stone', 'Max Pike Stone', 'Dana Pike', 'held', NOT_FAMILY],
  ['Max Pike Esq', 'Max Pike Esq', 'Dana Pike', 'held', NOT_FAMILY],
  ['Max Pike P Jnr', 'Max Pike P Jnr', 'Dana Pike', 'held', 'initial'],
  ['Max Pike P', 'Max Pike P', 'Dana Pike', 'held', 'initial'],
  ['Max Stone', 'Max Stone', 'Dana Pike', 'held', NOT_FAMILY],
  ['Max Jnr', 'Max Jnr', 'Dana Pike Jnr', 'held', SUFFIX_ONLY],
  ['Max VI', 'Max VI', 'Dana Pike Jnr', 'held', SUFFIX_ONLY],
  ['Max J.R.', 'Max J.R.', 'Dana Pike Jnr', 'held', SUFFIX_ONLY],
  ['Max Esq', 'Max Esq', 'Dana Pike Jnr', 'held', NOT_FAMILY],
  ['Max Jr', 'Max Jr', 'Dana Pike Jr', 'held', SUFFIX_ONLY],
  ['Pike Max', 'Pike Max', 'Dana Pike', 'held', NOT_FAMILY],
  ['Max', 'Max', 'Dana Pike', 'held', 'no surname'],
  ['Max Pike', 'Max Pike', 'Dana', 'held', NOT_FAMILY],
  ['Max Pike', 'Max Pike', '', 'held', NOT_FAMILY],
  ['Max Pike', 'Max Pike', 'Dana P.', 'held', NOT_FAMILY],
  ['Max Pike', 'Max Pike', 'Dana Jnr', 'held', NOT_FAMILY],
  ['Max Stone', 'Max Pike', 'Dana Pike', 'refused'],
  ['Max Pike Stone', 'Max Pike', 'Dana Pike', 'refused'],
];

test("item 2: verified only for the whole name on the portal whose surname is the family's; every other pair is held or refused", () => {
  for (const [cell, record, guardianName, grade, why] of TABLE) {
    const g = nameGrade(cell, record, surnameOf(guardian(guardianName)));
    assert.equal(g.grade, grade, `"${cell}" against "${record}", guardian "${guardianName}": ${JSON.stringify(g)}`);
    if (why) assert.ok(g.why.includes(why), `"${cell}" against "${record}", guardian "${guardianName}": "${g.why}" holds "${why}"`);
  }
});

test('item 2: an ordinary family: guardian "Dana Pike", children "Max Pike", "Max Pike Jr" and "Max Pike Jnr" are verified', () => {
  const surname = surnameOf(guardian('Dana Pike'));
  for (const name of ['Max Pike', 'Max Pike Jr', 'Max Pike Jnr']) assert.equal(nameGrade(name, name, surname).grade, 'verified', name);
});

test('item 3: the one surname given to nameGrade is the only way to verified; the other grades stay', () => {
  assert.equal(nameGrade('Max Pike', 'Max Pike').grade, 'held', 'no surname given');
  assert.equal(nameGrade('Max Pike', 'Max Pike', null).grade, 'held');
  assert.equal(nameGrade('Max Pike', 'Max Pike', 'stone').grade, 'held');
  assert.equal(nameGrade('Max Pike V', 'Max Pike V', 'pike').grade, 'verified', 'V is a Roman numeral, a suffix, as everywhere else: advice only');
  assert.equal(nameGrade('Max Pike', 'Max Pine', 'pike').grade, 'refused');
});

// ---- the plan: no row is written on a name match ------------------------------------------------------------------------------

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const EMAIL = 'dana@example.com';
const rowsOf = (names, email = EMAIL) => readRows([HEAD, ...names.map((name, i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? '')))], INDEX).rows;
const ATHLETES = [
  { id: 'pike-max', name: 'Max Pike', householdId: 'h-pike' },
  { id: 'pike-sky', name: 'Sky Stone', householdId: 'h-pike' },
  { id: 'pike-ann', name: 'Ann Pike Jr', householdId: 'h-pike' },
];
const PIKE = { id: 'h-pike', guardian: { name: 'Dana Pike Jnr' }, name: 'Jnr family' };
const planFor = async (names, household = PIKE, { confirm = new Set(), stored = new Map(), athletes = ATHLETES } = {}) => {
  const rows = rowsOf(names);
  const lookups = await lookupReadyRows(rows, async () => ({ household, athletes }));
  return buildPlan({ rows, lookups, stored, allowTestFamily: false, confirm });
};
const wordsFor = (athleteId, cell) => confirmWords(athleteId, cell, EMAIL);

test('A7: with no confirmations nothing is written whatever the names, in an ordinary family too', async () => {
  const plan = await planFor(['Max Pike', 'Ann Pike Jr', 'Sky Stone'], { id: 'h', guardian: { name: 'Dana Pike' } });
  assert.deepEqual(plan.accepted, []);
  assert.deepEqual(plan.held.map((h) => h.athlete.id), ['pike-max', 'pike-ann', 'pike-sky']);
  assert.match(formatPlan(plan), /Totals: 0 confirmed, to be written; 3 held, waiting for confirmation; 0 refused; 0 unchanged; 0 warnings; 0 not ready\./);
  assert.match(formatPlan(plan), /Nothing to write\./);
});

test("A2, A4: a held row shows how the names agree and the family's surname, then one line that is valid in the confirmations file as it stands", async () => {
  const plan = await planFor(['Max Pike', 'Sky Stone'], PIKE);
  const text = formatPlan(plan);
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith('  row 2  sheet "Max Pike"'));
  assert.equal(lines[at], `  row 2  sheet "Max Pike"  athlete Max Pike  guardian Dana Pike Jnr  would be a new report  the sheet's name is the portal's whole name and its surname is the family's; family surname: pike`);
  assert.equal(lines[at + 1], `    ${wordsFor('pike-max', 'Max Pike')}  # row 2: "Max Pike" is Max Pike (guardian Dana Pike Jnr)`);
  assert.match(lines[lines.findIndex((l) => l.startsWith('  row 3  sheet "Sky Stone"'))], /athlete Sky Stone {2}guardian Dana Pike Jnr {2}would be a new report {2}the surname is not the family's name on the portal; family surname: pike$/);
  // Each printed line, put in a file, is read back as exactly its own confirmation.
  const file = lines.filter((l) => l.startsWith('    ') && / # row /.test(l)).join('\n');
  assert.deepEqual(parseConfirmFile(file).confirm, [wordsFor('pike-max', 'Max Pike'), wordsFor('pike-sky', 'Sky Stone')]);
  assert.equal((text.match(/ # row /g) ?? []).length, 2, 'one line per held row; no line accepts several rows');
});

test("A2: a family whose record gives no surname says so on the held line", async () => {
  for (const household of [{ id: 'h-x', guardian: { name: 'Dana' }, name: 'Pike family' }, { id: 'h-y', name: 'Pike family' }]) {
    const plan = await planFor(['Max Pike'], household);
    assert.equal(plan.accepted.length, 0);
    assert.equal(plan.held.length, 1);
    assert.match(formatPlan(plan), /the surname is not the family's name on the portal; the family's record gives no surname\n/);
    assert.doesNotMatch(formatPlan(plan), /family surname:/);
  }
});

test('A1, A6: a confirmed row is written and still says why its name was held; the others stay held and are counted apart', async () => {
  const plan = await planFor(['Max Pike', 'Sky Stone'], PIKE, { confirm: new Set([wordsFor('pike-sky', 'Sky Stone')]) });
  assert.deepEqual(plan.accepted.map((a) => [a.athlete.id, a.confirmed]), [['pike-sky', true]]);
  const text = formatPlan(plan);
  assert.match(text, /row 3 {2}sheet "Sky Stone" {2}athlete Sky Stone, Jnr family .*confirmed by you; the surname is not the family's name on the portal; family surname: pike/);
  assert.match(text, /Totals: 1 confirmed, to be written; 1 held, waiting for confirmation; 0 refused; 0 unchanged; /);
  assert.equal(text.split('\n').filter((l) => / # row /.test(l)).length, 1, 'only the unconfirmed row is listed under Held');
});

test('A5: an unchanged row needs nothing: a confirmation for it is not unused; a repair is a write and needs its confirmation', async () => {
  const rows = rowsOf(['Max Pike']);
  const stored = new Map([['pike-max', { ...rows[0].report, status: 'hidden', importedAt: '2026-12-03T20:14:00Z' }]]);
  const confirm = new Set([wordsFor('pike-max', 'Max Pike')]);
  const same = await planFor(['Max Pike'], PIKE, { stored, confirm });
  assert.deepEqual([same.accepted.length, same.held.length, same.unchanged.length, same.unusedConfirms.length], [0, 0, 1, 0]);
  assert.equal(stopBeforeWrite(same, { yes: true }), null);
  const none = await planFor(['Max Pike'], PIKE, { stored });
  assert.deepEqual([none.accepted.length, none.held.length, none.unchanged.length], [0, 0, 1]);
  const repairStored = new Map([['pike-max', { ...rows[0].report, status: 'hidden', importedAt: null }]]);
  const repair = await planFor(['Max Pike'], PIKE, { stored: repairStored });
  assert.deepEqual(repair.accepted, []);
  assert.deepEqual(repair.held.map((h) => h.kind), ['repair']);
  assert.deepEqual((await planFor(['Max Pike'], PIKE, { stored: repairStored, confirm })).accepted.map((a) => a.kind), ['repair']);
});

// ---- the confirmations file ---------------------------------------------------------------------------------------------

test('A3: the confirmations file: comments, notes after " #", blank lines, a duplicate, CRLF and a leading byte-order mark', () => {
  const text = `${String.fromCharCode(0xFEFF)}# my confirmations\r\n\r\npike-max:0123abcd  # row 2: "Max Pike" is Max Pike\r\n   \r\n  pike-sky:89ef0123\t# a tab starts a note too\r\n# lark-kit:00000000\r\npike-max:0123abcd\r\r\n`;
  assert.deepEqual(parseConfirmFile(text), { confirm: ['pike-max:0123abcd', 'pike-sky:89ef0123'] });
});

test('A3: a malformed line refuses the file and names the line', () => {
  for (const [text, line] of [['pike-max\n', 1], ['# fine\npike-max:0123abc\n', 2], ['\n\npike-max:0123ABCD\n', 3], ['pike-max:0123abcd extra\n', 1], ['pike max:0123abcd\n', 1], ['pike-max:0123abcd, pike-sky:89ef0123\n', 1], [':0123abcd\n', 1], ['a:b:0123abcd\n', 1]]) {
    const r = parseConfirmFile(text);
    assert.match(r.error ?? '', new RegExp(`^Line ${line} of the confirmations file is not one confirmation`), JSON.stringify(text));
    assert.equal(r.confirm, undefined);
  }
  assert.deepEqual(parseConfirmFile(''), { confirm: [] });
  assert.deepEqual(parseConfirmFile(undefined), { confirm: [] });
});

test('A3: an unused confirmation from a flag or the file stops a real run; the same one twice is one', async () => {
  const good = wordsFor('pike-max', 'Max Pike');
  const stale = 'pike-sky:00000000';
  const plan = await planFor(['Max Pike'], PIKE, { confirm: new Set([...parseConfirmFile(`${good}\n${good}  # again\n${stale}\n`).confirm, good]) });
  assert.deepEqual(plan.accepted.map((a) => a.athlete.id), ['pike-max']);
  assert.deepEqual(plan.unusedConfirms, [stale]);
  assert.match(stopBeforeWrite(plan, { yes: true }), /^Nothing was written\. Not used: these confirmations matched nothing: pike-sky:00000000/);
  assert.equal(stopBeforeWrite(plan, { yes: false }), null, 'a plan-only run never stops');
});

// ---- A8: an ordinary family through the lib ----------------------------------------------------------------------------

test('A8: an ordinary family: all held; with the file, those rows are to be written; a changed Name cell leaves its line unused and stops a real run', async () => {
  const household = { id: 'h-pike', guardian: { name: 'Dana Pike' }, name: 'Pike family' };
  const names = ['Max Pike', 'Ann Pike Jr'];
  const none = await planFor(names, household);
  assert.deepEqual([none.accepted.length, none.held.length], [0, 2]);
  const file = none.held.map((h) => `${h.words}  # row ${h.row.rowNumber}: ${h.row.name}`).join('\n');
  const confirm = new Set(parseConfirmFile(file).confirm);
  const given = await planFor(names, household, { confirm });
  assert.deepEqual(given.accepted.map((a) => [a.athlete.id, a.confirmed]), [['pike-max', true], ['pike-ann', true]]);
  assert.deepEqual([given.held.filter((h) => !h.confirmed).length, given.unusedConfirms.length], [0, 0]);
  assert.equal(stopBeforeWrite(given, { yes: true }), null);
  // One row's Name cell changes (a different spelling and case): its line in the file is unused, and the row waits again.
  const changed = await planFor(['Max Pike', 'Ann  pike jr'], household, { confirm });
  assert.deepEqual(changed.accepted.map((a) => a.athlete.id), ['pike-max']);
  assert.deepEqual(changed.unusedConfirms, [wordsFor('pike-ann', 'Ann Pike Jr')]);
  assert.deepEqual(changed.held.filter((h) => !h.confirmed).map((h) => h.athlete.id), ['pike-ann']);
  assert.match(stopBeforeWrite(changed, { yes: true }), /^Nothing was written\./);
});

// ---- the property: every written row has a current confirmation ----------------------------------------------------------------

test('A7: over 100000 generated rows, families and sets of confirmations (seed 20261201), every row in the write list has a confirmation whose code is the code of that row as it reads now', async () => {
  let rowsSeen = 0;
  let written = 0;
  let refusedWithConfirm = 0;
  const r = rng(20261201);
  for (const { cell, athlete, household } of namePairs(100000, 20261201)) {
    const rows = rowsOf([cell]);
    if (!rows.length || !rows[0].ready) continue;
    const athletes = [{ id: 'a-1', name: athlete, householdId: 'h' }];
    const current = confirmWords('a-1', rows[0].nameCell ?? rows[0].name, rows[0].email);
    const variants = [
      new Set(),
      new Set([current]),
      new Set([confirmWords('a-1', `${cell} x`, rows[0].email)]),
      new Set([confirmWords('a-1', cell, 'other@example.com')]),
      new Set([confirmWords('a-2', cell, rows[0].email)]),
      new Set([current.replace(/.$/, (c) => (c === '0' ? '1' : '0'))]),
    ];
    for (const confirm of [variants[Math.floor(r() * variants.length)], variants[1]]) {
    const lookups = await lookupReadyRows(rows, async () => ({ household, athletes }));
    const plan = buildPlan({ rows, lookups, stored: new Map(), allowTestFamily: false, confirm });
    rowsSeen++;
    if (!confirm.size) assert.equal(plan.accepted.length, 0, `no confirmation, yet a row is written: ${JSON.stringify(cell)} against ${JSON.stringify(athlete)}`);
    for (const a of plan.accepted) {
      written++;
      const now = confirmWords(a.athlete.id, a.row.nameCell ?? a.row.name, a.row.email);
      assert.ok(confirm.has(now), `written without its current confirmation: ${JSON.stringify(cell)} against ${JSON.stringify(athlete)}`);
    }
    if (confirm.has(current) && plan.accepted.length === 0) refusedWithConfirm++;
    }
  }
  assert.ok(rowsSeen > 75000, `most generated rows are ready (${rowsSeen})`);
  assert.ok(written > 1000, `the generator reaches written rows (${written})`);
  assert.ok(refusedWithConfirm > 0, 'some confirmed rows are refused, and a confirmation never lifts that');
});

test('item 4: over 200000 generated pairs and families (seed 20261201), the advice grade is verified only if the words are equal, two or more, the guardian has a surname and the name\'s own surname is it', () => {
  let count = 0;
  let verified = 0;
  let allowedButHeld = 0;
  const kinds = { none: 0, oneWord: 0, suffixed: 0 };
  for (const { a, b, cell, athlete, household, family } of namePairs(200000, 20261201)) {
    const want = mayBeVerified(a, b, family);
    const got = nameGrade(cell, athlete, surnameOf(household)).grade === 'verified';
    if (got && !want) assert.fail(`"${cell}" against "${athlete}" with ${JSON.stringify(household)} (${JSON.stringify(a)} against ${JSON.stringify(b)}, family ${family}): verified, and the rule says it must not be`);
    count++;
    if (got) verified++;
    else if (want) allowedButHeld++;
    const g = household.guardian?.name;
    if (!g) kinds.none++;
    else if (g.trim().split(/\s+/).length === 1) kinds.oneWord++;
    else if (/jnr|snr|jr|sr|vi|5th|1st|2nd|j\.r\./i.test(g)) kinds.suffixed++;
  }
  assert.equal(count, 200000);
  assert.ok(verified > 5000, `the generator reaches verified pairs (${verified})`);
  assert.ok(allowedButHeld < verified / 4, `the pairs the rule allows but the grading holds are few (${allowedButHeld} against ${verified})`);
  assert.ok(kinds.none > 1000 && kinds.oneWord > 1000 && kinds.suffixed > 10000, `guardians with none, one word and suffixes are generated: ${JSON.stringify(kinds)}`);
});

test("item 4: the rule itself bites: it refuses a surname that is not the family's and accepts one that is", () => {
  assert.equal(surnameFromWords(['dana', 'pike', 'jnr']), 'pike');
  assert.equal(surnameFromWords(['dana', 'jnr']), null);
  assert.equal(surnameFromWords(['dana', 'p']), null);
  assert.equal(surnameFromWords(['dana']), null);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pike'], 'pike'), true);
  assert.equal(mayBeVerified(['max', 'pike', 'jnr'], ['max', 'pike', 'jnr'], 'pike'), true);
  assert.equal(mayBeVerified(['max', 'pike', 'stone'], ['max', 'pike', 'stone'], 'pike'), false);
  assert.equal(mayBeVerified(['max', 'jnr'], ['max', 'jnr'], 'pike'), false);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pine'], 'pike'), false);
  assert.equal(mayBeVerified(['max', 'pike'], ['max', 'pike'], null), false);
});
