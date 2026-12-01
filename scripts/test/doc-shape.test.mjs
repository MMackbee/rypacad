import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withDocId } from '../lib/doc-shape.mjs';

const LIB = (name) => fileURLToPath(new URL(`../lib/${name}`, import.meta.url));
const SCRIPT = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

test('a document that stores no id field is shaped as before: its fields and its id', () => {
  assert.deepEqual(withDocId('oak-rae', { name: 'Rae Oak', householdId: 'h-oak' }), { name: 'Rae Oak', householdId: 'h-oak', id: 'oak-rae' });
  assert.deepEqual(withDocId('x', {}), { id: 'x' });
  assert.deepEqual(withDocId('x', undefined), { id: 'x' });
});

test('a stored field named id never replaces the document\'s own id', () => {
  const doc = withDocId('oak-rae', { name: 'Rae Oak', id: 'oak-jo' });
  assert.equal(doc.id, 'oak-rae');
  assert.equal(doc.name, 'Rae Oak');
  assert.equal(withDocId('u-shadow', { id: 'creator-uid', role: 'athlete' }).id, 'u-shadow');
});

test('the doc-shape function takes nothing from the document and does not change what it is given', () => {
  const fields = { id: 'other', n: 1 };
  withDocId('real', fields);
  assert.deepEqual(fields, { id: 'other', n: 1 });
});

// ---- the readers use it (read as text: the file that reaches a database is never imported here) ----------------------------

const OLD_SHAPE = /\{\s*id,\s*\.\.\.fsDecode\(/;
const USED = /withDocId\(/;

test('the readers that build a document from its id and its stored fields go through withDocId', () => {
  const sources = [LIB('firestore-rest.mjs'), SCRIPT('import-intake-reports.mjs')];
  const texts = sources.map((p) => fs.readFileSync(p, 'utf8'));
  assert.equal(texts.length, 2, 'both files were collected');
  for (const [i, text] of texts.entries()) {
    assert.match(text, USED, `${sources[i]} uses withDocId`);
    assert.doesNotMatch(text, OLD_SHAPE, `${sources[i]} no longer spreads the stored fields after the id`);
  }
});

test('the check above catches the old shape', () => {
  assert.match('out.push({ id, ...fsDecode(row.document.fields) });', OLD_SHAPE);
  assert.match('data: { id, ...fsDecode(body.fields || {}) }', OLD_SHAPE);
  assert.doesNotMatch('out.push(withDocId(id, fsDecode(row.document.fields)));', OLD_SHAPE);
});
