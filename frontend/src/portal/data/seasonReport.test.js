import {
  AREA_KEYS, CARD, END_OF_YEAR_AREAS, LABEL, isEndOfYear, CONTROL, FAMILY_HEADING, REASON, SUMMARY_FOCUS, ROSTER, STAND_IN_TEXT, STAFF_HIDDEN, dateLabel, isReport, linkAllowed, paragraphs, ratingWords, releaseReasons, reportPath,
  revChanged, revKey, rosterLine, rosterReady, staffLine, summaryRows, textComplete, textUsable, STAFF_TEXT_UNAPPROVED,
} from './seasonReport';

const both = { parallax: true, fitness: true };
// Imported 2026-12-03 2:14 PM on the academy's clock.
const hidden = { status: 'hidden', importedAt: { seconds: Date.UTC(2026, 11, 3, 20, 14) / 1000, nanoseconds: 0 } };

test('releaseReasons: every reason, in order, and none when it can be released', () => {
  expect(releaseReasons({ report: null, marks: both, textApproved: true })).toEqual([REASON.none]);
  expect(releaseReasons({ report: { status: 'released' }, marks: both, textApproved: true })).toEqual([REASON.released]);
  expect(releaseReasons({ report: hidden, marks: { parallax: false, fitness: true }, textApproved: true })).toEqual([REASON.parallax]);
  expect(releaseReasons({ report: hidden, marks: { parallax: true, fitness: false }, textApproved: true })).toEqual([REASON.fitness]);
  expect(releaseReasons({ report: hidden, marks: both, textApproved: false })).toEqual([REASON.text]);
  expect(releaseReasons({ report: hidden, marks: { parallax: false, fitness: false }, textApproved: false })).toEqual([REASON.parallax, REASON.fitness, REASON.text]);
  expect(releaseReasons({ report: hidden, marks: null, textApproved: true })).toEqual([REASON.parallax, REASON.fitness]);
  expect(releaseReasons({ report: hidden, marks: both, textApproved: true })).toEqual([]);
  expect(Object.values(REASON)).toEqual(['Parallax mark missing', 'Fitness mark missing', "The academy's text is not approved", 'Already released', 'Nothing imported', 'No import time: run the import again']);
});

test('paragraphs: a blank line starts a new one, CRLF is the same, empties are dropped', () => {
  expect(paragraphs('one\n\ntwo')).toEqual(['one', 'two']);
  expect(paragraphs('one\r\n\r\ntwo\r\nstill two')).toEqual(['one', 'two\nstill two']);
  expect(paragraphs('  \n\n one \n \n\n\n two ')).toEqual(['one', 'two']);
  expect(paragraphs('')).toEqual([]);
  expect(paragraphs(null)).toEqual([]);
});

const SCRIPT_URL = ['java', 'script:alert(1)'].join('');
test('linkAllowed: only https://; javascript:, http:, data: and a spaced url are refused', () => {
  expect(linkAllowed('https://example.com/a?b=c')).toBe(true);
  for (const bad of [SCRIPT_URL, 'http://example.com', 'data:text/html,x', '//example.com', 'https://a b', 'HTTPS://example.com', '', null, undefined, 5]) {
    expect(linkAllowed(bad)).toBe(false);
  }
});

test('ratingWords: "4 of 5" or "Not rated", never a number out of the scale', () => {
  expect(ratingWords(4)).toBe('4 of 5');
  for (const bad of [null, undefined, 0, 6, 3.5, '4']) expect(ratingWords(bad)).toBe('Not rated');
});

test('stand-in text: every fixed block begins STAND-IN TEXT:, four areas, never approved', () => {
  const blocks = [STAND_IN_TEXT.title, STAND_IN_TEXT.intro, STAND_IN_TEXT.scale, STAND_IN_TEXT.numbers, STAND_IN_TEXT.closing,
    ...STAND_IN_TEXT.areas.flatMap((a) => [a.title, a.body])];
  for (const b of blocks) expect(b.startsWith('STAND-IN TEXT:')).toBe(true);
  expect(STAND_IN_TEXT.areas).toHaveLength(4);
  expect(textUsable(STAND_IN_TEXT)).toBe(false);
});

test('textUsable: approved true and a complete shape, nothing else', () => {
  const area = (n) => ({ title: `T${n}`, body: `B${n}`, linkLabel: null, linkUrl: null });
  const t = { title: 'x', areas: [1, 2, 3, 4].map(area), approved: true };
  expect(textUsable(t)).toBe(true);
  expect(textUsable({ ...t, approved: false })).toBe(false);
  expect(textUsable({ ...t, approved: 'true' })).toBe(false);
  expect(textUsable(null)).toBe(false);
  expect(textUsable({ ...t, areas: undefined })).toBe(false);
  expect(textUsable({ ...t, areas: [] })).toBe(false);
});

test('textUsable: exactly four areas, each with a title and a body that are strings', () => {
  const area = (n) => ({ title: `T${n}`, body: `B${n}` });
  const t = { title: 'x', approved: true };
  expect(textUsable({ ...t, areas: [1, 2, 3].map(area) })).toBe(false); // three
  expect(textUsable({ ...t, areas: [1, 2, 3, 4, 5].map(area) })).toBe(false); // five
  expect(textUsable({ ...t, areas: [area(1), area(2), area(3), { title: 'T4' }] })).toBe(false); // no body
  expect(textUsable({ ...t, areas: [area(1), area(2), area(3), { body: 'B4' }] })).toBe(false); // no title
  expect(textUsable({ ...t, areas: [area(1), area(2), area(3), { title: 'T4', body: 4 }] })).toBe(false); // body not text
  expect(textUsable({ ...t, areas: [area(1), area(2), area(3), null] })).toBe(false); // an empty slot
  expect(textUsable({ ...t, areas: [1, 2, 3, 4].map(area) })).toBe(true);
});

test('summaryRows: area title, rating in words, focus or null, in the sheet order', () => {
  const text = { areas: [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }] };
  const rows = summaryRows({ ratings: { a1: 5, a2: null, a3: 1 }, focus: { a1: 'f1', a3: 'f3' } }, text);
  expect(rows.map((r) => r.key)).toEqual(AREA_KEYS);
  expect(rows.map((r) => [r.title, r.rating, r.focus])).toEqual([['A', '5 of 5', 'f1'], ['B', 'Not rated', null], ['C', 'End-of-year metric', null], ['D', 'End-of-year metric', null]]);
});

test('round 19: areas 3 and 4 (Warrior, Artist) are the end-of-year areas, matched to the text by position; the label is "End-of-year metric"', () => {
  expect(END_OF_YEAR_AREAS).toEqual(['a3', 'a4']);
  expect(AREA_KEYS.map(isEndOfYear)).toEqual([false, false, true, true]);
  expect(isEndOfYear('a9')).toBe(false);
  expect(LABEL.endOfYear).toBe('End-of-year metric');
});

test('round 19: a summary row of an end-of-year area says so and carries no rating words and no focus, whatever is stored', () => {
  const text = { areas: [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }] };
  const rows = summaryRows({ ratings: { a1: 2, a2: 3, a3: 5, a4: 4 }, focus: { a1: 'f1', a2: 'f2', a3: 'f3', a4: 'f4' } }, text);
  expect(rows.map((r) => !!r.endOfYear)).toEqual([false, false, true, true]);
  expect(rows.slice(2).map((r) => [r.rating, r.focus])).toEqual([['End-of-year metric', null], ['End-of-year metric', null]]);
  expect(JSON.stringify(rows.slice(2))).not.toMatch(/of 5|f3|f4/);
  expect(rows.slice(0, 2).map((r) => [r.rating, r.focus])).toEqual([['2 of 5', 'f1'], ['3 of 5', 'f2']]);
});

test('staffLine and rosterLine: hidden, released with a date, waiting on the missing marks', () => {
  const released = { status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z') };
  expect(dateLabel(released.releasedAt)).toBe('Dec 2');
  expect(dateLabel(null)).toBe('');
  expect(staffLine(hidden)).toBe(STAFF_HIDDEN);
  expect(staffLine(released)).toBe('Released Dec 2.');
  expect(rosterLine(null, both)).toBeNull();
  expect(rosterLine(hidden, both)).toMatch(/^Hidden · ready to release · imported Dec 3, 2:14\sPM$/);
  expect(rosterLine(hidden, { parallax: false, fitness: true })).toMatch(/^Hidden · waiting on Parallax · imported Dec 3, 2:14\sPM$/);
  expect(rosterLine(hidden, { parallax: true, fitness: false })).toMatch(/^Hidden · waiting on Fitness · imported Dec 3, 2:14\sPM$/);
  expect(rosterLine(hidden, { parallax: false, fitness: false })).toMatch(/^Hidden · waiting on Parallax and Fitness · imported Dec 3, 2:14\sPM$/);
  expect(rosterLine(released, { parallax: false, fitness: false })).toBe('Released Dec 2');
  expect(rosterReady(hidden, both)).toBe(true);
  expect(rosterReady(hidden, { parallax: true, fitness: false })).toBe(false);
  expect(rosterReady(released, both)).toBe(false);
});

test('copy constants and paths', () => {
  expect(CARD.title('Ava')).toBe("Ava's intake report");
  expect(ROSTER.all(3)).toBe('Release all ready (3)');
  expect(ROSTER.confirmAll(3, 1, 'Dec 3, 2:14 PM')).toBe('Release 3 reports? You have not opened 1 of them on this device. The newest was imported Dec 3, 2:14 PM. Each family is emailed.');
  expect(ROSTER.progress(2, 3)).toBe('Released 2 of 3');
  expect(reportPath('ava')).toBe('/portal/reports/ava/2026-27-intake');
  expect(isReport({ status: 'hidden' })).toBe(true);
  expect(isReport({ status: 'draft' })).toBe(false);
});

test('round 4: the new stand-in wording, exactly', () => {
  expect(ROSTER.done(2, 3)).toBe('Done. Released 2 of 3.');
  expect(CONTROL.released).toBe('Released.');
  expect(CONTROL.pulledBack).toBe('Pulled back.');
  expect(FAMILY_HEADING).toBe('Intake report');
  expect(SUMMARY_FOCUS).toBe('Focus:');
  expect(ROSTER.reportLabel('Nico Whitfield', 'Hidden · ready to release')).toBe('Intake report, Nico Whitfield: Hidden · ready to release');
});

test('round 5, fix 2: textComplete is the whole shape without the approval; textUsable adds approved true; the new line is the brief\'s words', () => {
  const area = (n) => ({ title: `T${n}`, body: `B${n}` });
  const t = { title: 'Title', approved: false, areas: [1, 2, 3, 4].map(area) };
  expect(textComplete(t)).toBe(true);
  expect(textUsable(t)).toBe(false);
  expect(textUsable({ ...t, approved: true })).toBe(true);
  expect(textComplete({ ...t, areas: [1, 2, 3].map(area) })).toBe(false);
  expect(textComplete(null)).toBe(false);
  expect(STAFF_TEXT_UNAPPROVED).toBe("The academy's text is loaded but not approved. Families cannot see this report until it is approved.");
});

test('round 11: a moment is compared whole: a Firestore timestamp, a Date and nothing read the same way; revChanged says a report was imported again', () => {
  const ts = (s, n) => ({ seconds: s, nanoseconds: n, toMillis: () => s * 1000 + Math.floor(n / 1e6) });
  expect(revKey(ts(1000, 5))).toBe(revKey(ts(1000, 5)));
  expect(revKey(ts(1000, 5))).not.toBe(revKey(ts(1000, 6))); // one nanosecond apart is another import
  expect(revKey(new Date(1500))).toBe(revKey(ts(1, 500000000)));
  for (const nothing of [null, undefined, 'a time', 5, {}]) expect(revKey(nothing)).toBeNull();
  expect(revChanged(ts(1, 1), ts(1, 1))).toBe(false);
  expect(revChanged(ts(1, 1), ts(1, 2))).toBe(true);
  expect(revChanged(ts(1, 1), new Date(5000))).toBe(true);
  expect(revChanged(ts(1, 1), null)).toBe(true); // what was shown is gone
  expect(revChanged(null, ts(1, 1))).toBe(false); // nothing was shown, nothing to compare
  expect(CONTROL.changedSinceOpened).toBe('This report was changed by a new import after you opened it. Read it again, then release.');
  expect(ROSTER.changed('Ava Testwood')).toBe('Ava Testwood: changed by a new import since this list loaded');
});
