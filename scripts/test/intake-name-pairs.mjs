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

// Words a person reads as a suffix that the old list leaves out.
const MORE_SUFFIXES = ['jnr', 'snr', 'vi', 'vii', 'v', '5th', '1st', 'j.r.', 'jr/sr', 'esq', 'tbd'];
// The family's surname words come from this pool; the last five are not valid ones (one letter, a digit, a lone symbol) and are dropped.
const FAMILY_POOL = ['pike', 'stone', 'wren', 'parker', 'muñoz', 'αλφα', 'мира', 'lee', 'dot', 'al', 'o’brien', 'jr', 'senior', 'jnr', 'vi', 'p', 'x', '7', '2nd', '王'];
const FAMILY_VALID = (w) => ((w.match(/\p{L}/gu) ?? []).length >= 2) && !/\d/.test(w);
const VOCAB2 = [...VOCAB, ...MORE_SUFFIXES, ...FAMILY_POOL];
const ALL_SUFFIXES = [...SUFFIX_WORDS, ...MORE_SUFFIXES];

const sample = (r, list, n) => Array.from({ length: n }, () => pick(r, list));

/** A household as the portal stores one: a guardian name (first name, then surname words) and a name that holds the word "family". */
function householdOf(r) {
  const fam = sample(r, FAMILY_POOL, Math.floor(r() * 4));
  const cut = Math.floor(r() * (fam.length + 1));
  const guardianWords = fam.slice(0, cut);
  const nameWords = fam.slice(cut);
  const given = r() < 0.2 ? pick(r, FAMILY_POOL) : 'dana'; // the guardian's first word is never a surname word, in the guardian name or in the household name
  nameWords.splice(Math.floor(r() * (nameWords.length + 1)), 0, 'family');
  const k = r();
  const household = {};
  if (k < 0.9) household.guardian = { name: render(r, [given, ...guardianWords]) };
  if (k < 0.1 || k > 0.2) household.name = render(r, nameWords);
  const kept = [...(household.guardian ? guardianWords : []), ...(household.name ? nameWords.filter((w) => w !== 'family' && !(household.guardian && w === given)) : [])];
  return { household, family: new Set(kept.filter(FAMILY_VALID)) };
}

/** One side's words: a first name, 0 to 3 more words with the tail often suffix-like; sometimes a family word is put in after the first. */
function sideWords(r, family) {
  const out = [pick(r, VOCAB2)];
  const more = Math.floor(r() * 4);
  for (let i = 0; i < more; i++) out.push(r() < 0.35 ? pick(r, ALL_SUFFIXES) : pick(r, VOCAB2));
  const fam = [...family];
  if (fam.length && r() < 0.7) {
    out.splice(1 + Math.floor(r() * out.length), 0, pick(r, fam));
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
 * The rule, written from the words alone: a pair may be verified only if the two word lists are equal, there are two or more words,
 * and some word after the first is one of the family's surname words with only words that are not the family's after it.
 */
export function mayBeVerified(a, b, family) {
  if (a.length < 2 || a.length !== b.length || !a.every((w, i) => w === b[i])) return false;
  let i = a.length - 1;
  while (i >= 1 && !family.has(a[i])) i--;
  return i >= 1;
}
