/**
 * hooks/seasonReport.js (hq card 42): the family read is a filtered query,
 * never a bare get; release and pull back write exactly three fields; seed
 * mode makes no call. firebase/firestore and live.js are mocked.
 */
const mockCalls = [];
const mockDocs = { report: null, text: null, marks: {}, fail: null, failOn: null };
jest.mock('../../firebase', () => ({ db: { fake: true } }));
jest.mock('firebase/firestore', () => ({
  collection: (_db, ...path) => ({ kind: 'collection', path: path.join('/') }),
  doc: (_db, ...path) => ({ kind: 'doc', path: path.join('/') }),
  where: (f, op, v) => ({ f, op, v }),
  query: (c, ...w) => ({ kind: 'query', c, w }),
  serverTimestamp: () => 'SERVER_TIME',
  getDoc: async (ref) => {
    mockCalls.push(['getDoc', ref.path]);
    if (mockDocs.fail) throw mockDocs.fail;
    if (mockDocs.failOn && ref.path.startsWith(mockDocs.failOn)) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    const parts = ref.path.split('/');
    const data = parts[0] === 'reportTexts' ? mockDocs.text : parts[2] === 'milestones' ? mockDocs.marks[parts[3]] : mockDocs.report;
    return { exists: () => Boolean(data), id: parts[parts.length - 1], data: () => data };
  },
  getDocs: async (q) => {
    if (mockDocs.fail) throw mockDocs.fail;
    mockCalls.push(['getDocs', q.c.path, JSON.stringify(q.w)]);
    const row = mockDocs.report && mockDocs.report.status === 'released' ? [{ id: '2026-27-intake', data: () => mockDocs.report }] : [];
    return { docs: row };
  },
  updateDoc: async (ref, data) => { mockCalls.push(['updateDoc', ref.path, data]); },
  writeBatch: () => {
    const ops = [];
    return { update: (ref, data) => ops.push([ref.path, data]), commit: async () => { mockCalls.push(['batch', ops]); } };
  },
}));
const mockLive = { value: true, user: { uid: 'u1', role: 'owner' } };
jest.mock('./live', () => ({
  ...jest.requireActual('./live'),
  __esModule: true,
  isLive: () => mockLive.value,
  fetchCurrentUser: async () => mockLive.user,
  fetchAthlete: async (id) => ({ id, name: 'Ava Testwood' }),
  requireUser: () => ({ uid: mockLive.user.uid }),
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { pullBackReport, readRecord, readReleaseState, readReport, recordRead, releaseReport, releaseReports, useReports, useSeasonReport } from './seasonReport';
import { READ_CAP, revKey } from '../data/seasonReport';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function mountHook(useHook) {
  const result = { current: null };
  function Probe() { result.current = useHook(); return null; }
  const root = createRoot(document.createElement('div'));
  await act(async () => { root.render(<Probe />); });
  await settle();
  await settle();
  return { result, unmount: () => act(async () => root.unmount()) };
}

beforeEach(() => {
  mockCalls.length = 0;
  mockLive.value = true;
  mockLive.user = { uid: 'u1', role: 'owner' };
  mockDocs.report = { status: 'released', ratings: { a1: 4 } };
  mockDocs.text = { approved: true, title: 'SAMPLE TEXT: t', areas: [] };
  mockDocs.marks = { parallaxIntake: { by: 'x' }, fitnessAssessment: { by: 'x' } };
  mockDocs.fail = null;
  mockDocs.failOn = null;
});

test('a family read is a query on the athlete\'s seasonReports filtered to released, never a bare get', async () => {
  const report = await readReport('ava', '2026-27-intake', false);
  expect(report).toMatchObject({ id: '2026-27-intake', status: 'released' });
  expect(mockCalls).toEqual([['getDocs', 'athletes/ava/seasonReports', JSON.stringify([{ f: 'status', op: '==', v: 'released' }])]]);
  expect(mockCalls.some((c) => c[0] === 'getDoc')).toBe(false);
  mockCalls.length = 0;
  mockDocs.report = { status: 'hidden' };
  expect(await readReport('ava', '2026-27-intake', false)).toBeNull();
});

test('a staff read is one getDoc of the report', async () => {
  mockDocs.report = { status: 'hidden' };
  expect(await readReport('ava', '2026-27-intake', true)).toMatchObject({ status: 'hidden' });
  expect(mockCalls).toEqual([['getDoc', 'athletes/ava/seasonReports/2026-27-intake']]);
});

test('useSeasonReport as a parent: the filtered query, the text, no marks read; as the owner: the marks too', async () => {
  mockLive.user = { uid: 'p1', role: 'parent' };
  const parent = await mountHook(() => useSeasonReport('ava'));
  expect(parent.result.current.data).toMatchObject({ staff: false, marks: null, report: { status: 'released' }, athlete: { name: 'Ava Testwood' } });
  expect(mockCalls.map((c) => c[0] + ' ' + c[1])).toEqual(expect.arrayContaining(['getDocs athletes/ava/seasonReports', 'getDoc reportTexts/2026-27-intake']));
  expect(mockCalls.some((c) => String(c[1]).includes('milestones'))).toBe(false);
  await parent.unmount();
  mockCalls.length = 0;
  mockLive.user = { uid: 'o1', role: 'owner' };
  const owner = await mountHook(() => useSeasonReport('ava'));
  expect(owner.result.current.data).toMatchObject({ staff: true, marks: { parallax: true, fitness: true } });
  await owner.unmount();
});

test('useReports: one read per athlete, a failed one is that athlete\'s null', async () => {
  mockLive.user = { uid: 'p1', role: 'parent' };
  const r = await mountHook(() => useReports(['ava', 'ava', null, 'bo']));
  expect(Object.keys(r.result.current.data)).toEqual(['ava', 'bo']);
  expect(mockCalls.filter((c) => c[0] === 'getDocs')).toHaveLength(2);
  await r.unmount();
});

const REV = { seconds: 1764514800, nanoseconds: 123456000 };

test('release writes exactly status, releasedAt, releasedBy and releasedRev (the importedAt it was shown); pull back clears the same four', async () => {
  await releaseReport('ava', REV);
  await pullBackReport('ava');
  expect(mockCalls).toEqual([
    ['updateDoc', 'athletes/ava/seasonReports/2026-27-intake', { status: 'released', releasedAt: 'SERVER_TIME', releasedBy: 'u1', releasedRev: REV }],
    ['updateDoc', 'athletes/ava/seasonReports/2026-27-intake', { status: 'hidden', releasedAt: null, releasedBy: null, releasedRev: null }],
  ]);
  for (const c of mockCalls) expect(Object.keys(c[2]).sort()).toEqual(['releasedAt', 'releasedBy', 'releasedRev', 'status']);
});

test('release for a household is one batched write of the same four fields each, every report with its own revision', async () => {
  const revB = { seconds: 20, nanoseconds: 2 };
  await releaseReports(['ava', 'bo'], { ava: REV, bo: revB });
  expect(mockCalls).toHaveLength(1);
  expect(mockCalls[0][0]).toBe('batch');
  expect(mockCalls[0][1].map((o) => [o[0], o[1].releasedRev])).toEqual([['athletes/ava/seasonReports/2026-27-intake', REV], ['athletes/bo/seasonReports/2026-27-intake', revB]]);
  for (const o of mockCalls[0][1]) expect(Object.keys(o[1]).sort()).toEqual(['releasedAt', 'releasedBy', 'releasedRev', 'status']);
});

test('seed mode serves the seed with no call; release flips it in this session only', async () => {
  mockLive.value = false;
  const r = await mountHook(() => useSeasonReport('reese'));
  expect(r.result.current.data).toMatchObject({ staff: true, report: { status: 'hidden' }, text: { approved: true } });
  await releaseReport('reese', r.result.current.data.report.importedAt); // the seeded report names its own moment
  await pullBackReport('reese');
  const cards = await mountHook(() => useReports(['jordan', 'reese']));
  expect(cards.result.current.data.jordan.status).toBe('released');
  expect(cards.result.current.data.reese.status).toBe('hidden');
  // Every seeded report carries the moment it was imported, so seed mode can release it against that moment; a released one carries it as releasedRev.
  for (const id of ['jordan', 'reese']) expect(cards.result.current.data[id].importedAt).toBeInstanceOf(Date);
  expect(cards.result.current.data.jordan.releasedRev).toBe(cards.result.current.data.jordan.importedAt);
  expect(cards.result.current.data.reese.releasedRev).toBeNull();
  expect(mockCalls).toEqual([]);
  await r.unmount();
  await cards.unmount();
});

test('round 4, fix 13: a family read the rules refuse is "no report" (null); a real network failure still throws', async () => {
  mockDocs.fail = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
  expect(await readReport('someone-elses', '2026-27-intake', false)).toBeNull();
  mockDocs.fail = Object.assign(new Error('offline'), { code: 'unavailable' });
  await expect(readReport('ava', '2026-27-intake', false)).rejects.toMatchObject({ code: 'unavailable' });
  // Staff are allowed every read: a refusal for staff is still an error, not "not available".
  mockDocs.fail = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
  await expect(readReport('ava', '2026-27-intake', true)).rejects.toMatchObject({ code: 'permission-denied' });
});

test('round 4, fix 2: readReleaseState reads the two marks, the report and the text strictly; any failed read throws, never "missing"', async () => {
  mockDocs.report = { status: 'hidden' };
  mockDocs.marks = { parallaxIntake: { by: 'x' } };
  expect(await readReleaseState('ava')).toEqual({ marks: { parallax: true, fitness: false }, report: { id: '2026-27-intake', status: 'hidden' }, textApproved: true });
  mockDocs.text = { approved: false };
  expect((await readReleaseState('ava')).textApproved).toBe(false);
  mockDocs.text = null;
  expect((await readReleaseState('ava')).textApproved).toBe(false);
  mockDocs.fail = Object.assign(new Error('offline'), { code: 'unavailable' });
  await expect(readReleaseState('ava')).rejects.toBeTruthy();
});

test('round 5, fix 1: a family whose read of the text is refused gets no text and no error: one read of the text, no retry', async () => {
  mockLive.user = { uid: 'p1', role: 'parent' };
  mockDocs.failOn = 'reportTexts/';
  mockDocs.fail = null;
  const parent = await mountHook(() => useSeasonReport('ava'));
  expect(parent.result.current.error).toBeNull();
  expect(parent.result.current.data).toMatchObject({ staff: false, report: { status: 'released' }, text: null });
  expect(mockCalls.filter((c) => c[0] === 'getDoc' && c[1] === 'reportTexts/2026-27-intake')).toHaveLength(1);
  await parent.unmount();
});

test('round 5, review 1: when only one mark read fails and the others succeed, readReleaseState rejects: a failed mark is never "missing"', async () => {
  for (const failing of ['athletes/ava/milestones/parallaxIntake', 'athletes/ava/milestones/fitnessAssessment']) {
    mockDocs.failOn = failing;
    await expect(readReleaseState('ava')).rejects.toMatchObject({ code: 'permission-denied' });
  }
  mockDocs.failOn = 'reportTexts/';
  await expect(readReleaseState('ava')).rejects.toBeTruthy();
  mockDocs.failOn = null;
  expect((await readReleaseState('ava')).marks).toEqual({ parallax: true, fitness: true });
});

test('round 11: a release with no importedAt to name is refused before any write, one at a time and in a batch', async () => {
  for (const none of [undefined, null]) await expect(releaseReport('ava', none)).rejects.toThrow(/importedAt/);
  await expect(releaseReports(['ava', 'bo'], { ava: REV })).rejects.toThrow(/importedAt/);
  await expect(releaseReports(['ava'])).rejects.toThrow(/importedAt/);
  expect(mockCalls).toEqual([]);
});

// ---- round 14: what the owner read, kept on this device ----------------------------------------------------------------------

const STORE = 'rypReportReads';
const AT = { seconds: 1764790440, nanoseconds: 250000000 };

describe('round 14: the device record of the importedAt an account read', () => {
  beforeEach(() => { window.localStorage.clear(); });
  afterEach(() => { jest.restoreAllMocks(); });

  test('recordRead keeps the importedAt (as its key) of a report for one account; readRecord gives it back; another account has none', () => {
    recordRead('u-owner', 'ava', AT);
    expect(readRecord('u-owner')).toEqual([['ava', revKey(AT)]]);
    expect(readRecord('u-other')).toEqual([]);
    recordRead('u-owner', 'ava', { ...AT, nanoseconds: 1 });
    expect(readRecord('u-owner')).toEqual([['ava', revKey({ ...AT, nanoseconds: 1 })]]); // one entry per report: the latest
  });

  test('only ids and times are stored, a map keyed by the uid', () => {
    recordRead('u-owner', 'ava', AT);
    recordRead('u-owner', 'bo', AT);
    const stored = JSON.parse(window.localStorage.getItem(STORE));
    expect(Object.keys(stored)).toEqual(['u-owner']);
    expect(stored['u-owner']).toEqual([['ava', revKey(AT)], ['bo', revKey(AT)]]);
  });

  test('the record is capped to the last READ_CAP entries per account', () => {
    for (let i = 0; i < READ_CAP + 20; i++) recordRead('u-owner', `a${i}`, AT);
    const list = readRecord('u-owner');
    expect(list).toHaveLength(READ_CAP);
    expect(list[0][0]).toBe('a20');
  });

  test('nothing is stored without an account, an athlete or a moment', () => {
    recordRead(null, 'ava', AT);
    recordRead('u-owner', '', AT);
    recordRead('u-owner', 'ava', null);
    recordRead('u-owner', 'ava', 'Dec 3');
    expect(window.localStorage.getItem(STORE)).toBeNull();
    expect(readRecord(null)).toEqual([]);
  });

  test('a store that cannot be read, holds nonsense or refuses a write never throws', () => {
    window.localStorage.setItem(STORE, '{not json');
    expect(readRecord('u-owner')).toEqual([]);
    window.localStorage.setItem(STORE, JSON.stringify({ 'u-owner': 'x', 'u-two': [['a', 'b'], 5] }));
    expect(readRecord('u-owner')).toEqual([]);
    expect(readRecord('u-two')).toEqual([['a', 'b']]);
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(readRecord('u-owner')).toEqual([]);
    expect(() => recordRead('u-owner', 'ava', AT)).not.toThrow();
    jest.restoreAllMocks();
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => recordRead('u-owner', 'ava', AT)).not.toThrow();
  });
});
