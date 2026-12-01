import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, parseImportArgs, nameGrade, resolveFamily, unusedConfirmMessage, reportDocument, buildReportWrites,
} from '../lib/intake-report.mjs';
import { confirmWords } from '../lib/intake-match.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;

// One ready row per [name, email] pair, with a little made-up content so each row has something written.
const rowsOf = (pairs) => readRows([HEAD, ...pairs.map(([name, email], i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? ''))) ], INDEX).rows;

// A made-up database in the shape the script reads: users, athletes, households.
const DB = {
  users: [
    { id: 'u-parent', email: 'mia@example.com', role: 'parent', householdId: 'h-lee' },
    { id: 'u-kid', email: 'kid.lee@example.com', role: 'athlete', athleteId: 'lee-sky', householdId: 'h-lee' },
    { id: 'u-coach', email: 'coach@example.com', role: 'coach', householdId: 'h-lee' },
    { id: 'u-norole', email: 'norole@example.com', householdId: 'h-lee' },
    { id: 'u-parent-nohh', email: 'nohh@example.com', role: 'parent', householdId: null },
    { id: 'u-adult', email: 'adult@example.com', role: 'athlete', athleteId: 'adult-ash', householdId: 'h-adult' },
    { id: 'u-claimed', email: 'claimed@example.com', role: 'athlete', athleteId: 'claimed-cal', householdId: 'h-claimed' },
    { id: 'u-adult-ghost', email: 'ghost@example.com', role: 'athlete', athleteId: 'no-such-athlete', householdId: 'h-adult' },
    { id: 'u-both', email: 'both@example.com', role: 'parent', householdId: 'h-lee' },
    { id: 'u-both-kid', email: 'both@example.com', role: 'athlete', athleteId: 'lee-sky', householdId: 'h-lee' },
    { id: 'u-split-a', email: 'split@example.com', role: 'parent', householdId: 'h-lee' },
    { id: 'u-split-b', email: 'split@example.com', role: 'parent', householdId: 'h-other' },
    { id: 'u-lost', email: 'lost@example.com', role: 'parent', householdId: 'h-gone' },
  ],
  athletes: [
    { id: 'lee-sky', name: 'Sky Lee', householdId: 'h-lee' }, { id: 'lee-moss', name: 'Moss Lee', householdId: 'h-lee' },
    { id: 'adult-ash', name: 'Ash Park', householdId: 'h-adult' }, { id: 'adult-kid', name: 'Bo Park', householdId: 'h-adult' },
    { id: 'claimed-cal', name: 'Cal Fry', householdId: 'h-claimed' },
  ],
  households: { 'h-lee': { name: 'Lee family', createdBy: 'u-parent' }, 'h-other': { name: 'Other family' }, 'h-adult': { name: 'Park family', createdBy: 'u-adult' }, 'h-claimed': { name: 'Fry family', createdBy: 'someone-else' } },
};
const io = (db = DB) => ({
  getAthlete: async (id) => db.athletes.find((a) => a.id === id) ?? null,
  getHousehold: async (id) => db.households[id] ?? null,
  athletesOf: async (hid) => db.athletes.filter((a) => a.householdId === hid),
});
const familyFor = (email, db = DB) => resolveFamily(email, db.users.filter((u) => u.email === email), io(db));

test('item 1: an account that speaks for the household is a parent with a household, or an adult who made their own household', async () => {
  const fam = await familyFor('mia@example.com');
  assert.equal(fam.household.id, 'h-lee');
  assert.deepEqual(fam.athletes.map((a) => a.id), ['lee-sky', 'lee-moss']);
  const adult = await familyFor('adult@example.com');
  assert.equal(adult.household.id, 'h-adult');
  assert.deepEqual(adult.athletes.map((a) => a.id), ['adult-ash'], 'an adult resolves only to their own athlete, not to the others in the household');
});

test('item 1: a child\'s own login, a staff account and an account with no usable role are not used for the lookup', async () => {
  for (const email of ['kid.lee@example.com', 'coach@example.com', 'norole@example.com', 'nohh@example.com', 'claimed@example.com', 'ghost@example.com', 'nobody@example.com']) {
    assert.deepEqual(await familyFor(email), { error: `no parent account has the sign-in email ${email} (the match is exact: check it against the family's page in Admin)` }, email);
  }
  assert.deepEqual(await resolveFamily('x@example.com', [], io()), { error: "no parent account has the sign-in email x@example.com (the match is exact: check it against the family's page in Admin)" });
});

test('item 1: a parent account beside a child login on the same email is used for the whole household; two families is still refused', async () => {
  assert.deepEqual((await familyFor('both@example.com')).athletes.map((a) => a.id), ['lee-sky', 'lee-moss']);
  assert.deepEqual(await familyFor('split@example.com'), { error: 'split@example.com belongs to more than one family' });
  assert.deepEqual(await familyFor('lost@example.com'), { error: 'the login points at family h-gone, which does not exist' });
});

test('item 2: nameGrade is verified, held or refused, from one function', () => {
  assert.deepEqual(nameGrade('Sky Field', 'Sky Field', ['field']), { grade: 'verified' });
  for (const cell of ['sky field', '  SKY   field ', 'Sky Field,', 'Sky "Field"']) assert.equal(nameGrade(cell, 'Sky Field', ['field']).grade, 'verified', cell);
  assert.equal(nameGrade('Sky Lee Field', 'Sky Field').grade, 'held', 'a middle name on one side only is held');
  assert.equal(nameGrade('Sky Field Lee', 'Sky Field').grade, 'refused', 'a last word that is another surname is refused');
  for (const cell of ['Sky Moon', 'Sky Fi']) assert.equal(nameGrade(cell, 'Sky Field').grade, 'refused', cell);
  assert.equal(nameGrade('Sky .', 'Sky Field').grade, 'held', 'punctuation alone is no word');
  // held: a one-word cell, an initial (it agrees or not), a record with no surname
  const one = nameGrade('Sky', 'Sky Field');
  assert.equal(one.grade, 'held');
  assert.match(one.why, /no surname/);
  for (const cell of ['Sky F', 'Sky F.', 'sky f']) {
    const g = nameGrade(cell, 'Sky Field');
    assert.equal(g.grade, 'held', cell);
    assert.match(g.why, /only the initial "F"/);
  }
  const wrong = nameGrade('Sky M', 'Sky Field');
  assert.equal(wrong.grade, 'refused', 'an initial that is not the first letter of the portal surname is refused');
  assert.match(wrong.why, /only the initial "M"/);
  assert.match(wrong.why, /not the first letter/);
  const bare = nameGrade('Sky Field', 'Sky');
  assert.equal(bare.grade, 'held');
  assert.match(bare.why, /record has no surname/);
  assert.equal(nameGrade('Sky', '').grade, 'held');
});

const FAM = {
  household: { id: 'h-lee', name: 'Lee family' },
  athletes: [{ id: 'lee-sky', name: 'Sky Lee' }, { id: 'lee-moss', name: 'Moss Lee' }, { id: 'lee-bare', name: 'Bare' }],
};
const planFor = async (pairs, extra = {}, fam = FAM) => {
  const rows = rowsOf(pairs);
  const lookups = await lookupReadyRows(rows, async () => fam);
  return buildPlan({ rows, lookups, stored: extra.stored ?? new Map(), ...extra });
};
const SKY = ['Sky Lee', 'mia@example.com'];
// The words the plan prints under a held row: the athlete, the cell as typed and the email.
const cw = (id, cell) => confirmWords(id, cell, 'mia@example.com');

test('item 2: a verified row is written as before; a held row is not written, with or without --yes (the plan has no yes)', async () => {
  const plan = await planFor([SKY, ['Moss', 'mia@example.com']]);
  assert.deepEqual(plan.accepted.map((a) => a.athlete.id), ['lee-sky']);
  assert.deepEqual(plan.held.map((h) => [h.row.rowNumber, h.athlete.id, h.confirmed]), [[3, 'lee-moss', false]]);
  assert.equal(plan.refusals.length, 0);
  assert.equal(plan.accepted[0].confirmed, undefined);
});

test('item 2: held rows of every kind are listed; a surname that disagrees, or an initial that is not its first letter, is refused', async () => {
  const plan = await planFor([['Sky L', 'mia@example.com'], ['Moss L', 'mia@example.com'], ['Bare Lee', 'mia@example.com']]);
  assert.deepEqual(plan.held.map((h) => h.athlete.id), ['lee-sky', 'lee-moss', 'lee-bare']);
  assert.deepEqual(plan.accepted, []);
  const refused = await planFor([['Sky Moon', 'mia@example.com']]);
  assert.equal(refused.held.length, 0);
  assert.match(refused.refusals[0].reasons.join(), /surname does not match/);
  const initial = await planFor([['Moss Q', 'mia@example.com']]);
  assert.equal(initial.held.length, 0);
  assert.match(initial.refusals[0].reasons.join(), /initial "Q".*not the first letter/);
});

test('item 3: --confirm writes a held row, marked as confirmed; it applies to the resolved athlete only', async () => {
  const plan = await planFor([SKY, ['Moss', 'mia@example.com']], { confirm: new Set([cw('lee-moss', 'Moss')]) });
  assert.deepEqual(plan.accepted.map((a) => [a.athlete.id, a.confirmed === true]), [['lee-sky', false], ['lee-moss', true]]);
  assert.deepEqual(plan.held.filter((h) => !h.confirmed), []);
  assert.deepEqual(plan.unusedConfirms, []);
  const text = formatPlan(plan);
  assert.match(text, /row 3 .*confirmed by you/);
  assert.doesNotMatch(text.split('\n').find((l) => /row 2 /.test(l)), /confirmed by you/);
  // Another athlete's id: that row stays held and the confirmation is unused; it never changes who the row resolves to.
  const other = await planFor([['Moss', 'mia@example.com']], { confirm: new Set([cw('lee-sky', 'Moss')]) });
  assert.deepEqual(other.accepted, []);
  assert.deepEqual(other.held.map((h) => h.athlete.id), ['lee-moss']);
  assert.deepEqual(other.unusedConfirms, [cw('lee-sky', 'Moss')]);
});

test('item 3: a confirmation never overrides a refusal, and applies only to a held row', async () => {
  // A surname that disagrees, a test family, a first name that is not in the family, a duplicate athlete: each stays refused.
  const mismatch = await planFor([['Sky Moon', 'mia@example.com']], { confirm: new Set([cw('lee-sky', 'Sky Moon')]) });
  assert.deepEqual(mismatch.accepted, []);
  assert.equal(mismatch.refusals.length, 1);
  assert.deepEqual(mismatch.unusedConfirms, [cw('lee-sky', 'Sky Moon')]);
  const testFam = await planFor([['Sky', 'mia@example.com']], { confirm: new Set([cw('lee-sky', 'Sky')]) }, { ...FAM, household: { ...FAM.household, test: true } });
  assert.deepEqual(testFam.accepted, []);
  assert.match(testFam.refusals[0].reasons.join(), /test family/);
  assert.deepEqual(testFam.unusedConfirms, [cw('lee-sky', 'Sky')]);
  const twice = await planFor([['Sky', 'mia@example.com'], ['Sky L', 'mia@example.com']], { confirm: new Set([cw('lee-sky', 'Sky')]) });
  assert.deepEqual(twice.accepted, []);
  assert.equal(twice.refusals.length, 2);
  assert.deepEqual(twice.unusedConfirms, [cw('lee-sky', 'Sky')]);
  // A verified row's athlete id is not a held row: unused.
  const verified = await planFor([SKY], { confirm: new Set([cw('lee-sky', 'Sky Lee')]) });
  assert.deepEqual(verified.accepted.map((a) => a.confirmed), [undefined]);
  assert.deepEqual(verified.unusedConfirms, [cw('lee-sky', 'Sky Lee')]);
  // The same with a stored released report that differs: refused, never written.
  const released = await planFor([['Sky', 'mia@example.com']], { confirm: new Set([cw('lee-sky', 'Sky')]), stored: new Map([['lee-sky', { status: 'released', ratings: { a1: 1 } }]]) });
  assert.deepEqual(released.accepted, []);
  assert.match(released.refusals[0].reasons.join(), /already released/);
});

test('item 3: unusedConfirmMessage names the confirmations that matched nothing and is null when none are unused', async () => {
  const plan = await planFor([['Moss', 'mia@example.com']], { confirm: new Set([cw('lee-moss', 'Moss'), 'stale-id']) });
  assert.deepEqual(plan.unusedConfirms, ['stale-id']);
  const msg = unusedConfirmMessage(plan);
  assert.match(msg, /these confirmations matched nothing/);
  assert.match(msg, /stale-id/);
  assert.doesNotMatch(msg, /lee-moss/);
  assert.equal(unusedConfirmMessage({ unusedConfirms: [] }), null);
  assert.match(formatPlan(plan), /these confirmations matched nothing: stale-id/);
});

test('item 4: the plan lists what is held, with the id and the exact words to confirm; totals count held rows apart from refusals', async () => {
  const plan = await planFor([SKY, ['Moss', 'mia@example.com'], ['Bare Lee', 'mia@example.com'], ['Zed Lee', 'mia@example.com']]);
  const text = formatPlan(plan);
  assert.match(text, /Held for your confirmation \(not written\):/);
  assert.match(text, /row 3 {2}sheet "Moss" {2}athlete Moss Lee, Lee family {2}family surname words: lee {2}id lee-moss\n {4}the Name cell has no surname/);
  assert.match(text, /row 4 {2}sheet "Bare Lee" {2}athlete Bare, Lee family {2}family surname words: lee {2}id lee-bare\n {4}the athlete's record has no surname/);
  assert.doesNotMatch(text, /To write all of the held rows/);
  assert.match(text, new RegExp(`to write this row, add: --confirm ${cw('lee-moss', 'Moss')}\n`));
  assert.match(text, new RegExp(`to write this row, add: --confirm ${cw('lee-bare', 'Bare Lee')}\n`));
  assert.match(text, /Check each row against your sheet first/);
  assert.match(text, /Totals: 1 to write, 2 held, 0 unchanged, 1 refused, 0 warnings, 0 not ready\./);
  assert.doesNotMatch(text, /Sample note/);
  // Nothing held: no section.
  assert.doesNotMatch(formatPlan(await planFor([SKY])), /Held for your/);
  // Once confirmed the section is gone, the row is written and marked.
  const done = formatPlan(await planFor([SKY, ['Moss', 'mia@example.com'], ['Bare Lee', 'mia@example.com']], { confirm: new Set([cw('lee-moss', 'Moss'), cw('lee-bare', 'Bare Lee')]) }));
  assert.doesNotMatch(done, /Held for your/);
  assert.match(done, /Totals: 3 to write, 0 held, /);
  assert.equal((done.match(/confirmed by you/g) ?? []).length, 2);
});

test('item 4: what the plan prints from a sheet or a record is shown with control characters made visible', async () => {
  const plan = await planFor([['Moss', 'mia@example.com']], {}, { household: { id: 'h', name: 'Lee\u001b[2K family' }, athletes: [{ id: 'lee-moss', name: 'Moss‮ Lee' }] });
  assert.doesNotMatch(formatPlan(plan), /[\u0000-\u0009\u000B-\u001F‮]/);
});

test('item 3: --confirm may be given any number of times; --file and the flags still once', () => {
  const ok = parseImportArgs(['--file', 'a.csv', '--confirm', 'lee-moss:0123abcd', '--confirm', 'lee-bare:89ef0123', '--confirm', 'lee-moss:0123abcd']);
  assert.deepEqual(ok.confirm, ['lee-moss:0123abcd', 'lee-bare:89ef0123']);
  assert.deepEqual(parseImportArgs(['--file', 'a.csv']).confirm, []);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm']).error, /--confirm needs an athlete id and its code/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm', '--yes']).error, /--confirm needs an athlete id/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm', 'a b']).error, /--confirm needs an athlete id/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--confirm', 'a/b']).error, /--confirm needs an athlete id/);
  assert.match(parseImportArgs(['--file', 'a.csv', '--file', 'b.csv']).error, /only once/);
  assert.equal(parseImportArgs(['--file', 'a.csv', '--yes', '--confirm', 'x']).yes, true);
});

test('item 9: a report is built with releasedRev empty, and never as released', () => {
  const doc = reportDocument('lee-sky', { ratings: {}, focus: {}, notes: {}, predictedSpeed: null, powerScore: null, writtenBy: null });
  assert.equal(doc.releasedRev, null);
  assert.equal(doc.status, 'hidden');
  assert.equal(doc.releasedAt, null);
});

test('item 9: replacing a hidden report writes a new importedAt (the server time) and leaves releasedRev empty; the write never says released', () => {
  const accepted = [{ athlete: { id: 'lee-sky' }, row: { report: { ratings: { a1: 4 }, focus: {}, notes: {}, predictedSpeed: null, powerScore: null, writtenBy: null } }, kind: 'replace' }];
  const [w] = buildReportWrites(accepted, { docName: (c, id) => `${c}/${id}`, fsFields: (o) => o, updateTimes: new Map([['lee-sky', '2026-11-30T10:00:00Z']]) });
  assert.equal(w.write.update.fields.status, 'hidden');
  assert.equal(w.write.update.fields.releasedRev, null);
  assert.ok(!('importedAt' in w.write.update.fields), 'the time is the server\'s, not the script\'s');
  assert.deepEqual(w.write.updateTransforms, [{ fieldPath: 'importedAt', setToServerValue: 'REQUEST_TIME' }]);
  assert.deepEqual(w.write.currentDocument, { updateTime: '2026-11-30T10:00:00Z' });
});
