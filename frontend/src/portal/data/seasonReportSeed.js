/**
 * Seed-mode (no database) intake reports for the made-up Whitfield family
 * (hq card 42): one released report, one hidden and ready, one hidden with a
 * mark missing, and sample text that begins SAMPLE TEXT. Same states as
 * scripts/seed-firestore.mjs seeds on the emulator. Nothing here is a real
 * athlete's, and the wording is the sample text, never the academy's.
 */
import { REPORT_ID } from './seasonReport';

const S = 'SAMPLE TEXT:';

export const SEED_REPORT_TEXT = {
  title: `${S} report title`,
  intro: `${S} opening paragraph.\n\n${S} a second paragraph.`,
  areas: [1, 2, 3, 4].map((n) => ({
    title: `${S} area ${n} title`,
    body: `${S} area ${n} body.`,
    linkLabel: n === 1 ? `${S} link label` : null,
    linkUrl: n === 1 ? 'https://example.com/sample' : null,
  })),
  scale: `${S} how to read the five steps.`,
  numbersTitle: `${S} heading for the note on the two numbers`,
  numbers: `${S} a note on the two numbers.`,
  closing: `${S} closing paragraph.`,
  approved: true,
};

const content = (n) => ({
  reportId: REPORT_ID,
  // Warrior and Artist (a3, a4) are end-of-year metrics: no rating and no focus at intake.
  ratings: { a1: 4, a2: n === 2 ? null : 3, a3: null, a4: null },
  focus: { a1: 'Sample focus line', a2: null, a3: null, a4: null },
  notes: { enjoyed: 'Sample note.\nA second line.', swing: 'Sample note.', coach: null },
  predictedSpeed: 88.5,
  powerScore: 312,
  writtenBy: 'Sample Writer',
});

// Every seeded report was imported at this moment; a released one carries it as releasedRev (the moment it was released against).
export const SEED_IMPORTED_AT = new Date('2026-11-30T15:00:00Z');

/** The seed's reports by athlete id; the three states of the card. */
export const SEED_REPORTS = {
  jordan: { athleteId: 'jordan', status: 'released', importedAt: SEED_IMPORTED_AT, releasedAt: new Date('2026-11-30T18:00:00Z'), releasedBy: 'owner', releasedRev: SEED_IMPORTED_AT, ...content(1) },
  reese: { athleteId: 'reese', status: 'hidden', importedAt: SEED_IMPORTED_AT, releasedAt: null, releasedBy: null, releasedRev: null, ...content(2) },
  nico: { athleteId: 'nico', status: 'hidden', importedAt: SEED_IMPORTED_AT, releasedAt: null, releasedBy: null, releasedRev: null, ...content(3) },
};

/** Which one-time marks the seed's athletes have (nico lacks Fitness). */
export const SEED_MARKS = {
  jordan: { parallax: true, fitness: true },
  reese: { parallax: true, fitness: true },
  nico: { parallax: true, fitness: false },
};

export const SEED_NAMES = { jordan: 'Jordan Whitfield', reese: 'Reese Whitfield', nico: 'Nico Whitfield' };
