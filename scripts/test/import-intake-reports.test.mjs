import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  COLUMNS, LIMITS, parseCsv, matchHeaders, readRows, firstNameOf, pickAthlete, mentionedNames, sameContent,
  buildPlan, formatPlan, reportDocument, buildReportWrites, parseImportArgs, REPORT_ID,
} from '../lib/intake-report.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const sheet = () => parseCsv(fs.readFileSync(FIXTURE, 'utf8'));

// The seed's made-up families, as the script's lookup would return them.
const WHIT = { id: 'whitfield', name: 'Whitfield family' };
const PARK = { id: 'parker', name: 'Parker family' };
const FAMILIES = {
  'dana@email.com': { household: WHIT, athletes: [{ id: 'jordan', name: 'Jordan Whitfield' }, { id: 'reese', name: 'Reese Whitfield' }, { id: 'nico', name: 'Nico Whitfield' }] },
  'sam.parker@example.com': { household: PARK, athletes: [{ id: 'sage-parker', name: 'Sage Parker' }] },
};
function lookupsFor(rows, families = FAMILIES) {
  const out = new Map();
  for (const r of rows.filter((x) => x.ready && !x.errors.length)) {
    const fam = families[r.email];
    if (!fam) { out.set(r.rowNumber, { error: `no portal family for ${r.email}` }); continue; }
    const pick = pickAthlete(fam.athletes, r.firstName);
    out.set(r.rowNumber, pick.error ? { error: pick.error } : { athlete: pick.athlete, household: fam.household });
  }
  return out;
}
const CONTENT_OF_JORDAN = { ratings: { a1: 1, a2: 1, a3: 1, a4: 1 }, focus: { a1: null, a2: null, a3: null, a4: null }, notes: { enjoyed: null, swing: null, coach: null }, predictedSpeed: 80, powerScore: 200, writtenBy: null };
const STORED = () => new Map([['jordan', { ...CONTENT_OF_JORDAN, status: 'released' }], ['sage-parker', { ...CONTENT_OF_JORDAN, status: 'hidden' }]]);
const fixturePlan = (extra = {}) => {
  const recs = sheet();
  const heads = matchHeaders(recs[0]);
  const { rows } = readRows(recs, heads.index);
  return { rows, heads, plan: buildPlan({ rows, lookups: lookupsFor(rows), stored: STORED(), ...extra }) };
};
const reasonsOf = (plan, n) => plan.refusals.find((f) => f.rowNumber === n)?.reasons.join('; ') ?? null;
const rowOf = (rows, pred) => rows.find(pred).rowNumber;

test('parseCsv: byte-order mark, CRLF and LF, quoted commas, quotes and line breaks, empty trailing rows', () => {
  const text = '﻿a,b,c\r\n1,"x, y","say ""hi"""\r\n"two\nlines",,z\n\n,,\n';
  const rows = parseCsv(text);
  assert.deepEqual(rows[0], ['a', 'b', 'c']);
  assert.deepEqual(rows[1], ['1', 'x, y', 'say "hi"']);
  assert.deepEqual(rows[2], ['two\nlines', '', 'z']);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,"b\r\nc"\r\n'), [['a', 'b\r\nc']]);
});

test('matchHeaders: the sheet matches; case and spacing are forgiven; the six test columns are listed once as ignored', () => {
  const heads = matchHeaders(sheet()[0]);
  assert.equal(heads.error, undefined);
  assert.equal(heads.ignored.length, 6);
  assert.deepEqual(heads.unknown, []);
  assert.equal(COLUMNS.filter((c) => c.required).length, 16); // Name, email, Ready + the thirteen report columns
  const loose = sheet()[0].map((h) => `  ${h.toUpperCase().replace(/ /g, '  ')} `);
  assert.equal(matchHeaders(loose).error, undefined);
  assert.ok('writtenBy' in matchHeaders([...sheet()[0], 'Written by']).index);
  assert.ok(!('writtenBy' in heads.index), 'Written by is optional');
});

test('matchHeaders: a missing required heading refuses the whole file and names each one; extras are listed once; a doubled heading is refused', () => {
  const head = sheet()[0].filter((h) => h !== 'Power Score' && h !== 'Ready');
  const m = matchHeaders([...head, 'Shoe Size']);
  assert.match(m.error, /no "Power Score" column/);
  assert.match(m.error, /no "Ready" column/);
  assert.deepEqual(m.unknown, ['Shoe Size']);
  assert.match(matchHeaders([...sheet()[0], 'ready']).error, /"Ready" appears twice/);
});

test('every required heading is matched to a distinct column', () => {
  assert.equal(new Set(COLUMNS.map((c) => c.key)).size, COLUMNS.length);
  assert.deepEqual(matchHeaders(COLUMNS.map((c) => c.heading)).ignored, []);
});

test('firstNameOf: the first word of the Name cell, a first name and an initial included', () => {
  assert.equal(firstNameOf('Sage P.'), 'Sage');
  assert.equal(firstNameOf('  Nico   Whitfield '), 'Nico');
  assert.equal(firstNameOf(''), '');
});

test('the sample sheet: counts, the first-name-and-initial row, empty rows skipped, the line break kept', () => {
  const { rows } = fixturePlan();
  const recs = sheet();
  const parsed = readRows(recs, matchHeaders(recs[0]).index);
  assert.equal(parsed.blank, 2); // an empty line and a row of bare commas
  assert.equal(rows.filter((r) => r.ready).length, rows.length - 1);
  const sage = rows.find((r) => r.name === 'Sage P.');
  assert.equal(sage.firstName, 'Sage');
  assert.equal(sage.report.predictedSpeed, null);
  const nico = rows[0];
  assert.match(nico.report.notes.enjoyed, /a comma, a "quote" and\na line break/);
});

test('every refusal of B.5, by name, from the sample sheet', () => {
  const { rows, plan } = fixturePlan();
  const find = (pred) => reasonsOf(plan, rowOf(rows, pred));
  const nicoRows = rows.filter((r) => r.name === 'Nico Whitfield');
  assert.match(reasonsOf(plan, nicoRows.find((r) => r.email === 'not an email').rowNumber), /not an email/);
  assert.match(reasonsOf(plan, nicoRows.find((r) => r.email === 'nobody@example.com').rowNumber), /no portal family for nobody@example.com/);
  assert.match(find((r) => r.name === 'Zoe Whitfield'), /no athlete in the family is called "Zoe"/);
  const msgs = (pred) => rows.filter(pred).map((r) => r.errors.join('; '));
  assert.equal(rows.filter((r) => r.errors.some((e) => /Scientist rating is not a whole number from 1 to 5/.test(e))).length, 3);
  assert.equal(msgs((r) => r.errors.some((e) => /Scientist focus is 121 characters; the limit is 120/.test(e))).length, 1);
  assert.equal(msgs((r) => r.errors.some((e) => /What We Enjoyed is 601 characters; the limit is 600/.test(e))).length, 1);
  assert.equal(msgs((r) => r.errors.some((e) => /Scientist focus holds a control character/.test(e))).length, 1);
  assert.equal(msgs((r) => r.errors.some((e) => /Predicted CHS is not a number from 20 to 200/.test(e))).length, 2); // 0 and n/a
  assert.equal(msgs((r) => r.errors.some((e) => /Power Score is not a number/.test(e))).length, 1); // "350 pts"
  assert.equal(msgs((r) => r.errors.some((e) => /nothing written at all/.test(e))).length, 1);
  assert.equal(msgs((r) => r.errors.some((e) => /Name cell is empty/.test(e))).length, 1);
  // The same athlete twice: both refused.
  const reese = rows.filter((r) => r.firstName === 'Reese').map((r) => reasonsOf(plan, r.rowNumber));
  assert.equal(reese.length, 2);
  for (const m of reese) assert.match(m, /are the same athlete \(reese\); neither is written/);
  // A released report that differs: refused, pull it back first.
  assert.match(find((r) => r.name === 'Jordan Whitfield' && r.ready), /already released and the sheet differs; pull it back first/);
  assert.equal(plan.notReady, 1);
});

test('what the sample sheet accepts: a new report, a replacement of the unreleased one, nothing else', () => {
  const { plan } = fixturePlan();
  assert.deepEqual(plan.accepted.map((a) => [a.athlete.id, a.kind]).sort(), [['nico', 'new'], ['sage-parker', 'replace']]);
  assert.equal(plan.unchanged.length, 0);
});

test('a more-than-one match is refused', () => {
  assert.match(pickAthlete([{ id: 'a', name: 'Sam Lee' }, { id: 'b', name: 'sam Ng' }], ' SAM ').error, /more than one athlete/);
  assert.equal(pickAthlete([{ id: 'a', name: 'Sam Lee' }], 'sam').athlete.id, 'a');
  assert.equal(pickAthlete([{ id: 'a', name: 'Samantha Lee' }], 'sam').error !== undefined, true, 'a prefix is not a match');
});

test('a test family is refused unless --allow-test-family', () => {
  const recs = sheet();
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  const fams = { ...FAMILIES, 'sam.parker@example.com': { household: { ...PARK, test: true }, athletes: FAMILIES['sam.parker@example.com'].athletes } };
  const lookups = lookupsFor(rows, fams);
  const refused = buildPlan({ rows, lookups, stored: STORED() });
  assert.match(reasonsOf(refused, rowOf(rows, (r) => r.name === 'Sage P.')), /test family/);
  const allowed = buildPlan({ rows, lookups, stored: STORED(), allowTestFamily: true });
  assert.ok(allowed.accepted.some((a) => a.athlete.id === 'sage-parker'));
  const athleteTest = { ...FAMILIES, 'sam.parker@example.com': { household: PARK, athletes: [{ id: 'sage-parker', name: 'Sage Parker', test: true }] } };
  assert.match(reasonsOf(buildPlan({ rows, lookups: lookupsFor(rows, athleteTest), stored: STORED() }), rowOf(rows, (r) => r.name === 'Sage P.')), /test family/);
});

test('the warning: a row whose text holds the first name of another athlete in the file (whole word, any case)', () => {
  const { rows, plan } = fixturePlan();
  const sage = rowOf(rows, (r) => r.name === 'Sage P.');
  assert.deepEqual(plan.warnings, [{ rowNumber: sage, names: ['Nico'] }]);
  const row = { firstName: 'Ava', report: { focus: { a1: 'works with MAX a lot', a2: null, a3: null, a4: null }, notes: { enjoyed: 'Maxine was there', swing: null, coach: null }, writtenBy: null } };
  assert.deepEqual(mentionedNames(row, ['Max', 'Maxine', 'Ava']), ['Max', 'Maxine']);
  assert.deepEqual(mentionedNames({ ...row, report: { ...row.report, focus: { a1: 'Maximum effort' } } }, ['Max']), []);
  assert.deepEqual(mentionedNames({ firstName: 'Ava', report: { focus: {}, notes: { enjoyed: 'Ava did well' } } }, ['Ava']), []);
});

test('an identical ready row is unchanged (counted, not written, not a refusal), released or hidden; a differing one is not', () => {
  const recs = sheet();
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  const sage = rows.find((r) => r.name === 'Sage P.');
  const stored = new Map([['sage-parker', { ...sage.report, status: 'released' }]]);
  const plan = buildPlan({ rows: [sage], lookups: lookupsFor([sage]), stored });
  assert.deepEqual([plan.accepted.length, plan.unchanged.length, plan.refusals.length], [0, 1, 0]);
  const hidden = buildPlan({ rows: [sage], lookups: lookupsFor([sage]), stored: new Map([['sage-parker', { ...sage.report, status: 'hidden' }]]) });
  assert.equal(hidden.unchanged.length, 1);
  assert.ok(sameContent(sage.report, { ...sage.report }));
  assert.ok(!sameContent(sage.report, { ...sage.report, powerScore: 1 }));
});

test('the plan holds no rating, note or number, only names and counts', () => {
  const { plan, heads } = fixturePlan();
  const text = formatPlan(plan, { ignored: heads.ignored, unknown: heads.unknown, blank: 2 });
  assert.doesNotMatch(text, /SAMPLE|a comma|line break/);
  assert.doesNotMatch(text, /\b(88|90\.5|95|350|300)\b/);
  assert.match(text, /row 2 {2}sheet "Nico" {2}athlete Nico W\. {2}new/);
  assert.match(text, /row 3 {2}sheet "Sage" {2}athlete Sage P\. {2}replaces the unreleased report/);
  assert.match(text, /Ignored \(test columns, not imported\): Top Right \(kg\)/);
  assert.match(text, /Totals: 2 to write, 0 unchanged, \d+ refused, 1 warnings, 1 not ready\./);
});

test('writes: hidden only, a released report is never in the list, importedAt is the server time, each under its read', () => {
  const { plan } = fixturePlan();
  const ctx = { docName: (c, id) => `${c}/${id}`, fsFields: (o) => o, updateTimes: new Map([['nico', null], ['sage-parker', '2026-11-30T10:00:00Z']]) };
  const writes = buildReportWrites(plan.accepted, ctx);
  assert.deepEqual(writes.map((w) => w.athleteId).sort(), ['nico', 'sage-parker']);
  assert.ok(!writes.some((w) => w.athleteId === 'jordan'), 'jordan is released and differs: never written');
  for (const { write } of writes) {
    assert.equal(write.update.fields.status, 'hidden');
    assert.equal(write.update.fields.releasedAt, null);
    assert.equal(write.update.fields.releasedBy, null);
    assert.ok(!('importedAt' in write.update.fields));
    assert.deepEqual(write.updateTransforms, [{ fieldPath: 'importedAt', setToServerValue: 'REQUEST_TIME' }]);
  }
  assert.deepEqual(writes.find((w) => w.athleteId === 'nico').write.currentDocument, { exists: false });
  assert.deepEqual(writes.find((w) => w.athleteId === 'sage-parker').write.currentDocument, { updateTime: '2026-11-30T10:00:00Z' });
  assert.equal(writes[0].write.update.name, `athletes/${writes[0].athleteId}/seasonReports/${REPORT_ID}`);
  assert.equal(reportDocument('x', accepted0().row.report).status, 'hidden');
  function accepted0() { return plan.accepted[0]; }
});

test('the limits block: the scale and the caps', () => {
  assert.deepEqual([LIMITS.ratingMin, LIMITS.ratingMax, LIMITS.focusMax, LIMITS.noteMax, LIMITS.writerMax], [1, 5, 120, 600, 40]);
  assert.deepEqual([LIMITS.speedMin, LIMITS.speedMax, LIMITS.powerMin, LIMITS.powerMax], [20, 200, 0, 9999]);
});

test('a writer name over 40 characters, and one with a line break, are refused; blank is "not written"', () => {
  const heads = [...sheet()[0], 'Written by'];
  const base = sheet()[1];
  const mk = (w) => readRows([heads, [...base, w]], matchHeaders(heads).index).rows[0];
  assert.match(mk('x'.repeat(41)).errors.join(), /Written by is 41 characters; the limit is 40/);
  assert.match(mk('A\nB').errors.join(), /Written by holds a control character/);
  assert.deepEqual(mk('').errors, []);
  assert.equal(mk('').report.writtenBy, null);
  assert.equal(mk(' Sam ').report.writtenBy, 'Sam');
});

test('Ready: yes, y, true and x, any case; anything else is not ready', () => {
  const heads = sheet()[0];
  const base = sheet()[1];
  const at = heads.indexOf('Ready');
  const ready = (v) => readRows([heads, base.map((c, i) => (i === at ? v : c))], matchHeaders(heads).index).rows[0].ready;
  for (const v of ['yes', 'Y', 'TRUE', ' x ']) assert.equal(ready(v), true, v);
  for (const v of ['no', '', 'maybe', '1']) assert.equal(ready(v), false, v);
});

test('parseImportArgs: --file needed, without --yes it is only a plan, unknown flags and --dry-run refused', () => {
  assert.deepEqual(parseImportArgs(['--file', 'a.csv']), { file: 'a.csv', prod: false, allowTestFamily: false, yes: false });
  assert.deepEqual(parseImportArgs(['--file', 'a.csv', '--prod', '--allow-test-family', '--yes']), { file: 'a.csv', prod: true, allowTestFamily: true, yes: true });
  assert.match(parseImportArgs([]).error, /--file/);
  assert.match(parseImportArgs(['--file']).error, /needs a value/);
  assert.match(parseImportArgs(['--file', 'a', '--file', 'b']).error, /only once/);
  assert.match(parseImportArgs(['--file', 'a', '--dry-run']).error, /Unknown argument: --dry-run/);
});
