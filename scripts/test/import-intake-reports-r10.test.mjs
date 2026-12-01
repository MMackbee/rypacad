/**
 * The intake sheet's reader (hq card 42, round 10): every refusal that names a row names the sheet's own row, the header
 * being row 1 and each record after it the next row, however many lines of the file a record took. Made-up people only.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCsv, matchHeaders, readRows, checkCells, checkPadded } from '../lib/intake-report.mjs';

const SCRIPT = fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEADER = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-r10-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const runScript = (name, data) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, data);
  return spawnSync(process.execPath, [SCRIPT, '--file', f], { encoding: 'utf8', env: { PATH: process.env.PATH } });
};
/** The script's checks in its order, up to the first refusal; null when the file gets past all of them. */
const refusal = (text) => {
  try {
    const recs = parseCsv(text);
    const h = matchHeaders(recs[0]);
    if (h.error) return 'headings: ' + h.error;
    checkCells(recs);
    checkPadded(readRows(recs, h.index).rows);
    return null;
  } catch (e) { return e.message; }
};
const rowFor = (header, vals = {}) => header.map((h) => vals[h] ?? '');
const good = (name, email, vals = {}) => rowFor(HEADER, { Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'What We Enjoyed': 'MADEUP enjoyed', ...vals });
const sheet = (lines) => HEADER.join(',') + '\n' + lines.join('\n') + '\n';
const line = (name, vals) => good(name, 'a@example.com', vals).join(',');
const TWO = { 'Coach Notes': '"first\nsecond"' }; // a note over two lines of the file

test('two-line notes on sheet rows 2, 4 and 6 are listed as rows 2, 4 and 6, by the cell check and by the script', () => {
  const text = sheet([line('Pat Madeup', TWO), line('Zed Q'), line('Kim Madeup', TWO), line('Mo Vee'), line('Bo‎Madeup', TWO)]);
  const expected = 'a cell must be one line. Row 2 "Coach Notes" (Pat Madeup); row 4 "Coach Notes" (Kim Madeup); row 6 "Coach Notes" (Bo\\u200eMadeup). Remove the line breaks inside those cells and download the sheet again.';
  assert.equal(refusal(text), expected);
  const r = runScript('rows246.csv', text);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('Nothing was read. The file is refused whole: ' + expected), r.stderr);
  assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
});

test('55 two-line notes: the list ends at the child on sheet row 51 and says "and 5 more cells"; 50 notes have no tail', () => {
  const many = (n) => sheet(Array.from({ length: n }, (_, i) => line('Child' + String.fromCharCode(65 + (i % 26)) + ' Madeup', TWO)));
  const why = refusal(many(55));
  assert.ok(why.includes('; row 51 "Coach Notes" (ChildX Madeup) and 5 more cells. Remove the line breaks'), why);
  assert.ok(!why.includes('row 52 '), why);
  assert.equal(why.match(/[Rr]ow \d+ "/g).length, 50);
  const r = runScript('many.csv', many(55));
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('row 51 "Coach Notes" (ChildX Madeup) and 5 more cells.'), r.stderr);
  const exact = refusal(many(50));
  assert.ok(exact.includes('; row 51 "Coach Notes" (ChildX Madeup). Remove'), exact);
  assert.doesNotMatch(exact, /more cells/);
});

test('a blank line in the sheet is a row: the next row is numbered after it', () => {
  const text = sheet([line('Pat Madeup', TWO), '', line('Kim Madeup', TWO)]);
  assert.match(refusal(text), /^a cell must be one line\. Row 2 "Coach Notes" \(Pat Madeup\); row 4 "Coach Notes" \(Kim Madeup\)\./);
});

test('after a two-line note on row 2, every parse refusal on a later row names that sheet row and its Name cell', () => {
  const cases = [
    [line('Zed Q', { 'Coach Notes': '"x"y' }), 'Row 4: text follows a closing quote (Zed Q)'],
    [line('Zed Q', { 'Coach Notes': 'x"y' }), 'Row 4: a quote inside a cell that did not start with one (Zed Q)'],
    [line('Zed Q', { 'Coach Notes': '"never closed' }), 'Row 4: a quoted cell is never closed (Zed Q)'],
    [line('Ann\u001b[1ARay', { 'Coach Notes': '"x"y' }), 'Row 4: text follows a closing quote (Ann\\u001b[1ARay)'],
  ];
  for (const [bad, expected] of cases) {
    const text = sheet([line('Pat Madeup', TWO), line('Mo Vee'), bad, line('Kim Madeup')]);
    assert.equal(refusal(text), expected, expected);
    const r = runScript('parse.csv', text);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('Nothing was read. The file is refused whole: ' + expected), r.stderr);
    assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
  }
});

test('a row with more cells than the header, below an earlier row, names its sheet row and Name cell; a note with a line break takes precedence', () => {
  const wide = line('Zed Q') + ',extra';
  const expected = 'Row 4: has ' + (HEADER.length + 1) + ' cells; the header row has ' + HEADER.length + ' (Zed Q)';
  assert.equal(refusal(sheet([line('Pat Madeup'), line('Mo Vee'), wide])), expected);
  assert.match(refusal(sheet([line('Pat Madeup', TWO), line('Mo Vee'), wide])), /^a cell must be one line. Row 2 /);
  const r = runScript('wide4.csv', sheet([line('Pat Madeup'), line('Mo Vee'), wide]));
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(expected), r.stderr);
});

test('a parse refusal leaves the Name out when the reader does not have it, and on the header row', () => {
  assert.throws(() => parseCsv('a,b\n1,"x"y\n'), (e) => e.message === 'Row 2: text follows a closing quote');
  assert.throws(() => parseCsv('Name,b\n"x"y,1\n'), (e) => e.message === 'Row 2: text follows a closing quote');
  assert.throws(() => parseCsv('Name,b\n,"x"y\n'), (e) => e.message === 'Row 2: text follows a closing quote');
  assert.throws(() => parseCsv('Name,"b"c\n'), (e) => e.message === 'Row 1: text follows a closing quote');
  assert.throws(() => parseCsv('Name,b\nPat,1,2\n'), (e) => e.message === 'Row 2: has 3 cells; the header row has 2 (Pat)');
});

test('the reader keeps no line positions: the records carry no starts or opened map', () => {
  const recs = parseCsv('a,b\n"x\ny",2\n');
  assert.deepEqual(Object.getOwnPropertyNames(recs).sort(), ['0', '1', 'length']);
  const src = fs.readFileSync(fileURLToPath(new URL('../lib/intake-csv.mjs', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /opened|starts|openLine/);
});
