import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateText, formatText, decideText, parseTextArgs, TEXT_LIMITS } from '../lib/intake-report.mjs';

const SAMPLE = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../fixtures/report-text-sample.json', import.meta.url)), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(SAMPLE));
const errs = (obj) => validateText(obj).errors.join('\n');

test('the sample text is valid, and every block of it begins SAMPLE TEXT:', () => {
  const v = validateText(SAMPLE);
  assert.deepEqual(v.errors, []);
  const blocks = [SAMPLE.title, SAMPLE.intro, SAMPLE.scale, SAMPLE.numbers, SAMPLE.closing, ...SAMPLE.areas.flatMap((a) => [a.title, a.body, a.linkLabel].filter(Boolean))];
  assert.ok(blocks.length >= 12);
  for (const b of blocks) assert.match(b, /^SAMPLE TEXT:/);
  assert.equal(v.text.areas.length, 4);
  assert.equal(v.text.areas[1].linkUrl, null);
});

test('limits: each at its cap passes and one over is refused', () => {
  const cases = [['title', TEXT_LIMITS.title], ['intro', TEXT_LIMITS.intro], ['scale', TEXT_LIMITS.scale], ['numbers', TEXT_LIMITS.numbers], ['closing', TEXT_LIMITS.closing]];
  for (const [k, max] of cases) {
    const ok = clone(); ok[k] = 'x'.repeat(max);
    assert.deepEqual(validateText(ok).errors, [], `${k} at ${max}`);
    const bad = clone(); bad[k] = 'x'.repeat(max + 1);
    assert.match(errs(bad), new RegExp(`${k} is ${max + 1} characters; the limit is ${max}`));
  }
  for (const [k, max] of [['title', TEXT_LIMITS.areaTitle], ['body', TEXT_LIMITS.areaBody]]) {
    const bad = clone(); bad.areas[2][k] = 'x'.repeat(max + 1);
    assert.match(errs(bad), new RegExp(`area 3 ${k} is ${max + 1} characters`));
  }
  const label = clone(); label.areas[0].linkLabel = 'x'.repeat(TEXT_LIMITS.linkLabel + 1);
  assert.match(errs(label), /area 1 linkLabel is 81 characters/);
});

test('required blocks, optional blocks, exactly four areas', () => {
  for (const k of ['title', 'scale']) { const t = clone(); delete t[k]; assert.match(errs(t), new RegExp(`${k} is required`)); }
  for (const k of ['intro', 'numbers', 'closing']) { const t = clone(); delete t[k]; if (k === 'numbers') delete t.numbersTitle; assert.deepEqual(validateText(t).errors, [], k); }
  for (const n of [0, 3, 5]) { const t = clone(); t.areas = t.areas.concat(t.areas).slice(0, n); assert.match(errs(t), /exactly four/); }
  const noBody = clone(); delete noBody.areas[3].body;
  assert.match(errs(noBody), /area 4 body is required/);
  assert.match(errs([]), /one JSON object/);
});

test('links: only https:// is accepted; javascript:, http:, data: and spaces are refused; a link needs its label', () => {
  for (const url of ['javascript:alert(1)', 'http://example.com/x', 'data:text/html,hi', 'ftp://example.com', '//example.com', 'https://exa mple.com']) {
    const t = clone(); t.areas[0].linkUrl = url;
    assert.match(errs(t), /area 1 linkUrl must start with https:\/\//, url);
  }
  const noLabel = clone(); delete noLabel.areas[0].linkLabel;
  assert.match(errs(noLabel), /both linkLabel and linkUrl, or neither/);
  const noUrl = clone(); delete noUrl.areas[0].linkUrl;
  assert.match(errs(noUrl), /both linkLabel and linkUrl, or neither/);
  const ok = clone(); ok.areas[2].linkLabel = 'SAMPLE TEXT: l'; ok.areas[2].linkUrl = 'https://example.org/a?b=c';
  assert.deepEqual(validateText(ok).errors, []);
});

test('unknown fields are refused, approval cannot ride in the file, control characters are refused, paragraphs may be separated by blank lines', () => {
  const a = clone(); a.approved = true;
  assert.match(errs(a), /Unknown field "approved"/);
  const b = clone(); b.areas[0].colour = 'red';
  assert.match(errs(b), /area 1: unknown field "colour"/);
  const c = clone(); c.intro = 'SAMPLE\u0007';
  assert.match(errs(c), /intro holds a control character/);
  const d = clone(); d.intro = 'one\n\ntwo';
  assert.deepEqual(validateText(d).errors, []);
});

test('formatText prints the text block by block, links included', () => {
  const out = formatText(validateText(SAMPLE).text);
  for (const needle of ['TITLE', 'OPENING', 'AREA 1 (scientist): SAMPLE TEXT: area 1 title', 'AREA 4 (artist, end-of-year, no rating):', 'RATING SCALE', 'NOTE ON THE TWO NUMBERS', 'CLOSING', 'Link: SAMPLE TEXT: link label -> https://example.com/sample']) {
    assert.ok(out.includes(needle), needle);
  }
  assert.ok(out.indexOf('AREA 1') < out.indexOf('AREA 2') && out.indexOf('AREA 4') < out.indexOf('RATING SCALE'));
});

test('decideText: write, refuse over approved text, replace approved, approve', () => {
  assert.deepEqual(decideText({ mode: 'write', stored: null }).action, 'write');
  assert.equal(decideText({ mode: 'write', stored: null }).approved, false);
  assert.equal(decideText({ mode: 'write', stored: { approved: false } }).approved, false);
  const refused = decideText({ mode: 'write', stored: { approved: true } });
  assert.equal(refused.action, 'refuse');
  assert.match(refused.message, /--replace-approved/);
  const replaced = decideText({ mode: 'write', stored: { approved: true }, replaceApproved: true });
  assert.deepEqual([replaced.action, replaced.approved], ['write', true]);
  assert.match(replaced.message, /families with a released report see the new wording at once/);
  assert.equal(decideText({ mode: 'approve', stored: null }).action, 'refuse');
  assert.equal(decideText({ mode: 'approve', stored: { approved: true } }).action, 'none');
  const ok = decideText({ mode: 'approve', stored: { ...validateText(SAMPLE).text, approved: false } });
  assert.deepEqual([ok.action, ok.approved], ['approve', true]);
});

test('parseTextArgs: --file or --approve, never both; --replace-approved only with --file; no --dry-run', () => {
  assert.deepEqual(parseTextArgs(['--file', 't.json']), { file: 't.json', approve: false, prod: false, replaceApproved: false, yes: false });
  assert.deepEqual(parseTextArgs(['--approve', '--yes', '--prod']), { file: null, approve: true, prod: true, replaceApproved: false, yes: true });
  assert.equal(parseTextArgs(['--file', 't.json', '--replace-approved']).replaceApproved, true);
  assert.match(parseTextArgs([]).error, /exactly one/);
  assert.match(parseTextArgs(['--file', 'a', '--approve']).error, /exactly one/);
  assert.match(parseTextArgs(['--approve', '--replace-approved']).error, /goes with --file/);
  assert.match(parseTextArgs(['--file', 'a', '--dry-run']).error, /Unknown argument/);
});
