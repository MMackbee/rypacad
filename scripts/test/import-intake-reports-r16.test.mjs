import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameGrade } from '../lib/intake-report.mjs';

// Round 16's cases, with the family's one surname "pike" (round 17 words it from the guardian's name: import-intake-reports-r17.test.mjs).
const FAMILY = 'pike';
const NOT_FAMILY = "the surname is not the family's name on the portal";
const SUFFIX_ONLY = 'only a suffix where the surname should be';

// [sheet cell, athlete's name on the portal, grade, a piece of the reason when it is held]
const TABLE = [
  ['Max Pike', 'Max Pike', 'verified'],
  ['Max Pike Jr', 'Max Pike Jr', 'verified'],
  ['Max Pike Jnr', 'Max Pike Jnr', 'verified'],
  ['Max Pike VI', 'Max Pike VI', 'verified'],
  ['Max Pike 5th', 'Max Pike 5th', 'verified'],
  ['Max Jr', 'Max Jr', 'held', SUFFIX_ONLY],
  ['Max Jnr', 'Max Jnr', 'held', SUFFIX_ONLY],
  ['Max Snr', 'Max Snr', 'held', SUFFIX_ONLY],
  ['Max VI', 'Max VI', 'held', SUFFIX_ONLY],
  ['Max 5th', 'Max 5th', 'held', SUFFIX_ONLY],
  ['Max J.R.', 'Max J.R.', 'held', SUFFIX_ONLY],
  ['Max Jr/Sr', 'Max Jr/Sr', 'held', SUFFIX_ONLY],
  ['Max Esq', 'Max Esq', 'held', NOT_FAMILY],
  ['Max TBD', 'Max TBD', 'held', NOT_FAMILY],
  ['Max Stone', 'Max Stone', 'held', NOT_FAMILY],
  ['Max Stone', 'Max Pike', 'refused'],
];

test('round 16 cases: with a family named Pike, only a name whose surname is the family surname is verified, and every suffix-only name is held', () => {
  for (const [cell, record, grade, why] of TABLE) {
    const g = nameGrade(cell, record, FAMILY);
    assert.equal(g.grade, grade, `"${cell}" against "${record}": ${JSON.stringify(g)}`);
    if (why) assert.ok(g.why.includes(why), `"${cell}" against "${record}": "${g.why}" holds "${why}"`);
  }
});


test('round 16 cases: with no family surname given nothing is verified and every match is held', () => {
  for (const [cell, record, grade] of TABLE) {
    if (grade === 'refused') continue;
    assert.equal(nameGrade(cell, record, null).grade, 'held', `"${cell}" against "${record}"`);
  }
  assert.equal(nameGrade('Max Pike', 'Max Pike').grade, 'held', 'called without a family surname');
  assert.ok(nameGrade('Max Pike', 'Max Pike').why.includes(NOT_FAMILY));
});

test('round 16 cases: the family word must be the name\'s surname: a name with other words after it is held', () => {
  assert.equal(nameGrade('Pike Max', 'Pike Max', FAMILY).grade, 'held', 'the family word is the first word');
  assert.equal(nameGrade('Max Pike Esq', 'Max Pike Esq', FAMILY).grade, 'held', 'esq is not a suffix word: it is the surname');
  assert.equal(nameGrade('Max Pike Ann Stone', 'Max Pike Ann Stone', FAMILY).grade, 'held');
  assert.equal(nameGrade('Max Stone Ann', 'Max Stone Ann', FAMILY).grade, 'held', 'no family word at all');
});
