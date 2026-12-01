/**
 * The intake sheet's reader (hq card 42, round 9): a cell holds one line, so every line of the file is one row. A file with
 * a line break inside any cell is refused whole, listing every such cell by row, heading and name; a quote never closed is
 * its own refusal; the Ready-last rule matches the heading forgivingly; a padded row that reads as ready says what to do.
 * Made-up people only. Where bytes matter, the test builds them.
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
const SAMPLE_TEXT = fs.readFileSync(FIXTURE, 'utf8');
const HEADER = parseCsv(SAMPLE_TEXT)[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-r9-'));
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
const good = (name, email, vals = {}) => rowFor(HEADER, { Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'What We Enjoyed': 'MADEUP enjoyed', ...vals });
const ONE_LINE = /^a cell must be one line\. Row \d+ "/;

// ---- fix 1: one line of the file is one row -------------------------------------------------------------------------

const ROW_A = (email) => `Nico Madeup,,,,,,,,,1,MADEUP Nico focus,1,,1,,1,,MADEUP Nico enjoyed,,"Nico coach note starts here,${email},yes`;
const ROW_B = (name, email) => `${name},,,,,,,,,5,MADEUP private focus,5,,5,,5,,MADEUP enjoyed,,Reese grew 2",${email},yes`;
const rawLines = (lines) => `${HEADER.join(',')}\n${lines.join('\n')}\n`;

test('a quote typed in one row and closed in the next (one family, two families) is refused whole, by the cell check and by the script', () => {
  const sheets = [['same.csv', rawLines([ROW_A('parent@example.test'), ROW_B('Reese Madeup', 'parent@example.test')])],
    ['two.csv', rawLines([ROW_A('parent-a@example.test'), ROW_B('Sky Othername', 'parent-b@example.test')])]];
  for (const [name, text] of sheets) {
    assert.match(refusal(text), /^a cell must be one line\. Row 2 "Coach Notes" \(Nico Madeup\)\. Remove the line breaks inside those cells and download the sheet again\.$/, name);
    const r = runScript(name, text);
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, /Nothing was read.*refused whole.*a cell must be one line\. Row 2 "Coach Notes" \(Nico Madeup\)/s);
    assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
  }
});

test('a wide sheet, a sheet with its notes on the left, and the closing row cut short at several lengths are all refused whole', () => {
  const wideHeader = [...HEADER.slice(0, -1), ...Array.from({ length: 14 }, (_, i) => `Extra ${i + 1}`), 'Ready'];
  const a = rowFor(wideHeader, { Name: 'Nico Whitfield', Ready: 'yes', 'What We Enjoyed': '"MADEUP A enjoyed' });
  const b = rowFor(wideHeader, { Name: 'Sky Othername', 'Parent Sign-in Email': 'parent-b@example.test', Ready: 'yes', 'What We Enjoyed': 'MADEUP B enjoyed grew 2"' });
  assert.match(refusal(raw(wideHeader, [a, b])), /^a cell must be one line\. Row 2 "What We Enjoyed" \(Nico Whitfield\)\./);
  assert.match(runScript('wide.csv', raw(wideHeader, [a, b])).stderr, /refused whole.*a cell must be one line\. Row 2/s);
  const left = ['Name', 'Coach Notes', 'Parent Sign-in Email', ...HEADER.filter((h) => !['Name', 'Coach Notes', 'Parent Sign-in Email', 'Ready'].includes(h)), 'Ready'];
  const la = rowFor(left, { Name: 'Nico Whitfield', 'Coach Notes': '"MADEUP A note', Ready: 'yes' });
  const lb = rowFor(left, { Name: 'Sky Othername', 'Coach Notes': 'MADEUP B note 2"', 'Parent Sign-in Email': 'parent-b@example.test', Ready: 'yes' });
  assert.match(refusal(raw(left, [la, lb])), /^a cell must be one line\. Row 2 "Coach Notes" \(Nico Whitfield\)\./);
  for (const length of [left.length, left.length - 1, 12, 5, 2]) {
    const text = raw(left, [la, lb.slice(0, length)]);
    assert.match(refusal(text), ONE_LINE, `closing row of ${length} cells`);
    assert.deepEqual(writable(text), [], `${length}`);
  }
  const email = ['Name', 'Parent Sign-in Email', ...HEADER.filter((h) => !['Name', 'Parent Sign-in Email', 'Ready'].includes(h)), 'Ready'];
  const ea = rowFor(email, { Name: 'Nico Whitfield', 'Parent Sign-in Email': 'dana@email.com', 'Coach Notes': '"MADEUP A note starts here', Ready: 'yes' });
  const eb = rowFor(email, { Name: 'Sky Othername', Ready: 'yes', 'Scientist (1-5)': '5', 'Engineer Focus': 'MADEUP ends here"' });
  for (let length = email.indexOf('Engineer Focus') + 1; length <= email.length; length++) {
    assert.match(refusal(raw(email, [ea, eb.slice(0, length)])), ONE_LINE, `closing row of ${length} cells`);
  }
});

test('in four layouts, a quote typed in one row and closed in a later row, at every opening column, closing column and closing-row length, refuses the file', () => {
  const rest = HEADER.filter((h) => !['Name', 'Parent Sign-in Email', 'Ready'].includes(h));
  const layouts = {
    owner: HEADER,
    wide: [...HEADER.slice(0, -1), ...Array.from({ length: 14 }, (_, i) => `Extra ${i + 1}`), 'Ready'],
    notesLeft: ['Name', 'Coach Notes', 'Parent Sign-in Email', ...HEADER.filter((h) => !['Name', 'Coach Notes', 'Parent Sign-in Email', 'Ready'].includes(h)), 'Ready'],
    emailFirst: ['Parent Sign-in Email', 'Name', ...rest, 'Ready'],
  };
  let pairs = 0;
  for (const [layout, header] of Object.entries(layouts)) {
    const filler = (h, who) => (h === 'Ready' ? 'yes' : h === 'Parent Sign-in Email' ? (who === 'a' ? 'dana@email.com' : '') : `${who}${h.length}`);
    for (let open = 0; open < header.length; open++) {
      for (let close = 0; close < header.length; close++) {
        for (let length = close + 1; length <= header.length; length++) {
          const a = header.map((h) => filler(h, 'a')); a[open] = '"open';
          const b = header.map((h) => filler(h, 'b')); b[close] = 'close"';
          const text = raw(header, [a, b.slice(0, length)]);
          pairs++;
          const why = refusal(text);
          assert.match(why, ONE_LINE, `${layout}: open ${open} close ${close} length ${length}`);
          assert.deepEqual(writable(text), [], `${layout}: open ${open} close ${close} length ${length}`);
        }
      }
    }
  }
  assert.ok(pairs > 15000, `${pairs} pairings`);
});

test('a note with commas, quote marks and many items on one line is accepted, in each of the three notes', () => {
  for (const note of ['What We Enjoyed', 'Parallax & Swing Comment', 'Coach Notes']) {
    const items = Array.from({ length: 30 }, (_, i) => `item${i}`).join(', ');
    const text = raw(HEADER, [good('Sage Parker', 'a@example.com', { [note]: `"Drills: ${items}, and a ""quote"", twice ""here"""` })]);
    assert.equal(refusal(text), null, note);
    assert.equal(parseCsv(text)[1][HEADER.indexOf(note)], `Drills: ${items}, and a "quote", twice "here"`);
  }
});

test('three notes with line breaks are named together in one refusal, by row, heading and name, invisible characters shown', () => {
  const rows = [
    good('Nico Whitfield', 'a@example.com', { 'Coach Notes': '"first\nsecond"' }),
    good('Zed Q', 'b@example.com'),
    good('Sage Parker', 'c@example.com', { 'What We Enjoyed': '"one\r\ntwo\r\nthree"' }),
    good('Mo Vee', 'd@example.com'),
    good('Ann\u001b[1ARay', 'e@example.com', { 'Parallax & Swing Comment': '"x\ry"' }),
  ];
  const text = raw(HEADER, rows);
  const expected = 'a cell must be one line. Row 2 "Coach Notes" (Nico Whitfield); row 4 "What We Enjoyed" (Sage Parker); row 6 "Parallax & Swing Comment" (Ann\\u001b[1ARay). Remove the line breaks inside those cells and download the sheet again.';
  assert.equal(refusal(text), expected);
  const r = runScript('three.csv', text);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(`Nothing was read. The file is refused whole: ${expected}`), r.stderr);
  assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
  assert.deepEqual(writable(text), []);
});

test('a line break in any cell, whatever the column, refuses the file, header cells and unknown columns included', () => {
  const header = [...HEADER.slice(0, -1), 'Mystery', '', 'Ready'];
  header.forEach((h, n) => {
    const cells = header.map(() => 'x'); cells[n] = '"line one\nline two"';
    const why = refusal(raw(header, [header.map(() => 'x'), cells]));
    assert.match(why, ONE_LINE, `column ${n}`);
    assert.ok(why.includes(`Row 3 "${h || `Column ${n + 1}`}"`), `column ${n}: ${why}`);
  });
  const headerBreak = `${[...HEADER.slice(0, -1), '"My\nstery"', 'Ready'].join(',')}\n`;
  assert.match(refusal(headerBreak), /^a cell must be one line\. Row 1 "My\\u000astery"/);
});

test('every line break kind inside a cell counts (LF, CRLF, a lone CR), and the sample\'s old note is refused when a test builds it', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    assert.match(refusal(raw(HEADER, [good('Sage Parker', 'a@example.com', { 'Coach Notes': `"a${eol}b"` })])), /^a cell must be one line\. Row 2 "Coach Notes" \(Sage Parker\)/, JSON.stringify(eol));
  }
  const old = SAMPLE_TEXT.replace('comma and a ""quote""', 'comma and a ""quote"" and\na line break');
  assert.notEqual(old, SAMPLE_TEXT);
  assert.match(refusal(old), /^a cell must be one line\. Row 2 "What We Enjoyed" \(Nico Whitfield\)\./);
});

test('a quote never closed is its own refusal naming the sheet row it opened on, whatever line breaks came before', () => {
  assert.throws(() => parseCsv('a,b\n1,"never closed\n2,3\n'), /^Error: Row 2: a quoted cell is never closed/);
  const after = `${HEADER.join(',')}\n${good('Sage Parker', 'a@example.com', { 'Coach Notes': '"two\nlines"' }).join(',')}\n${good('Zed Q', 'b@example.com', { 'Coach Notes': '"open' }).join(',')}\n${good('Mo Vee', 'c@example.com').join(',')}\n`;
  assert.match(refusal(after), /^Row 3: a quoted cell is never closed/);
  // an unclosed quote in the same record as a cell that ran over a line break names that record's sheet row
  const sameRecord = `${HEADER.join(',')}\n${good('"Sage\nParker"', 'a@example.com', { 'Coach Notes': '"open' }).join(',')}\n`;
  assert.match(refusal(sameRecord), /^Row 2: a quoted cell is never closed/);
  const r = runScript('unclosed.csv', after);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Nothing was read.*refused whole.*Row 3: a quoted cell is never closed/s);
});

test('the other parse refusals name the sheet\'s row too, and a row with more cells than the header still refuses the file', () => {
  assert.throws(() => parseCsv('a,b\n"x\ny",1\n3,x"y\n'), /Row 3: a quote inside a cell that did not start with one/);
  assert.throws(() => parseCsv('a,b\n1,2,3\n'), /Row 2: has 3 cells; the header row has 2/);
  const wide = raw(HEADER, [good('Sage Parker', 'a@example.com').concat(['extra'])]);
  assert.match(refusal(wide), /Row 2: has 23 cells; the header row has 22/);
  // A quote that carries a row's cells into the cells of the next line: the line-break refusal is what the coach sees.
  const merged = rawLines([ROW_A('p@example.test'), `${ROW_B('Reese Madeup', 'p@example.test')},more,more,more`]);
  assert.match(refusal(merged), /^a cell must be one line\. Row 2 "Coach Notes" \(Nico Madeup\)/);
});

test('the later-line comma rule is gone from the reader', () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../lib/intake-csv.mjs', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /later line|reads as another row|noteColumns/);
  assert.equal(checkCells.length, 1);
});

test('Ready last, Name and the email: short rows are still read as not ready and named; the email-in-text refusal stays', () => {
  const short = parseCsv(raw(HEADER, [good('Sage Parker', 'a@example.com').slice(0, 10)]));
  const { rows } = readRows(short, matchHeaders(short[0]).index);
  assert.equal(rows[0].short, true);
  assert.equal(rows[0].ready, false);
  const mail = parseCsv(raw(HEADER, [good('Sage Parker', 'a@example.com', { 'Coach Notes': 'write to kit@example.com' })]));
  assert.match(readRows(mail, matchHeaders(mail[0]).index).rows[0].errors.join(';'), /Coach Notes holds an email address/);
});

// ---- fix 2: the sample sheet -------------------------------------------------------------------------------------

test('the sample sheet holds no cell with a line break, every line is one row, and it passes every check', () => {
  const recs = parseCsv(SAMPLE_TEXT);
  assert.equal(recs.length, 33);
  recs.forEach((r, i) => r.forEach((c, n) => assert.doesNotMatch(c, /[\r\n]/, `row ${i + 1} column ${n + 1}`)));
  assert.equal(SAMPLE_TEXT.split(/\r\n|\r|\n/).length, recs.length + 1); // every line, and the empty end after the last
  assert.equal(refusal(SAMPLE_TEXT), null);
  assert.equal(recs[1][HEADER.indexOf('What We Enjoyed')], 'SAMPLE note, with a comma and a "quote"');
});

// ---- fix 3: the Ready-last rule matches the heading forgivingly ------------------------------------------------------

test('the Ready heading is matched without regard to case, surrounding spaces or doubled spaces', () => {
  for (const heading of ['Ready', 'READY', 'ready', '  READY  ', 'Ready ', ' Ready', '\u00a0Ready\u00a0', '   Ready   ']) {
    const header = [...HEADER.slice(0, -1), heading];
    assert.equal(refusal(raw(header, [])), null, JSON.stringify(heading));
  }
  assert.match(refusal(raw([...HEADER, 'Mystery'], [])), /The "Ready" column must be the last column/);
});

// ---- fix 4: a padded row that reads as ready says what to do ----------------------------------------------------------

test('a padded row that reads as ready is refused with what to do about it', () => {
  const header = [...HEADER, '', ''];
  const full = rowFor(header, { Name: 'Sage Parker', 'Parent Sign-in Email': 'a@example.com', Ready: 'yes' });
  const text = raw(header, [full, full.slice(0, HEADER.length), full]);
  assert.equal(refusal(text), "Row 3: has fewer cells than the header and still reads as ready. Clear whatever is in the cells after Ready in that row, or fill the row's missing cells.");
  assert.match(runScript('padded9.csv', text).stderr, /refused whole.*Clear whatever is in the cells after Ready in that row, or fill the row's missing cells\./s);
});
