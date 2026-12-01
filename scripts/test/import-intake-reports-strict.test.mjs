/**
 * The intake sheet's reader and plan, strict side (hq card 42, round 5): a malformed file is refused whole and names the
 * row; control characters refuse a row and are never printed raw; a size limit; the plan is linear in the row count.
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
  parseCsv, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, mentionedNames, canLookUp, sizeProblem, visible, FILE_LIMITS,
} from '../lib/intake-report.mjs';

const SCRIPT = fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEADER = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
// A row of the sheet from {heading: value}; every other cell is blank.
const rowOf = (vals) => HEADER.map((h) => vals[h] ?? '');
const goodRow = (name, email, extra = {}) => rowOf({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'Engineer (1-5)': '3', 'Warrior (1-5)': '5', 'Artist (1-5)': '2',
  'What We Enjoyed': 'MADEUP enjoyed', ...extra,
});
const csv = (rows) => [HEADER, ...rows].map((r) => r.map(quote).join(',')).join('\n');
const rawCsv = (lines) => `${HEADER.join(',')}\n${lines.join('\n')}\n`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-strict-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
const runScript = (file) => spawnSync(process.execPath, [SCRIPT, '--file', file], { encoding: 'utf8', env: { PATH: process.env.PATH } });

// ---- fix 3: a strict reader ---------------------------------------------------------------------------------------

// The two-sibling sheet: row 2's last text cell opens a quote that is never closed; row 3 is the other sibling.
const SIBLINGS = rawCsv([
  'Nico Whitfield,,,,,,,,,1,MADEUP Nico focus,1,,1,,1,,MADEUP Nico enjoyed,,"Nico coach note starts here,dana@email.com,yes',
  'Reese Whitfield,,,,,,,,,1,MADEUP Reese private focus,1,,1,,1,,MADEUP Reese enjoyed,,"Reese coach note",dana@email.com,yes',
]);

test('a quoted cell that is never closed refuses the whole file and names the row (the two-sibling sheet)', () => {
  assert.throws(() => parseCsv(SIBLINGS), /Row 2:/);
  assert.throws(() => parseCsv('a,b\n1,"never closed\n2,3\n'), /Row 2: a quoted cell is never closed/);
  assert.throws(() => parseCsv('a,b\n1,2\n3,"x'), /Row 3: a quoted cell is never closed/);
});

test('a quote inside a cell that did not start with one is refused, naming the row', () => {
  assert.throws(() => parseCsv('a,b\n1,2\n3,x"y\n'), /Row 3: a quote inside a cell that did not start with one/);
  assert.throws(() => parseCsv('a,b\n1,2"\n'), /Row 2: a quote inside/);
});

test('text after a closing quote, before the next comma or the end of the row, is refused', () => {
  assert.throws(() => parseCsv('a,b\n"x"y,2\n'), /Row 2: text follows a closing quote/);
  assert.throws(() => parseCsv('a,b\n1,"x" \n'), /Row 2: text follows a closing quote/);
  assert.throws(() => parseCsv('a,b\n1,"x"""y"\n'), /Row 2: text follows a closing quote/);
  assert.deepEqual(parseCsv('a,b\n"x",""\n'), [['a', 'b'], ['x', '']]);
  assert.deepEqual(parseCsv('a,b\n1,"he said ""hi"""\n'), [['a', 'b'], ['1', 'he said "hi"']]);
});

test('a row with more cells than the header row is refused, naming the row; a shorter row is padded; empty rows are still skipped', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,2,3\n4,5\n'), [['a', 'b', 'c'], ['1', '2', '3'], ['4', '5', '']]);
  assert.throws(() => parseCsv('a,b\n1,2,3\n'), /Row 2: has 3 cells; the header row has 2/);
  assert.deepEqual(parseCsv('a,b\n1,2\n\n,\n\n'), [['a', 'b'], ['1', '2'], [''], ['', ''], ['']]);
});

test('the script refuses the two-sibling sheet whole, before any family is looked up or any target resolved', () => {
  const r = runScript(write('siblings.csv', SIBLINGS));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Nothing was read/);
  assert.match(r.stderr, /Row 2: /);
  assert.doesNotMatch(r.stdout, /Target:|Would write|Rows read/);
});

// ---- fix 4: control characters ------------------------------------------------------------------------------------

const planOf = async (rows, families = {}) => {
  const records = parseCsv(csv(rows));
  const { rows: read } = readRows(records, matchHeaders(records[0]).index);
  const lookups = await lookupReadyRows(read, async (email) => families[email] ?? { error: `no portal family for ${email}` });
  return { read, plan: buildPlan({ rows: read, lookups, stored: new Map() }) };
};
const ESC = '\u001b';
const FAM = { 'a@example.com': { household: { id: 'h1' }, athletes: [{ id: 'sage', name: 'Sage Parker' }] } };

test('a control character in the Name cell or the email cell refuses the row, and the row is not looked up', async () => {
  const asked = [];
  const read = readRows(parseCsv(csv([goodRow(`Sage Parker${ESC}[1A${ESC}[2K`, 'a@example.com'), goodRow('Sage Parker', `a@example.com${ESC}`)])), matchHeaders(HEADER).index).rows;
  assert.match(read[0].errors.join(';'), /Name holds a control character/);
  assert.match(read[1].errors.join(';'), /Parent Sign-in Email holds a control character/);
  assert.equal(canLookUp(read[0]), false);
  assert.equal(canLookUp(read[1]), false);
  const lookups = await lookupReadyRows(read, async (e) => { asked.push(e); return FAM[e] ?? { error: 'none' }; });
  assert.deepEqual(asked, []);
  assert.equal(lookups.size, 0);
});

test('a control character in any other cell of a ready row refuses it; a tab stays fine in a note; a row not ready is not read', () => {
  const index = matchHeaders(HEADER).index;
  const errs = (extra) => readRows(parseCsv(csv([goodRow('Sage Parker', 'a@example.com', extra)])), index).rows[0].errors.join(';');
  assert.match(errs({ 'Scientist Focus': `a${ESC}b` }), /Scientist focus holds a control character/);
  assert.match(errs({ 'Top Right (kg)': '3\u0007' }), /Top Right \(kg\) holds a control character/);
  assert.match(errs({ 'Coach Notes': 'x\u0007y' }), /Coach Notes holds a control character/);
  assert.match(errs({ 'Coach Notes': 'x\u009by' }), /Coach Notes holds a control character/);
  assert.match(errs({ 'Coach Notes': 'Ann\u202eBo' }), /Coach Notes holds a control character/);
  assert.match(errs({ 'Scientist Focus': 'a\u2067b' }), /Scientist focus holds a control character/);
  assert.equal(errs({ 'What We Enjoyed': 'line one\tline two' }), '');
  assert.equal(readRows(parseCsv(csv([goodRow('Sage Parker', 'a@example.com', { Ready: '', 'Scientist Focus': `a${ESC}b` })])), index).rows[0].errors.length, 0);
});

test('everything the plan prints that came from the sheet or a record is printed with control characters made visible', async () => {
  const fam = { 'a@example.com': { household: { id: 'h1' }, athletes: [{ id: 'reese', name: `Reese Whitfield${ESC}[1A` }] } };
  const { plan } = await planOf([goodRow('Reese Moon', 'a@example.com'), goodRow('Zed Q', `b${ESC}[2K@example.com`)], fam);
  const text = formatPlan(plan, { ignored: [`Top${ESC}[2K Right`], unknown: ['Shoe\u0007Size'], blank: 0 });
  assert.doesNotMatch(text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u);
  assert.match(text, /\\u001b/);
  assert.match(text, /Shoe\\u0007Size/);
  assert.match(text, /surname does not match/);
  assert.equal(visible(`a${ESC}[1Ab\nc\u202e`), 'a\\u001b[1Ab\\u000ac\\u202e');
});

// ---- fix 5: size and speed ----------------------------------------------------------------------------------------

test('sizeProblem: more than 2,000 data rows or more than 5 MB; the limits themselves are fine; empty rows do not count', () => {
  assert.equal(FILE_LIMITS.maxRows, 2000);
  assert.equal(FILE_LIMITS.maxBytes, 5 * 1024 * 1024);
  assert.equal(sizeProblem({ bytes: FILE_LIMITS.maxBytes }), null);
  assert.match(sizeProblem({ bytes: FILE_LIMITS.maxBytes + 1 }), /5 MB/);
  const recs = (n) => [['h'], ...Array.from({ length: n }, () => ['x']), [''], ['']];
  assert.equal(sizeProblem({ records: recs(2000) }), null);
  assert.match(sizeProblem({ records: recs(2001) }), /2,000 data rows/);
});

test('the script refuses a file of 2,001 data rows or of more than 5 MB, with a line saying so, before reading it row by row', () => {
  const many = write('many.csv', `${HEADER.join(',')}\n${Array.from({ length: 2001 }, (_, i) => `Kid${i}${','.repeat(HEADER.length - 1)}`).join('\n')}\n`);
  const a = runScript(many);
  assert.equal(a.status, 1);
  assert.match(a.stderr, /2,000 data rows/);
  assert.doesNotMatch(a.stdout, /Target:|Rows read/);
  const big = write('big.csv', 'a'.repeat(5 * 1024 * 1024 + 1));
  const b = runScript(big);
  assert.equal(b.status, 1);
  assert.match(b.stderr, /5 MB/);
  assert.doesNotMatch(b.stdout, /Target:|Rows read/);
});

const NAMES = (() => {
  const out = [];
  const cons = 'bcdfghjklmnprstvz';
  const vow = 'aeiou';
  for (const a of cons) for (const b of vow) for (const c of cons) for (const d of vow) out.push(`${a.toUpperCase()}${b}${c}${d}`);
  return out;
})();

test('2,000 made-up rows: the plan is built in well under a second, and finds the mentions the slow way found', async () => {
  const families = {};
  const rows = Array.from({ length: 2000 }, (_, i) => {
    const email = `p${i}@example.com`;
    families[email] = { household: { id: `h${i}`, name: 'Sample family' }, athletes: [{ id: `k${i}`, name: `${NAMES[i]} Sample` }] };
    return goodRow(`${NAMES[i]} Sample`, email, { 'What We Enjoyed': i === 7 ? `MADEUP played with ${NAMES[8]} and ${NAMES[1999]} today` : 'MADEUP enjoyed' });
  });
  const records = parseCsv(csv(rows));
  const { rows: read } = readRows(records, matchHeaders(records[0]).index);
  const lookups = await lookupReadyRows(read, async (email) => families[email]);
  const t0 = process.hrtime.bigint();
  const plan = buildPlan({ rows: read, lookups, stored: new Map() });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`# plan of 2,000 rows: ${ms.toFixed(0)} ms`);
  assert.equal(plan.accepted.length, 0);
  assert.equal(plan.held.length, 2000, "every matched row is held until confirmed");
  assert.ok(ms < 1000, `the plan took ${ms.toFixed(0)} ms`);
  const w = plan.warnings.find((x) => x.rowNumber === 9); // the row of NAMES[7]
  assert.deepEqual(w.names, [NAMES[8], NAMES[1999]]);
  assert.equal(plan.warnings.length, 1);
});

test('mentionedNames: the answers of the one-regex-per-name way: hyphens, punctuation, case, the row\'s own name, duplicates, an empty name', () => {
  const names = ['Ann', 'Anna', 'Mary-Jane', 'Jane', 'J.', 'ann', 'Zoe', ''];
  const row = (text, first) => ({ firstName: first, report: { focus: { a1: text, a2: null, a3: null, a4: null }, notes: { enjoyed: null, swing: null, coach: null }, writtenBy: null } });
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const slowWay = (text, first) => {
    const seen = new Set();
    return names.filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
      .filter((n) => n.toLowerCase() !== first.toLowerCase() && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, 'iu').test(text));
  };
  for (const [text, first] of [['Mary-Jane and anna', 'Zoe'], ['J. was here', 'Ann'], ['joanna', 'Zoe'], ['Ann Anna Zoe', 'Zoe'], ['(Jane)', 'Mary-Jane'], ['x J.y Zoe', 'Q']]) {
    assert.deepEqual(mentionedNames(row(text, first), names), slowWay(text, first), text);
  }
});
