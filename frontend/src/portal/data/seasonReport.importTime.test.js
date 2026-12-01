/**
 * Intake reports (hq card 42, round 14): when a report was imported. The roster line carries it, a report with no usable import
 * time is never ready, and the list of what one account read on this device is kept as ids and times only, capped.
 */
import {
  READ_CAP, REASON, ROSTER, cleanReads, hasImportTime, importedLabel, newestImport, noteRead, readRevOf, releaseReasons, revKey, revMs, rosterLine, rosterReady,
} from './seasonReport';

const both = { parallax: true, fitness: true };
// 2026-12-03 20:14 UTC is 2:14 PM on the academy's clock (Central).
const AT = { seconds: Date.UTC(2026, 11, 3, 20, 14) / 1000, nanoseconds: 250000000 };
const hidden = { status: 'hidden', importedAt: AT };
const when = /Dec 3, 2:14\sPM/;

test('revMs: the moment in milliseconds for a Firestore timestamp and a Date; nothing for anything else', () => {
  expect(revMs(AT)).toBe(Date.UTC(2026, 11, 3, 20, 14) + 250);
  expect(revMs(new Date(1500))).toBe(1500);
  for (const nothing of [null, undefined, 'Dec 3', 5, {}, { seconds: 'x', nanoseconds: 1 }]) expect(revMs(nothing)).toBeNull();
});

test('importedLabel: the academy-clock date and time, as the door screen shows it; empty for no moment', () => {
  expect(importedLabel(AT)).toMatch(/^Dec 3, 2:14\sPM$/);
  expect(importedLabel(null)).toBe('');
});

test('item 7: a hidden report\'s roster line carries when it was imported, whether it is ready or waiting', () => {
  expect(rosterLine(hidden, both)).toMatch(new RegExp(`^Hidden · ready to release · imported ${when.source}$`));
  expect(rosterLine(hidden, { parallax: false, fitness: true })).toMatch(new RegExp(`^Hidden · waiting on Parallax · imported ${when.source}$`));
  expect(rosterLine(hidden, { parallax: false, fitness: false })).toMatch(new RegExp(`^Hidden · waiting on Parallax and Fitness · imported ${when.source}$`));
  expect(ROSTER.imported('Dec 3, 2:14 PM')).toBe('imported Dec 3, 2:14 PM');
});

test('item 7: a released report\'s line is as before and carries no import time', () => {
  const released = { status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z'), importedAt: AT };
  expect(rosterLine(released, both)).toBe('Released Dec 2');
});

test('item 10: a report whose importedAt is missing or not a time is never ready, and says why on the roster and in the reasons', () => {
  for (const importedAt of [undefined, null, 'Dec 3, 2:14 PM', 5, {}]) {
    const report = { status: 'hidden', importedAt };
    expect(hasImportTime(report)).toBe(false);
    expect(rosterReady(report, both)).toBe(false);
    expect(rosterLine(report, both)).toBe('Hidden · No import time: run the import again');
    expect(rosterLine(report, { parallax: false, fitness: false })).toBe('Hidden · No import time: run the import again');
    expect(releaseReasons({ report, marks: both, textApproved: true })).toEqual([REASON.noImportTime]);
  }
  expect(REASON.noImportTime).toBe('No import time: run the import again');
  expect(releaseReasons({ report: { status: 'hidden' }, marks: { parallax: false, fitness: false }, textApproved: false }))
    .toEqual([REASON.parallax, REASON.fitness, REASON.text, REASON.noImportTime]);
  expect(releaseReasons({ report: hidden, marks: both, textApproved: true })).toEqual([]);
  expect(hasImportTime(hidden)).toBe(true);
  expect(rosterReady(hidden, both)).toBe(true);
});

test('item 9: the confirm names how many go, how many were not opened on this device, and when the newest was imported', () => {
  expect(ROSTER.confirmAll(5, 2, 'Dec 3, 2:14 PM')).toBe('Release 5 reports? You have not opened 2 of them on this device. The newest was imported Dec 3, 2:14 PM. Each family is emailed.');
  expect(ROSTER.confirmAll(3, 0, 'Dec 3, 2:14 PM')).toBe('Release 3 reports? You have opened all of them on this device. The newest was imported Dec 3, 2:14 PM. Each family is emailed.');
  expect(ROSTER.again('Ava Testwood')).toBe('Ava Testwood: imported again since you read it');
});

test('item 9: newestImport is the latest moment among the reports, null when none has one', () => {
  const later = { seconds: AT.seconds + 60, nanoseconds: 0 };
  expect(newestImport([AT, later, { seconds: AT.seconds - 5, nanoseconds: 0 }])).toBe(later);
  expect(newestImport([null, 'x'])).toBeNull();
  expect(newestImport([])).toBeNull();
});

// ---- the record of what one account read, as ids and times --------------------------------------------------------------

test('item 8: noteRead keeps the latest time per report, newest last, at most READ_CAP entries', () => {
  const k = revKey(AT);
  let list = [];
  list = noteRead(list, 'a1', k);
  list = noteRead(list, 'a2', k);
  list = noteRead(list, 'a1', 'newer');
  expect(list).toEqual([['a2', k], ['a1', 'newer']]);
  expect(readRevOf(list, 'a1')).toBe('newer');
  expect(readRevOf(list, 'nobody')).toBeNull();
  let big = [];
  for (let i = 0; i < READ_CAP + 25; i++) big = noteRead(big, `a${i}`, k);
  expect(big).toHaveLength(READ_CAP);
  expect(big[0][0]).toBe('a25');
  expect(big[big.length - 1][0]).toBe(`a${READ_CAP + 24}`);
});

test('item 8: cleanReads keeps only [id, time] pairs of text, and anything else is dropped', () => {
  expect(cleanReads([['a1', '1.000000005'], ['a2', 7], 'x', ['a3'], null, ['a4', '2.0', 'extra'], [5, 'x']])).toEqual([['a1', '1.000000005'], ['a4', '2.0']]);
  for (const bad of [null, undefined, 'x', 5, {}]) expect(cleanReads(bad)).toEqual([]);
  expect(cleanReads(Array.from({ length: READ_CAP + 10 }, (_, i) => [`a${i}`, 't']))).toHaveLength(READ_CAP);
});
