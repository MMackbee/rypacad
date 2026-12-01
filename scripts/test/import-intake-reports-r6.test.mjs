/**
 * The intake sheet's reader (hq card 42, round 6): a cell never swallows another row, the file must be UTF-8, short rows
 * are read as not ready, more invisible characters are refused, the name warning folds case like the other name checks.
 * Made-up people only. Child processes run the script itself, which stops before any target is resolved.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, decodeUtf8, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, mentionedNames, visible,
} from '../lib/intake-report.mjs';

const SCRIPT = fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEADER = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const rowOf = (vals) => HEADER.map((h) => vals[h] ?? '');
const goodRow = (name, email, extra = {}) => rowOf({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'Engineer (1-5)': '3', 'Warrior (1-5)': '5', 'Artist (1-5)': '2',
  'What We Enjoyed': 'MADEUP enjoyed', ...extra,
});
const csv = (rows, header = HEADER) => [header, ...rows].map((r) => r.map(quote).join(',')).join('\n');
const rawCsv = (lines) => `${HEADER.join(',')}\n${lines.join('\n')}\n`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-r6-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (name, data) => { const f = path.join(tmp, name); fs.writeFileSync(f, data); return f; };
const runScript = (file) => spawnSync(process.execPath, [SCRIPT, '--file', file], { encoding: 'utf8', env: { PATH: process.env.PATH } });
const rowsOfText = (text, header = HEADER) => { const recs = parseCsv(text); return readRows(recs, matchHeaders(header).index).rows; };

// ---- fix 1: a cell must not swallow another row ------------------------------------------------------------------

// Row 2 opens a quote it never closes; row 3 ends a note with a typed inch mark: read as one legal quoted cell.
const ROW_A = (email) => `Nico Madeup,,,,,,,,,1,MADEUP Nico focus,1,,1,,1,,MADEUP Nico enjoyed,,"Nico coach note starts here,${email},yes`;
const ROW_B = (name, email) => `${name},,,,,,,,,5,MADEUP private focus,5,,5,,5,,MADEUP enjoyed,,Reese grew 2",${email},yes`;
const MERGED_SAME_FAMILY = rawCsv([ROW_A('parent@example.test'), ROW_B('Reese Madeup', 'parent@example.test')]);
const MERGED_TWO_FAMILIES = rawCsv([ROW_A('parent-a@example.test'), ROW_B('Sky Othername', 'parent-b@example.test')]);

test('a cell that holds another whole row refuses the whole file and names the row (same family, two families)', () => {
  assert.throws(() => parseCsv(MERGED_SAME_FAMILY), /Row 2: a cell appears to contain another row/);
  assert.throws(() => parseCsv(MERGED_TWO_FAMILIES), /Row 2: a cell appears to contain another row/);
  for (const [name, text] of [['same.csv', MERGED_SAME_FAMILY], ['two.csv', MERGED_TWO_FAMILIES]]) {
    const r = runScript(write(name, text));
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, /Nothing was read.*refused whole.*Row 2: a cell appears to contain another row/s);
    assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
  }
});

test('the line-break rule: a line after the first with as many commas as half the columns refuses; one fewer, and the sample sheet, are fine', () => {
  const half = HEADER.length / 2;
  const withNote = (n) => csv([goodRow('Sage Parker', 'a@example.com', { 'Coach Notes': `line one\n${','.repeat(n)}` })]);
  assert.doesNotThrow(() => parseCsv(withNote(half - 1)));
  assert.throws(() => parseCsv(withNote(half)), /Row 2: a cell appears to contain another row/);
  assert.throws(() => parseCsv(withNote(half).replace(/\n/g, '\r')), /Row 2: a cell appears to contain another row/);
  assert.throws(() => parseCsv(csv([goodRow('Sage Parker', 'a@example.com', { 'Coach Notes': `a\nb\n${','.repeat(half)}` })])), /Row 2:/);
  const sample = parseCsv(fs.readFileSync(FIXTURE, 'utf8'));
  assert.equal(sample[1][17], 'SAMPLE note, with a comma, a "quote" and\na line break');
  assert.equal(sample.length, 28);
});

test('an email address in a focus line, a note or the writer refuses that row, naming the cell; a plain note does not', () => {
  const header = [...HEADER, 'Written by'];
  const run = (extra, writer = '') => rowsOfText(csv([[...goodRow('Sage Parker', 'a@example.com', extra), writer]], header), header)[0].errors.join(';');
  assert.match(run({ 'Scientist Focus': 'ask dana@email.com' }), /Scientist focus holds an email address/);
  assert.match(run({ 'Artist Focus': 'x@y.co' }), /Artist focus holds an email address/);
  assert.match(run({ 'What We Enjoyed': 'mail me at a.b@c.org today' }), /What We Enjoyed holds an email address/);
  assert.match(run({ 'Parallax & Swing Comment': 'x\nsam@example.com\ny' }), /Parallax & Swing Comment holds an email address/);
  assert.match(run({ 'Coach Notes': 'here,parent@example.test,yes' }), /Coach Notes holds an email address/);
  assert.match(run({}, 'Coach Pat pat@example.com'), /Written by holds an email address/);
  assert.equal(run({ 'Coach Notes': 'meet @ 5, then 2" more' }), '');
  assert.equal(rowsOfText(csv([goodRow('Sage Parker', 'a@example.com', { Ready: '', 'Coach Notes': 'x@y.co' })]))[0].errors.length, 0);
});

test('the plan prints the data row count on its own line near its top', () => {
  const text = csv([goodRow('Sage Parker', 'a@example.com'), goodRow('Zed Q', 'b@example.com', { Ready: '' }), rowOf({})]);
  const recs = parseCsv(text);
  const { rows, blank } = readRows(recs, matchHeaders(recs[0]).index);
  const out = formatPlan(buildPlan({ rows, lookups: new Map(), stored: new Map() }), { blank, ignored: ['Top Right (kg)'] }).split('\n');
  assert.equal(out[0], 'Data rows read: 2. Check this against the number of rows in your sheet.');
  assert.ok(out.indexOf('Data rows read: 2. Check this against the number of rows in your sheet.') < 3);
});

// ---- fix 2: the file must be UTF-8 -------------------------------------------------------------------------------

test('decodeUtf8: valid UTF-8 (with or without a byte-order mark) is text; anything else is an error naming the export to use', () => {
  assert.equal(decodeUtf8(Buffer.from('Loves the café ’ok’', 'utf8')).text, 'Loves the café ’ok’');
  assert.equal(decodeUtf8(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a,b', 'utf8')])).text.replace(/^﻿/, ''), 'a,b');
  for (const bytes of [Buffer.from('Loves the café', 'latin1'), Buffer.from([0x68, 0x65, 0x92, 0x73]), Buffer.from([0xc3]), Buffer.from([0xff, 0xfe])]) {
    const d = decodeUtf8(bytes);
    assert.equal(d.text, undefined);
    assert.match(d.error, /not valid UTF-8/);
    assert.match(d.error, /CSV UTF-8/);
    assert.match(d.error, /Google Sheets/);
  }
});

test('the script refuses a Windows-1252 file before reading any row', () => {
  const file = write('cp1252.csv', Buffer.concat([Buffer.from(`${HEADER.join(',')}\n`, 'utf8'), Buffer.from(`${csv([goodRow('Sage Parker', 'a@example.com', { 'What We Enjoyed': 'Loves the café' })]).split('\n').slice(1).join('\n')}\n`, 'latin1')]));
  const r = runScript(file);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not valid UTF-8/);
  assert.match(r.stderr, /CSV UTF-8/);
  assert.doesNotMatch(r.stdout, /Target:|Rows read/);
});

test('a replacement character in a ready row refuses that row; a row not ready is not read', () => {
  const errs = (extra) => rowsOfText(csv([goodRow('Sage Parker', 'a@example.com', extra)]))[0].errors.join(';');
  assert.match(errs({ 'What We Enjoyed': 'Loves the caf�' }), /What We Enjoyed holds a character that did not read correctly/);
  assert.match(errs({ 'Scientist Focus': 'he�s' }), /Scientist focus holds a character that did not read correctly/);
  assert.equal(rowsOfText(csv([goodRow('Sage Parker', 'a@example.com', { Ready: '', 'What We Enjoyed': 'caf�' })]))[0].errors.length, 0);
});

// ---- fix 3: short rows -------------------------------------------------------------------------------------------

test('a row with fewer cells than the header is read as if its missing trailing cells were empty; more cells still refuse the file', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,2\n'), [['a', 'b', 'c'], ['1', '2', '']]);
  assert.deepEqual(parseCsv('a,b,c\n1\n4,5,6\n'), [['a', 'b', 'c'], ['1', '', ''], ['4', '5', '6']]);
  assert.deepEqual(parseCsv('a,b\n1,2\n\n,\n\n'), [['a', 'b'], ['1', '2'], [''], ['', ''], ['']]);
  assert.throws(() => parseCsv('a,b,c\n1,2,3,4\n'), /Row 2: has 4 cells; the header row has 3/);
  assert.throws(() => parseCsv(`${HEADER.join(',')}\n${goodRow('Sage Parker', 'a@example.com').concat(['x']).join(',')}\n`), /Row 2: has 23 cells; the header row has 22/);
});

test('a short row is never ready and is counted among the rows not ready', async () => {
  const cut = goodRow('Sage Parker', 'a@example.com').slice(0, -1).join(','); // Ready is the last column
  const recs = parseCsv(`${HEADER.join(',')}\n${cut}\n${goodRow('Zed Q', 'b@example.com').map(quote).join(',')}\n`);
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  assert.equal(rows[0].ready, false);
  assert.equal(rows[1].ready, true);
  const fam = { 'b@example.com': { household: { id: 'h' }, athletes: [{ id: 'z', name: 'Zed Q' }] } };
  const plan = buildPlan({ rows, lookups: await lookupReadyRows(rows, async (e) => fam[e]), stored: new Map() });
  assert.equal(plan.notReady, 1);
  assert.equal(plan.accepted.length, 1);
  assert.match(formatPlan(plan), /not ready 1/);
});

// ---- fix 4: more invisible characters ----------------------------------------------------------------------------

test('line and paragraph separators and the direction marks refuse a ready row, in a name, a focus line and a note, and print visibly', () => {
  for (const ch of [' ', ' ', '‎', '‏', '؜']) {
    const errs = (extra, name = 'Sage Parker') => rowsOfText(csv([goodRow(name, 'a@example.com', extra)]))[0];
    assert.match(errs({ 'Scientist Focus': `a${ch}b` }).errors.join(';'), /Scientist focus holds a control character/, `focus ${ch.codePointAt(0).toString(16)}`);
    assert.match(errs({ 'Coach Notes': `a${ch}b` }).errors.join(';'), /Coach Notes holds a control character/, `note ${ch.codePointAt(0).toString(16)}`);
    const named = errs({}, `Sage Parker${ch}`);
    assert.match(named.errors.join(';'), /Name holds a control character/);
    assert.equal(named.unsafe, true);
    assert.equal(visible(`x${ch}y`), `x\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}y`);
  }
  assert.equal(rowsOfText(csv([goodRow('Sage Parker', 'a@example.com', { 'Coach Notes': 'one\ntwo\tthree' })]))[0].errors.length, 0);
});

// ---- fix 5: the name warning folds case like the other name checks -----------------------------------------------

test('mentionedNames: a name with ß or ẞ is found whichever way the text writes it', () => {
  const row = (text) => ({ firstName: 'Zoe', report: { focus: { a1: text, a2: null, a3: null, a4: null }, notes: { enjoyed: null, swing: null, coach: null }, writtenBy: null } });
  assert.deepEqual(mentionedNames(row('played with STRAUẞ today'), ['Strauß', 'Zoe']), ['Strauß']);
  assert.deepEqual(mentionedNames(row('played with strauß today'), ['STRAUẞ', 'Zoe']), ['STRAUẞ']);
  assert.deepEqual(mentionedNames(row('played with Strauß today'), ['Strauß', 'Zoe']), ['Strauß']);
  assert.deepEqual(mentionedNames(row('played with Mary-Jane'), ['Mary-Jane', 'Zoe']), ['Mary-Jane']);
  assert.deepEqual(mentionedNames(row('played with Ann'), ['Anna', 'Zoe']), []);
});
