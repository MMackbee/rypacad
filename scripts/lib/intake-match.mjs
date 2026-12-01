/**
 * Pure matching for the intake import (hq card 42, 2026-12-01): which accounts may speak for a family,
 * and how well a sheet's Name cell agrees with the athlete a row resolved to. Imports nothing that can
 * reach a database: the script hands in what it read, and scripts/test/*.test.mjs runs this with
 * `node --test`.
 *
 * Pins (change one, change both): who speaks for a family is the rules' srFamilyOk in firestore.rules
 * (a parent with a household, or the athlete's own login when that athlete's household was created by
 * that same login); a child's own login and every staff account are left out on purpose.
 */

import { createHash } from 'node:crypto';

export const wordsOf = (name) => String(name ?? '').trim().split(/\s+/).filter(Boolean);
export const bare = (w) => String(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();

const SUFFIXES = new Set(['jr', 'sr', 'junior', 'senior', 'ii', 'iii', 'iv', '2nd', '3rd', '4th']);
const lettersIn = (w) => (w.match(/\p{L}/gu) ?? []).length;

// Apostrophe-like marks (curly and modifier apostrophes, the grave and acute accent used as one, prime) and dash-like marks (hyphen to horizontal bar, minus, bullet and small hyphens).
const APOSTROPHES = /[‘’‛ʹʻʼˈ`´′‵ꞌ]/g;
const DASHES = /[‐-―−⁃﹘﹣]/g;
/** Pure: one word as a person would call it the same word whatever its case: lower, upper, lower (so ß, ẞ and SS agree). */
const foldCase = (w) => w.toLowerCase().toUpperCase().toLowerCase();

/** Pure: a name made comparable: NFKC, apostrophe-like marks as ', dash-like marks as -, split on spaces, each word stripped of surrounding punctuation and case-folded, empty words dropped. */
export const comparableWords = (name) => String(name ?? '').normalize('NFKC').replace(APOSTROPHES, "'").replace(DASHES, '-').split(/\s+/)
  .map((w) => foldCase(w.replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, ''))).filter(Boolean);

/**
 * Pure: the eight characters that stand for one held row as it reads now: a hash of the athlete's id, the row's Name cell as typed and
 * the row's email. A change to any of the three gives another code, so a confirmation given for one row does not carry to a changed row.
 */
export const confirmCode = (athleteId, nameCell, email) => createHash('sha256')
  .update(JSON.stringify([String(athleteId), String(nameCell ?? ''), String(email ?? '')])).digest('hex').slice(0, 8);
/** Pure: the exact words of a --confirm for one held row: <athleteId>:<code>. */
export const confirmWords = (athleteId, nameCell, email) => `${athleteId}:${confirmCode(athleteId, nameCell, email)}`;

/**
 * Pure: the family's surname words, from the household record: every word of guardian.name after its first word and every word of the
 * household's name other than "family" and the guardian's first word (functions/portal/family.js householdNameFor writes "<last word of the guardian> family"), each made
 * comparable as the names are, keeping words of two or more letters that hold no digit. An adult who signed up for themselves is their own household's guardian.
 */
export function familySurnameWords(household) {
  const [given, ...after] = comparableWords(household?.guardian?.name);
  const words = [...after, ...comparableWords(household?.name).filter((w) => w !== 'family' && w !== given)];
  return [...new Set(words)].filter((w) => lettersIn(w) >= 2 && !/\p{N}/u.test(w));
}

const ORDINAL = /^\d+(?:st|nd|rd|th)$/;
const ROMAN = /^(?=[ivx])x{0,2}(?:ix|iv|v?i{0,3})$/;
/** Pure: a comparable word that reads as a generational suffix in any spelling (jr, jnr, sr, snr, j.r., jr/sr, ii to xx, 1st, 5th). Only the wording of a hold uses it, never a grade. */
const suffixLike = (w) => SUFFIXES.has(w) || /^(?:jn?r|sn?r)$/.test(w.replace(/\./g, '')) || ROMAN.test(w) || ORDINAL.test(w)
  || (/[/&,]/.test(w) && w.split(/[/&,]/).filter(Boolean).every(suffixLike));

/** Pure: how a comparable name stands at the surname: 'none' (one word), 'suffix' (only suffix words after the first word), or its last word before any suffix: 'real', 'initial' (one letter) or 'weak' (no letter). */
function surnameOf(words) {
  let end = words.length;
  while (end > 1 && SUFFIXES.has(words[end - 1])) end--;
  if (words.length < 2) return { kind: 'none' };
  if (end < 2) return { kind: 'suffix' };
  const last = words[end - 1];
  const n = lettersIn(last);
  return { kind: n >= 2 ? 'real' : n === 1 ? 'initial' : 'weak', last };
}

/**
 * Pure: how the sheet's Name cell stands against the athlete found for the row's email. Both names are first made comparable
 * (comparableWords). One definition of each grade:
 * verified: the two are the same list of words, two or more of them, each side has a real surname (defined below), and the name ends with
 *   the family's surname as the household record on the portal has it (familySurnameWords, passed in as familyWords): a family word after the
 *   first word, with only words that are not the family's after it. A word is a surname because the family's record carries it. Nothing else.
 * refused: both have a real surname and the surnames differ; or one side gives only an initial for the surname and it is not the first
 *   letter of the other side's surname (or initial). A real surname is the last word once generational suffix words
 *   (jr, sr, junior, senior, ii, iii, iv, 2nd, 3rd, 4th) are set aside, when it has two or more letters and is not the first word.
 * held: every other case (the first name is all that was matched): a one-word cell, an initial on either side, a suffix where a
 *   surname should be, the same surname with other words different, a record with no surname. The reason says what differs.
 *   A held row is written only on a deliberate --confirm.
 * @return {{grade: 'verified'|'held'|'refused', why?: string}}
 */
export function nameGrade(cell, athleteName, familyWords = []) {
  const c = comparableWords(cell);
  const a = comparableWords(athleteName);
  const sheet = surnameOf(c);
  const rec = surnameOf(a);
  const same = c.length >= 2 && c.length === a.length && c.every((w, i) => w === a[i]);
  const family = new Set(familyWords);
  let s = c.length - 1; // the last word that is the family's surname, with only words that are not after it
  while (s >= 1 && !family.has(c[s])) s--;
  if (same && s >= 1 && sheet.kind === 'real' && rec.kind === 'real') return { grade: 'verified' };
  if (sheet.kind === 'real' && rec.kind === 'real' && sheet.last !== rec.last) return { grade: 'refused' };
  const wrongInitial = (side, other, who, whose) => (side.kind === 'initial' && (other.kind === 'real' || other.kind === 'initial') && side.last !== [...other.last][0]
    ? { grade: 'refused', why: `${who} gives only the initial "${side.last.toUpperCase()}" for the surname, which is not the first letter of ${whose} surname` } : null);
  const bad = wrongInitial(sheet, rec, 'the Name cell', "the athlete's") ?? wrongInitial(rec, sheet, "the athlete's record", "the sheet's");
  if (bad) return bad;
  const held = (why) => ({ grade: 'held', why });
  if (sheet.kind === 'none') return held('the Name cell has no surname, so only the first name was matched');
  if (rec.kind === 'none') return held(`the athlete's record has no surname, so the sheet's surname "${wordsOf(cell).pop()}" could not be checked`);
  if (sheet.kind === 'suffix') return held('the Name cell gives only a suffix where the surname should be, so the surname could not be checked');
  if (rec.kind === 'suffix') return held('the athlete\'s record gives only a suffix where the surname should be, so the sheet\'s surname could not be checked');
  if (sheet.kind === 'initial') return held(`the Name cell gives only the initial "${sheet.last.toUpperCase()}" for the surname`);
  if (rec.kind === 'initial') return held(`the athlete's record gives only the initial "${rec.last.toUpperCase()}" for the surname, so the sheet's surname could not be checked`);
  if (sheet.kind === 'real' && rec.kind === 'real') {
    if (!same) return held('the surname agrees but the rest of the name differs (a middle name or a suffix on one side only)');
    let core = c.length - 1;
    while (core >= 1 && suffixLike(c[core])) core--;
    return held(core < 1 ? 'the Name cell gives only a suffix where the surname should be, so the surname could not be checked'
      : "the surname is not the family's name on the portal");
  }
  return held('the surname could not be checked: it is not a word of two or more letters on both sides');
}

/** Pure: the one athlete whose first name is `first` (no case, no surrounding spaces), or why not. */
export function pickAthlete(athletes, first) {
  const want = first.trim().toLowerCase();
  const hits = athletes.filter((a) => (wordsOf(a.name)[0] ?? '').toLowerCase() === want);
  if (!hits.length) return { error: `no athlete in the family is called "${first}"` };
  if (hits.length > 1) return { error: `more than one athlete in the family is called "${first}"` };
  return { athlete: hits[0] };
}

/** Pure: the lookup of one row from the family its email led to ({error} or {household, athletes}): the one athlete with the row's first name. */
export function lookupRow(row, fam) {
  if (fam.error) return { error: fam.error };
  const pick = pickAthlete(fam.athletes, row.firstName);
  return pick.error ? { error: pick.error } : { athlete: pick.athlete, household: fam.household };
}

const isId = (v) => typeof v === 'string' && v !== '';

/**
 * One `users` document: does it speak for a household? A parent with a household does. An athlete login does only when the
 * household of its own athlete was created by that very login (the adult who signed up for themselves). Anything else (a child's
 * own login, a coach, ops, the owner, a document with no role) does not.
 * @param {{id: string, role?: string, householdId?: string, athleteId?: string}} user
 * @param {{getAthlete: (id: string) => Promise<?object>, getHousehold: (id: string) => Promise<?object>}} io
 */
export async function qualifyAccount(user, io) {
  if (user.role === 'parent' && isId(user.householdId)) return { kind: 'parent', householdId: user.householdId };
  if (user.role === 'athlete' && isId(user.athleteId) && isId(user.id)) {
    const athlete = await io.getAthlete(user.athleteId);
    if (!athlete || !isId(athlete.householdId)) return null;
    const household = await io.getHousehold(athlete.householdId);
    if (household && household.createdBy === user.id) return { kind: 'adult', householdId: athlete.householdId, athlete: { ...athlete, id: user.athleteId } };
  }
  return null;
}

/**
 * The `users` documents that carry a sheet's email: those whose stored email equals the email as typed (trimmed) and those
 * whose stored email equals its lower-cased form, each account once. `queryByEmail(value)` asks for an exact match.
 */
export async function usersForEmail(email, queryByEmail) {
  const typed = String(email).trim();
  const found = new Map();
  for (const form of new Set([typed, typed.toLowerCase()])) {
    for (const u of await queryByEmail(form)) found.set(u.id, u);
  }
  return [...found.values()];
}

/**
 * The family a sheet's email leads to, from the `users` documents that carry it. No qualifying account: refused. Accounts
 * in two households: refused. A parent's family is the whole household; when the only qualifying account is a self-managed
 * adult, the family is that adult's own athlete alone.
 * @return {Promise<{error: string}|{household: object, athletes: object[]}>}
 */
export async function resolveFamily(email, users, io) {
  const quals = [];
  for (const u of users) { const q = await qualifyAccount(u, io); if (q) quals.push(q); }
  if (!quals.length) return { error: `no parent account has the sign-in email ${email} (the match is exact: check it against the family's page in Admin)` };
  const ids = [...new Set(quals.map((q) => q.householdId))];
  if (ids.length > 1) return { error: `${email} belongs to more than one family` };
  const household = await io.getHousehold(ids[0]);
  if (!household) return { error: `the login points at family ${ids[0]}, which does not exist` };
  const own = [...new Map(quals.filter((q) => q.athlete).map((q) => [q.athlete.id, q.athlete])).values()];
  const athletes = quals.some((q) => q.kind === 'parent') ? await io.athletesOf(ids[0]) : own;
  return { household: { ...household, id: ids[0] }, athletes };
}
