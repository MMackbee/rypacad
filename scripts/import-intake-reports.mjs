#!/usr/bin/env node
/**
 * Import the intake reports from the owner's sheet (hq card 42, 2026-11-30).
 *
 *   node scripts/import-intake-reports.mjs --file sheet.csv [--confirm <athleteId>:<code>]... [--confirm-file <path>] [--prod] [--allow-test-family] [--yes]
 *
 * WITHOUT --yes this only prints its plan and writes nothing (there is no
 * --dry-run flag). --yes writes. The plan shows, for each ready row, the
 * athlete it found, then each refusal with its reason, then warnings and
 * totals. It prints no rating, note or number.
 *
 * What --yes writes: athletes/{id}/seasonReports/2026-27-intake, one commit per
 * accepted row, status 'hidden', importedAt the server's time, each under the
 * update time of the read it was checked against (a report that was released
 * in the meantime fails its own commit and is listed). Never status released:
 * the owner releases from the portal. A row identical to what is stored is
 * counted "unchanged" and not written. A row that differs from a RELEASED
 * report is refused (pull it back first). Running it again with a corrected
 * row replaces that athlete's unreleased report.
 *
 * A child is found the way scripts/comp-membership.mjs finds one: the parent's
 * sign-in email gives the household, the child's first name picks exactly one
 * athlete in it. Only an account that speaks for the household is used for that
 * (a parent with a household, or an adult who signed up for themselves; a child's
 * own login and staff accounts are not: scripts/lib/intake-match.mjs). NO ROW IS
 * WRITTEN BECAUSE ITS NAME MATCHED. A row whose surname differs, or whose
 * one-letter surname is not the first letter of the portal's surname, is
 * refused. Every other row is HELD: the plan lists it with how the names agree
 * (advice only) and, under it, one line for the owner's confirmations file:
 * <athleteId>:<code>  # a note. The code is worked out from the athlete's id, the
 * row's Name cell as typed and the row's email, so it changes when any of them
 * changes. A row is written only when the run carries its words: --confirm
 * <athleteId>:<code> (repeatable) or --confirm-file <path> (one per line; blank
 * lines and lines starting with # are ignored; from " #" on a line is a note; a
 * malformed line refuses the run). A confirmation never lifts a refusal; one that
 * matches no held or unchanged row as it reads now stops a real run before
 * anything is written. A row already stored unchanged needs nothing. Test
 * families are refused unless --allow-test-family.
 * Production auth is scripts/lib/prod-auth.mjs; the emulator without --prod.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withDocId } from './lib/doc-shape.mjs';
import { resolveTarget, queryCollection, eqFilter, getDoc, docName, fsFields, fsDecode, commit, PROJECT_ID } from './lib/firestore-rest.mjs';
import {
  REPORT_ID, resolveFamily, usersForEmail, stopBeforeWrite, writtenLine, parseCsv, decodeUtf8, checkCells, checkPadded, matchHeaders, readRows, lookupReadyRows, buildPlan, formatPlan, parseConfirmFile, buildReportWrites, parseImportArgs, sizeProblem, visible,
} from './lib/intake-report.mjs';

const USAGE = 'Usage: node scripts/import-intake-reports.mjs --file <csv> [--confirm <athleteId>:<code>]... [--confirm-file <path>] [--prod] [--allow-test-family] [--yes]\nWithout --yes it only prints its plan and writes nothing.';

/** One read of a doc and its updateTime together, so the precondition guards the values checked. */
async function readWithTime(target, collectionPath, id) {
  const res = await fetch(`${target.base}/projects/${PROJECT_ID}/databases/(default)/documents/${collectionPath}/${id}`, { headers: { Authorization: target.auth } });
  if (res.status === 404) return { data: null, updateTime: null };
  if (!res.ok) throw new Error(`Read ${collectionPath}/${id} failed (${res.status})`);
  const body = await res.json();
  const data = withDocId(id, fsDecode(body.fields || {}));
  if (!('timestampValue' in (body.fields?.importedAt ?? {}))) data.importedAt = null; // a stored importedAt that is not a timestamp reads as none
  return { data, updateTime: body.updateTime };
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseImportArgs(argv);
  if (args.error) { console.error(`${args.error}\n${USAGE}`); return 1; }
  const confirm = new Set(args.confirm);
  if (args.confirmFile) {
    let fileText;
    try {
      if (fs.statSync(args.confirmFile).size > 1_000_000) { console.error('Nothing was read. The confirmations file is over 1 MB.'); return 1; }
      fileText = decodeUtf8(fs.readFileSync(args.confirmFile));
    } catch (e) { console.error(`Cannot read ${visible(args.confirmFile)}: ${visible(e.message)}`); return 1; }
    if (fileText.error) { console.error(`Nothing was read. ${fileText.error}`); return 1; }
    const parsed = parseConfirmFile(fileText.text);
    if (parsed.error) { console.error(parsed.error); return 1; }
    for (const words of parsed.confirm) confirm.add(words);
  }
  let text;
  try {
    // A file over the size limit is refused from its size alone, before any of it is read.
    const tooBig = sizeProblem({ bytes: fs.statSync(args.file).size });
    if (tooBig) { console.error(`Nothing was read. ${tooBig}`); return 1; }
    const decoded = decodeUtf8(fs.readFileSync(args.file));
    if (decoded.error) { console.error(`Nothing was read. ${decoded.error}`); return 1; }
    text = decoded.text;
  } catch (e) { console.error(`Cannot read ${args.file}: ${e.message}`); return 1; }
  let records;
  try { records = parseCsv(text); } catch (e) { console.error(`Nothing was read. The file is refused whole: ${visible(e.message)}`); return 1; }
  if (!records.length) { console.error('The file is empty.'); return 1; }
  const tooMany = sizeProblem({ records });
  if (tooMany) { console.error(`Nothing was read. ${tooMany}`); return 1; }
  const heads = matchHeaders(records[0]);
  if (heads.error) { console.error(`Nothing was read. The file's headings do not match:\n${heads.error}`); return 1; }
  try { checkCells(records); } catch (e) { console.error(`Nothing was read. The file is refused whole: ${visible(e.message)}`); return 1; }
  const { rows, blank } = readRows(records, heads.index);
  try { checkPadded(rows); } catch (e) { console.error(`Nothing was read. The file is refused whole: ${visible(e.message)}`); return 1; }

  const target = await resolveTarget({ prod: args.prod });
  console.log(`Target: ${target.label}${args.yes ? '' : ' (plan only, nothing is written)'}`);

  // Each ready row with a first name and an email, whatever its other problems: sign-in email -> the accounts that speak for a household
  // (lib/intake-match.mjs) -> the one athlete with that first name.
  const io = {
    getAthlete: (id) => getDoc(target, 'athletes', id),
    getHousehold: (id) => getDoc(target, 'households', id),
    athletesOf: (householdId) => queryCollection(target, { from: [{ collectionId: 'athletes' }], where: eqFilter('householdId', householdId) }),
  };
  const families = new Map();
  const familyOf = async (email) => {
    if (!families.has(email)) {
      // The stored email is matched exactly: as typed on the sheet, and lower-cased (some accounts were stored with capitals).
      const users = await usersForEmail(email, (value) => queryCollection(target, { from: [{ collectionId: 'users' }], where: eqFilter('email', value) }));
      families.set(email, await resolveFamily(email, users, io));
    }
    return families.get(email);
  };
  const lookups = await lookupReadyRows(rows, familyOf);
  // The stored report of every athlete found, read once, with its update time for the write.
  const stored = new Map();
  const updateTimes = new Map();
  for (const l of lookups.values()) {
    if (!l.athlete || stored.has(l.athlete.id)) continue;
    const { data, updateTime } = await readWithTime(target, `athletes/${l.athlete.id}/seasonReports`, REPORT_ID);
    stored.set(l.athlete.id, data);
    updateTimes.set(l.athlete.id, updateTime);
  }

  const plan = buildPlan({ rows, lookups, stored, allowTestFamily: args.allowTestFamily, confirm });
  console.log(formatPlan(plan, { ignored: heads.ignored, unknown: heads.unknown, blank }));
  if (!args.yes) {
    console.log(plan.unusedConfirms.length ? '\nNothing was written. A run with --yes would stop until the unused confirmations are removed.' : '\nNothing was written. Run again with --yes to write the rows under "Would write".');
    return 0;
  }
  // A confirmation that matched no held row is a stale command: nothing is written until it is fixed.
  const stop = stopBeforeWrite(plan, { yes: args.yes });
  if (stop) { console.error(`\n${visible(stop)}`); return 1; }

  const confirmedRows = new Map(plan.accepted.filter((a) => a.confirmed).map((a) => [a.athlete.id, a]));
  let written = 0;
  const failed = [];
  for (const { athleteId, write } of buildReportWrites(plan.accepted, { docName, fsFields, updateTimes })) {
    try {
      await commit(target, [write]);
      written++;
      if (confirmedRows.has(athleteId)) console.log(visible(writtenLine(confirmedRows.get(athleteId))));
    } catch (e) { failed.push(`${athleteId}: ${e.message}`); }
  }
  const left = plan.held.length - plan.accepted.length;
  console.log(`\nWritten: ${written} of ${plan.accepted.length} (hidden; the owner releases them in the portal).${plan.accepted.length ? '' : ' No row was confirmed, so nothing was written.'}`);
  console.log(`${left} held ${left === 1 ? 'row was' : 'rows were'} left unwritten (no confirmation).`);
  if (failed.length) console.error(`Not written (changed since the read; run again):\n${failed.map((f) => visible(`  ${f}`)).join('\n')}`);
  if (plan.refusals.length) console.log(`\nRefused rows, repeated:\n${plan.refusals.map((f) => visible(`  row ${f.rowNumber}: ${f.reasons.join('; ')}`)).join('\n')}`);
  return failed.length ? 1 : 0;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main().then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 1; });
