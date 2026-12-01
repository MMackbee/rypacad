/**
 * The intake sheet's reader (hq card 42, round 8): Ready is the sheet's last column, so a row the reader padded is never
 * ready; the byte-order mark is written as an escape. Made-up people only.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, matchHeaders, readRows, checkCells, checkPadded, canLookUp,
} from '../lib/intake-report.mjs';

const SCRIPT = fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const LIB = fileURLToPath(new URL('../lib/', import.meta.url));
const SAMPLE_TEXT = fs.readFileSync(FIXTURE, 'utf8');
const HEADER = parseCsv(SAMPLE_TEXT)[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-r8-'));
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
    if (h.error) return `headings: ${h.error}`;
    checkCells(recs);
    checkPadded(readRows(recs, h.index).rows);
    return null;
  } catch (e) { return e.message; }
};
/** The rows a file that passes every check would write: ready, no parse problem, and a family to look up. */
const writable = (text) => {
  if (refusal(text) !== null) return [];
  const recs = parseCsv(text);
  return readRows(recs, matchHeaders(recs[0]).index).rows.filter((r) => r.ready && !r.errors.length && canLookUp(r));
};
const raw = (header, rows) => `${[header, ...rows].map((r) => r.join(',')).join('\n')}\n`; // typed as is: no quoting
const rowFor = (header, vals = {}) => header.map((h) => vals[h] ?? '');
/** The rows of a file as a reader that honours quotes sees them (a quoted cell may hold commas and line breaks): each row is its cells' text. */
const quoteAwareRows = (text) => {
  const recs = [];
  let row = [''];
  let quoted = false;
  for (const c of text) {
    if (c === '"') { quoted = !quoted; row[row.length - 1] += c; } else if (c === ',' && !quoted) row.push('');
    else if (c === '\n' && !quoted) { recs.push(row); row = ['']; } else row[row.length - 1] += c;
  }
  return recs;
};
const READY_LAST = /^The "Ready" column must be the last column of the sheet\. Move Ready to the end of the sheet/;

// ---- fix 1: Ready is the last column ------------------------------------------------------------------------------

// The review's sheet: Ready, Name and the email before the notes; a closing row cut short with a blank email.
const REVIEW_HEADER = ['Ready', 'Name', 'Parent Sign-in Email', ...HEADER.filter((h) => !['Ready', 'Name', 'Parent Sign-in Email'].includes(h)), 'Written by'];
const reviewRows = () => {
  const a = rowFor(REVIEW_HEADER, { Ready: 'yes', Name: 'Nico Whitfield', 'Parent Sign-in Email': 'dana@email.com', 'Coach Notes': '"MADEUP A note starts here' });
  const b = rowFor(REVIEW_HEADER, { Ready: 'yes', Name: 'Sky Othername', 'Scientist (1-5)': '5', 'Scientist Focus': 'MADEUP private focus', 'Engineer Focus': 'MADEUP ends here"' }).slice(0, 15);
  return [a, b];
};

test('the review\'s sheet (Ready, Name and email before the notes, a closing row cut short, its email blank) is refused at the header, by the lib and by the script', () => {
  const text = raw(REVIEW_HEADER, reviewRows());
  assert.match(refusal(text), READY_LAST);
  const r = runScript('review.csv', text);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Nothing was read.*refused whole.*Move Ready to the end of the sheet/s);
  assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
});

test('a header whose last non-empty cell is not Ready is refused before any row is read, whatever follows it', () => {
  const trailing = [...HEADER.slice(0, -1), 'Written by', 'Ready'];
  assert.equal(refusal(raw(trailing, [rowFor(trailing, { Name: 'Sage Parker', 'Parent Sign-in Email': 'a@example.com', Ready: 'no' })])), null);
  assert.match(refusal(raw([...HEADER, 'Written by'], [])), READY_LAST);
  assert.match(refusal(raw(['Ready', ...HEADER.slice(0, -1)], [])), READY_LAST);
  assert.match(refusal(raw([...HEADER, 'Mystery', ''], [])), READY_LAST);
  assert.equal(refusal(raw([...HEADER, '', ' '], [])), null); // empty heading cells after Ready are not a column
});

test('the review\'s sheet with Ready moved to the end is refused (a cell with a line break, the padded-row rule or the row width) or has no ready row, never written', () => {
  const header = [...REVIEW_HEADER.filter((h) => h !== 'Ready'), 'Ready'];
  const move = (cells) => header.map((h) => cells[REVIEW_HEADER.indexOf(h)] ?? '');
  const [a, b] = reviewRows();
  // The closing row's quote ends in its 14th cell, so a closing row of `length` cells merges into one `length + 7` cells wide
  // (the opening row's 20 cells before the quote, the merged cell, then the closing row's cells after it): 23 gives 30 and
  // 22 gives 29 (over width), 17 gives 24 (over), 16 gives 23 (exactly the header's width), 15 gives 22 (one short).
  const lengths = [header.length, header.length - 1, 17, 16, 15];
  const widths = lengths.map((length) => quoteAwareRows(raw(header, [move(a), move(b).slice(0, length)]))[1].length);
  assert.ok(widths.includes(header.length) && widths.includes(header.length - 1) && widths.some((w) => w > header.length), `merged widths ${widths}`);
  for (const length of lengths) {
    const closing = move(b).slice(0, length);
    const text = raw(header, [move(a), closing]);
    assert.deepEqual(writable(text), [], `${length}`);
    if (refusal(text) !== null) assert.match(refusal(text), /a cell must be one line|fewer cells|has \d+ cells; the header row has/, `${length}`);
    else assert.equal(readRows(parseCsv(text), matchHeaders(parseCsv(text)[0]).index).rows.every((r) => !r.ready), true, `${length}: nothing in the file is ready`);
  }
});

test('in the owner\'s layout, every opening-quote column paired with every closing-quote column, the closing row full width or cut short at every length, its email blank: no pairing gives a ready row that passes every check', () => {
  const email = HEADER.indexOf('Parent Sign-in Email');
  assert.equal(HEADER.indexOf('Ready'), HEADER.length - 1);
  let pairs = 0;
  let refused = 0;
  for (let open = 0; open < HEADER.length; open++) {
    for (let close = 0; close < HEADER.length; close++) {
      for (let length = close + 1; length <= HEADER.length; length++) {
        const a = HEADER.map((h) => (h === 'Ready' ? 'yes' : h === 'Parent Sign-in Email' ? 'dana@email.com' : `a${h.length}`)); a[open] = '"open';
        const b = HEADER.map((h) => (h === 'Ready' ? 'yes' : `b${h.length}`)); b[email] = ''; b[close] = 'close"';
        const text = raw(HEADER, [a, b.slice(0, length)]);
        pairs++;
        if (refusal(text) !== null) refused++;
        assert.deepEqual(writable(text), [], `open ${open} close ${close} length ${length}`);
      }
    }
  }
  assert.ok(pairs > 3000 && refused > 2000, `${pairs} pairs, ${refused} refused`);
});

test('a padded row that reads as ready refuses the whole file, naming the row (only reachable with empty heading cells after Ready)', () => {
  const header = [...HEADER, '', ''];
  const full = rowFor(header, { Name: 'Sage Parker', 'Parent Sign-in Email': 'a@example.com', Ready: 'yes' });
  assert.equal(refusal(raw(header, [full])), null);
  const text = raw(header, [full, full.slice(0, HEADER.length), full]);
  assert.match(refusal(text), /^Row 3: .*fewer cells than the header.*ready/);
  const r = runScript('padded.csv', text);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Nothing was read.*refused whole.*Row 3:/s);
  assert.doesNotMatch(r.stdout, /Target:|Would write/);
  const recs = parseCsv(raw(header, [full.slice(0, 5)]));
  assert.doesNotThrow(() => checkPadded(readRows(recs, matchHeaders(recs[0]).index).rows)); // short and not ready: the plan names it
});

test('the sample sheet passes the layout and padded-row checks as it is', () => {
  assert.equal(refusal(SAMPLE_TEXT), null);
});

// ---- fix 2: the byte-order mark is an escape ----------------------------------------------------------------------

test('no file under scripts/lib holds a raw U+FEFF; the reader strips a leading byte-order mark', () => {
  for (const f of fs.readdirSync(LIB)) {
    const bytes = fs.readFileSync(path.join(LIB, f));
    for (let i = 0; i + 2 < bytes.length; i++) assert.ok(!(bytes[i] === 0xef && bytes[i + 1] === 0xbb && bytes[i + 2] === 0xbf), `${f} byte ${i}`);
  }
  assert.match(fs.readFileSync(path.join(LIB, 'intake-csv.mjs'), 'utf8'), /replace\(\/\^\\uFEFF\//);
  assert.deepEqual(parseCsv('﻿a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

// ---- fix 3: no test title or comment describes a weakness ---------------------------------------------------------

test('no test file of this card names a weakness in its titles or comments', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const word = new RegExp(['att' + 'ack', 'expl' + 'oit'].join('|'), 'i');
  const files = fs.readdirSync(dir).filter((f) => /^import-intake-reports.*\.test\.mjs$/.test(f));
  assert.ok(files.length >= 4);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), word, f);
});
