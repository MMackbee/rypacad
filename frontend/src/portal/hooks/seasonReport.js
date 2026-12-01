/**
 * Intake report hooks (hq card 42, 2026-11-30): the report page, the cards
 * and the owner's release and pull back. Shared primitives come FROM
 * ./live, never the other way (the combineLive.js precedent).
 *
 * Reads. Staff read one report with one getDoc. A family reads through a
 * query on the athlete's seasonReports with status == 'released', never a
 * bare get: the rules answer a get of a hidden report with a refusal, and a
 * list is only allowed when it carries that filter. No listener, no polling,
 * no collection-group query. The text is one getDoc of reportTexts/{id}.
 *
 * Writes (the owner only, by the rules): release and pull back are one
 * updateDoc each with exactly status, releasedAt, releasedBy and releasedRev: a release
 * names the importedAt of the report the owner was shown (the rules require it to be
 * the stored one), a pull back sets it null. Seed mode
 * (isLive() false) serves data/seasonReportSeed.js and makes no call.
 *
 * What the owner read (round 14). When the owner's own account opens a report page, this device keeps that report's importedAt for
 * that account: one map in the browser's local storage, keyed by the account's uid, a list of [athleteId, importedAt key] pairs
 * (ids and times only, never content), the last READ_CAP of them. Release all uses it to leave out a report imported again since.
 * It is not cleared on sign-out: the app's sign-out lives in PortalRoutes.js, which this card does not touch.
 */
import { collection, doc, getDoc, getDocs, query, serverTimestamp, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import { ERR, LiveDataError, fetchAthlete, fetchCurrentUser, isLive, requireUser, wrap } from './live';
import { bump, useInvalidation } from './invalidate';
import useSeedResource from './useSeedResource';
import { REPORT_ID, STATUS, cleanReads, noteRead, revKey } from '../data/seasonReport';
import { SEED_MARKS, SEED_NAMES, SEED_REPORT_TEXT, SEED_REPORTS } from '../data/seasonReportSeed';

export const REPORT_KEY = 'seasonReports';
const STAFF = ['coach', 'mental', 'ops', 'owner'];
export const isStaffRole = (role) => STAFF.includes(role);

/** Seed mode: this session's release and pull back, laid over SEED_REPORTS. */
const seedPatch = new Map();
const seedReport = (id) => (SEED_REPORTS[id] ? { ...SEED_REPORTS[id], ...(seedPatch.get(id) || {}) } : null);

const READS_KEY = 'rypReportReads';
/** The whole device record ({ [uid]: [[athleteId, key], ...] }); {} when storage is blocked, empty or holds nonsense. */
function readStore() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(READS_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

/** What this device holds for one account: [[athleteId, importedAt key], ...], oldest first. */
export const readRecord = (uid) => (uid ? cleanReads(readStore()[uid]) : []);

/** This account has read the report as imported at `importedAt` (a moment). Does nothing without an account, an athlete or a moment. */
export function recordRead(uid, athleteId, importedAt) {
  const key = revKey(importedAt);
  if (!uid || !athleteId || key === null) return;
  try {
    window.localStorage.setItem(READS_KEY, JSON.stringify({ ...readStore(), [uid]: noteRead(readStore()[uid], athleteId, key) }));
  } catch (err) {
    // Storage is blocked or full: the record is a convenience, and a missing record only means Release all treats the report as never opened.
  }
}

const reportsOf = (athleteId) => collection(db, 'athletes', athleteId, 'seasonReports');

/** One athlete's report, or null. Staff: one getDoc. Family: the released-only query. */
export async function readReport(athleteId, reportId, staff) {
  try {
    if (staff) {
      const snap = await getDoc(doc(db, 'athletes', athleteId, 'seasonReports', reportId));
      return snap.exists() ? { id: snap.id, ...snap.data() } : null;
    }
    const snap = await getDocs(query(reportsOf(athleteId), where('status', '==', STATUS.released)));
    const found = snap.docs.find((d) => d.id === reportId);
    return found ? { id: found.id, ...found.data() } : null;
  } catch (err) {
    // A family read the rules refuse (another family's address) is "no report", not a failed connection. Staff are
    // allowed every read, so a refusal for staff stays an error.
    if (!staff && err && err.code === 'permission-denied') return null;
    throw wrap(err, 'readReport');
  }
}

/** The stored text, or null (missing, or not readable). */
export async function readText(reportId) {
  try {
    const snap = await getDoc(doc(db, 'reportTexts', reportId));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    return null;
  }
}

/** Which one-time marks exist (staff only; a failed read counts as missing). */
export async function readMarks(athleteId) {
  const has = (id) => getDoc(doc(db, 'athletes', athleteId, 'milestones', id)).then((s) => s.exists(), () => false);
  const [parallax, fitness] = await Promise.all([has('parallaxIntake'), has('fitnessAssessment')]);
  return { parallax, fitness };
}

/**
 * What decides whether one report can be released now, read fresh and strictly (the owner's reads): the two marks, the
 * report and whether the text is approved. A failed read throws - it is never counted as "missing" - so the caller can
 * tell a connection problem from a real reason.
 * @returns {Promise<{marks: {parallax: boolean, fitness: boolean}, report: ?object, textApproved: boolean}>}
 */
export async function readReleaseState(athleteId, reportId = REPORT_ID) {
  const has = async (id) => (await getDoc(doc(db, 'athletes', athleteId, 'milestones', id))).exists();
  const [parallax, fitness, report, text] = await Promise.all([
    has('parallaxIntake'), has('fitnessAssessment'), readReport(athleteId, reportId, true), getDoc(doc(db, 'reportTexts', reportId)),
  ]);
  return { marks: { parallax, fitness }, report, textApproved: text.exists() && text.data().approved === true };
}

async function liveView(athleteId, reportId) {
  if (!athleteId) throw new LiveDataError(ERR.INVALID, 'useSeasonReport: athleteId is required.');
  const user = await fetchCurrentUser();
  const staff = isStaffRole(user.role);
  const [report, text, athlete, marks] = await Promise.all([
    readReport(athleteId, reportId, staff),
    readText(reportId),
    fetchAthlete(athleteId).catch(() => null),
    user.role === 'owner' ? readMarks(athleteId) : Promise.resolve(null),
  ]);
  return { athlete: { id: athleteId, name: athlete?.name ?? null }, viewer: { uid: user.uid, role: user.role ?? null }, staff, report, text, marks };
}

function seedView(athleteId) {
  if (!athleteId) return null;
  return {
    athlete: { id: athleteId, name: SEED_NAMES[athleteId] ?? null }, viewer: { uid: 'owner', role: 'owner' }, staff: true,
    report: seedReport(athleteId), text: SEED_REPORT_TEXT, marks: SEED_MARKS[athleteId] ?? { parallax: false, fitness: false },
  };
}

/** The report page's data: `{ data: { athlete, viewer, staff, report, text, marks }|null, loading, error }`. */
export function useSeasonReport(athleteId, reportId = REPORT_ID) {
  const live = isLive();
  const gen = useInvalidation(REPORT_KEY);
  return useSeedResource(live ? null : seedView(athleteId), live ? { source: () => liveView(athleteId, reportId), deps: ['seasonReport', athleteId, reportId, gen] } : undefined);
}

/**
 * One report per athlete id for the cards: `{ [athleteId]: report|null }`. Staff read each with a getDoc,
 * a family with the released-only query; a failed read of one athlete is that athlete's null.
 */
export function useReports(athleteIds, reportId = REPORT_ID) {
  const live = isLive();
  const gen = useInvalidation(REPORT_KEY);
  const ids = [...new Set((athleteIds || []).filter(Boolean))];
  const seed = Object.fromEntries(ids.map((id) => [id, seedReport(id)]));
  const source = async () => {
    if (!ids.length) return {};
    const staff = isStaffRole((await fetchCurrentUser()).role);
    const rows = await Promise.all(ids.map((id) => readReport(id, reportId, staff).catch(() => null)));
    return Object.fromEntries(ids.map((id, i) => [id, rows[i]]));
  };
  return useSeedResource(live ? null : seed, live ? { source, deps: ['seasonReports', ids, reportId, gen] } : undefined);
}

const need = (v, what) => {
  if (!v) throw new LiveDataError(ERR.INVALID, `${what} is required.`);
};

/** The owner releases one report: exactly status, releasedAt, releasedBy and releasedRev (the importedAt of the report he was shown). */
export async function releaseReport(athleteId, rev, reportId = REPORT_ID) {
  need(athleteId, 'releaseReport: athleteId');
  need(rev, 'releaseReport: the importedAt of the report that was shown');
  if (!isLive()) { seedPatch.set(athleteId, { status: STATUS.released, releasedAt: new Date(), releasedBy: 'owner', releasedRev: rev }); bump(REPORT_KEY); return; }
  const user = requireUser();
  try {
    await updateDoc(doc(db, 'athletes', athleteId, 'seasonReports', reportId), { status: STATUS.released, releasedAt: serverTimestamp(), releasedBy: user.uid, releasedRev: rev });
  } catch (err) {
    throw wrap(err, 'releaseReport');
  }
  bump(REPORT_KEY);
}

/** Several reports of one household in one batched write (Release all ready); `revs` maps each athlete id to the importedAt the list loaded. */
export async function releaseReports(athleteIds, revs, reportId = REPORT_ID) {
  need(athleteIds && athleteIds.length, 'releaseReports: athleteIds');
  for (const id of athleteIds) need(revs && revs[id], `releaseReports: the importedAt of ${id}'s report`);
  if (!isLive()) { athleteIds.forEach((id) => seedPatch.set(id, { status: STATUS.released, releasedAt: new Date(), releasedBy: 'owner', releasedRev: revs[id] })); bump(REPORT_KEY); return; }
  const user = requireUser();
  try {
    const batch = writeBatch(db);
    for (const id of athleteIds) {
      batch.update(doc(db, 'athletes', id, 'seasonReports', reportId), { status: STATUS.released, releasedAt: serverTimestamp(), releasedBy: user.uid, releasedRev: revs[id] });
    }
    await batch.commit();
  } catch (err) {
    throw wrap(err, 'releaseReports');
  }
  bump(REPORT_KEY);
}

/** The owner pulls a report back: hidden again, release fields cleared. */
export async function pullBackReport(athleteId, reportId = REPORT_ID) {
  need(athleteId, 'pullBackReport: athleteId');
  if (!isLive()) { seedPatch.set(athleteId, { status: STATUS.hidden, releasedAt: null, releasedBy: null, releasedRev: null }); bump(REPORT_KEY); return; }
  requireUser();
  try {
    await updateDoc(doc(db, 'athletes', athleteId, 'seasonReports', reportId), { status: STATUS.hidden, releasedAt: null, releasedBy: null, releasedRev: null });
  } catch (err) {
    throw wrap(err, 'pullBackReport');
  }
  bump(REPORT_KEY);
}

/** The signed-in login's own athlete ({ id, name } or null), for the self-managed adult's home. Off: nothing is read. */
export function useOwnAthlete(enabled) {
  const live = isLive();
  const source = async () => {
    const id = (await fetchCurrentUser()).athleteId ?? null;
    return id ? { id, name: (await fetchAthlete(id).catch(() => null))?.name ?? null } : null;
  };
  return useSeedResource(!live && enabled ? { id: 'jordan', name: SEED_NAMES.jordan } : null, live && enabled ? { source, deps: ['ownAthlete'] } : undefined);
}

/** Whether the stored text is approved (the roster's Release all gate). Null while unknown. */
export function useTextApproved(reportId = REPORT_ID) {
  const live = isLive();
  const gen = useInvalidation(REPORT_KEY);
  const res = useSeedResource(live ? null : SEED_REPORT_TEXT.approved === true, live ? { source: async () => (await readText(reportId))?.approved === true, deps: ['reportText', reportId, gen] } : undefined);
  return res.data;
}
