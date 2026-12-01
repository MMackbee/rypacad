#!/usr/bin/env node
/**
 * Load and approve the academy's fixed report text, reportTexts/2026-27-intake
 * (hq card 42, 2026-11-30). The wording lives in the database, never in the repo.
 *
 *   node scripts/set-report-text.mjs --file text.json [--prod] [--replace-approved] [--yes]
 *   node scripts/set-report-text.mjs --approve [--prod] [--yes]
 *
 * WITHOUT --yes it only prints its plan and writes nothing (no --dry-run flag).
 * --file validates every limit (and that each link starts with https://),
 * prints the text as a reader will see it, and with --yes stores it with
 * approved false. If the stored text is already approved it refuses, unless
 * --replace-approved: then it is stored approved, and families with a released
 * report see the new wording at once. --approve (no file) prints the stored
 * text and with --yes marks it approved; a report cannot be released before.
 * Production auth is scripts/lib/prod-auth.mjs; the emulator without --prod.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTarget, docName, fsFields, fsDecode, commit, PROJECT_ID } from './lib/firestore-rest.mjs';
import { REPORT_ID, validateText, formatText, decideText, parseTextArgs } from './lib/intake-report.mjs';

const USAGE = 'Usage: node scripts/set-report-text.mjs (--file <json> [--replace-approved] | --approve) [--prod] [--yes]\nWithout --yes it only prints its plan and writes nothing.';

export async function main(argv = process.argv.slice(2)) {
  const args = parseTextArgs(argv);
  if (args.error) { console.error(`${args.error}\n${USAGE}`); return 1; }
  let text = null;
  if (args.file) {
    let json;
    try { json = JSON.parse(fs.readFileSync(args.file, 'utf8')); } catch (e) { console.error(`Cannot read ${args.file} as JSON: ${e.message}`); return 1; }
    const v = validateText(json);
    if (v.errors.length) { console.error(`The text is not valid; nothing was written:\n${v.errors.map((e) => `  ${e}`).join('\n')}`); return 1; }
    text = v.text;
  }
  const target = await resolveTarget({ prod: args.prod });
  console.log(`Target: ${target.label}${args.yes ? '' : ' (plan only, nothing is written)'}`);
  const url = `${target.base}/projects/${PROJECT_ID}/databases/(default)/documents/reportTexts/${REPORT_ID}`;
  const res = await fetch(url, { headers: { Authorization: target.auth } });
  if (!res.ok && res.status !== 404) { console.error(`Read of the stored text failed (${res.status}).`); return 1; }
  const body = res.status === 404 ? null : await res.json();
  const stored = body ? fsDecode(body.fields || {}) : null;

  const d = decideText({ mode: args.approve ? 'approve' : 'write', stored, replaceApproved: args.replaceApproved });
  const shown = args.approve ? stored : text;
  if (shown) console.log(`\n${formatText(shown)}\n`);
  console.log(d.message);
  if (d.action === 'refuse') return 1;
  if (d.action === 'none') return 0;
  if (!args.yes) { console.log('Nothing was written. Run again with --yes.'); return 0; }

  const precondition = body ? { updateTime: body.updateTime } : { exists: false };
  const name = docName('reportTexts', REPORT_ID);
  const stamp = [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }];
  const write = d.action === 'approve'
    ? { update: { name, fields: fsFields({ approved: true }) }, updateMask: { fieldPaths: ['approved'] }, updateTransforms: stamp, currentDocument: precondition }
    : { update: { name, fields: fsFields({ ...text, approved: d.approved }) }, updateTransforms: stamp, currentDocument: precondition };
  try { await commit(target, [write]); } catch (e) { console.error(`Not written: ${e.message}\nIf the text changed since it was read, run it again.`); return 1; }
  console.log(d.action === 'approve' ? 'Approved.' : `Stored${d.approved ? ' (approved)' : ' (not approved)'}.`);
  return 0;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main().then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 1; });
