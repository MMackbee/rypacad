/**
 * Intake reports (hq card 42, round 19): Warrior and Artist are end-of-year metrics. The import refuses a filled
 * Warrior or Artist rating or focus cell, the page's list of end-of-year areas and the import's list agree, and the
 * fixed text takes an optional heading for the note on the two numbers with a longer limit. Made-up people only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as report from '../lib/intake-report.mjs';
import { confirmWords } from '../lib/intake-match.mjs';

const { END_OF_YEAR_AREAS, parseCsv, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, filledCount, validateText, formatText, TEXT_LIMITS } = report;

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const SAMPLE_TEXT = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../fixtures/report-text-sample.json', import.meta.url)), 'utf8'));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const EMAIL = 'dana@example.com';
const HOUSEHOLD = { id: 'h-pike', guardian: { name: 'Dana Pike' }, name: 'Pike family' };
const rowFor = (cells) => HEAD.map((h) => cells[h] ?? '');
const base = { Name: 'Max Pike', 'Parent Sign-in Email': EMAIL, Ready: 'yes', 'Scientist (1-5)': '4', 'Scientist Focus': 'Sample focus one', 'Engineer (1-5)': '3', 'Engineer Focus': 'Sample focus two', 'What We Enjoyed': 'Sample note' };
const read = (extra = {}) => readRows([HEAD, rowFor({ ...base, ...extra })], INDEX).rows[0];
const errorsOf = (extra) => read(extra).errors;

// ---- change 1: one fixed list, kept in two places that must agree ---------------------------------------------------------------

test('change 1: the import names areas 3 and 4 (Warrior, Artist) as end-of-year, and the page file names the same two', () => {
  assert.deepEqual(END_OF_YEAR_AREAS, ['a3', 'a4']);
  const page = fs.readFileSync(fileURLToPath(new URL('../../frontend/src/portal/data/seasonReport.js', import.meta.url)), 'utf8');
  const listIn = (src) => /export const END_OF_YEAR_AREAS = \[([^\]]*)\]/.exec(src)?.[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
  assert.ok(listIn(page), 'the page file has an END_OF_YEAR_AREAS list');
  assert.deepEqual(listIn(page), END_OF_YEAR_AREAS);
  // The guard bites: a page file whose list differs reads as a different list.
  assert.notDeepEqual(listIn(page.replace("['a3', 'a4']", "['a4']")), END_OF_YEAR_AREAS);
});

// ---- change 5: the import refuses a filled Warrior or Artist cell --------------------------------------------------------------

test('change 5: a Warrior or Artist rating or focus with anything in it is refused, each cell named, and the row stays refused', () => {
  const cases = [
    [{ 'Warrior (1-5)': '5' }, ['Warrior rating is an end-of-year metric; leave it blank']],
    [{ 'Artist (1-5)': '2' }, ['Artist rating is an end-of-year metric; leave it blank']],
    [{ 'Warrior Focus': 'Sample focus' }, ['Warrior focus is an end-of-year metric; leave it blank']],
    [{ 'Artist Focus': 'Sample focus' }, ['Artist focus is an end-of-year metric; leave it blank']],
    [{ 'Warrior (1-5)': '9', 'Artist Focus': 'x' }, ['Warrior rating is an end-of-year metric; leave it blank', 'Artist focus is an end-of-year metric; leave it blank']],
    [{ 'Warrior (1-5)': 'n/a' }, ['Warrior rating is an end-of-year metric; leave it blank']],
    [{ 'Artist (1-5)': '0' }, ['Artist rating is an end-of-year metric; leave it blank']],
  ];
  for (const [extra, expected] of cases) {
    const got = errorsOf(extra);
    for (const e of expected) assert.ok(got.includes(e), `${JSON.stringify(extra)}: ${JSON.stringify(got)}`);
    // Only the end-of-year refusals: a filled cell is not also read as a bad rating.
    assert.equal(got.length, expected.length, JSON.stringify(got));
  }
});

test('change 5: the refusal holds whatever else is wrong with the row', () => {
  const got = errorsOf({ 'Warrior (1-5)': '5', 'Scientist (1-5)': '9', 'Parent Sign-in Email': 'not an email', 'Coach Notes': 'x'.repeat(601) });
  assert.ok(got.includes('Warrior rating is an end-of-year metric; leave it blank'));
  assert.ok(got.some((e) => /Scientist rating is not a whole number/.test(e)));
  assert.ok(got.some((e) => /the parent email is not an email/.test(e)));
  assert.ok(got.some((e) => /Coach Notes is 601 characters/.test(e)));
});

test('change 5: spaces only in the four cells are blank; a row not marked ready is not checked', () => {
  assert.deepEqual(errorsOf({ 'Warrior (1-5)': '  ', 'Warrior Focus': '   ','Artist (1-5)': ' ', 'Artist Focus': '   ' }), []);
  assert.deepEqual(read({ Ready: '', 'Warrior (1-5)': '5' }).errors, []);
});

test('change 5: the four columns are still required in the header row', () => {
  for (const h of ['Warrior (1-5)', 'Warrior Focus', 'Artist (1-5)', 'Artist Focus']) {
    const m = matchHeaders(HEAD.filter((x) => x !== h));
    assert.match(m.error, new RegExp(`The sheet has no "${h.replace(/[()]/g, '\\$&')}" column`));
  }
});

test('change 5: a row with the four cells blank is accepted, its plan line reads 2 ratings, 2 focus lines, and it holds no end-of-year value', async () => {
  const row = read();
  assert.deepEqual(row.errors, []);
  assert.deepEqual(row.report.ratings, { a1: 4, a2: 3, a3: null, a4: null });
  assert.deepEqual(row.report.focus, { a1: 'Sample focus one', a2: 'Sample focus two', a3: null, a4: null });
  assert.equal(filledCount(row.report).ratings, 2);
  const athletes = [{ id: 'a-0', name: 'Max Pike', householdId: 'h-pike' }];
  const lookups = await lookupReadyRows([row], async () => ({ household: HOUSEHOLD, athletes }));
  const plan = buildPlan({ rows: [row], lookups, stored: new Map(), allowTestFamily: false, confirm: new Set([confirmWords('a-0', 'Max Pike', EMAIL)]) });
  assert.equal(plan.accepted.length, 1);
  assert.match(formatPlan(plan), /\(2 ratings, 2 focus lines, 1 notes, 0 numbers\)/);
});

test('change 5: a row with nothing in the other cells is still refused as having nothing written at all', () => {
  const got = readRows([HEAD, rowFor({ Name: 'Max Pike', 'Parent Sign-in Email': EMAIL, Ready: 'yes' })], INDEX).rows[0].errors;
  assert.deepEqual(got, ['the row has nothing written at all']);
});

test('change 5: the sample sheet leaves the four cells blank on every row', () => {
  const records = parseCsv(fs.readFileSync(FIXTURE, 'utf8')).slice(1);
  assert.ok(records.length >= 8);
  for (const rec of records) for (const k of ['rating.a3', 'focus.a3', 'rating.a4', 'focus.a4']) assert.equal((rec[INDEX[k]] ?? '').trim(), '', k);
});

// ---- change 6: the note on the two numbers: heading, limit -------------------------------------------------------------------

const clone = () => JSON.parse(JSON.stringify(SAMPLE_TEXT));

test('change 6: numbersTitle is optional, at most 80 characters, with the same checks as title; the sample has one', () => {
  assert.match(SAMPLE_TEXT.numbersTitle, /^SAMPLE TEXT:/);
  assert.equal(validateText(SAMPLE_TEXT).text.numbersTitle, SAMPLE_TEXT.numbersTitle);
  const none = clone(); delete none.numbersTitle;
  assert.deepEqual(validateText(none).errors, []);
  assert.equal(validateText(none).text.numbersTitle, null);
  const ok = clone(); ok.numbersTitle = 'x'.repeat(80);
  assert.deepEqual(validateText(ok).errors, []);
  const bad = clone(); bad.numbersTitle = 'x'.repeat(81);
  assert.match(validateText(bad).errors.join('\n'), /numbersTitle is 81 characters; the limit is 80/);
  const ctrl = clone(); ctrl.numbersTitle = 'a\u0007b';
  assert.match(validateText(ctrl).errors.join('\n'), /numbersTitle holds a control character/);
  const wrong = clone(); wrong.numbersTitle = 5;
  assert.match(validateText(wrong).errors.join('\n'), /numbersTitle must be text/);
});

test('change 6: the numbers limit is 1,500 characters', () => {
  assert.equal(TEXT_LIMITS.numbers, 1500);
  const ok = clone(); ok.numbers = 'x'.repeat(1500);
  assert.deepEqual(validateText(ok).errors, []);
  const bad = clone(); bad.numbers = 'x'.repeat(1501);
  assert.match(validateText(bad).errors.join('\n'), /numbers is 1501 characters; the limit is 1500/);
});

test('change 6: the printed plan shows the heading above the note, and the note without a heading as before', () => {
  const t = validateText(SAMPLE_TEXT).text;
  const out = formatText(t);
  assert.ok(out.includes(`NOTE ON THE TWO NUMBERS\n${t.numbersTitle}\n${t.numbers}`), out);
  const none = clone(); delete none.numbersTitle;
  assert.ok(formatText(validateText(none).text).includes(`NOTE ON THE TWO NUMBERS\n${none.numbers}`));
});
