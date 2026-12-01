/**
 * The intake sheet's reader (hq card 42, round 7): a line break in a cell reads the same from any file (a cell that holds one
 * refuses the file, since round 9), the plan names short rows, and a replacement character in a name or email keeps the
 * row from being looked up. Made-up people only.
 * No test here depends on the fixture's line endings on disk: where bytes matter, the test builds them.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, matchHeaders, readRows, checkCells, lookupReadyRows, buildPlan, formatPlan, canLookUp,
} from '../lib/intake-report.mjs';

const SCRIPT = fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const SAMPLE_TEXT = fs.readFileSync(FIXTURE, 'utf8');
const HEADER = parseCsv(SAMPLE_TEXT)[0];
const NOTES = ['What We Enjoyed', 'Parallax & Swing Comment', 'Coach Notes'];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-r7-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const runScript = (name, data) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, data);
  return spawnSync(process.execPath, [SCRIPT, '--file', f], { encoding: 'utf8', env: { PATH: process.env.PATH } });
};
/** Why the whole file is refused (the reader or the cell checks), or null. */
const refusal = (text) => {
  try {
    const recs = parseCsv(text);
    const h = matchHeaders(recs[0]);
    if (h.error) return `headings: ${h.error}`;
    checkCells(recs);
    return null;
  } catch (e) { return e.message; }
};
const raw = (header, rows) => `${[header, ...rows].map((r) => r.join(',')).join('\n')}\n`; // typed as is: no quoting
const rowFor = (header, vals = {}) => header.map((h) => vals[h] ?? '');
const good = (name, email, vals = {}) => rowFor(HEADER, { Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'What We Enjoyed': 'MADEUP enjoyed', ...vals });
const withEol = (text, eol) => text.replace(/\r\n|\r|\n/g, eol);

// ---- fix 1: a line break in a cell reads the same from any file --------------------------------------------------

test('a line break inside a cell is one line feed whatever the file used', () => {
  for (const eol of ['\r\n', '\r', '\n']) {
    const rows = parseCsv(`a,b${eol}"x${eol}y",z${eol}`);
    assert.deepEqual(rows[1], ['x\ny', 'z'], JSON.stringify(eol));
  }
  assert.deepEqual(parseCsv('a,"b\r\nc"\r\n'), [['a', 'b\nc']]);
  assert.deepEqual(parseCsv('a,"b\rc\r\nd\ne"\n'), [['a', 'b\nc\nd\ne']]);
});

test('the sample sheet reads the same with every line ending turned to CRLF, to LF or to a lone CR (the test builds the bytes)', () => {
  const NOTE = 'SAMPLE note, with a comma and a "quote"';
  const base = parseCsv(withEol(SAMPLE_TEXT, '\n'));
  assert.equal(base[1][17], NOTE);
  assert.equal(base.length, 28);
  for (const eol of ['\r\n', '\r']) assert.deepEqual(parseCsv(withEol(SAMPLE_TEXT, eol)), base, JSON.stringify(eol));
  for (const eol of ['\r\n', '\n', '\r']) assert.equal(refusal(withEol(SAMPLE_TEXT, eol)), null, JSON.stringify(eol));
});

// ---- fixes 2 and 3: a line break only in a note; a note's later line never holds another row's start ---------------

const ROW_A = (email) => `Nico Madeup,,,,,,,,,1,MADEUP Nico focus,1,,1,,1,,MADEUP Nico enjoyed,,"Nico coach note starts here,${email},yes`;
const ROW_B = (name, email) => `${name},,,,,,,,,5,MADEUP private focus,5,,5,,5,,MADEUP enjoyed,,Reese grew 2",${email},yes`;
const rawLines = (lines) => `${HEADER.join(',')}\n${lines.join('\n')}\n`;

test('a quote typed in one row and closed in the next (one family, two families) is refused whole, by the cell check and by the script', () => {
  const sheets = [['same.csv', rawLines([ROW_A('parent@example.test'), ROW_B('Reese Madeup', 'parent@example.test')])],
    ['two.csv', rawLines([ROW_A('parent-a@example.test'), ROW_B('Sky Othername', 'parent-b@example.test')])]];
  for (const [name, text] of sheets) {
    assert.match(refusal(text), /^a cell must be one line\. Row 2 /, name);
    const r = runScript(name, text);
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, /Nothing was read.*refused whole.*a cell must be one line\. Row 2 /s);
    assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
  }
});

test('a sheet with 14 more columns, the first row\'s email blank, is refused whole', () => {
  const header = [...HEADER.slice(0, -1), ...Array.from({ length: 14 }, (_, i) => `Extra ${i + 1}`), 'Ready'];
  const a = rowFor(header, { Name: 'Nico Whitfield', Ready: 'yes', 'Scientist (1-5)': '1', 'Engineer (1-5)': '3', 'Warrior (1-5)': '5', 'Artist (1-5)': '2', 'What We Enjoyed': '"MADEUP A enjoyed' });
  const b = rowFor(header, { Name: 'Sky Othername', 'Parent Sign-in Email': 'parent-b@example.test', Ready: 'yes', 'What We Enjoyed': 'MADEUP B enjoyed grew 2"' });
  const text = raw(header, [a, b]);
  assert.match(refusal(text), /^a cell must be one line\. Row 2 /);
  assert.match(runScript('wide.csv', text).stderr, /refused whole.*a cell must be one line\. Row 2 /s);
});

test('a sheet with its notes in the left half, the first row\'s email blank, is refused whole', () => {
  const header = ['Name', 'Coach Notes', 'Parent Sign-in Email', ...HEADER.filter((h) => !['Name', 'Coach Notes', 'Parent Sign-in Email', 'Ready'].includes(h)), 'Ready'];
  const a = rowFor(header, { Name: 'Nico Whitfield', 'Coach Notes': '"MADEUP A note', Ready: 'yes' });
  const b = rowFor(header, { Name: 'Sky Othername', 'Coach Notes': 'MADEUP B note 2"', 'Parent Sign-in Email': 'parent-b@example.test', Ready: 'yes' });
  assert.match(refusal(raw(header, [a, b])), /^a cell must be one line\. Row 2 "Coach Notes" \(Nico Whitfield\)/);
});

test('an opening quote typed in any column of the sample layout, closed in the next row at any column, refuses the whole file', () => {
  const all = (v) => HEADER.map(() => v);
  let checked = 0;
  for (let open = 0; open < HEADER.length; open++) {
    for (let close = 0; close < HEADER.length; close++) {
      const a = all('a'); a[open] = '"open';
      const b = all('b'); b[close] = 'close"';
      assert.ok(refusal(raw(HEADER, [a, b])), `open ${open} close ${close}`);
      checked++;
    }
  }
  assert.equal(checked, HEADER.length ** 2);
});

test('a line break in any cell that is not a note refuses the file, naming the row and the column heading', () => {
  const header = [...HEADER.slice(0, -1), 'Mystery', '', 'Ready'];
  const notes = new Set(NOTES);
  let checked = 0;
  header.forEach((h, n) => {
    if (notes.has(h)) return;
    const cells = header.map(() => 'x'); cells[n] = 'line one\nline two';
    const text = raw(header, [header.map(() => 'x'), cells.map((c) => (c.includes('\n') ? `"${c}"` : c))]);
    const why = refusal(text);
    assert.match(why, new RegExp(`^a cell must be one line\\. Row 3 "${(h || `Column ${n + 1}`).replace(/[()]/g, '\\$&')}"`), `column ${n}`);
    checked++;
  });
  assert.equal(checked, header.length - 3);
  assert.match(runScript('name-break.csv', `${HEADER.join(',')}\n"Sage\nParker",${HEADER.slice(1).map(() => '').join(',')}\n`).stderr, /Nothing was read.*refused whole.*Row 2 "Name"/s);
});

test('a note that holds line breaks refuses the file: each of the three notes, with any line ending', () => {
  for (const note of NOTES) {
    for (const eol of ['\n', '\r\n', '\r']) {
      const text = withEol(raw(HEADER, [good('Sage Parker', 'a@example.com', { [note]: '"first\nsecond\n\nfourth"' })]), eol);
      assert.equal(refusal(text), `a cell must be one line. Row 2 "${note}" (Sage Parker). Remove the line breaks inside those cells and download the sheet again.`, `${note} ${JSON.stringify(eol)}`);
    }
  }
});

test('the sample sheet passes the cell checks as it is', () => {
  assert.equal(refusal(SAMPLE_TEXT), null);
  assert.equal(parseCsv(SAMPLE_TEXT).length, 28);
});

// ---- fix 3 (round 7 numbering): the plan names the short rows ---------------------------------------------------

test('the plan names the rows read as short, in the sheet\'s own row numbers; a short row that is ready is not listed', async () => {
  const lines = [good('Sage Parker', 'a@example.com'), good('Zed Q', 'b@example.com'), good('Lee Roy', 'c@example.com'), good('Mo Vee', 'd@example.com'), good('Ann Ray', 'e@example.com'), good('Kit Fay', 'f@example.com')]
    .map((r) => r.join(','));
  lines[2] = good('Lee Roy', 'c@example.com').filter((_, n) => n !== 3).join(','); // lost a comma: Ready lands elsewhere
  lines[4] = good('Ann Ray', 'e@example.com').slice(0, 10).join(','); // cut before Ready
  const recs = parseCsv(rawLines(lines));
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  const plan = buildPlan({ rows, lookups: new Map(), stored: new Map() });
  assert.deepEqual(plan.shortRows, [4, 6]);
  assert.match(formatPlan(plan), /^Rows with fewer cells than the header, read as not ready: rows 4 and 6\.$/m);
  const none = parseCsv(rawLines([good('Sage Parker', 'a@example.com').join(',')]));
  const p2 = buildPlan({ rows: readRows(none, matchHeaders(none[0]).index).rows, lookups: new Map(), stored: new Map() });
  assert.deepEqual(p2.shortRows, []);
  assert.doesNotMatch(formatPlan(p2), /fewer cells/);
  // Ready first: a short row whose Ready cell is there is read as ready, so it is not "read as not ready".
  const header = ['Ready', ...HEADER.filter((h) => h !== 'Ready')];
  const wide = parseCsv(raw(header, [rowFor(header, { Ready: 'yes', Name: 'Sage Parker', 'Parent Sign-in Email': 'a@example.com' }).slice(0, 5)]));
  const r3 = readRows(wide, matchHeaders(wide[0]).index).rows;
  assert.equal(r3[0].ready, true);
  assert.deepEqual(buildPlan({ rows: r3, lookups: new Map(), stored: new Map() }).shortRows, []);
});

test('the plan lists one short row and three short rows in words', () => {
  const plan = (shortRows) => formatPlan({ accepted: [], unchanged: [], refusals: [], warnings: [], rowsRead: 3, notReady: 3, shortRows });
  assert.match(plan([5]), /read as not ready: row 5\./);
  assert.match(plan([3, 5, 9]), /read as not ready: rows 3, 5 and 9\./);
});

// ---- fix 5: a replacement character in a name or an email keeps the row from being looked up --------------------

test('a ready row with U+FFFD in its Name or email cell is refused and is not looked up', async () => {
  const text = raw(HEADER, [good('Sage� Parker', 'a@example.com'), good('Zed Q', 'b@exam�ple.com'), good('Mo Vee', 'd@example.com')]);
  const recs = parseCsv(text);
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  assert.match(rows[0].errors.join(';'), /Name holds a character that did not read correctly/);
  assert.match(rows[1].errors.join(';'), /Parent Sign-in Email holds a character that did not read correctly/);
  assert.equal(rows[0].unsafe, true);
  assert.equal(rows[1].unsafe, true);
  assert.deepEqual(rows.map(canLookUp), [false, false, true]);
  const asked = [];
  await lookupReadyRows(rows, async (email) => { asked.push(email); return { error: 'none' }; });
  assert.deepEqual(asked, ['d@example.com']);
});
