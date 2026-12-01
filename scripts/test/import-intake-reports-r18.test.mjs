import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as report from '../lib/intake-report.mjs';
import { confirmWords } from '../lib/intake-match.mjs';

const { nameGrade, parseCsv, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, planEndLine } = report;
const SUFFIX_ONE_SIDE = 'the names differ only by a suffix on one side';

// ---- fix 1: a suffix on one side only is held, in either direction ---------------------------------------------------------

const SUFFIXED = ['Jr', 'Jnr', 'Sr', 'Snr', 'Junior', 'Senior', 'J.R.', 'jnr.', 'II', 'VI', 'IV', 'XII', '2nd', '5th', 'Jr/Sr', 'S.N.R.'];

test('fix 1: "Max Pike" against the same name with a suffix on one side only is held with its own advice, both directions', () => {
  for (const s of SUFFIXED) {
    for (const [cell, record] of [['Max Pike', `Max Pike ${s}`], [`Max Pike ${s}`, 'Max Pike']]) {
      const g = nameGrade(cell, record, 'pike');
      assert.equal(g.grade, 'held', `"${cell}" against "${record}": ${JSON.stringify(g)}`);
      assert.ok(g.why.includes(SUFFIX_ONE_SIDE), `"${cell}" against "${record}": "${g.why}"`);
    }
  }
});

test('fix 1: a surname that differs, or an initial that disagrees, is still refused, with or without a suffix', () => {
  for (const [cell, record] of [['Max Stone', 'Max Pike'], ['Max Stone', 'Max Pike Jnr'], ['Max Stone Jnr', 'Max Pike'], ['Max Pike', 'Max Stone VI'],
    ['Max S.', 'Max Pike'], ['Max Pike', 'Max S.'], ['Max S.', 'Max Pike Jnr'], ['Max Pike 5th', 'Max Stone']]) {
    assert.equal(nameGrade(cell, record, 'pike').grade, 'refused', `"${cell}" against "${record}"`);
  }
});

test('fix 1: a suffix with a different suffix on the other side, or only a suffix, keeps its old advice and is held', () => {
  const g = nameGrade('Max Pike Jr', 'Max Pike Jnr', 'pike');
  assert.equal(g.grade, 'held');
  assert.doesNotMatch(g.why, new RegExp(SUFFIX_ONE_SIDE));
  assert.equal(nameGrade('Max Jnr', 'Max Jnr', 'pike').grade, 'held');
  assert.match(nameGrade('Max Jnr', 'Max Pike', 'pike').why, /suffix where the surname should be/);
});

// ---- the plan helpers --------------------------------------------------------------------------------------------------------

const FIXTURE = fileURLToPath(new URL('../fixtures/intake-reports-sample.csv', import.meta.url));
const HEAD = parseCsv(fs.readFileSync(FIXTURE, 'utf8'))[0];
const INDEX = matchHeaders(HEAD).index;
const EMAIL = 'dana@example.com';
const rowsOf = (names) => readRows([HEAD, ...names.map((name, i) => HEAD.map((h) => ({
  Name: name, 'Parent Sign-in Email': EMAIL, Ready: 'yes', 'Scientist (1-5)': '4', 'What We Enjoyed': `Sample note ${i}`,
}[h] ?? '')))], INDEX).rows;
const HOUSEHOLD = { id: 'h-pike', guardian: { name: 'Dana Pike' }, name: 'Pike family' };
const planFor = async (names, athleteNames, { confirm = new Set(), stored = new Map() } = {}) => {
  const athletes = athleteNames.map((name, i) => ({ id: `a-${i}`, name, householdId: 'h-pike' }));
  const rows = rowsOf(names);
  const lookups = await lookupReadyRows(rows, async () => ({ household: HOUSEHOLD, athletes }));
  return buildPlan({ rows, lookups, stored, allowTestFamily: false, confirm });
};
const words = (id, cell) => confirmWords(id, cell, EMAIL);

test('fix 1: through the plan, "Max Pike" against "Max Pike Jnr" is held with its line, can be confirmed and is then written', async () => {
  for (const [cell, record] of [['Max Pike', 'Max Pike Jnr'], ['Max Pike VI', 'Max Pike'], ['Max Pike', 'Max Pike 5th'], ['Max Pike J.R.', 'Max Pike']]) {
    const held = await planFor([cell], [record]);
    assert.equal(held.refusals.length, 0, `${cell} / ${record}`);
    assert.deepEqual(held.held.map((h) => h.words), [words('a-0', cell)]);
    assert.match(formatPlan(held), new RegExp(`${SUFFIX_ONE_SIDE}; family surname: pike`));
    const given = await planFor([cell], [record], { confirm: new Set([words('a-0', cell)]) });
    assert.deepEqual(given.accepted.map((a) => a.athlete.id), ['a-0']);
    assert.deepEqual(given.unusedConfirms, []);
  }
});

test('fix 1: a surname that differs is refused through the plan and its confirmation is unused', async () => {
  const plan = await planFor(['Max Stone'], ['Max Pike Jnr'], { confirm: new Set([words('a-0', 'Max Stone')]) });
  assert.equal(plan.refusals.length, 1);
  assert.deepEqual(plan.accepted, []);
  assert.deepEqual(plan.unusedConfirms, [words('a-0', 'Max Stone')]);
});

// ---- fix 2: the plan's last line ---------------------------------------------------------------------------------------------

test('fix 2: held rows and none confirmed: the last line says to check them and run again with --confirm-file; it does not mention --yes', async () => {
  const plan = await planFor(['Max Pike', 'Ann Pike'], ['Max Pike', 'Ann Pike']);
  const line = planEndLine(plan);
  assert.match(line, /Nothing was written\./);
  assert.match(line, /check the held rows/i);
  assert.match(line, /copy the lines you accept into a text file/);
  assert.match(line, /--confirm-file <that file>/);
  assert.doesNotMatch(line, /--yes/);
});

test('fix 2: --yes is mentioned only when a row is confirmed and would be written; an unused confirmation says a --yes run would stop', async () => {
  const some = await planFor(['Max Pike', 'Ann Pike'], ['Max Pike', 'Ann Pike'], { confirm: new Set([words('a-0', 'Max Pike')]) });
  assert.match(planEndLine(some), /--yes/);
  const unused = await planFor(['Max Pike'], ['Max Pike'], { confirm: new Set(['a-0:00000000']) });
  assert.match(planEndLine(unused), /would stop until the unused confirmations are removed/);
  const nothing = await planFor(['Max Stone'], ['Max Pike']);
  assert.doesNotMatch(planEndLine(nothing), /--yes|--confirm-file/);
  assert.match(planEndLine(nothing), /Nothing was written\. No row is waiting/);
});

// ---- fix 3: a held line says what confirming it would do -----------------------------------------------------------------------

test('fix 3: each held row says whether confirming it makes a new report, replaces the unreleased report, or repairs one with no import time', async () => {
  const rows = rowsOf(['Max Pike', 'Ann Pike', 'Kit Pike']);
  const old = (i, importedAt) => [`a-${i}`, { ...rows[i].report, ratings: { ...rows[i].report.ratings, a1: 1 }, status: 'hidden', importedAt }];
  const stored = new Map([old(1, '2026-12-03T20:14:00Z'), old(2, null)]);
  const plan = await planFor(['Max Pike', 'Ann Pike', 'Kit Pike'], ['Max Pike', 'Ann Pike', 'Kit Pike'], { stored });
  const lines = formatPlan(plan).split('\n');
  const first = (n) => lines.find((l) => l.startsWith(`  row ${n}  sheet`));
  assert.match(first(2), /guardian Dana Pike {2}would be a new report {2}the sheet's name is the portal's whole name/);
  assert.match(first(3), /guardian Dana Pike {2}would replace the unreleased report {2}/);
  assert.match(first(4), /guardian Dana Pike {2}would repair a report with no import time {2}/);
});

test('fix 3: a confirmed row reads "confirmed by you; <advice>", not "held because"', async () => {
  const plan = await planFor(['Max Pike', 'Sky Stone'], ['Max Pike', 'Sky Stone'], { confirm: new Set([words('a-0', 'Max Pike'), words('a-1', 'Sky Stone')]) });
  const text = formatPlan(plan);
  assert.match(text, /confirmed by you; the sheet's name is the portal's whole name and its surname is the family's; family surname: pike/);
  assert.match(text, /confirmed by you; the surname is not the family's name on the portal; family surname: pike/);
  assert.doesNotMatch(text, /held because/);
});

// ---- fix 4: the confirmations file has its own message ---------------------------------------------------------------------------

const SCRIPT = fileURLToPath(new URL('../import-intake-reports.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-r18-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('fix 4: a confirmations file that is not UTF-8 text is refused with a message about that file, naming it, and not the sheet export advice', () => {
  const bad = path.join(tmp, 'my-confirmations.txt');
  fs.writeFileSync(bad, Buffer.from([0x70, 0x69, 0x92, 0x3a]));
  const sheet = path.join(tmp, 'sheet.csv');
  fs.writeFileSync(sheet, 'x\n');
  const r = spawnSync(process.execPath, [SCRIPT, '--file', sheet, '--confirm-file', bad], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /confirmations file/);
  assert.match(r.stderr, /plain text file saved as UTF-8/);
  assert.ok(r.stderr.includes('my-confirmations.txt'), r.stderr);
  assert.doesNotMatch(r.stderr, /CSV UTF-8|Google Sheets|Excel/);
  assert.doesNotMatch(r.stdout, /Target:|Rows read/);
});
