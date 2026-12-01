// Generated name pairs for the intake name grading tests: made-up words from several scripts, initials, every suffix word,
// punctuation and case. Each side is kept with the words it stands for, so a test can state what a pair means without calling
// nameGrade or any of its helpers. A fixed seed makes the same pairs every run.

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [lower-case word, number of letters in it]
const NAMES = [
  ['sky', 3], ['parker', 6], ['max', 3], ['pike', 4], ['al', 2], ['ng', 2], ['dot', 3], ['lee', 3], ['josé', 4], ['muñoz', 5],
  ['αλφα', 4], ['βητα', 4], ['мира', 4], ['волк', 4], ['ann', 3], ['o’brien', 6], ['stone', 5], ['wren', 4],
  ['p', 1], ['l', 1], ['x', 1], ['д', 1], ['β', 1], ['王', 1], ['李明', 2], ['007', 0], ['42', 0],
];
export const SUFFIX_WORDS = ['jr', 'sr', 'junior', 'senior', 'ii', 'iii', 'iv', '2nd', '3rd', '4th'];
const VOCAB = [...NAMES.map(([w]) => w), ...SUFFIX_WORDS, ...SUFFIX_WORDS];

const pick = (r, list) => list[Math.floor(r() * list.length)];
const PUNCT = ['', '', '', '.', ',', '"', '“', '”', '(', ')', '!', '*'];

function render(r, words) {
  const out = [];
  for (const w of words) {
    const style = Math.floor(r() * 3);
    const cased = style === 0 ? w : style === 1 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1);
    out.push(`${pick(r, PUNCT)}${cased}${pick(r, PUNCT)}`);
    if (r() < 0.05) out.push(pick(r, ['-', '.', '“”']));
  }
  return `${r() < 0.1 ? '  ' : ''}${out.join(r() < 0.1 ? '   ' : ' ')}${r() < 0.1 ? ' ' : ''}`;
}

/** One side's words: a first name, then 0 to 3 more words, the tail often made of suffix words. */
function words(r) {
  const out = [pick(r, VOCAB)];
  const more = Math.floor(r() * 4);
  for (let i = 0; i < more; i++) out.push(r() < 0.35 ? pick(r, SUFFIX_WORDS) : pick(r, VOCAB));
  return out;
}

/** The other side: usually the same words, otherwise one word changed, dropped, added or swapped. */
function other(r, a) {
  const b = [...a];
  const k = r();
  if (k < 0.6) return b;
  const i = Math.floor(r() * b.length);
  if (k < 0.75) b[i] = pick(r, VOCAB);
  else if (k < 0.85) b.splice(i, 1);
  else if (k < 0.95) b.splice(i, 0, pick(r, VOCAB));
  else { const j = Math.floor(r() * b.length); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}

// Words a person reads as a suffix that the old list leaves out (the last two are not suffixes: they are words that are not surnames either).
const MORE_SUFFIXES = ['jnr', 'snr', 'vi', 'vii', 'v', 'x', '5th', '1st', 'j.r.', 'jr/sr'];
const OTHER_WORDS = ['esq', 'tbd'];
// A guardian's later words come from this pool: surnames, suffix words, initials, a digit, a lone symbol.
const FAMILY_POOL = ['pike', 'stone', 'wren', 'parker', 'muñoz', 'αλφα', 'мира', 'lee', 'dot', 'al', 'o’brien', 'jr', 'senior', 'jnr', 'vi', 'p', 'x', '7', '2nd', '王', 'esq'];
const VOCAB2 = [...VOCAB, ...MORE_SUFFIXES, ...OTHER_WORDS, ...FAMILY_POOL];
const ALL_SUFFIXES = [...SUFFIX_WORDS, ...MORE_SUFFIXES];
const letterCount = (w) => (w.match(/\p{L}/gu) ?? []).length;

const sample = (r, list, n) => Array.from({ length: n }, () => pick(r, list));

/**
 * A household as the portal stores one: a guardian (none, one word, or a first name and then up to three more words: surnames, suffixes,
 * initials), and a name that is often "<word> family" or carries a word such as "The" or "Household". The family's surname is worked
 * out from the guardian's words alone, by the rule written in surnameFromWords.
 */
function householdOf(r) {
  const k = r();
  const given = r() < 0.2 ? pick(r, FAMILY_POOL) : 'dana';
  const later = k < 0.15 ? [] : sample(r, FAMILY_POOL, 1 + Math.floor(r() * 3));
  if (r() < 0.3) later.push(pick(r, ALL_SUFFIXES));
  const guardianWords = [given, ...later];
  const nameWords = [...sample(r, [...FAMILY_POOL, 'the', 'household', 'house'], Math.floor(r() * 3))];
  nameWords.splice(Math.floor(r() * (nameWords.length + 1)), 0, r() < 0.8 ? 'family' : 'household');
  const household = {};
  if (k >= 0.05) household.guardian = { name: render(r, k < 0.1 ? [given] : guardianWords) };
  if (r() < 0.9) household.name = render(r, nameWords);
  const words = k < 0.05 ? [] : k < 0.1 ? [given] : guardianWords;
  return { household, family: surnameFromWords(words) };
}

/** One side's words: a first name, 0 to 3 more words with the tail often suffix-like; often the family's surname and then suffix words are put in after the first. */
function sideWords(r, family) {
  const out = [pick(r, VOCAB2)];
  if (family && r() < 0.35) {
    out.push(family, ...sample(r, ALL_SUFFIXES, Math.floor(r() * 3)));
    return out;
  }
  const more = Math.floor(r() * 4);
  for (let i = 0; i < more; i++) out.push(r() < 0.35 ? pick(r, ALL_SUFFIXES) : pick(r, VOCAB2));
  if (family && r() < 0.5) {
    out.splice(1 + Math.floor(r() * out.length), 0, family);
    if (r() < 0.4) out.push(pick(r, ALL_SUFFIXES));
  }
  return out;
}

export function* namePairs(count, seed) {
  const r = rng(seed);
  for (let n = 0; n < count; n++) {
    const { household, family } = householdOf(r);
    const a = sideWords(r, family);
    const b = other(r, a);
    yield { a, b, cell: render(r, a), athlete: render(r, b), household, family };
  }
}

/**
 * The surname of a name, from its words alone: its last word after the first that is not one of the suffix words above, when that word has
 * two or more letters and no digit; or null (a name of one word, a name whose words after the first are all suffixes, an initial, a number).
 */
export function surnameFromWords(words) {
  let i = words.length - 1;
  while (i >= 1 && ALL_SUFFIXES.includes(words[i])) i--;
  if (i < 1) return null;
  return letterCount(words[i]) >= 2 && !/\d/.test(words[i]) ? words[i] : null;
}

/**
 * The rule, written from the words alone: a pair may be verified only if the two word lists are equal, there are two or more words,
 * the family has a surname (family, from the guardian's words), and the surname of the name itself is that word.
 */
export function mayBeVerified(a, b, family) {
  if (a.length < 2 || a.length !== b.length || !a.every((w, i) => w === b[i])) return false;
  return family !== null && surnameFromWords(a) === family;
}
