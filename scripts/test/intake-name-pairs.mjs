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
const LETTERS = new Map(NAMES);
for (const s of SUFFIX_WORDS) LETTERS.set(s, [...s].filter((c) => /\p{L}/u.test(c)).length);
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

export function* namePairs(count, seed) {
  const r = rng(seed);
  for (let n = 0; n < count; n++) {
    const a = words(r);
    const b = other(r, a);
    yield { a, b, cell: render(r, a), athlete: render(r, b) };
  }
}

/**
 * The rule, written from the words alone: a pair may be verified only if the two word lists are equal, there are two or more words,
 * and, counting from the end past any suffix words, there is a word of two or more letters that is not the first word.
 */
export function mayBeVerified(a, b) {
  if (a.length < 2 || a.length !== b.length || !a.every((w, i) => w === b[i])) return false;
  let i = a.length - 1;
  while (i >= 0 && SUFFIX_WORDS.includes(a[i])) i--;
  return i >= 1 && LETTERS.get(a[i]) >= 2;
}
