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

export const wordsOf = (name) => String(name ?? '').trim().split(/\s+/).filter(Boolean);
export const bare = (w) => String(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();

/**
 * Pure: does the sheet's Name cell agree with the athlete found for the row's email?
 * verified: two or more words, and the cell's last word is the athlete's last word (no case, punctuation ignored), and
 *   that word has two or more letters.
 * held: the first name is the only thing that was matched: a one-word cell, a record with no surname, or a one-letter
 *   last word on either side (an initial is never a verified surname, even when both sides hold the same one).
 *   A held row is written only on a deliberate --confirm.
 * refused: a surname that is not the athlete's.
 * @return {{grade: 'verified'|'held'|'refused', why?: string}}
 */
export function nameGrade(cell, athleteName) {
  const c = wordsOf(cell);
  const a = wordsOf(athleteName);
  if (c.length < 2) return { grade: 'held', why: 'the Name cell has no surname, so only the first name was matched' };
  if (a.length < 2) return { grade: 'held', why: `the athlete's record has no surname, so the sheet's surname "${c[c.length - 1]}" could not be checked` };
  const sheet = bare(c[c.length - 1]);
  const last = bare(a[a.length - 1]);
  if (sheet && [...sheet].length === 1) {
    const agrees = sheet === [...last][0];
    return { grade: 'held', why: `the Name cell gives only the initial "${sheet.toUpperCase()}" for the surname${agrees ? '' : ', which differs from the first letter of the athlete\'s surname'}` };
  }
  if (last && [...last].length === 1) return { grade: 'held', why: `the athlete's record gives only the initial "${last.toUpperCase()}" for the surname, so the sheet's surname "${c[c.length - 1]}" could not be checked` };
  if (sheet && last && sheet === last) return { grade: 'verified' };
  return { grade: 'refused' };
}

/** Pure: the middle words of a Name cell of three or more words that are not words of the athlete's name (the surname check looks at the last word only). */
export function unverifiedMiddle(cell, athleteName) {
  const c = wordsOf(cell);
  if (c.length < 3) return [];
  const known = new Set(wordsOf(athleteName).map(bare));
  return c.slice(1, -1).filter((w) => !known.has(bare(w)));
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
