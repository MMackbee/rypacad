import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, matchHeaders, readRows, lookupReadyRows, nameGrade, buildPlan, formatPlan, parseImportArgs, stopBeforeWrite,
} from '../lib/intake-report.mjs';
import * as report from '../lib/intake-report.mjs';
import { confirmCode, confirmWords } from '../lib/intake-match.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const rowsOf = (pairs) => readRows([HEAD, ...pairs.map(([name, email], i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? '')))], INDEX).rows;

const LARK = { id: 'h-lark', name: 'Lark family', guardian: { name: 'Pat Lark O’Brien' } };
const ATHLETES = [
  { id: 'lark-kit', name: 'Kit Lark', householdId: 'h-lark' },
  { id: 'lark-sky', name: 'Sky Lark', householdId: 'h-lark' },
  { id: 'lark-obrien', name: 'Dee O’Brien', householdId: 'h-lark' },
];
const familyFor = async (email) => (email.endsWith('@example.test') ? { household: LARK, athletes: ATHLETES } : { error: `no parent account has the sign-in email ${email}` });
const PAT = 'pat.lark@example.test';
const planFor = async (pairs, confirm = new Set(), stored = new Map()) => {
  const rows = rowsOf(pairs);
  return buildPlan({ rows, lookups: await lookupReadyRows(rows, familyFor), stored, allowTestFamily: false, confirm });
};

// ---- item 1: a confirmation is for one row as it reads now --------------------------------------------------------------

test('item 1: the code is eight characters and changes with the athlete, the Name cell as typed and the email', () => {
  const code = confirmCode('lark-kit', 'Kit', PAT);
  assert.match(code, /^[0-9a-f]{8}$/);
  assert.equal(confirmCode('lark-kit', 'Kit', PAT), code, 'the same row gives the same code');
  for (const other of [confirmCode('lark-sky', 'Kit', PAT), confirmCode('lark-kit', 'Kit ', PAT), confirmCode('lark-kit', 'kit', PAT), confirmCode('lark-kit', 'Kit M.', PAT), confirmCode('lark-kit', 'Kit', 'jo.moss@example.test')]) {
    assert.notEqual(other, code);
  }
  assert.equal(confirmWords('lark-kit', 'Kit', PAT), `lark-kit:${code}`);
});

test('item 1: the plan prints, under each held row, the exact words for that row, and no combined line', async () => {
  const plan = await planFor([['Kit', PAT], ['Sky L.', PAT]]);
  const text = formatPlan(plan);
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith('  row 2  sheet "Kit"'));
  assert.ok(lines[at + 1].startsWith(`    lark-kit:${confirmCode('lark-kit', 'Kit', PAT)}  # row 2: `), lines[at + 1]);
  const at2 = lines.findIndex((l) => l.startsWith('  row 3  sheet "Sky L."'));
  assert.ok(lines[at2 + 1].startsWith(`    lark-sky:${confirmCode('lark-sky', 'Sky L.', PAT)}  # row 3: `), lines[at2 + 1]);
  assert.doesNotMatch(text, /To write all of the held rows/);
  assert.equal(lines.filter((l) => /^ {4}\S+:[0-9a-f]{8} {2}# /.test(l)).length, 2, 'one line per held row and nothing else');
});

test('item 1: the words of one row write that row only', async () => {
  const plan = await planFor([['Kit', PAT], ['Sky L.', PAT]], new Set([confirmWords('lark-kit', 'Kit', PAT)]));
  assert.deepEqual(plan.accepted.map((a) => [a.athlete.id, a.confirmed]), [['lark-kit', true]]);
  assert.deepEqual(plan.held.map((h) => [h.athlete.id, h.confirmed]), [['lark-kit', true], ['lark-sky', false]]);
  assert.deepEqual(plan.unusedConfirms, []);
});

test('item 1: no code, a wrong code, another row\'s code and a row that is not held are unused; an unused one stops a real run', async () => {
  const good = confirmWords('lark-kit', 'Kit', PAT);
  const cases = {
    'no code': 'lark-kit',
    'a wrong code': 'lark-kit:00000000',
    'another held row\'s code on this athlete': `lark-kit:${confirmCode('lark-sky', 'Sky L.', PAT)}`,
    'a code on an athlete that is not held': confirmWords('lark-obrien', 'Dee O’Brien', PAT),
  };
  for (const [label, words] of Object.entries(cases)) {
    const plan = await planFor([['Kit', PAT], ['Dee O\'Brien', PAT]], new Set([words]));
    assert.deepEqual(plan.accepted, [], `${label}: nothing is written`);
    assert.deepEqual(plan.unusedConfirms, [words], label);
    assert.match(stopBeforeWrite(plan, { yes: true }), /^Nothing was written\. Not used:/, label);
  }
  assert.equal(good.startsWith('lark-kit:'), true);
});

test('item 1: a confirmation given for a row stops when that row\'s Name cell or email changed after it was printed', async () => {
  const week1 = new Set([confirmWords('lark-kit', 'Kit', PAT)]);
  assert.equal((await planFor([['Kit', PAT]], week1)).accepted.length, 1);
  for (const pair of [['Kit M.', PAT], ['Kit ', PAT], ['kit', PAT], ['Kit', 'jo.moss@example.test']]) {
    const plan = await planFor([pair], week1);
    assert.equal(plan.accepted.length, 0, JSON.stringify(pair));
    assert.deepEqual(plan.unusedConfirms, [...week1], JSON.stringify(pair));
    assert.ok(stopBeforeWrite(plan, { yes: true }), JSON.stringify(pair));
  }
});

test('item 1: --confirm takes one <athleteId>:<code> per held row; the parser accepts a word with no code (it is unused later)', () => {
  const ok = parseImportArgs(['--file', 'a.csv', '--confirm', 'lark-kit:0123abcd', '--confirm', 'lark-sky:89ef0123', '--confirm', 'lark-kit:0123abcd']);
  assert.deepEqual(ok.confirm, ['lark-kit:0123abcd', 'lark-sky:89ef0123']);
  assert.deepEqual(parseImportArgs(['--file', 'a.csv', '--confirm', 'lark-kit']).confirm, ['lark-kit']);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm']).error, /--confirm needs an athlete id and its code/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm', 'a b:0123abcd']).error, /--confirm needs an athlete id and its code/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm', 'a/b:0123abcd']).error, /--confirm needs an athlete id and its code/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm', `${'x'.repeat(130)}:0123abcd`]).error, /--confirm needs an athlete id and its code/);
  assert.equal(parseImportArgs(['--file', 'a.csv', '--confirm', `${'x'.repeat(128)}:0123abcd`]).error, undefined);
});

// ---- item 2: a confirmed row says why it was held -----------------------------------------------------------------------

test('item 2: the plan\'s "would write" line and the run\'s written line carry "confirmed by you" and the reason', async () => {
  const plan = await planFor([['Sky L.', PAT]], new Set([confirmWords('lark-sky', 'Sky L.', PAT)]));
  const text = formatPlan(plan);
  assert.match(text, /row 2 {2}sheet "Sky L\." {2}athlete Sky Lark, Lark family {2}new {2}\(.*\) {2}confirmed by you; the Name cell gives only the initial "L" for the surname; family surname: o'brien/);
  assert.doesNotMatch(text, /Held for your confirmation/);
  const line = report.writtenLine(plan.accepted[0]);
  assert.equal(line, '  row 2  sheet "Sky L."  athlete Sky Lark, Lark family  written, confirmed by you; the Name cell gives only the initial "L" for the surname; family surname: o' + "'" + 'brien');
});

test('item 2: a row that was not held carries no confirmation words', async () => {
  const plan = await planFor([['Sky Lark', PAT]]);
  assert.doesNotMatch(formatPlan(plan), /confirmed by you/);
});

// ---- item 3: an initial that disagrees is refused -----------------------------------------------------------------------

test('item 3: a one-letter surname that is not the first letter of the portal\'s surname is refused; one that agrees is held', () => {
  assert.equal(nameGrade('Kit M.', 'Kit Lark').grade, 'refused');
  assert.equal(nameGrade('Sky Q', 'Sky Parker').grade, 'refused');
  assert.equal(nameGrade('Sky P', 'Sky Parker').grade, 'held');
  assert.equal(nameGrade('Sky p.', 'Sky Parker').grade, 'held');
  assert.equal(nameGrade('Sky P.', 'Sky Q.').grade, 'refused', 'two initials that differ');
  assert.equal(nameGrade('Sky P.', 'Sky P.').grade, 'held', 'two initials that agree');
});

test('item 3: the portal\'s own initial against the sheet\'s whole surname is judged the same way', () => {
  assert.equal(nameGrade('Sky Parker', 'Sky Q.').grade, 'refused');
  assert.equal(nameGrade('Sky Parker', 'Sky P.').grade, 'held');
  assert.match(nameGrade('Sky Parker', 'Sky Q.').why ?? '', /initial "Q"/);
});

test('item 3: a refused initial is never offered for confirmation, and no confirmation lifts it', async () => {
  const plan = await planFor([['Kit M.', PAT]], new Set([confirmWords('lark-kit', 'Kit M.', PAT)]));
  assert.equal(plan.held.length, 0);
  assert.equal(plan.accepted.length, 0);
  assert.equal(plan.refusals.length, 1);
  assert.match(plan.refusals[0].reasons.join('; '), /initial "M"/);
  assert.doesNotMatch(formatPlan(plan), /to write this row/);
  assert.ok(stopBeforeWrite(plan, { yes: true }), 'the confirmation matched no held row');
});

// ---- item 4: apostrophes, dashes and letter case ------------------------------------------------------------------------

const SAME = [
  ['Dee O\'Brien', 'Dee O’Brien'], ['Dee O’Brien', 'Dee O\'Brien'], ['Dee O’Brien', 'Dee OʼBrien'], ['Dee O‘Brien', 'Dee O`Brien'],
  ['Lia Brook-Hart', 'Lia Brook‐Hart'], ['Lia Brook‑Hart', 'Lia Brook–Hart'], ['Lia Brook—Hart', 'Lia Brook-Hart'], ['Lia Brook−Hart', 'Lia Brook-Hart'],
  ['Ana Strasse', 'Ana Straße'], ['Ana STRASSE', 'Ana Straße'], ['ana straße', 'Ana STRASSE'], ['Ana Straße', 'Ana STRAẞE'],
  ['Éla Ruiz', 'ÉLA RUIZ'],
];
test('item 4: apostrophe-like marks, dash-like marks and letter case are read as one name', () => {
  for (const [a, b] of SAME) assert.equal(nameGrade(a, b, report.surnameOfName(a)).grade, 'verified', `"${a}" against "${b}"`);
});

test('item 4: a hyphenated surname is not the same name as the same two words with a space, and a different letter is still different', () => {
  assert.notEqual(nameGrade('Lia Brook Hart', 'Lia Brook-Hart').grade, 'verified');
  assert.notEqual(nameGrade('Lia Brook-Hart', 'Lia Brook Hart').grade, 'verified');
  assert.equal(nameGrade('Dee O\'Brien', 'Dee O’Brian').grade, 'refused');
  assert.equal(nameGrade('Ana Strase', 'Ana Straße').grade, 'refused');
});

test('item 4: the plan holds a row typed with a straight apostrophe for a record stored with a curly one', async () => {
  const plan = await planFor([['Dee O\'Brien', PAT]]);
  assert.deepEqual(plan.held.map((h) => [h.athlete.id, h.confirmed]), [['lark-obrien', false]]);
  assert.equal(plan.accepted.length + plan.refusals.length, 0);
  assert.ok(plan.held[0].why.startsWith("the sheet's name is the portal's whole name and its surname is the family's"), plan.held[0].why);
});

// ---- item 5: whole names, nothing else; the sample sheet --------------------------------------------------------------------

test('item 5: the plan prints whole names and no rating, note or number', async () => {
  const plan = await planFor([['Kit', PAT], ['Sky L.', PAT], ['Dee O\'Brien', PAT]], new Set([confirmWords('lark-sky', 'Sky L.', PAT)]));
  const text = formatPlan(plan);
  assert.match(text, /athlete Dee O’Brien {2}guardian Pat Lark O’Brien {2}would be a new report {2}the sheet's name is the portal's whole name and its surname is the family's; family surname: o'brien/);
  assert.match(text, /athlete Kit Lark {2}guardian Pat Lark O’Brien {2}would be a new report {2}the Name cell has no surname/);
  assert.doesNotMatch(text, /Sample note|\b4\b notes/);
});

test('item 5: the sample sheet has a held initial with its words and a disagreeing initial that is refused', async () => {
  const recs = parseCsv(fs.readFileSync(FIXTURE, 'utf8'));
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  const sage = rows.find((r) => r.name === 'Sage P.');
  const wrong = rows.find((r) => r.name === 'Reese Q.');
  assert.ok(sage && wrong, 'the sheet has a held initial and a disagreeing initial');
  const fams = {
    [sage.email]: { household: { id: 'parker', name: 'Parker family' }, athletes: [{ id: 'sage-parker', name: 'Sage Parker' }] },
    [wrong.email]: { household: { id: 'whitfield', name: 'Whitfield family' }, athletes: [{ id: 'reese', name: 'Reese Whitfield' }] },
  };
  const plan = buildPlan({ rows: [sage, wrong], lookups: await lookupReadyRows([sage, wrong], async (e) => fams[e]), stored: new Map() });
  assert.deepEqual(plan.held.map((h) => h.row.name), ['Sage P.']);
  assert.deepEqual(plan.refusals.map((f) => f.name), ['Reese Q.']);
  assert.ok(formatPlan(plan).includes(`${confirmWords('sage-parker', sage.nameCell, sage.email)}  # row`));
});

// ---- item 12: a stored hidden report with no import time is written again -------------------------------------------------------

test('item 12: a stored hidden report whose importedAt is missing or not a time is replaced, never "unchanged", whatever its content', async () => {
  const rows = rowsOf([['Sky Lark', PAT]]);
  const lookups = await lookupReadyRows(rows, familyFor);
  const same = { ...rows[0].report, status: 'hidden' };
  const plan = (importedAt) => buildPlan({ rows, lookups, stored: new Map([['lark-sky', { ...same, importedAt }]]), confirm: new Set([confirmWords('lark-sky', 'Sky Lark', PAT)]) });
  for (const importedAt of [undefined, null, 'not a time', 5]) {
    const p = plan(importedAt);
    assert.equal(p.unchanged.length, 0, String(importedAt));
    assert.deepEqual(p.accepted.map((a) => [a.athlete.id, a.kind]), [['lark-sky', 'repair']], String(importedAt));
    assert.match(formatPlan(p), /row 2 {2}sheet "Sky Lark" {2}athlete Sky Lark, Lark family {2}replaces a report with no import time/);
  }
  const ok = plan('2026-12-03T20:14:00.250000Z');
  assert.deepEqual([ok.accepted.length, ok.unchanged.length], [0, 1], 'a stored time keeps the row unchanged');
});

test('item 12: a released report is never touched, and a hold or a refusal still applies first', async () => {
  const rows = rowsOf([['Sky Lark', PAT], ['Kit', PAT], ['Kit M.', 'x@example.test']]);
  const lookups = await lookupReadyRows(rows, familyFor);
  const body = { ...rows[0].report };
  const released = buildPlan({ rows: [rows[0]], lookups, stored: new Map([['lark-sky', { ...body, status: 'released', importedAt: null }]]) });
  assert.deepEqual([released.accepted.length, released.unchanged.length, released.refusals.length], [0, 1, 0]);
  const differs = buildPlan({ rows: [rows[0]], lookups, stored: new Map([['lark-sky', { ...body, powerScore: 1, status: 'released', importedAt: null }]]) });
  assert.match(differs.refusals[0].reasons.join(), /already released/);
  const held = buildPlan({ rows: [rows[1]], lookups, stored: new Map([['lark-kit', { ...rows[1].report, status: 'hidden', importedAt: null }]]) });
  assert.deepEqual([held.accepted.length, held.held.length], [0, 1], 'held until its words are given');
  const given = buildPlan({ rows: [rows[1]], lookups, stored: new Map([['lark-kit', { ...rows[1].report, status: 'hidden', importedAt: null }]]), confirm: new Set([confirmWords('lark-kit', 'Kit', PAT)]) });
  assert.deepEqual(given.accepted.map((a) => a.kind), ['repair']);
});
