import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, matchHeaders, readRows, lookupReadyRows, nameGrade, resolveFamily, usersForEmail, buildPlan, formatPlan, stopBeforeWrite,
} from '../lib/intake-report.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const rowsOf = (pairs) => readRows([HEAD, ...pairs.map(([name, email], i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? '')))], INDEX).rows;

// ---- fix 1: an initial is never a verified surname ----------------------------------------------------------------

test('fix 1: a one-letter last word on either side is held when it agrees with the other side, and refused when it does not', () => {
  for (const [cell, record] of [['Sky P.', 'Sky P.'], ['Sky P', 'Sky P.'], ['Sky P.', 'Sky Parker'], ['Sky Parker', 'Sky P.'], ['Dot L', 'Dot L']]) {
    assert.equal(nameGrade(cell, record).grade, 'held', `${cell} against ${record}`);
    assert.ok(nameGrade(cell, record).why, `${cell} against ${record} says why`);
  }
  for (const [cell, record] of [['Sky Q', 'Sky P.'], ['Sky Q.', 'Sky Parker'], ['Sky Parker', 'Sky Q.']]) {
    assert.equal(nameGrade(cell, record).grade, 'refused', `${cell} against ${record}`);
  }
});

test('fix 1: a full surname that is the same word is verified; another surname is refused', () => {
  assert.equal(nameGrade('Sky Parker', 'Sky Parker', 'parker').grade, 'verified');
  assert.equal(nameGrade('sky PARKER', 'Sky Parker', 'parker').grade, 'verified');
  assert.equal(nameGrade('Sky Parks', 'Sky Parker').grade, 'refused');
});

// ---- fix 2: a parent's email stored with capitals -----------------------------------------------------------------

const io = (db) => ({
  getAthlete: async (id) => db.athletes.find((a) => a.id === id) ?? null,
  getHousehold: async (id) => db.households[id] ?? null,
  athletesOf: async (hid) => db.athletes.filter((a) => a.householdId === hid),
});
const DB = {
  users: [
    { id: 'u-lower', email: 'ann.lee@example.com', role: 'parent', householdId: 'h-lee' },
    { id: 'u-caps', email: 'Bob.Fry@Example.com', role: 'parent', householdId: 'h-fry' },
    { id: 'u-two-a', email: 'cy.hart@example.com', role: 'parent', householdId: 'h-hart' },
    { id: 'u-two-b', email: 'Cy.Hart@Example.com', role: 'parent', householdId: 'h-hart' },
  ],
  athletes: [
    { id: 'lee-sky', name: 'Sky Lee', householdId: 'h-lee' },
    { id: 'fry-max', name: 'Max Fry', householdId: 'h-fry' },
    { id: 'hart-lia', name: 'Lia Hart', householdId: 'h-hart' },
  ],
  households: { 'h-lee': { name: 'Lee family' }, 'h-fry': { name: 'Fry family' }, 'h-hart': { name: 'Hart family' } },
};
// The query the script makes: stored email equals the given value exactly.
const calls = [];
const byEmail = async (e) => { calls.push(e); return DB.users.filter((u) => u.email === e); };
const familyFor = async (typed) => resolveFamily(typed, await usersForEmail(typed, byEmail), io(DB));

test('fix 2: stored lower-case and typed with capitals is found', async () => {
  const fam = await familyFor('Ann.Lee@Example.com');
  assert.equal(fam.household.id, 'h-lee');
});

test('fix 2: stored with capitals and typed the same is found', async () => {
  const fam = await familyFor('Bob.Fry@Example.com');
  assert.equal(fam.household.id, 'h-fry');
});

test('fix 2: stored with capitals and typed lower-case is not found, and the refusal says what was tried and what to do', async () => {
  const fam = await familyFor('bob.fry@example.com');
  assert.equal(fam.error, 'no parent account has the sign-in email bob.fry@example.com (the match is exact: check it against the family\'s page in Admin)');
});

test('fix 2: two accounts of one family, found by the two forms, are one family', async () => {
  const typed = 'Cy.Hart@Example.com';
  const users = await usersForEmail(typed, byEmail);
  assert.deepEqual(users.map((u) => u.id).sort(), ['u-two-a', 'u-two-b']);
  const fam = await familyFor(typed);
  assert.equal(fam.household.id, 'h-hart');
  assert.ok(!fam.error);
});

test('fix 2: an account found by both forms counts once, and an already lower-case email asks once', async () => {
  calls.length = 0;
  assert.deepEqual((await usersForEmail('ann.lee@example.com', byEmail)).map((u) => u.id), ['u-lower']);
  assert.equal(calls.length, 1);
  calls.length = 0;
  const both = await usersForEmail(' Ann.Lee@example.com ', async (e) => { calls.push(e); return [{ id: 'same', email: e }]; });
  assert.deepEqual(calls, ['Ann.Lee@example.com', 'ann.lee@example.com']);
  assert.equal(both.length, 1);
});

test('fix 2: the row keeps the email as typed (trimmed) and the plan prints it as typed', async () => {
  const rows = rowsOf([['Max Fry', ' Bob.Fry@Example.com ']]);
  assert.equal(rows[0].email, 'Bob.Fry@Example.com');
  const lookups = await lookupReadyRows(rows, familyFor);
  const plan = buildPlan({ rows, lookups, stored: new Map(), allowTestFamily: false, confirm: new Set() });
  assert.equal(plan.accepted.length, 0, "a matching name is held, never written");
  assert.equal(plan.held.length, 1);
  const lower = rowsOf([['Max Fry', 'bob.fry@example.com']]);
  const refused = buildPlan({ rows: lower, lookups: await lookupReadyRows(lower, familyFor), stored: new Map(), allowTestFamily: false, confirm: new Set() });
  assert.match(formatPlan(refused), /no parent account has the sign-in email bob\.fry@example\.com \(the match is exact/);
});

// ---- fix 3: the stop of a real run ---------------------------------------------------------------------------------

const planWith = (unusedConfirms) => ({ unusedConfirms });

test('fix 3: a real run with an unused confirmation stops, and says nothing was written', () => {
  const stop = stopBeforeWrite(planWith(['stale-id']), { yes: true });
  assert.match(stop, /^Nothing was written\. Not used: these confirmations matched nothing: stale-id\./);
});

test('fix 3: a real run with no unused confirmation does not stop; a plan-only run never stops', () => {
  assert.equal(stopBeforeWrite(planWith([]), { yes: true }), null);
  assert.equal(stopBeforeWrite(planWith(['stale-id']), { yes: false }), null);
});
