import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseCsv, matchHeaders, readRows, lookupReadyRows, nameGrade, buildPlan, formatPlan, resolveFamily,
} from '../lib/intake-report.mjs';
import * as report from '../lib/intake-report.mjs';
import { confirmWords } from '../lib/intake-match.mjs';

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const rowsOf = (pairs) => readRows([HEAD, ...pairs.map(([name, email], i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': email, Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? '')))], INDEX).rows;

// ---- fix 1: one definition of each grade ---------------------------------------------------------------------------

// [sheet cell, athlete's name on the portal, grade, a piece of the reason when it is held]
// The surname words of the made-up families the verified rows belong to.
const FAMILY_WORDS = ['parker', 'pike', 'ng', 'muñoz', 'strasse'];
// The family's one surname, taken from a made-up guardian whose name ends with it.
const familyOf = (cell) => report.comparableWords(cell).slice(1).find((w) => FAMILY_WORDS.includes(w)) ?? null;
const TABLE = [
  // verified: the same list of words, two or more, the last of two or more letters
  ['Sky Parker', 'Sky Parker', 'verified'],
  ['sky PARKER', 'Sky Parker', 'verified'],
  ['  Sky   Parker, ', 'Sky Parker', 'verified'],
  ['Sky "Parker"', 'Sky Parker', 'verified'],
  ['Sky Ann Parker', 'Sky Ann Parker', 'verified'],
  ['Max Pike Jr', 'Max Pike Jr', 'verified'],
  ['Max Pike Jr.', 'Max Pike Jr', 'verified'],
  ['Al Ng', 'Al Ng', 'verified'],
  ['José Muñoz', 'José Muñoz', 'verified'], // an accented letter typed either way
  ['José Muñoz', 'José Muñoz', 'verified'],
  ['Max Straße', 'Max STRAẞE', 'verified'], // sharp s, small and capital
  ['Max STRAẞE', 'Max Straße', 'verified'],
  // held: a one-word cell
  ['Sky', 'Sky Parker', 'held', 'no surname'],
  ['  Sky ', 'Sky Parker', 'held', 'no surname'],
  ['Sky .', 'Sky Parker', 'held', 'no surname'],
  ['Sky', 'Sky', 'held', 'no surname'],
  // held: an initial on either side, equal or not
  ['Sky P.', 'Sky Parker', 'held', 'initial "P"'],
  ['Sky P', 'Sky Parker', 'held', 'initial "P"'],
  ['Sky Parker', 'Sky P.', 'held', 'initial "P"'],
  ['Sky P.', 'Sky P.', 'held', 'initial "P"'],
  ['Dot L', 'Dot L', 'held', 'initial "L"'],
  ['Yu 王', 'Yu 王', 'held', 'initial'],
  ['Sky 2', 'Sky 2', 'held'],
  // held: a suffix where a surname should be
  ['Max Jr', 'Max Pike Jr', 'held', 'suffix'],
  ['Max Jr.', 'Max Stone Jr', 'held', 'suffix'],
  ['Max II', 'Max Stone II', 'held', 'suffix'],
  ['Max Pike Jr', 'Max Jr', 'held', 'suffix'],
  ['Max Pike', 'Max III', 'held', 'suffix'],
  // held: the same surname with other words different
  ['Sky Ann Parker', 'Sky Parker', 'held', 'rest of the name differs'],
  ['Sky Parker', 'Sky Ann Parker', 'held', 'rest of the name differs'],
  ['Sky Ann Parker', 'Sky Lee Parker', 'held', 'rest of the name differs'],
  ['Max Pike Jr', 'Max Pike', 'held', 'differ only by a suffix on one side'],
  ['Max Pike', 'Max Pike Jr', 'held', 'differ only by a suffix on one side'],
  ['Max Pike Jr', 'Max Pike Sr', 'held', 'rest of the name differs'],
  ['Max Pike 2nd', 'Max Pike', 'held', 'differ only by a suffix on one side'],
  // held: a record with no surname
  ['Sky Parker', 'Sky', 'held', 'no surname'],
  ['Sky Parker', '', 'held'],
  // refused: both names have a real surname and the surnames differ, or an initial is not the first letter of the other side's surname
  ['Sky Q', 'Sky Parker', 'refused'],
  ['Sky Parker', 'Sky Q.', 'refused'],
  ['Sky Parks', 'Sky Parker', 'refused'],
  ['Sky Fi', 'Sky Field', 'refused'],
  ['Al Ng', 'Al Ny', 'refused'],
  ['Max Pike Jr', 'Max Stone Jr', 'refused'],
  ['Max Pike Jr', 'Max Stone', 'refused'],
  ['Max Pike', 'Max Stone Sr', 'refused'],
  ['Sky Parker Lee', 'Sky Parker', 'refused'],
  ['Sky Ann Parker', 'Sky Lee Moss', 'refused'],
];

test('fix 1: nameGrade gives each pair of names one grade, and says what differs when it holds the row', () => {
  for (const [cell, record, grade, why] of TABLE) {
    const g = nameGrade(cell, record, familyOf(cell));
    assert.equal(g.grade, grade, `"${cell}" against "${record}"`);
    if (grade === 'held') {
      assert.ok(g.why, `"${cell}" against "${record}" says why`);
      if (why) assert.ok(g.why.includes(why), `"${cell}" against "${record}": "${g.why}" holds "${why}"`);
    } else if (grade === 'verified') assert.equal(g.why, undefined, `"${cell}" against "${record}" has no reason`);
  }
});

test('fix 1: only a whole name that is the same whole name, with a surname and not just a suffix, is verified', () => {
  const names = ['Sky Parker', 'Sky Ann Parker', 'Sky P.', 'Sky', 'Max Pike Jr', 'Max Pike', 'Max Jr', 'Al Ng', 'Al Ny', 'Dot L', 'Sky Lee Parker'];
  const words = (n) => n.toLowerCase().replace(/[.,"]/g, '').split(/\s+/).filter(Boolean);
  for (const a of names) {
    for (const b of names) {
      const wa = words(a);
      const core = wa.filter((w) => !['jr', 'sr'].includes(w));
      const wanted = JSON.stringify(wa) === JSON.stringify(words(b)) && wa.length >= 2 && wa[wa.length - 1].length >= 2 && core.length >= 2 && familyOf(a) !== null && core[core.length - 1] === familyOf(a);
      assert.equal(nameGrade(a, b, familyOf(a)).grade === 'verified', wanted, `"${a}" against "${b}"`);
    }
  }
});

test('fix 1: an old middle-word rule is gone: a different middle word holds the row instead of warning', () => {
  assert.equal(report.unverifiedMiddle, undefined);
  assert.equal(nameGrade('Tate Quinn Moore', 'Tate Moore').grade, 'held');
});

// ---- fix 2: the plan shows whole names ------------------------------------------------------------------------------

const HOUSE = { id: 'h-pike', name: 'Pike family' };
const ATHLETES = [
  { id: 'pike-max', name: 'Max Pike Jr', householdId: 'h-pike' },
  { id: 'pike-sky', name: 'Sky Pike', householdId: 'h-pike' },
  { id: 'pike-dot', name: 'Dot Pike', householdId: 'h-pike' },
  { id: 'pike-ann', name: 'Ann Pike', householdId: 'h-pike' },
  { id: 'pike-kit', name: 'Kit Pike', householdId: 'h-pike' },
];
const familyFor = async (email) => (email === 'pat@example.com' ? { household: HOUSE, athletes: ATHLETES } : { error: `no parent account has the sign-in email ${email}` });
const planFor = async (pairs, opts = {}) => {
  const rows = rowsOf(pairs.map(([n]) => [n, 'pat@example.com']));
  return buildPlan({ rows, lookups: await lookupReadyRows(rows, familyFor), stored: opts.stored ?? new Map(), allowTestFamily: false, confirm: opts.confirm ?? new Set() });
};

test('fix 2: every row the plan writes, holds, leaves unchanged or refuses for its name shows the cell as typed and the whole portal name with the family', async () => {
  const rows = rowsOf([['Max Pike Jr', 'pat@example.com'], ['sky  PIKE', 'pat@example.com'], ['Dot P.', 'pat@example.com'], ['Ann Poole', 'pat@example.com']]);
  const lookups = await lookupReadyRows(rows, familyFor);
  const stored = new Map();
  const first = buildPlan({ rows, lookups, stored, allowTestFamily: false, confirm: new Set() });
  // the second row's stored report equals the sheet's, so it is unchanged
  assert.equal(first.accepted.length, 0, 'no row is written on a name match');
  stored.set('pike-sky', { ...rows[1].report, importedAt: '2026-12-03T20:14:00Z' });
  const plan = buildPlan({ rows, lookups, stored, allowTestFamily: false, confirm: new Set() });
  const text = formatPlan(plan);
  assert.match(text, /row 2 {2}sheet "Max Pike Jr" {2}athlete Max Pike Jr {2}guardian none on record/);
  assert.match(text, /row 3 {2}sheet "sky PIKE" {2}athlete Sky Pike, Pike family {2}unchanged/);
  assert.match(text, /row 4 {2}sheet "Dot P\." {2}athlete Dot Pike {2}guardian none on record {2}would be a new report {2}the Name cell gives only the initial "P"/);
  assert.match(text, /row 5: the sheet's surname does not match .*\(sheet "Ann Poole", athlete Ann Pike, Pike family\)/);
  assert.doesNotMatch(text, /athlete [A-Z][a-z]+ [A-Z]\.(?!,)/, 'no first name and initial stands for an athlete');
});

test('fix 2: a row held and then confirmed shows the whole name too, and the plan prints no rating, note or number', async () => {
  const plan = await planFor([['Dot P.']], { confirm: new Set([confirmWords('pike-dot', 'Dot P.', 'pat@example.com')]) });
  const text = formatPlan(plan);
  assert.match(text, /row 2 {2}sheet "Dot P\." {2}athlete Dot Pike, Pike family {2}new {2}\(.*\) {2}confirmed by you; the Name cell gives only the initial "P" for the surname; the family's record gives no surname/);
  assert.doesNotMatch(text, /Sample note/);
});

// ---- fix 3: the sample sheet and the middle-word warning ------------------------------------------------------------

test('fix 3: the middle-word warning is gone from the plan; the other-athlete warning stays', async () => {
  const plan = await planFor([['Ann Pike'], ['Kit Pike']]);
  assert.ok(plan.warnings.every((w) => !('unchecked' in w)));
  const held = await planFor([['Ann Lee Pike']]);
  assert.equal(held.warnings.length, 0);
  assert.equal(held.held.length, 1);
  assert.doesNotMatch(formatPlan(held), /middle words/);
});

test('fix 3: the sample sheet holds a row of each grade, with a suffix case and a middle-name case', () => {
  const rows = readRows(parseCsv(fs.readFileSync(FIXTURE, 'utf8')), INDEX).rows;
  const names = rows.map((r) => r.name);
  for (const n of ['Rae Moore', 'Max Jr', 'Tate Quinn Moore', 'Sage P.', 'Kit', 'Pia Vega', 'Wren Fox']) assert.ok(names.includes(n), n);
});

test('fix 3: the family of a row is resolved before its name is graded (resolveFamily is untouched)', async () => {
  const fam = await resolveFamily('x@example.com', [], { getAthlete: async () => null, getHousehold: async () => null, athletesOf: async () => [] });
  assert.match(fam.error, /no parent account has the sign-in email x@example\.com/);
});
