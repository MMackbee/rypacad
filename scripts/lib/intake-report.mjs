/**
 * Pure logic for the two intake-report scripts (hq card 42, 2026-11-30):
 * scripts/import-intake-reports.mjs (the sheet's CSV into hidden reports) and
 * scripts/set-report-text.mjs (the academy's fixed text). Imports nothing that
 * can reach a database, so scripts/test/*.test.mjs runs it with `node --test`.
 *
 * Pins (change one, change both): REPORT_ID and the four area keys are the
 * portal's frontend/src/portal/data/seasonReport.js; the text limits are the
 * ones the page lays out for; the report document's shape is the rules'
 * seasonReports block and docs/portal/TEAM.md. This is the ONLY writer of a
 * report's content (the rules let the owner change status only), so every limit
 * is enforced here and a report is never written as released.
 */

import { visible } from './intake-csv.mjs';
import { confirmWords, familySurname, lookupRow, nameAdvice, nameGrade, wordsOf } from './intake-match.mjs';

export { comparableWords, confirmCode, confirmWords, familySurname, lookupRow, nameAdvice, nameGrade, parseConfirmFile, pickAthlete, surnameOfName, qualifyAccount, resolveFamily, usersForEmail, wordsOf } from './intake-match.mjs';

export { decodeUtf8, parseCsv, checkCells, visible } from './intake-csv.mjs';
export const noteColumns = (index) => ['notes.enjoyed', 'notes.swing', 'notes.coach'].map((k) => index[k]);
/** Pure: refuses the whole file when a row the reader padded (it had fewer cells than the header) reads as ready. @param {object[]} rows from readRows */
export function checkPadded(rows) {
  const r = rows.find((x) => x.short && x.ready);
  if (r) throw new Error(`Row ${r.rowNumber}: has fewer cells than the header and still reads as ready. Clear whatever is in the cells after Ready in that row, or fill the row's missing cells.`);
}

export const REPORT_ID = '2026-27-intake';
export const AREAS = ['a1', 'a2', 'a3', 'a4'];

/** Every limit in one place: each is a one-line change. */
export const LIMITS = {
  ratingMin: 1, ratingMax: 5, // whole numbers only
  focusMax: 120, noteMax: 600, writerMax: 40,
  speedMin: 20, speedMax: 200, // mph
  powerMin: 1, powerMax: 9999, // above 0: a power score of 0 is refused, like a speed of 0
};

/** The text document's limits (reportTexts/{reportId}). */
export const TEXT_LIMITS = { title: 80, intro: 1500, areaTitle: 60, areaBody: 2000, linkLabel: 80, scale: 800, numbers: 800, closing: 2000 };

const AREA_NAMES = ['Scientist', 'Engineer', 'Warrior', 'Artist'];

/**
 * Every column: the field it fills, the heading it expects and accepted alternates (matched without regard to case,
 * surrounding or doubled spaces). The headings are the sheet's own header row (the lead, 2026-11-30); the last thirteen
 * are not yet confirmed against the sheet. `required` false: the column may be absent.
 */
export const COLUMNS = [
  { key: 'name', heading: 'Name', alternates: [], required: true },
  { key: 'email', heading: 'Parent Sign-in Email', alternates: [], required: true },
  { key: 'ready', heading: 'Ready', alternates: [], required: true },
  ...AREA_NAMES.map((n, i) => ({ key: `rating.a${i + 1}`, heading: `${n} (1-5)`, alternates: [], required: true })),
  ...AREA_NAMES.map((n, i) => ({ key: `focus.a${i + 1}`, heading: `${n} Focus`, alternates: [], required: true })),
  { key: 'notes.enjoyed', heading: 'What We Enjoyed', alternates: [], required: true },
  { key: 'notes.swing', heading: 'Parallax & Swing Comment', alternates: [], required: true },
  { key: 'notes.coach', heading: 'Coach Notes', alternates: [], required: true },
  { key: 'predictedSpeed', heading: 'Predicted CHS (mph)', alternates: [], required: true },
  { key: 'powerScore', heading: 'Power Score', alternates: [], required: true },
  { key: 'writtenBy', heading: 'Written by', alternates: [], required: false },
];

/** The test-result columns of the sheet: not imported and not stored. */
export const IGNORED_HEADINGS = ['Top Right (kg)', 'Top Left (kg)', 'Avg Top Grip (kg)', 'Vertical Jump (in)', 'MB Chest Pass (ft)', 'MB Overhead Pass (ft)'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const READY_WORDS = new Set(['yes', 'y', 'true', 'x']);
// Control characters (C0, DEL, C1), the line and paragraph separators, the direction marks, overrides and isolates. A note may hold tabs; no other cell may. (The sheet's cells never hold a line break: checkCells refuses the file first. CTRL_NOTE also checks the text file of set-report-text, where a line break is fine.)
const CTRL_ANY = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
const CTRL_NOTE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
const HAS_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/u;
/** Checked before the rows are read one by one. */
export const FILE_LIMITS = { maxRows: 2000, maxBytes: 5 * 1024 * 1024 };
/** Pure: why a file is too big ({bytes} from its size, {records} from the parse), or null. */
export const sizeProblem = ({ bytes, records }) => {
  const rows = records ? records.slice(1).filter((r) => !r.every((c) => c.trim() === '')).length : 0;
  if (bytes > FILE_LIMITS.maxBytes) return `The file is ${(bytes / 1048576).toFixed(1)} MB; the limit is 5 MB.`;
  return rows > FILE_LIMITS.maxRows ? `The file has ${rows} data rows; the limit is 2,000 data rows.` : null;
};

export const normHeading = (s) => String(s ?? '').replace(/[\s ]+/g, ' ').trim().toLowerCase();
const len = (s) => [...s].length;

/** Matches the header row to COLUMNS. @return {{error?: string, index?: object, ignored: string[], unknown: string[]}} */
export function matchHeaders(header) {
  const wanted = new Map();
  for (const c of COLUMNS) for (const h of [c.heading, ...c.alternates]) wanted.set(normHeading(h), c);
  const ignoredSet = new Set(IGNORED_HEADINGS.map(normHeading));
  const index = {};
  const ignored = [];
  const unknown = [];
  const problems = [];
  header.forEach((raw, i) => {
    const h = normHeading(raw);
    if (!h) return;
    const col = wanted.get(h);
    if (col) {
      if (col.key in index) problems.push(`The heading "${col.heading}" appears twice.`);
      else index[col.key] = i;
    } else if (ignoredSet.has(h)) ignored.push(String(raw).trim());
    else unknown.push(String(raw).trim());
  });
  for (const c of COLUMNS) if (c.required && !(c.key in index)) problems.push(`The sheet has no "${c.heading}" column.`);
  return problems.length ? { error: problems.join('\n'), ignored, unknown } : { index, ignored, unknown };
}

const isBlank = (cells) => cells.every((c) => String(c).trim() === '');
export const firstNameOf = (name) => String(name ?? '').trim().split(/\s+/)[0] ?? '';

/** Pure: a ready row that can be looked up: it has a first name and an email that is one, whatever its other problems. */
export const canLookUp = (r) => !!(r.ready && !r.unsafe && r.firstName && EMAIL_RE.test(r.email));

function parseRating(raw, label, errors) {
  const s = raw.trim();
  if (s === '') return null;
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  if (!(n >= LIMITS.ratingMin && n <= LIMITS.ratingMax)) { errors.push(`${label} is not a whole number from ${LIMITS.ratingMin} to ${LIMITS.ratingMax}`); return null; }
  return n;
}
function parseText(raw, max, label, errors) { // control characters are refused for the whole row, in readRows
  const s = raw.trim();
  if (s === '') return null;
  if (len(s) > max) errors.push(`${label} is ${len(s)} characters; the limit is ${max}`);
  return s;
}
function parseNumber(raw, min, max, label, errors) {
  const s = raw.trim();
  if (s === '') return null;
  const n = /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  if (!(n >= min && n <= max)) { errors.push(`${label} is not a number from ${min} to ${max} (leave the cell blank if it was not tested)`); return null; }
  return n;
}

/** Pure: the sheet's data rows, each with its own content and its own parse problems. */
export function readRows(records, index) {
  const rows = []; let blank = 0;
  const labelOf = (k) => (/^(rating|focus)\./.test(k) ? `${AREA_NAMES[Number(k.slice(-1)) - 1]} ${k.startsWith('focus') ? 'focus' : 'rating'}` : COLUMNS.find((c) => c.key === k).heading);
  const headingOf = new Map(Object.entries(index).map(([k, n]) => [n, labelOf(k)]));
  const multi = new Set(noteColumns(index));
  records.slice(1).forEach((cells, i) => {
    if (isBlank(cells)) { blank++; return; }
    const get = (k) => (k in index ? String(cells[index[k]] ?? '') : '');
    const errors = [];
    const ready = READY_WORDS.has(get('ready').trim().toLowerCase());
    const name = get('name').replace(/\s+/g, ' ').trim();
    const email = get('email').trim();
    const r = { rowNumber: i + 2, ready, name, nameCell: get('name'), firstName: firstNameOf(name), email, errors, report: null, short: !!cells.padded };
    if (ready) {
      // A control character in any cell refuses the row; one in its name or email also keeps it from being looked up.
      const mailable = new Set([...AREAS.map((a) => index[`focus.${a}`]), ...['notes.enjoyed', 'notes.swing', 'notes.coach', 'writtenBy'].map((k) => index[k])]);
      cells.forEach((v, n) => {
        const label = headingOf.get(n) ?? (String(records[0][n]).trim() || `Column ${n + 1}`);
        const own = n === index.name || n === index.email;
        if ((multi.has(n) ? CTRL_NOTE : CTRL_ANY).test(String(v))) { errors.push(`${label} holds a control character`); if (own) r.unsafe = true; }
        if (String(v).includes('\uFFFD')) { errors.push(`${label} holds a character that did not read correctly`); if (own) r.unsafe = true; }
        if (mailable.has(n) && HAS_EMAIL.test(String(v))) errors.push(`${label} holds an email address`);
      });
      if (!r.firstName) errors.push('the Name cell is empty');
      if (!EMAIL_RE.test(email)) errors.push('the parent email is not an email');
      const ratings = {}; const focus = {};
      AREAS.forEach((a, n) => {
        ratings[a] = parseRating(get(`rating.${a}`), `${AREA_NAMES[n]} rating`, errors);
        focus[a] = parseText(get(`focus.${a}`), LIMITS.focusMax, `${AREA_NAMES[n]} focus`, errors);
      });
      const notes = {
        enjoyed: parseText(get('notes.enjoyed'), LIMITS.noteMax, 'What We Enjoyed', errors),
        swing: parseText(get('notes.swing'), LIMITS.noteMax, 'Parallax & Swing Comment', errors),
        coach: parseText(get('notes.coach'), LIMITS.noteMax, 'Coach Notes', errors),
      };
      const report = {
        ratings, focus, notes,
        predictedSpeed: parseNumber(get('predictedSpeed'), LIMITS.speedMin, LIMITS.speedMax, 'Predicted CHS', errors),
        powerScore: parseNumber(get('powerScore'), LIMITS.powerMin, LIMITS.powerMax, 'Power Score', errors),
        writtenBy: parseText(get('writtenBy'), LIMITS.writerMax, 'Written by', errors),
      };
      if (!errors.length && filledCount(report).total === 0) errors.push('the row has nothing written at all');
      r.report = report;
    }
    rows.push(r);
  });
  return { rows, blank };
}

/** Pure: how much of a report is filled, for the plan line (counts only, never a value). */
export function filledCount(report) {
  const ratings = AREAS.filter((a) => report.ratings[a] != null).length;
  const focus = AREAS.filter((a) => report.focus[a] != null).length;
  const notes = ['enjoyed', 'swing', 'coach'].filter((k) => report.notes[k] != null).length;
  const numbers = [report.predictedSpeed, report.powerScore].filter((v) => v != null).length;
  return { ratings, focus, notes, numbers, total: ratings + focus + notes + numbers };
}

/** Pure: the content of two reports is the same (status and times are not content). */
export function sameContent(a, b) {
  const pick = (r) => JSON.stringify({
    ratings: AREAS.map((k) => r.ratings?.[k] ?? null), focus: AREAS.map((k) => r.focus?.[k] ?? null),
    notes: ['enjoyed', 'swing', 'coach'].map((k) => r.notes?.[k] ?? null),
    predictedSpeed: r.predictedSpeed ?? null, powerScore: r.powerScore ?? null, writtenBy: r.writtenBy ?? null,
  });
  return pick(a) === pick(b);
}

/**
 * The script's lookup step: every ready row that canLookUp is looked up, whatever else is wrong with it (a row refused for
 * another reason still counts as the athlete it names, so a second row for that athlete is caught). `familyOf(email)`
 * answers {error} or {household, athletes}. @return {Promise<Map<number, {athlete?, household?, error?}>>} by row number.
 */
export async function lookupReadyRows(rows, familyOf) {
  const lookups = new Map();
  for (const r of rows.filter(canLookUp)) lookups.set(r.rowNumber, lookupRow(r, await familyOf(r.email)));
  return lookups;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const textsOf = (r) => [...AREAS.map((a) => r.focus[a]), r.notes.enjoyed, r.notes.swing, r.notes.coach, r.writtenBy].filter(Boolean);
const WORD = /[\p{L}\p{N}]+/gu;
const folds = (s) => [...new Set([s.toLowerCase(), s.toUpperCase().toLowerCase()])]; // the regular expression's own folding, and the long way round (ß, ẞ)
/** Pure: the first names of a file, each once (whatever its case), indexed by their first word, so a row checks only the names whose first word it holds. */
export function nameIndex(firstNames) {
  const seen = new Set();
  const byWord = new Map(); const noWord = [];
  firstNames.filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).forEach((name, order) => {
    const w = name.match(WORD)?.[0];
    const entry = { name, order };
    if (w) folds(w).forEach((k) => byWord.set(k, [...(byWord.get(k) ?? []), entry])); else noWord.push(entry);
  });
  return { byWord, noWord };
}
/** Pure: other athletes' first names (from the same file, or their nameIndex) that appear as whole words in this row's text. */
export function mentionedNames(row, others) {
  const { byWord, noWord } = Array.isArray(others) ? nameIndex(others) : others;
  const blob = textsOf(row.report).join('\n');
  const cands = new Set(noWord);
  for (const w of blob.match(WORD) ?? []) for (const k of folds(w)) for (const e of byWord.get(k) ?? []) cands.add(e);
  return [...cands].sort((a, b) => a.order - b.order).map((e) => e.name).filter((n) => n.toLowerCase() !== row.firstName.toLowerCase()
    && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, 'iu').test(blob));
}

/** Pure: a stored report has an import time when its importedAt reads as a timestamp (the script hands in null for a stored field that is not one). */
const hasStoredTime = (report) => typeof report?.importedAt === 'string' && !Number.isNaN(Date.parse(report.importedAt));
/** The athlete as the owner checks a row: the whole name as the portal has it, and the family's name. */
const whoIs = (athlete, household) => `${athlete.name}, ${household?.name ?? 'no family name'}`;
const CONFIRMED = (why) => `confirmed by you; ${why}`;
const KIND = { new: 'new', replace: 'replaces the unreleased report', repair: 'replaces a report with no import time', unchanged: 'unchanged' };
const WOULD = { new: 'would be a new report', replace: 'would replace the unreleased report', repair: 'would repair a report with no import time' };
/** Pure: the run's line for one confirmed row it wrote: the Name cell as typed, the whole athlete and family, and why it was held. */
export const writtenLine = ({ row, athlete, household, why }) => `  row ${row.rowNumber}  sheet "${row.name}"  athlete ${whoIs(athlete, household)}  written, ${CONFIRMED(why)}`;

/**
 * Pure: what the run would do. rows: from readRows; lookups: by row number; stored: the athlete's stored report (or null) by athlete id;
 * confirm: the words the owner gave with --confirm, each `<athleteId>:<code>` (intake-match.mjs confirmWords). A held row (the Name cell matched
 * on the first name only) is written only when the words printed for that very row (its athlete, its Name cell as typed and its email) were
 * given; a confirmation changes nothing else: it never lifts a refusal and never picks the athlete. A confirmation that matches no held
 * row of this file as it reads now (no code, a wrong code, a row that changed, a row that is not held) is listed in unusedConfirms.
 */
export function buildPlan({ rows, lookups, stored, allowTestFamily = false, confirm = new Set() }) {
  const ready = rows.filter((r) => r.ready);
  const reasons = new Map(ready.map((r) => [r.rowNumber, [...r.errors]]));
  const found = new Map();
  const grades = new Map(); // row -> {grade, why}
  for (const r of ready) {
    const l = lookups.get(r.rowNumber);
    if (!l || l.error) { if (l?.error) reasons.get(r.rowNumber).push(l.error); continue; }
    found.set(r.rowNumber, l);
    const g = nameGrade(r.name, l.athlete.name, familySurname(l.household));
    if (g.grade === 'refused') reasons.get(r.rowNumber).push(g.why ?? "the sheet's surname does not match the athlete found for this email");
    else grades.set(r.rowNumber, g);
    if ((l.household?.test === true || l.athlete.test === true) && !allowTestFamily) {
      reasons.get(r.rowNumber).push('this is a test family (pass --allow-test-family to import it)');
    }
  }
  const byAthlete = new Map();
  for (const [n, l] of found) byAthlete.set(l.athlete.id, [...(byAthlete.get(l.athlete.id) ?? []), n]);
  for (const [id, list] of byAthlete) {
    if (list.length > 1) for (const n of list) reasons.get(n).push(`rows ${list.join(' and ')} are the same athlete (${id}); ${list.length > 2 ? 'none of them is' : 'neither is'} written`);
  }
  const accepted = [];
  const unchanged = [];
  const held = [];
  const unchangedWords = new Set(); // a confirmation given for an unchanged row is not unused: that row needs nothing
  for (const r of ready) {
    const l = found.get(r.rowNumber);
    if (l && !reasons.get(r.rowNumber).length) {
      const old = stored.get(l.athlete.id) ?? null;
      if (old && sameContent(old, r.report) && (old.status === 'released' || hasStoredTime(old))) {
        unchanged.push({ row: r, athlete: l.athlete, household: l.household });
        unchangedWords.add(confirmWords(l.athlete.id, r.nameCell ?? r.name, r.email));
        continue;
      }
      if (old?.status === 'released') { reasons.get(r.rowNumber).push('this athlete\'s report is already released and the sheet differs; pull it back first'); continue; }
      const kind = old ? (hasStoredTime(old) ? 'replace' : 'repair') : 'new';
      // No row is written because its name matched: a row is held, and written only when the words printed for it were given.
      const why = nameAdvice(grades.get(r.rowNumber), familySurname(l.household));
      const words = confirmWords(l.athlete.id, r.nameCell ?? r.name, r.email);
      const confirmed = confirm.has(words);
      held.push({ row: r, athlete: l.athlete, household: l.household, why, kind, confirmed, words });
      if (confirmed) accepted.push({ row: r, athlete: l.athlete, household: l.household, kind, confirmed: true, why });
    }
  }
  accepted.sort((x, y) => x.row.rowNumber - y.row.rowNumber);
  const heldWords = new Set(held.map((h) => h.words));
  const unusedConfirms = [...confirm].filter((words) => !heldWords.has(words) && !unchangedWords.has(words));
  const refusals = ready.filter((r) => reasons.get(r.rowNumber).length).map((r) => ({
    rowNumber: r.rowNumber, reasons: reasons.get(r.rowNumber), name: r.name, athlete: found.get(r.rowNumber)?.athlete ?? null, household: found.get(r.rowNumber)?.household ?? null,
  }));
  const names = nameIndex(ready.map((r) => r.firstName));
  const warnings = ready.filter((r) => r.report && !reasons.get(r.rowNumber).length)
    .map((r) => ({
      rowNumber: r.rowNumber, names: mentionedNames(r, names),
    })).filter((w) => w.names.length);
  return { accepted, held, unusedConfirms, unchanged, refusals, warnings, rowsRead: rows.length, notReady: rows.length - ready.length, shortRows: rows.filter((r) => r.short && !r.ready).map((r) => r.rowNumber) };
}

/** Pure: the line that stops a real run when a --confirm matched no held row of this file, or null. */
export const unusedConfirmMessage = (plan) => (plan.unusedConfirms?.length
  ? `Not used: these confirmations matched nothing: ${plan.unusedConfirms.join(', ')}. A confirmation applies only to a held row of this plan, as that row reads now, with the words the plan prints under it; remove it, or run the plan again and use the words it prints.` : null);

/** Pure: why a real run must stop before writing anything (a --confirm that matched no held row), or null. A plan-only run never stops. */
export const stopBeforeWrite = (plan, { yes }) => {
  const unused = yes ? unusedConfirmMessage(plan) : null;
  return unused ? `Nothing was written. ${unused}` : null;
};

/** Pure: the last line of a plan-only run: what the owner does next, from what the plan holds. */
export function planEndLine(plan) {
  const waiting = plan.held.filter((h) => !h.confirmed).length;
  const nothing = '\nNothing was written.';
  if (plan.unusedConfirms.length) return `${nothing} A run with --yes would stop until the unused confirmations are removed.`;
  if (plan.accepted.length) return `${nothing} Run again with --yes to write the rows under "Would write".${waiting ? ` The ${waiting} held ${waiting === 1 ? 'row stays' : 'rows stay'} unwritten.` : ''}`;
  return waiting ? `${nothing} Check the held rows, copy the lines you accept into a text file, and run again with --confirm-file <that file>.` : `${nothing} No row is waiting for your confirmation.`;
}

/** Pure: the plan as text. Holds counts and names, never a rating, a note or a number. */
export function formatPlan(plan, { ignored = [], unknown = [], blank = 0 } = {}) {
  const out = [];
  if (ignored.length) out.push(`Ignored (test columns, not imported): ${ignored.join(', ')}`);
  if (unknown.length) out.push(`Ignored (not in the import): ${unknown.join(', ')}`);
  out.unshift(`Data rows read: ${plan.rowsRead}. Check this against the number of rows in your sheet.`);
  out.push(`Rows read ${plan.rowsRead}${blank ? ` (${blank} empty rows skipped)` : ''}; not ready ${plan.notReady}.`);
  const short = plan.shortRows ?? [];
  if (short.length) out.push(`Rows with fewer cells than the header, read as not ready: ${short.length > 1 ? 'rows' : 'row'} ${short.length > 1 ? `${short.slice(0, -1).join(', ')} and ${short[short.length - 1]}` : short[0]}.`);
  const line = ({ row, athlete, household, kind, confirmed, why }) => {
    const c = filledCount(row.report);
    return `  row ${row.rowNumber}  sheet "${row.name}"  athlete ${whoIs(athlete, household)}  ${KIND[kind]}  (${c.ratings} ratings, ${c.focus} focus lines, ${c.notes} notes, ${c.numbers} numbers)${confirmed ? `  ${CONFIRMED(why)}` : ''}`;
  };
  out.push(plan.accepted.length ? 'Would write:' : 'Nothing to write.');
  out.push(...plan.accepted.map(line));
  if (plan.unchanged.length) { out.push('Unchanged (already stored, not written):'); out.push(...plan.unchanged.map((u) => line({ ...u, kind: 'unchanged' }))); }
  if (plan.refusals.length) { out.push('Refused:'); out.push(...plan.refusals.map((f) => `  row ${f.rowNumber}: ${f.reasons.join('; ')}${f.athlete ? ` (sheet "${f.name}", athlete ${whoIs(f.athlete, f.household)})` : ''}`)); }
  const waiting = (plan.held ?? []).filter((h) => !h.confirmed);
  if (waiting.length) {
    out.push('Held for your confirmation (not written). Check each row against your sheet; copy the lines you accept, as they stand, into your confirmations file:');
    for (const h of waiting) {
      const guardian = h.household?.guardian?.name ?? 'none on record';
      out.push(`  row ${h.row.rowNumber}  sheet "${h.row.name}"  athlete ${h.athlete.name}  guardian ${guardian}  ${WOULD[h.kind]}  ${h.why}`,
        `    ${h.words}  # row ${h.row.rowNumber}: "${h.row.name}" is ${h.athlete.name} (guardian ${guardian})`);
    }
    out.push('The Name cell does not prove the athlete is the child you mean. Each line belongs to its row as it reads now: if the row changes, run the plan again. A line accepts one row only.');
  }
  const unused = unusedConfirmMessage(plan);
  if (unused) out.push(unused);
  if (plan.warnings.length) { out.push('Warnings:'); out.push(...plan.warnings.map((w) => `  row ${w.rowNumber}: the text mentions ${w.names.map((n) => `"${n}"`).join(', ')}, another athlete in this file`)); }
  out.push(`Totals: ${plan.accepted.length} confirmed, to be written; ${waiting.length} held, waiting for confirmation; ${plan.refusals.length} refused; ${plan.unchanged.length} unchanged; ${plan.warnings.length} warnings; ${plan.notReady} not ready.`);
  return out.map(visible).join('\n'); // every entry is one line, so only a control character inside a name, heading or email is escaped
}

/** Pure: the document to write. Always hidden; never released. */
export function reportDocument(athleteId, report) {
  return {
    athleteId, reportId: REPORT_ID, status: 'hidden',
    ratings: { ...report.ratings }, focus: { ...report.focus }, notes: { ...report.notes },
    predictedSpeed: report.predictedSpeed, powerScore: report.powerScore, writtenBy: report.writtenBy,
    releasedAt: null, releasedBy: null, releasedRev: null,
  };
}

/** Pure: the writes of one run (one per accepted row), each under its read's update time. importedAt is the server's. */
export function buildReportWrites(accepted, { docName, fsFields, updateTimes }) {
  return accepted.map(({ athlete, row }) => {
    const doc = reportDocument(athlete.id, row.report);
    if (doc.status !== 'hidden') throw new Error('A report is never imported as anything but hidden.');
    const updateTime = updateTimes.get(athlete.id);
    return {
      athleteId: athlete.id,
      write: {
        update: { name: docName(`athletes/${athlete.id}/seasonReports`, REPORT_ID), fields: fsFields(doc) },
        updateTransforms: [{ fieldPath: 'importedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: updateTime ? { updateTime } : { exists: false },
      },
    };
  });
}

// ---- the fixed text (scripts/set-report-text.mjs) -------------------------

const TEXT_KEYS = ['title', 'intro', 'areas', 'scale', 'numbers', 'closing'];
const AREA_KEYS = ['title', 'body', 'linkLabel', 'linkUrl'];

/** Pure: validates the text file's content. @return {{errors: string[], text?: object}} */
export function validateText(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: ['The file must hold one JSON object.'] };
  for (const k of Object.keys(obj)) if (!TEXT_KEYS.includes(k)) errors.push(`Unknown field "${k}" (approval is a separate step: --approve).`);
  const str = (v, max, label, { optional = false } = {}) => {
    if (v == null || v === '') { if (!optional) errors.push(`${label} is required.`); return null; }
    if (typeof v !== 'string') { errors.push(`${label} must be text.`); return null; }
    if (len(v) > max) errors.push(`${label} is ${len(v)} characters; the limit is ${max}.`);
    if (CTRL_NOTE.test(v)) errors.push(`${label} holds a control character.`);
    return v;
  };
  const text = {
    title: str(obj.title, TEXT_LIMITS.title, 'title'), intro: str(obj.intro, TEXT_LIMITS.intro, 'intro', { optional: true }),
    scale: str(obj.scale, TEXT_LIMITS.scale, 'scale'), numbers: str(obj.numbers, TEXT_LIMITS.numbers, 'numbers', { optional: true }),
    closing: str(obj.closing, TEXT_LIMITS.closing, 'closing', { optional: true }), areas: [],
  };
  if (!Array.isArray(obj.areas) || obj.areas.length !== 4) errors.push('areas must be a list of exactly four.');
  else {
    obj.areas.forEach((a, i) => {
      const at = `area ${i + 1}`;
      if (!a || typeof a !== 'object') { errors.push(`${at} must be an object.`); return; }
      for (const k of Object.keys(a)) if (!AREA_KEYS.includes(k)) errors.push(`${at}: unknown field "${k}".`);
      const url = str(a.linkUrl, 2000, `${at} linkUrl`, { optional: true });
      const label = str(a.linkLabel, TEXT_LIMITS.linkLabel, `${at} linkLabel`, { optional: true });
      if (url && !/^https:\/\/[^\s]+$/.test(url)) errors.push(`${at} linkUrl must start with https:// and hold no spaces.`);
      if (!!url !== !!label) errors.push(`${at}: give both linkLabel and linkUrl, or neither.`);
      text.areas.push({ title: str(a.title, TEXT_LIMITS.areaTitle, `${at} title`), body: str(a.body, TEXT_LIMITS.areaBody, `${at} body`), linkLabel: label, linkUrl: url });
    });
  }
  return errors.length ? { errors } : { errors, text };
}

/** Pure: the text as a reader sees it, block by block. */
export function formatText(t) {
  const out = [`TITLE\n${t.title}`];
  if (t.intro) out.push(`OPENING\n${t.intro}`);
  (t.areas ?? []).forEach((a, i) => out.push(`AREA ${i + 1}: ${a.title}\n${a.body}${a.linkUrl ? `\nLink: ${a.linkLabel} -> ${a.linkUrl}` : ''}`));
  out.push(`RATING SCALE\n${t.scale}`);
  if (t.numbers) out.push(`NOTE ON THE TWO NUMBERS\n${t.numbers}`);
  if (t.closing) out.push(`CLOSING\n${t.closing}`);
  return out.join('\n\n');
}

/** Pure: what set-report-text does: mode 'write' (a file) or 'approve' (no file) -> {action: 'write'|'approve'|'refuse'|'none', approved?, message}. */
export function decideText({ mode, stored, replaceApproved = false }) {
  if (mode === 'approve') {
    if (!stored) return { action: 'refuse', message: 'No text is stored yet. Load one with --file first.' };
    if (stored.approved === true) return { action: 'none', message: 'The stored text is already approved; nothing to do.' };
    return { action: 'approve', approved: true, message: 'Would mark the stored text approved. From then on a report can be released and families read this wording.' };
  }
  if (stored?.approved === true && !replaceApproved) {
    return { action: 'refuse', message: 'The stored text is already approved, so families with a released report see it. Nothing was written. To replace it, run again with --replace-approved.' };
  }
  if (stored?.approved === true) {
    return { action: 'write', approved: true, message: 'Would replace the approved text and keep it approved: families with a released report see the new wording at once.' };
  }
  return { action: 'write', approved: false, message: `Would ${stored ? 'replace the unapproved' : 'store a new'} text, not approved. Check it, then run with --approve.` };
}

// ---- the command lines -----------------------------------------------------

const ID_RE = /^[^\s/\u0000-\u001F\u007F-\u009F]{1,137}$/u; // an athlete id of up to 128 characters, a colon and the eight-character code
function parseFlags(argv, { values, flags, repeat = [] }) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (flags.includes(a)) out[a.slice(2)] = true;
    else if (repeat.includes(a)) {
      const v = argv[++i];
      if (v == null || v.startsWith('--') || !ID_RE.test(v)) return { error: `${a} needs an athlete id and its code (<athleteId>:<code>), as the plan prints it.` };
      out[a.slice(2)] = [...(out[a.slice(2)] ?? []), v];
    } else if (values.includes(a)) {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) return { error: `${a} needs a value.` };
      if (a.slice(2) in out) return { error: `Pass ${a} only once.` };
      out[a.slice(2)] = v;
    } else return { error: `Unknown argument: ${a}` };
  }
  return { out };
}

/** Pure: import-intake-reports.mjs --file <csv> [--confirm <athleteId>:<code>]... [--confirm-file <path>] [--prod] [--allow-test-family] [--yes]. Without --yes it only prints its plan. */
export function parseImportArgs(argv) {
  const r = parseFlags(argv, { values: ['--file', '--confirm-file'], flags: ['--prod', '--allow-test-family', '--yes'], repeat: ['--confirm'] });
  if (r.error) return r;
  const { out } = r;
  if (!out.file) return { error: 'Pass --file with the CSV export of the sheet.' };
  return { file: out.file, confirmFile: out['confirm-file'] ?? null, confirm: [...new Set(out.confirm ?? [])], prod: !!out.prod, allowTestFamily: !!out['allow-test-family'], yes: !!out.yes };
}

/** Pure: set-report-text.mjs --file <json> | --approve, [--prod] [--replace-approved] [--yes]. */
export function parseTextArgs(argv) {
  const r = parseFlags(argv, { values: ['--file'], flags: ['--prod', '--approve', '--replace-approved', '--yes'] });
  if (r.error) return r;
  const { out } = r;
  if (!!out.file === !!out.approve) return { error: 'Pass exactly one of --file <json> or --approve.' };
  if (out.approve && out['replace-approved']) return { error: '--replace-approved goes with --file, not --approve.' };
  return { file: out.file ?? null, approve: !!out.approve, prod: !!out.prod, replaceApproved: !!out['replace-approved'], yes: !!out.yes };
}
