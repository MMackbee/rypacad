/**
 * The admin athlete roster's data (hq card 14, 2026-11-23): every athlete,
 * every household, and each athlete's small `milestones` list (the Parallax
 * intake swings and the fitness assessment marks), read once per screen
 * open. New surface, kept out of live.js and index.js (the signups.js
 * precedent); imports shared primitives FROM ./live, never the other way.
 *
 * Reads: all athletes and all households, each from the server only
 * (getDocsFromServer: an offline device gets the screen's load error and retry, never a
 * short or empty list shown as everyone), then ONE getDocs of athletes/{id}/milestones per real athlete, in
 * parallel, from the server only (getDocsFromServer): an offline device must not answer
 * from its cache, which is empty for an athlete it never read and would read as "not done".
 * No collection-group query, no listener, no polling, and no
 * re-read after a tick: the row shows the write through a component-state
 * override. A failed read on one athlete leaves that athlete without marks
 * (`marks[id]` absent), never the list blank. Only `retry`, after a failed
 * first load, reads again.
 *
 * Writes are hooks/parallaxLive.js's, with the mark's doc id. An undo or clear passes the
 * mark the screen shows, and deletes only that. The attendance screen's hooks/parallax.js
 * keeps its own per-athlete cache; every Parallax-intake write here forgets that athlete's entry.
 * Intake reports (hq card 42): alongside the marks, one getDoc of each athlete's report (staff read),
 * tolerant of a failure on one athlete (`reports[id]` absent). `reports[id]` is the report or null.
 * Seed mode (isLive() false): the seed's athletes, no network call, ticks in memory.
 */
import { useState } from 'react';
import { collection, getDocsFromServer } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import useSeedResource from './useSeedResource';
import { ERR, LiveDataError, fetchCurrentUser, isLive, wrap } from './live';
import { INTAKE_KEY, MARK_CHANGED, createIntake, deleteIntake, deviceStamped, expectedMark, fetchIntake, intakeStamp } from './parallaxLive';
import { forgetIntake } from './parallax';
import { FITNESS_DOC_ID, INTAKE_DOC_ID, intakeByName, intakeDoc } from '../data/combine';
import { withoutTestFamilies } from '../data/testFamily';
import { HOUSEHOLD } from '../data/seed';
import { readReport } from './seasonReport';
import { REPORT_ID } from '../data/seasonReport';
import { SEED_REPORTS } from '../data/seasonReportSeed';

const MARK_IDS = [INTAKE_DOC_ID, FITNESS_DOC_ID];

/** One athlete's milestone docs as { parallaxIntake, fitnessAssessment }, each the mark or null. */
async function fetchMarks(athleteId) {
  try {
    const snap = await getDocsFromServer(collection(db, 'athletes', athleteId, INTAKE_KEY));
    const byId = new Map(snap.docs.map((d) => [d.id, d.data()]));
    return Object.fromEntries(MARK_IDS.map((id) => [id, byId.get(id) ?? null]));
  } catch (err) {
    throw wrap(err, 'fetchMarks');
  }
}

/** A whole collection from the server only: offline it fails, where a cache read would answer short or empty. */
async function fetchListFromServer(name) {
  try {
    const snap = await getDocsFromServer(collection(db, name));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    throw wrap(err, `fetchListFromServer(${name})`);
  }
}

async function loadRoster() {
  const [user, allAthletes, allHouseholds] = await Promise.all([
    fetchCurrentUser(), fetchListFromServer('athletes'), fetchListFromServer('households'),
  ]);
  const { athletes } = withoutTestFamilies({ households: allHouseholds, athletes: allAthletes });
  const marks = {};
  const reports = {};
  await Promise.all(athletes.map(async (a) => {
    // One athlete's report read and marks read go out together; either failing on its own is that row's
    // "didn't load" (the key stays absent), never the screen's error.
    const [report, athleteMarks] = await Promise.all([
      readReport(a.id, REPORT_ID, true).catch(() => undefined),
      fetchMarks(a.id).catch(() => undefined),
    ]);
    if (report !== undefined) reports[a.id] = report;
    if (athleteMarks !== undefined) marks[a.id] = athleteMarks;
  }));
  return {
    athletes,
    households: allHouseholds,
    marks,
    reports,
    viewer: {
      uid: user.uid,
      role: user.role,
      byName: intakeByName({ displayName: user.displayName, authName: auth.currentUser?.displayName, role: user.role }),
    },
  };
}

const SEED_FAMILY = HOUSEHOLD.name.replace(/ family$/i, '');
const SEED_AT = new Date('2026-11-03T22:15:00Z');
const SEED_VIEWER = { uid: 'owner-seed', role: 'owner', byName: 'Owner' };
function seedRoster() {
  const athletes = HOUSEHOLD.children.map((c) => ({
    id: c.id, name: `${c.name} ${SEED_FAMILY}`, householdId: 'whitfield', dob: c.dob, packageId: c.packageId, billing: { status: 'active' },
  }));
  // Jordan and Reese have both marks (Reese's report is ready, Jordan's released); Nico has neither.
  const done = (a) => ({ athleteId: a.id, at: SEED_AT, by: 'coach-luke', byName: 'Luke' });
  const marks = Object.fromEntries(athletes.map((a) => [
    a.id,
    { [INTAKE_DOC_ID]: a.id === 'nico' ? null : done(a), [FITNESS_DOC_ID]: a.id === 'jordan' || a.id === 'reese' ? done(a) : null },
  ]));
  return { athletes, households: [{ id: 'whitfield', name: HOUSEHOLD.name }], marks, reports: SEED_REPORTS, viewer: SEED_VIEWER };
}
const SEED = seedRoster();

/**
 * @returns {{ data: { athletes, households, marks, viewer: { uid, role, byName } }|null, loading, error,
 *   retry: () => void,
 *   tick: (athleteId, docId) => Promise<'done'|'already'>, undo: (athleteId, docId) => Promise<void> }}
 *   `marks[athleteId][docId]` is the mark, null (not done), or the athlete is absent from `marks` when its read failed.
 */
export function useAthleteRoster() {
  const liveMode = isLive();
  const [attempt, setAttempt] = useState(0);
  const [overrides, setOverrides] = useState({});
  const state = useSeedResource(liveMode ? null : SEED, liveMode ? { source: loadRoster, deps: ['athlete-roster', attempt] } : undefined);

  const show = (athleteId, docId, milestone) => setOverrides((o) => ({ ...o, [`${athleteId}/${docId}`]: milestone }));
  // The mark this screen shows for one athlete's doc: what an undo or clear must find stored.
  const shown = (athleteId, docId) => {
    const key = `${athleteId}/${docId}`;
    return Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] : state.data?.marks?.[athleteId]?.[docId];
  };
  // A Parallax-intake write is also what the attendance screen's cache holds for that athlete: forget it.
  const wrote = (athleteId, docId) => {
    if (docId === INTAKE_DOC_ID) forgetIntake(athleteId);
  };

  const tick = async (athleteId, docId) => {
    if (!liveMode) {
      show(athleteId, docId, { athleteId, at: new Date(), by: SEED_VIEWER.uid, byName: SEED_VIEWER.byName });
      return 'done';
    }
    const viewer = state.data?.viewer;
    if (!viewer) throw new LiveDataError(ERR.INVALID, 'tick: the signed-in account has not loaded yet.');
    const body = intakeDoc({ athleteId, uid: viewer.uid, byName: viewer.byName, stamp: intakeStamp() });
    const result = await createIntake(athleteId, body, docId);
    // The server's own time replaces this on the next open; until then the
    // device's clock dates the tick (and starts its ten-minute undo).
    show(athleteId, docId, result.milestone !== undefined ? result.milestone : deviceStamped({ ...body, at: new Date() }));
    wrote(athleteId, docId);
    return result.status;
  };

  const undo = async (athleteId, docId) => {
    if (!liveMode) {
      show(athleteId, docId, null);
      return;
    }
    // Only the mark this screen shows is deleted; a different one stored there is shown instead and the save fails.
    const onScreen = expectedMark(shown(athleteId, docId));
    try {
      await deleteIntake(athleteId, docId, onScreen);
    } catch (err) {
      if (err?.reason === MARK_CHANGED) {
        show(athleteId, docId, err.stored);
        wrote(athleteId, docId);
        throw err;
      }
      // A refusal may mean the mark is already gone (cleared on another
      // device): read it again. Gone is what undo wanted; a mark still there
      // shows as stored and the refusal stands (hooks/parallax.js, same rule).
      if (err?.code !== ERR.PERMISSION) throw err;
      const stored = await fetchIntake(athleteId, docId).catch(() => undefined);
      if (stored === undefined) throw err;
      show(athleteId, docId, stored);
      wrote(athleteId, docId);
      if (stored) throw err;
      return;
    }
    show(athleteId, docId, null);
    wrote(athleteId, docId);
  };

  let data = state.data;
  if (data) {
    const marks = { ...data.marks };
    Object.entries(overrides).forEach(([key, milestone]) => {
      const [athleteId, docId] = key.split('/');
      // An athlete whose read failed has no control to write from, so nothing shows over it.
      if (marks[athleteId]) marks[athleteId] = { ...marks[athleteId], [docId]: milestone };
    });
    data = { ...data, marks };
  }
  return { data, loading: state.loading, error: state.error, retry: () => setAttempt((n) => n + 1), tick, undo };
}
