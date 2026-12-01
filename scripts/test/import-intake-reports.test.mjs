import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  COLUMNS, LIMITS, parseCsv, matchHeaders, readRows, firstNameOf, pickAthlete, mentionedNames, sameContent, canLookUp, lookupRow, lookupReadyRows, nameGrade,
  buildPlan, formatPlan, reportDocument, buildReportWrites, parseImportArgs, REPORT_ID,
} from '../lib/intake-report.mjs';
import { confirmWords, parseConfirmFile } from '../lib/intake-match.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const sheet = () => parseCsv(fs.readFileSync(FIXTURE, 'utf8'));

// The seed's made-up families, as the script's lookup would return them.
const WHIT = { id: 'whitfield', name: 'Whitfield family', guardian: { name: 'Dana Whitfield' } };
const PARK = { id: 'parker', name: 'Parker family', guardian: { name: 'Sam Parker' } };
const FAMILIES = {
  'dana@email.com': { household: WHIT, athletes: [{ id: 'jordan', name: 'Jordan Whitfield' }, { id: 'reese', name: 'Reese Whitfield' }, { id: 'nico', name: 'Nico Whitfield' }] },
  'sam.parker@example.com': { household: PARK, athletes: [{ id: 'sage-parker', name: 'Sage Parker' }] },
  'ren.moore@example.com': { household: { id: 'moore', name: 'Moore family', guardian: { name: 'Ren Moore' } }, athletes: [{ id: 'ellis-moore', name: 'Ellis Moore' }, { id: 'ellis-hale', name: 'Ellis Hale' }, { id: 'wren-moore', name: 'Wren Moore' }, { id: 'rae-moore', name: 'Rae Moore' }, { id: 'tate-moore', name: 'Tate Moore' }, { id: 'max-moore', name: 'Max Moore Jr' }, { id: 'pia-moore', name: 'Pia' }, { id: 'kit-moore', name: 'Kit Moore' }] },
  'wren.moore@example.com': { error: 'no parent account for wren.moore@example.com' },
  'kai.lund@example.com': { household: { id: 'lund', name: 'Lund family', test: true }, athletes: [{ id: 'ivy-lund', name: 'Ivy Lund' }] },
};
// The script's own lookup (lookupReadyRows), with a family finder that answers from the made-up families above.
const finderOf = (families, asked = []) => async (email) => { asked.push(email); return families[email] ?? { error: `no portal family for ${email}` }; };
const lookupsFor = (rows, families = FAMILIES) => lookupReadyRows(rows, finderOf(families));
const CONTENT_OF_JORDAN = { ratings: { a1: 1, a2: 1, a3: 1, a4: 1 }, focus: { a1: null, a2: null, a3: null, a4: null }, notes: { enjoyed: null, swing: null, coach: null }, predictedSpeed: 80, powerScore: 200, writtenBy: null };
const STORED = () => new Map([['jordan', { ...CONTENT_OF_JORDAN, status: 'released' }], ['sage-parker', { ...CONTENT_OF_JORDAN, status: 'hidden', importedAt: '2026-12-03T20:14:00Z' }]]);
const fixturePlan = async (extra = {}) => {
  const recs = sheet();
  const heads = matchHeaders(recs[0]);
  const { rows } = readRows(recs, heads.index);
  return { rows, heads, plan: buildPlan({ rows, lookups: await lookupsFor(rows), stored: STORED(), ...extra }) };
};
// The words the plan prints under a held row of the sample sheet.
// The made-up confirmations file of the sample sheet (nico, rae-moore, sage-parker and pia-moore).
const CONFIRMED = parseConfirmFile(fs.readFileSync(fileURLToPath(new URL('../fixtures/intake-confirmations-sample.txt', import.meta.url)), 'utf8')).confirm;
const SAGE_WORDS = confirmWords('sage-parker', 'Sage P.', 'sam.parker@example.com');
const PIA_WORDS = confirmWords('pia-moore', 'Pia Vega', 'ren.moore@example.com');
const reasonsOf = (plan, n) => plan.refusals.find((f) => f.rowNumber === n)?.reasons.join('; ') ?? null;
const rowOf = (rows, pred) => rows.find(pred).rowNumber;

test('parseCsv: byte-order mark, CRLF and LF, quoted commas, quotes and line breaks, empty trailing rows', () => {
  const text = '\uFEFFa,b,c\r\n1,"x, y","say ""hi"""\r\n"two\nlines",,z\n\n,,\n';
  const rows = parseCsv(text);
  assert.deepEqual(rows[0], ['a', 'b', 'c']);
  assert.deepEqual(rows[1], ['1', 'x, y', 'say "hi"']);
  assert.deepEqual(rows[2], ['two\nlines', '', 'z']);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,"b\r\nc"\r\n'), [['a', 'b\nc']]);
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

test('the sample sheet: counts, the first-name-and-initial row, empty rows skipped, the note kept on one line', async () => {
  const { rows } = await fixturePlan();
  const recs = sheet();
  const parsed = readRows(recs, matchHeaders(recs[0]).index);
  assert.equal(parsed.blank, 2); // an empty line and a row of bare commas
  assert.equal(rows.filter((r) => r.ready).length, rows.length - 1);
  const sage = rows.find((r) => r.name === 'Sage P.');
  assert.equal(sage.firstName, 'Sage');
  assert.equal(sage.report.predictedSpeed, null);
  const nico = rows[0];
  assert.equal(nico.report.notes.enjoyed, 'SAMPLE note, with a comma and a "quote"');
});

test('every refusal of B.5, by name, from the sample sheet', async () => {
  const { rows, plan } = await fixturePlan();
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
  assert.equal(reese.length, 3, 'Reese Whitfield, Reese W and Reese Q.');
  for (const m of reese) assert.match(m, /rows 5 and 6 and 31 are the same athlete \(reese\); none of them is written/);
  assert.match(find((r) => r.name === 'Reese Q.'), /initial "Q" for the surname, which is not the first letter of the athlete's surname/);
  // A released report that differs: refused, pull it back first.
  assert.match(find((r) => r.name === 'Jordan Whitfield' && r.ready), /already released and the sheet differs; pull it back first/);
  assert.equal(plan.notReady, 1);
  // The rows added in round 3, each by its own reason (fixes 3 and 5).
  assert.match(find((r) => r.name === 'Ellis Moore'), /more than one athlete in the family is called "Ellis"/);
  assert.match(find((r) => r.name === 'Ivy Lund'), /this is a test family \(pass --allow-test-family to import it\)/);
  assert.equal(find((r) => r.name === 'Wren Fox'), "the sheet's surname does not match the athlete found for this email");
  assert.match(formatPlan(plan), /row \d+: the sheet's surname does not match the athlete found for this email \(sheet "Wren Fox", athlete Wren Moore, Moore family\)/);
  for (const name of ['Ellis Moore', 'Ivy Lund', 'Wren Fox']) assert.equal(find((r) => r.name === name).split(';').length, 1, `${name} shows one reason only`);
  const held = (name) => plan.held.find((h) => h.row.rowNumber === rowOf(rows, (r) => r.name === name));
  assert.match(held('Tate Quinn Moore').why, /rest of the name differs/);
  assert.match(held('Max Jr').why, /only a suffix where the surname should be/);
  assert.match(held('Pia Vega').why, /record has no surname, so the sheet's surname "Vega" could not be checked/);
  assert.match(held('Kit').why, /no surname, so only the first name was matched/);
  assert.match(held('Sage P.').why, /only the initial "P"/);
  assert.equal(held('Wren Moore'), undefined, 'a child login gives no family: refused, not held');
  assert.match(find((r) => r.name === 'Wren Moore'), /no parent account for wren\.moore@example\.com/);
  assert.equal(find((r) => r.name === 'Tate Quinn Moore'), null, 'a middle name on the sheet only is held, not refused');
  assert.equal(find((r) => r.name === 'Rae Moore'), null, 'a whole name that is the whole name on the portal is neither refused nor held');
  assert.equal(find((r) => r.name === 'Pia Vega'), null, 'a record with one name is held, not refused');
});

test('what the sample sheet writes: nothing without confirmations; with the confirmations file, only the rows it names', async () => {
  const { plan } = await fixturePlan();
  assert.deepEqual(plan.accepted, [], 'no row is written because its name matched');
  assert.deepEqual(plan.held.map((h) => [h.athlete.id, h.kind]).sort(), [['kit-moore', 'new'], ['max-moore', 'new'], ['nico', 'new'], ['pia-moore', 'new'], ['rae-moore', 'new'], ['sage-parker', 'replace'], ['tate-moore', 'new']]);
  assert.equal(plan.unchanged.length, 0);
  const given = (await fixturePlan({ confirm: new Set(CONFIRMED) })).plan;
  assert.deepEqual(given.accepted.map((a) => [a.athlete.id, a.kind]).sort(), [['nico', 'new'], ['pia-moore', 'new'], ['rae-moore', 'new'], ['sage-parker', 'replace']]);
  assert.deepEqual(given.unusedConfirms, []);
  assert.equal(given.held.filter((h) => !h.confirmed).length, 3);
});

test('a more-than-one match is refused', () => {
  assert.match(pickAthlete([{ id: 'a', name: 'Sam Lee' }, { id: 'b', name: 'sam Ng' }], ' SAM ').error, /more than one athlete/);
  assert.equal(pickAthlete([{ id: 'a', name: 'Sam Lee' }], 'sam').athlete.id, 'a');
  assert.equal(pickAthlete([{ id: 'a', name: 'Samantha Lee' }], 'sam').error !== undefined, true, 'a prefix is not a match');
});

test('a test family is refused unless --allow-test-family', async () => {
  const recs = sheet();
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  const fams = { ...FAMILIES, 'sam.parker@example.com': { household: { ...PARK, test: true }, athletes: FAMILIES['sam.parker@example.com'].athletes } };
  const lookups = await lookupsFor(rows, fams);
  const refused = buildPlan({ rows, lookups, stored: STORED() });
  assert.match(reasonsOf(refused, rowOf(rows, (r) => r.name === 'Sage P.')), /test family/);
  const allowed = buildPlan({ rows, lookups, stored: STORED(), allowTestFamily: true });
  assert.ok(allowed.held.some((h) => h.athlete.id === 'sage-parker'), 'a test family allowed is still held on the first name');
  assert.ok(buildPlan({ rows, lookups, stored: STORED(), allowTestFamily: true, confirm: new Set([SAGE_WORDS]) }).accepted.some((a) => a.athlete.id === 'sage-parker'));
  const athleteTest = { ...FAMILIES, 'sam.parker@example.com': { household: PARK, athletes: [{ id: 'sage-parker', name: 'Sage Parker', test: true }] } };
  assert.match(reasonsOf(buildPlan({ rows, lookups: await lookupsFor(rows, athleteTest), stored: STORED() }), rowOf(rows, (r) => r.name === 'Sage P.')), /test family/);
});

test('the warning: a row whose text holds the first name of another athlete in the file (whole word, any case)', async () => {
  const { rows, plan } = await fixturePlan();
  const sage = rowOf(rows, (r) => r.name === 'Sage P.');
  assert.deepEqual(plan.warnings.find((w) => w.rowNumber === sage), { rowNumber: sage, names: ['Nico'] });
  const row = { firstName: 'Ava', report: { focus: { a1: 'works with MAX a lot', a2: null, a3: null, a4: null }, notes: { enjoyed: 'Maxine was there', swing: null, coach: null }, writtenBy: null } };
  assert.deepEqual(mentionedNames(row, ['Max', 'Maxine', 'Ava']), ['Max', 'Maxine']);
  assert.deepEqual(mentionedNames({ firstName: 'Ava', report: { focus: { a1: 'Sky and SKY' }, notes: {}, writtenBy: null } }, ['Sky', 'SKY', 'sky']), ['Sky'], 'one name is listed once, whatever the case it was typed in');
  assert.deepEqual(mentionedNames({ ...row, report: { ...row.report, focus: { a1: 'Maximum effort' } } }, ['Max']), []);
  assert.deepEqual(mentionedNames({ firstName: 'Ava', report: { focus: {}, notes: { enjoyed: 'Ava did well' } } }, ['Ava']), []);
});

test('an identical ready row is unchanged (counted, not written, not a refusal), released or hidden; a differing one is not', async () => {
  const recs = sheet();
  const { rows } = readRows(recs, matchHeaders(recs[0]).index);
  const sage = rows.find((r) => r.name === 'Sage P.');
  const stored = new Map([['sage-parker', { ...sage.report, status: 'released' }]]);
  const plan = buildPlan({ rows: [sage], lookups: await lookupsFor([sage]), stored });
  assert.deepEqual([plan.accepted.length, plan.unchanged.length, plan.refusals.length], [0, 1, 0]);
  const hidden = buildPlan({ rows: [sage], lookups: await lookupsFor([sage]), stored: new Map([['sage-parker', { ...sage.report, status: 'hidden', importedAt: '2026-12-03T20:14:00Z' }]]) });
  assert.equal(hidden.unchanged.length, 1);
  assert.ok(sameContent(sage.report, { ...sage.report }));
  assert.ok(!sameContent(sage.report, { ...sage.report, powerScore: 1 }));
});

test('the plan holds no rating, note or number, only names and counts', async () => {
  const { plan, heads } = await fixturePlan();
  const text = formatPlan(plan, { ignored: heads.ignored, unknown: heads.unknown, blank: 2 });
  assert.doesNotMatch(text, /SAMPLE|a comma|line break/);
  assert.doesNotMatch(text, /\b(88|90\.5|95|350|300)\b/);
  assert.match(text, /row 2 {2}sheet "Nico Whitfield" {2}athlete Nico Whitfield {2}guardian Dana Whitfield {2}would be a new report {2}the sheet's name is the portal's whole name and its surname is the family's; family surname: whitfield/);
  assert.ok(text.includes(`\n  row 3  sheet "Sage P."  athlete Sage Parker  guardian Sam Parker  would replace the unreleased report  the Name cell gives only the initial "P" for the surname; family surname: parker\n    ${SAGE_WORDS}  # row 3: "Sage P." is Sage Parker (guardian Sam Parker)\n`));
  assert.match(text, /Ignored \(test columns, not imported\): Top Right \(kg\)/);
  assert.match(text, /Totals: 0 confirmed, to be written; 7 held, waiting for confirmation; \d+ refused; 0 unchanged; 1 warnings; 1 not ready\./);
});

test('writes: hidden only, a released report is never in the list, importedAt is the server time, each under its read', async () => {
  const { plan } = await fixturePlan({ confirm: new Set(CONFIRMED) });
  const ctx = { docName: (c, id) => `${c}/${id}`, fsFields: (o) => o, updateTimes: new Map([['nico', null], ['sage-parker', '2026-11-30T10:00:00Z'], ['rae-moore', null], ['pia-moore', null]]) };
  const writes = buildReportWrites(plan.accepted, ctx);
  assert.deepEqual(writes.map((w) => w.athleteId).sort(), ['nico', 'pia-moore', 'rae-moore', 'sage-parker']);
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
  assert.deepEqual([LIMITS.speedMin, LIMITS.speedMax, LIMITS.powerMin, LIMITS.powerMax], [20, 200, 1, 9999]);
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
  assert.deepEqual(parseImportArgs(['--file', 'a.csv']), { file: 'a.csv', confirmFile: null, confirm: [], prod: false, allowTestFamily: false, yes: false });
  assert.deepEqual(parseImportArgs(['--file', 'a.csv', '--prod', '--allow-test-family', '--yes']), { file: 'a.csv', confirmFile: null, confirm: [], prod: true, allowTestFamily: true, yes: true });
  assert.equal(parseImportArgs(['--file', 'a.csv', '--confirm-file', 'mine.txt']).confirmFile, 'mine.txt');
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm-file', 'a', '--confirm-file', 'b']).error, /only once/);
  assert.match(parseImportArgs([]).error, /--file/);
  assert.match(parseImportArgs(['--file']).error, /needs a value/);
  assert.match(parseImportArgs(['--file', 'a', '--file', 'b']).error, /only once/);
  assert.match(parseImportArgs(['--file', 'a', '--dry-run']).error, /Unknown argument: --dry-run/);
});

// ---- card 42 round 2: the surname, the duplicate pair, the power score, the name warning --------------------------

const SKY = { household: { id: 'field', name: 'Field family' }, athletes: [{ id: 'sky-field', name: 'Sky Field' }, { id: 'moss', name: 'Moss Field' }] };
const skyRows = (cells) => {
  const heads = sheet()[0];
  const base = sheet()[1];
  const set = (rec, h, v) => rec.map((c, i) => (i === heads.indexOf(h) ? v : c));
  const recs = [heads, ...cells.map((c) => {
    let rec = set(base, 'Name', c.name ?? 'Sky Field');
    rec = set(rec, 'Parent Sign-in Email', c.email ?? 'field@example.com');
    rec = set(rec, 'Ready', 'yes');
    if (c.rating != null) rec = set(rec, 'Scientist (1-5)', c.rating);
    return rec;
  })];
  return readRows(recs, matchHeaders(heads).index).rows;
};
const planOf = async (rows, families = { 'field@example.com': SKY }, stored = new Map()) => buildPlan({ rows, lookups: await lookupsFor(rows, families), stored });

test('nameGrade: the same whole name, capitals and extra spaces and surrounding punctuation ignored, is verified', () => {
  for (const cell of ['Sky Field', '  sky   FIELD  ', 'Sky Field,']) assert.equal(nameGrade(cell, 'Sky Field', 'field').grade, 'verified', cell);
  assert.equal(nameGrade('Sky Lee Field', 'Sky Field').grade, 'held', 'a middle name on one side only is held');
  assert.equal(nameGrade('Sky Field Lee', 'Sky Field').grade, 'refused', 'a last word that is another surname is refused');
});

test('nameGrade: a different surname is refused; an initial (agreeing or not), a one-word cell and a record with no surname are held', () => {
  for (const cell of ['Sky Moon', 'Sky Fi']) assert.equal(nameGrade(cell, 'Sky Field').grade, 'refused', cell);
  for (const cell of ['Sky F', 'Sky F.', 'SKY f.', 'Sky', '  Sky ', 'Sky .']) assert.equal(nameGrade(cell, 'Sky Field').grade, 'held', cell);
  for (const cell of ['Sky M', 'Sky M.']) assert.equal(nameGrade(cell, 'Sky Field').grade, 'refused', `${cell}: an initial that is not the first letter of the surname`);
  assert.equal(nameGrade('Sky Field', 'Sky').grade, 'held');
  assert.equal(nameGrade('Sky Field', '').grade, 'held');
});

test('the plan: a sheet whose surname contradicts the athlete is refused with both names; an initial is held and printed with the athlete\'s full name', async () => {
  const rows = skyRows([{ name: 'Sky Moon' }, { name: 'Moss F.', email: 'field@example.com' }]);
  const plan = await planOf(rows);
  assert.deepEqual(plan.accepted.map((a) => a.athlete.id), []);
  assert.deepEqual(plan.held.map((h) => h.athlete.id), ['moss']);
  assert.equal(plan.refusals.length, 1);
  assert.match(formatPlan(plan), /the sheet's surname does not match the athlete found for this email \(sheet "Sky Moon", athlete Sky Field, /);
  const text = formatPlan(plan);
  assert.match(text, /row 3 {2}sheet "Moss F\." {2}athlete Moss Field {2}guardian none on record {2}would be a new report {2}/);
  assert.match(text, /row 2: the sheet's surname does not match/);
});

test('the plan: a one-word cell and an athlete record with no surname are held, with no first-name-only warning; a full name is neither', async () => {
  const one = await planOf(skyRows([{ name: 'Sky' }]));
  assert.equal(one.accepted.length, 0);
  assert.equal(one.held.length, 1);
  assert.deepEqual(one.warnings, []);
  const noSurname = await planOf(skyRows([{ name: 'Sky Moon' }]), { 'field@example.com': { household: SKY.household, athletes: [{ id: 'sky-x', name: 'Sky' }] } });
  assert.equal(noSurname.accepted.length, 0);
  assert.match(noSurname.held[0].why, /record has no surname, so the sheet's surname "Moon" could not be checked/);
  assert.deepEqual((await planOf(skyRows([{ name: 'Sky Field' }]))).warnings, []);
  assert.equal((await planOf(skyRows([{ name: 'Sky Field' }]))).held.length, 1, 'a full name is held too: only a confirmation writes it');
});

test('a row refused for a parse problem still counts as the same athlete: both rows of the pair are refused, and the bad one lists both reasons', async () => {
  const rows = skyRows([{ name: 'Sky Field', rating: '9' }, { name: 'Sky F.' }]);
  assert.ok(rows.every(canLookUp), 'a row with a rating problem is still looked up');
  const plan = await planOf(rows);
  assert.equal(plan.accepted.length, 0, 'the good row is not written to the child alone');
  assert.equal(plan.refusals.length, 2);
  const bad = plan.refusals.find((f) => f.rowNumber === 2).reasons.join('; ');
  assert.match(bad, /Scientist rating is not a whole number/);
  assert.match(bad, /rows 2 and 3 are the same athlete \(sky-field\); neither is written/);
  assert.match(plan.refusals.find((f) => f.rowNumber === 3).reasons.join('; '), /rows 2 and 3 are the same athlete/);
});

test('canLookUp: a ready row with a first name and an email is looked up whatever else is wrong; a row without either, or not ready, is not', () => {
  const [good, badRating] = skyRows([{ name: 'Sky Field' }, { name: 'Sky Field', rating: 'x' }]);
  assert.equal(canLookUp(good), true);
  assert.equal(canLookUp(badRating), true);
  assert.equal(canLookUp({ ...good, email: 'not an email' }), false);
  assert.equal(canLookUp({ ...good, firstName: '' }), false);
  assert.equal(canLookUp({ ...good, ready: false }), false);
});

test('a power score of 0 is refused; 1 and a decimal are accepted; a speed of 0 stays refused', () => {
  const heads = sheet()[0];
  const base = sheet()[1];
  const mk = (h, v) => readRows([heads, base.map((c, i) => (i === heads.indexOf(h) ? v : c))], matchHeaders(heads).index).rows[0].errors.join('; ');
  assert.match(mk('Power Score', '0'), /Power Score is not a number from 1 to 9999/);
  assert.equal(mk('Power Score', '1'), '');
  assert.equal(mk('Power Score', '412.5'), '');
  assert.equal(mk('Power Score', '9999'), '');
  assert.match(mk('Power Score', '10000'), /Power Score is not a number/);
  assert.match(mk('Predicted CHS (mph)', '0'), /Predicted CHS is not a number/);
});

// ---- card 42 round 3: the script's lookup, the names the check lets through, the wording --------------------------

test('lookupReadyRows: every ready row with a first name and an email is looked up, whatever else is wrong with it; no other row is', async () => {
  const [good, badRating, notReady, noName, badEmail] = skyRows([{ name: 'Sky Field' }, { name: 'Sky F.', rating: '9' }, { name: 'Sky Field' }, { name: 'Sky Field' }, { name: 'Sky Field', email: 'not an email' }]);
  notReady.ready = false;
  noName.firstName = '';
  const asked = [];
  const found = await lookupReadyRows([good, badRating, notReady, noName, badEmail], finderOf({ 'field@example.com': SKY }, asked));
  assert.deepEqual([...found.keys()], [good.rowNumber, badRating.rowNumber], 'a row with a rating problem is looked up; the others are not');
  assert.deepEqual(asked, ['field@example.com', 'field@example.com']);
  assert.equal(found.get(badRating.rowNumber).athlete.id, 'sky-field');
  const lost = await lookupReadyRows([good], async () => ({ error: 'no portal family for x' }));
  assert.deepEqual(lost.get(good.rowNumber), { error: 'no portal family for x' });
});

test('the script looks its rows up through lookupReadyRows and keeps no loop of its own (a guard, with a negative case)', () => {
  const uses = (src) => /lookupReadyRows\(rows, familyOf\)/.test(src) && !/canLookUp|lookupRow\(/.test(src);
  const script = fs.readFileSync(fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url)), 'utf8');
  assert.ok(script.length > 1000, 'the script was read');
  assert.ok(uses(script), 'main() calls lookupReadyRows and holds no loop of its own');
  assert.ok(!uses('for (const r of rows.filter((x) => canLookUp(x) && !x.errors.length)) lookups.set(r.rowNumber, lookupRow(r, await familyOf(r.email)));'), 'a loop of its own is caught');
});

test('the plan: a three-word cell whose middle word is not in the athlete record is held, with the difference named and no warning', async () => {
  const plan = await planOf(skyRows([{ name: 'Sky Moon Field' }]));
  assert.equal(plan.accepted.length, 0);
  assert.equal(plan.refusals.length, 0);
  assert.equal(plan.held.length, 1);
  assert.match(plan.held[0].why, /rest of the name differs/);
  assert.deepEqual(plan.warnings, []);
  assert.doesNotMatch(formatPlan(plan), /middle words/);
  assert.equal((await planOf(skyRows([{ name: 'Sky Field' }]))).held.length, 1, 'a full name is held too: only a confirmation writes it');
  const initial = await planOf(skyRows([{ name: 'Sky Moon F.' }]));
  assert.equal(initial.accepted.length, 0, 'an initial is held');
  assert.deepEqual(initial.warnings, []);
});

test('the plan: a record with one name and a sheet that gives a surname is held, and the held line names the surname that was not checked', async () => {
  const ROWAN = { 'field@example.com': { household: SKY.household, athletes: [{ id: 'rowan', name: 'Rowan' }] } };
  const plan = await planOf(skyRows([{ name: 'Rowan Pike' }]), ROWAN);
  assert.equal(plan.accepted.length, 0);
  assert.deepEqual(plan.warnings, []);
  assert.match(formatPlan(plan), /the athlete's record has no surname, so the sheet's surname "Pike" could not be checked/);
  const one = await planOf(skyRows([{ name: 'Rowan' }]), ROWAN);
  assert.match(one.held[0].why, /the Name cell has no surname/);
});

test('a surname that disagrees is still refused, with a middle word beside it (the last-word rule stays)', async () => {
  const mid = await planOf(skyRows([{ name: 'Sky Ann Moon' }]));
  assert.equal(mid.accepted.length, 0);
  assert.match(formatPlan(mid), /the sheet's surname does not match the athlete found for this email \(sheet "Sky Ann Moon", athlete Sky Field, /);
});

test('three or more rows for one athlete: "none of them is written"; two rows: "neither is written"', async () => {
  const three = await planOf(skyRows([{ name: 'Sky Field' }, { name: 'Sky F' }, { name: 'Sky' }]));
  assert.equal(three.accepted.length, 0);
  assert.equal(three.refusals.length, 3);
  for (const f of three.refusals) {
    assert.match(f.reasons.join('; '), /rows 2 and 3 and 4 are the same athlete \(sky-field\); none of them is written/);
    assert.doesNotMatch(f.reasons.join('; '), /neither/);
  }
  const two = await planOf(skyRows([{ name: 'Sky Field' }, { name: 'Sky F' }]));
  for (const f of two.refusals) assert.match(f.reasons.join('; '), /rows 2 and 3 are the same athlete \(sky-field\); neither is written/);
});
