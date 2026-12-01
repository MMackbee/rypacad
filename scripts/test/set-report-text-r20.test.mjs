import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateText, formatText, decideText } from '../lib/intake-report.mjs';
import * as textLib from '../lib/intake-text.mjs';

const SAMPLE = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../fixtures/report-text-sample.json', import.meta.url)), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(SAMPLE));
const errs = (obj) => validateText(obj).errors.join('\n');
const ORDER = ['scientist', 'engineer', 'warrior', 'artist'];
const AS_WRITTEN = 'Shown as written, not bold: ';

test('the text library names the four areas in order, and the sample file lists them that way', () => {
  assert.deepEqual(textLib.AREA_ORDER, ORDER);
  assert.deepEqual(SAMPLE.areas.map((a) => a.area), ORDER);
  assert.deepEqual(validateText(SAMPLE).errors, []);
  assert.deepEqual(validateText(SAMPLE).text.areas.map((a) => a.area), ORDER);
});

test('each area must say which area it is: missing, unknown, repeated and misplaced values are refused, each naming the place', () => {
  const missing = clone(); delete missing.areas[1].area;
  assert.match(errs(missing), /area 2 does not say which area it is; the second area must be engineer/);
  const unknown = clone(); unknown.areas[0].area = 'Scientist';
  assert.match(errs(unknown), /area 1 says "Scientist", which is not one of scientist, engineer, warrior, artist/);
  const odd = clone(); odd.areas[0].area = 7;
  assert.match(errs(odd), /area 1 says "7"/);
  const twice = clone(); twice.areas[3].area = 'warrior';
  assert.match(errs(twice), /area 4 says it is warrior, which area 3 already is; the fourth area must be artist/);
  const place = clone(); place.areas[2].area = 'scientist'; place.areas[0].area = 'warrior';
  assert.match(errs(place), /area 3 says it is scientist; the third area must be warrior/);
  assert.match(errs(place), /area 1 says it is warrior; the first area must be scientist/);
  const swapped = clone(); [swapped.areas[2], swapped.areas[3]] = [swapped.areas[3], swapped.areas[2]];
  assert.match(errs(swapped), /area 3 says it is artist; the third area must be warrior/);
});

test('the plan names each area and marks the end-of-year ones from the import list', () => {
  const out = formatText(validateText(SAMPLE).text);
  assert.ok(out.includes('AREA 1 (scientist): SAMPLE TEXT: area 1 title'));
  assert.ok(out.includes('AREA 2 (engineer): SAMPLE TEXT: area 2 title'));
  assert.ok(out.includes('AREA 3 (warrior, end-of-year, no rating): SAMPLE TEXT: area 3 title'));
  assert.ok(out.includes('AREA 4 (artist, end-of-year, no rating): SAMPLE TEXT: area 4 title'));
  assert.deepEqual(textLib.END_OF_YEAR_AREAS, ['a3', 'a4']);
});

test('--approve refuses stored text whose areas lack the field or are out of place, and says to load again', () => {
  const good = validateText(SAMPLE).text;
  const ok = decideText({ mode: 'approve', stored: { ...good, approved: false } });
  assert.equal(ok.action, 'approve');
  const old = { ...good, areas: good.areas.map(({ area, ...rest }) => rest), approved: false };
  const r1 = decideText({ mode: 'approve', stored: old });
  assert.equal(r1.action, 'refuse');
  assert.match(r1.message, /load the file again with --file/);
  const moved = { ...good, areas: [good.areas[1], good.areas[0], good.areas[2], good.areas[3]], approved: false };
  assert.equal(decideText({ mode: 'approve', stored: moved }).action, 'refuse');
  assert.equal(decideText({ mode: 'approve', stored: { ...good, areas: undefined, approved: false } }).action, 'refuse');
  assert.ok(formatText(old).includes('AREA 3: SAMPLE TEXT: area 3 title'));
});

test('a heading with no note is refused', () => {
  const t = clone(); delete t.numbers;
  assert.match(errs(t), /numbersTitle is given but numbers is empty: give both, or neither/);
  const blank = clone(); blank.numbers = '  \n ';
  assert.match(errs(blank), /numbersTitle is given but numbers is empty/);
  const neither = clone(); delete neither.numbers; delete neither.numbersTitle;
  assert.deepEqual(validateText(neither).errors, []);
  const noteOnly = clone(); delete noteOnly.numbersTitle;
  assert.deepEqual(validateText(noteOnly).errors, []);
});

test('the heading is one line, not blank, at most 80 characters', () => {
  for (const bad of ['one\ntwo', 'one\rtwo', 'one\r\ntwo']) {
    const t = clone(); t.numbersTitle = bad;
    assert.match(errs(t), /numbersTitle must be one line/);
  }
  for (const bad of ['   ', '  ', '​', '‌‍', '﻿', ' ⁠ ​﻿ ']) {
    const t = clone(); t.numbersTitle = bad;
    assert.match(errs(t), /numbersTitle has nothing visible in it/, JSON.stringify(bad));
  }
  const long = clone(); long.numbersTitle = 'x'.repeat(81);
  assert.match(errs(long), /numbersTitle is 81 characters; the limit is 80/);
  const ok = clone(); ok.numbersTitle = 'x'.repeat(80);
  assert.deepEqual(validateText(ok).errors, []);
});

test('the plan lists the phrases the page will set in bold, and flags a ** that will not turn bold', () => {
  const plan = (numbers) => formatText({ ...validateText(SAMPLE).text, numbers });
  assert.ok(plan('**One** first.\n\n**Two words** second.\n\nplain').includes('Bold: "One", "Two words"'));
  assert.ok(plan('plain only').includes('Bold: none'));
  const mid = plan('plain with **mid** marks and more text here.');
  assert.ok(mid.includes('Bold: none'));
  assert.ok(mid.includes(`${AS_WRITTEN}plain with **mid** marks and more text h\n`));
  assert.ok(plan('** spaced** start').includes(`${AS_WRITTEN}** spaced** start`));
  assert.ok(plan('**ok** then a stray ** here').includes(`${AS_WRITTEN}**ok** then a stray ** here`));
  assert.ok(!plan('**One** only').includes('Shown as written'));
  const long = plan(`**${'a'.repeat(70)}**`);
  const line = long.split('\n').find((l) => l.startsWith('Shown as written'));
  assert.equal([...line.slice(AS_WRITTEN.length)].length, 40);
  const full = plan('**One** x');
  assert.ok(full.indexOf('Bold:') > full.indexOf('NOTE ON THE TWO NUMBERS') && full.indexOf('Bold:') < full.indexOf('CLOSING'));
  assert.ok(!formatText({ ...validateText(SAMPLE).text, numbers: undefined }).includes('Bold:'));
});

test('pin: the bold lead-in pattern in the text library is the page pattern', () => {
  const page = fs.readFileSync(fileURLToPath(new URL('../../frontend/src/portal/components/report/ReportParts.js', import.meta.url)), 'utf8');
  const src = (s) => /const LEAD_IN = \/(.+)\/;/.exec(s)?.[1];
  assert.ok(src(page), 'the page file has a LEAD_IN pattern');
  assert.equal(src(page), textLib.LEAD_IN.source);
  assert.notEqual(src(page.replace('{0,58}', '{0,59}')), textLib.LEAD_IN.source);
  assert.notEqual(src(page), textLib.LEAD_IN.source.replace('{0,58}', '{0,57}'));
});
