/**
 * Intake reports (hq card 42, 2026-11-30): the pure side of the report page,
 * its cards and the roster line. No Firebase here.
 *
 * Change one, change both: REPORT_ID, the four area keys and END_OF_YEAR_AREAS are
 * scripts/lib/intake-report.mjs (a scripts test compares the two lists); who may read a released report is the rules'
 * srFamilyOk and the route's roles in PortalRoutes.js; the copy below is
 * stand-in wording until the owner approves it (hq card 42).
 */

import { chicagoTime } from './doorAdmin';

export const REPORT_ID = '2026-27-intake';
export const AREA_KEYS = ['a1', 'a2', 'a3', 'a4'];
export const STATUS = { hidden: 'hidden', released: 'released' };
export const RATING_MAX = 5;
/**
 * Areas 3 and 4 (Warrior, Artist) are end-of-year metrics for this report: no rating and no focus line at intake, shown
 * muted with their text and links kept, whatever a stored report holds. Areas are matched to the text file's areas by
 * position (Scientist, Engineer, Warrior, Artist). Pin: the same list is END_OF_YEAR_AREAS in scripts/lib/intake-report.mjs.
 */
export const END_OF_YEAR_AREAS = ['a3', 'a4'];
export const isEndOfYear = (key) => END_OF_YEAR_AREAS.includes(key);

/** Page labels. */
export const LABEL = {
  enjoyed: 'What we enjoyed', focus: 'Focus', swing: 'Parallax and swing', speed: 'Predicted clubhead speed', mph: 'mph',
  power: 'Power score', coach: "Coach's notes", scale: 'Rating scale', summary: 'Summary', writtenBy: 'Written by', notRated: 'Not rated',
  endOfYear: 'End-of-year metric',
};
export const ratingWords = (n) => (Number.isInteger(n) && n >= 1 && n <= RATING_MAX ? `${n} of ${RATING_MAX}` : LABEL.notRated);

/** What a family reads when there is nothing to show. */
export const FAMILY_NOT_AVAILABLE = 'This report is not available yet.';
export const FAMILY_PREPARING = 'This report is being prepared. Please check back soon.';
/** The heading above the family's "not available" and "being prepared" lines (round 4). */
export const FAMILY_HEADING = 'Intake report';
/** The label that begins a focus line in the summary (round 4). */
export const SUMMARY_FOCUS = 'Focus:';
export const LOAD_ERROR = "This report didn't load. Check your connection and try again.";

/** Staff lines. */
export const STAFF_HIDDEN = 'Hidden: families cannot see this report.';
export const staffReleasedLine = (dateLabel) => `Released ${dateLabel}.`;
/** Staff: a complete text is stored but not approved yet. The page shows it; the report cannot be released (round 5). */
export const STAFF_TEXT_UNAPPROVED = "The academy's text is loaded but not approved. Families cannot see this report until it is approved.";
export const STAFF_TEXT_MISSING = "The academy's text is not loaded or not approved. This page shows stand-in text and the report cannot be released.";

/** Why a report cannot be released. */
export const REASON = {
  parallax: 'Parallax mark missing',
  fitness: 'Fitness mark missing',
  text: "The academy's text is not approved",
  released: 'Already released',
  none: 'Nothing imported',
  // A hidden report whose importedAt is missing or not a time: it cannot be released (the rules need the importedAt it was shown).
  noImportTime: 'No import time: run the import again',
};

/** Controls. */
export const CONTROL = {
  release: 'Release to the family', pullBack: 'Pull back', yes: 'Yes', cancel: 'Cancel',
  confirmRelease: 'Release this report? The family is emailed.',
  confirmPullBack: 'Pull this report back? The family will no longer see it.',
  released: 'Released.', pulledBack: 'Pulled back.',
  failed: 'That did not save. Check your connection and try again.',
  // The report on the page was imported again after the owner opened it; the release was refused (round 11).
  changedSinceOpened: 'This report was changed by a new import after you opened it. Read it again, then release.',
};

/** Cards. */
export const CARD = { open: 'Open report', staffTitle: 'Intake report', title: (first) => `${first}'s intake report` };

/** Roster. */
export const ROSTER = {
  ready: 'Hidden · ready to release', waiting: (what) => `Hidden · waiting on ${what}`, released: (dateLabel) => `Released ${dateLabel}`,
  filter: 'Report ready', all: (n) => `Release all ready (${n})`,
  // n reports go; m of them were never opened on this device; `when` is the newest import among them (round 14).
  confirmAll: (n, m, when) => (m === 0
    ? `Release ${n} reports? You have opened all of them on this device. The newest was imported ${when}. Each family is emailed.`
    : `Release ${n} reports? You have not opened ${m} of them on this device. The newest was imported ${when}. Each family is emailed.`),
  imported: (when) => `imported ${when}`,
  // A ready report imported again after the owner read it on this device: Release all leaves it hidden and lists it.
  again: (name) => `${name}: imported again since you read it`,
  progress: (i, n) => `Released ${i} of ${n}`, done: (i, n) => `Done. Released ${i} of ${n}.`,
  changed: (name) => `${name}: changed by a new import since this list loaded`,
  reportLabel: (name, line) => `Intake report, ${name}: ${line}`, textNotApproved: "Release all is off: the academy's text is not approved.",
};

const STAND = 'STAND-IN TEXT:';
/** The stand-in text staff see before an approved text exists. It is never shown to a family. */
export const STAND_IN_TEXT = {
  title: `${STAND} intake report`,
  intro: `${STAND} opening paragraph.\n\n${STAND} a second paragraph.`,
  areas: AREA_KEYS.map((k, i) => ({ title: `${STAND} area ${i + 1}`, body: `${STAND} what this area is about.`, linkLabel: null, linkUrl: null })),
  scale: `${STAND} how to read the five steps.`,
  numbers: `${STAND} a note on the two numbers.`,
  closing: `${STAND} closing paragraph.`,
  approved: false,
};

/** A report is something to show: the stored document has a status. */
export const isReport = (r) => Boolean(r) && (r.status === STATUS.hidden || r.status === STATUS.released);
/** A stored text with the whole shape (a title, exactly four areas each with a title and a body), approved or not. */
export const textComplete = (t) => Boolean(t) && typeof t.title === 'string'
  && Array.isArray(t.areas) && t.areas.length === AREA_KEYS.length
  && t.areas.every((a) => Boolean(a) && typeof a.title === 'string' && typeof a.body === 'string');
/** The text a family may see: complete and approved; anything else is "not usable". */
export const textUsable = (t) => textComplete(t) && t.approved === true;

/** Plain text into paragraphs: a blank line starts a new one; lines inside one stay (rendered with pre-line). */
export function paragraphs(text) {
  if (typeof text !== 'string') return [];
  return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
}

/** A link is shown only when it is https:// (a stored javascript: or http: link is dropped). */
export const linkAllowed = (url) => typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url);

/**
 * Why the owner cannot release this report now, as short plain reasons. Empty means it can be.
 * @param {{report: ?object, marks: {parallax: boolean, fitness: boolean}, textApproved: boolean}} a
 */
export function releaseReasons({ report, marks, textApproved }) {
  if (!isReport(report)) return [REASON.none];
  if (report.status === STATUS.released) return [REASON.released];
  const out = [];
  if (!marks?.parallax) out.push(REASON.parallax);
  if (!marks?.fitness) out.push(REASON.fitness);
  if (!textApproved) out.push(REASON.text);
  if (!hasImportTime(report)) out.push(REASON.noImportTime);
  return out;
}

/** Summary rows: area title, rating in words, focus line (or null). An end-of-year area says so and carries neither, whatever is stored. */
export function summaryRows(report, text) {
  return AREA_KEYS.map((k, i) => {
    const title = text?.areas?.[i]?.title ?? '';
    if (isEndOfYear(k)) return { key: k, title, rating: LABEL.endOfYear, focus: null, endOfYear: true };
    return { key: k, title, rating: ratingWords(report?.ratings?.[k]), focus: report?.focus?.[k] ?? null };
  });
}

/**
 * A report's revision is the moment it was imported (importedAt). A release names the revision the owner was shown, so
 * two moments are compared whole: seconds and nanoseconds, whether they arrive as a Firestore timestamp or a Date.
 * Null for anything that is not a moment.
 */
export function revKey(t) {
  if (t instanceof Date) return Number.isNaN(t.getTime()) ? null : `${Math.floor(t.getTime() / 1000)}.${String((t.getTime() % 1000) * 1e6).padStart(9, '0')}`;
  if (t && Number.isFinite(t.seconds) && Number.isFinite(t.nanoseconds)) return `${t.seconds}.${String(t.nanoseconds).padStart(9, '0')}`;
  return null;
}
/** Was the report imported again since `shown` was read? Nothing shown means nothing to compare. */
export const revChanged = (shown, fresh) => revKey(shown) !== null && revKey(shown) !== revKey(fresh);
/** The moment in milliseconds (a Firestore timestamp or a Date), or null for anything that is not a moment. */
export const revMs = (t) => (revKey(t) === null ? null : t instanceof Date ? t.getTime() : t.seconds * 1000 + Math.floor(t.nanoseconds / 1e6));
/** 'Dec 3, 2:14 PM' on the academy's clock (the door screen's format), or '' when there is no moment. */
export const importedLabel = (t) => (revMs(t) === null ? '' : chicagoTime(revMs(t)));
/** The latest of the given import times (the moment itself, as given), or null when none is a moment. */
export const newestImport = (times) => times.filter((t) => revMs(t) !== null).reduce((best, t) => (best === null || revMs(t) > revMs(best) ? t : best), null);
/** A report has an import time when its importedAt is a moment; without one it is never ready (the rules need it to release). */
export const hasImportTime = (report) => revKey(report?.importedAt) !== null;

/**
 * What one account has read on this device: a list of [athleteId, revKey] pairs, oldest first, ids and times only (never content),
 * at most READ_CAP of them. The list is the owner's own record of which import of each report was on his screen.
 */
export const READ_CAP = 300;
export const cleanReads = (list) => (Array.isArray(list)
  ? list.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string').map((e) => [e[0], e[1]]).slice(-READ_CAP) : []);
export const noteRead = (list, athleteId, rev) => [...cleanReads(list).filter(([id]) => id !== athleteId), [athleteId, rev]].slice(-READ_CAP);
export const readRevOf = (list, athleteId) => cleanReads(list).find(([id]) => id === athleteId)?.[1] ?? null;

const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : null);
/** 'Nov 30' in the academy's time zone, or '' when there is no usable time. */
export function dateLabel(t) {
  const ms = toMs(t);
  if (ms == null || Number.isNaN(ms)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Chicago' }).format(new Date(ms));
}

/** The staff line at the top of the page. */
export const staffLine = (report) => (report?.status === STATUS.released ? staffReleasedLine(dateLabel(report.releasedAt) || 'earlier') : STAFF_HIDDEN);

/**
 * The roster's line for one athlete's report: null when nothing is imported.
 * @param {?object} report
 * @param {{parallax: boolean, fitness: boolean}} marks
 */
export function rosterLine(report, marks) {
  if (!isReport(report)) return null;
  if (report.status === STATUS.released) return ROSTER.released(dateLabel(report.releasedAt) || 'earlier');
  if (!hasImportTime(report)) return `Hidden · ${REASON.noImportTime}`;
  const missing = [!marks?.parallax && 'Parallax', !marks?.fitness && 'Fitness'].filter(Boolean);
  return `${missing.length ? ROSTER.waiting(missing.join(' and ')) : ROSTER.ready} · ${ROSTER.imported(importedLabel(report.importedAt))}`;
}

/** Ready: hidden with both marks and an import time (the text is a separate, report-wide fact). */
export const rosterReady = (report, marks) => isReport(report) && report.status === STATUS.hidden && Boolean(marks?.parallax) && Boolean(marks?.fitness) && hasImportTime(report);
export const rosterReleased = (report) => isReport(report) && report.status === STATUS.released;

export const reportPath = (athleteId, reportId = REPORT_ID) => `/portal/reports/${athleteId}/${reportId}`;
export const firstNameOf = (name) => String(name ?? '').trim().split(/\s+/)[0] || 'Your athlete';
