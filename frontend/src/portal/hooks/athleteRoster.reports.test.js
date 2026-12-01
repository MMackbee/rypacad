/**
 * hooks/athleteRoster.js, the report reads (hq card 42): an athlete's report
 * read and marks read go out together, not one after the other, and either
 * failing on its own leaves only its own key absent. The SDK and the report
 * read are plain-function mocks whose answers the test settles.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('../../firebase', () => ({ auth: { currentUser: { displayName: 'Pat Owner' } }, db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: (_db, ...path) => ({ path: path.join('/') }),
  getDocs: async () => ({ docs: [], metadata: { fromCache: true } }),
  getDocsFromServer: (ref) => {
    if (ref.path === 'athletes') return Promise.resolve({ docs: mockAthletes.map(({ id, ...data }) => ({ id, data: () => data })) });
    if (ref.path === 'households') return Promise.resolve({ docs: [{ id: 'h1', data: () => ({ name: 'Moss family' }) }] });
    return new Promise((resolve, reject) => { mockMarkReads.push({ path: ref.path, resolve: () => resolve({ docs: [] }), reject }); });
  },
}));
jest.mock('./live', () => ({
  ...jest.requireActual('./live'),
  __esModule: true,
  isLive: () => true,
  fetchCurrentUser: async () => ({ uid: 'u-owner', role: 'owner', displayName: 'Pat Lee' }),
}));
jest.mock('./seasonReport', () => ({
  ...jest.requireActual('./seasonReport'),
  readReport: (athleteId) => new Promise((resolve, reject) => { mockReportReads.push({ athleteId, resolve: () => resolve({ status: 'hidden' }), reject }); }),
}));

import { useAthleteRoster } from './athleteRoster';

let mockAthletes;
let mockMarkReads;
let mockReportReads;

beforeEach(() => {
  mockAthletes = [{ id: 'a-ada', name: 'Ada Moss', householdId: 'h1' }, { id: 'a-bo', name: 'Bo Moss', householdId: 'h1' }];
  mockMarkReads = [];
  mockReportReads = [];
});

const flush = async () => { for (let i = 0; i < 12; i += 1) await act(async () => {}); };
async function mount() {
  const result = { current: null };
  function Probe() {
    result.current = useAthleteRoster();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => { root.render(<Probe />); });
  await flush();
  return { result, unmount: () => act(async () => root.unmount()) };
}

test('every athlete: the report read and the marks read are both started before either has answered', async () => {
  const { result, unmount } = await mount();
  // Nothing has resolved yet: the roster is still loading, and all four reads are already out.
  expect(result.current.data).toBeNull();
  expect(mockReportReads.map((r) => r.athleteId).sort()).toEqual(['a-ada', 'a-bo']);
  expect(mockMarkReads.map((r) => r.path).sort()).toEqual(['athletes/a-ada/milestones', 'athletes/a-bo/milestones']);
  await act(async () => { mockMarkReads.forEach((r) => r.resolve()); mockReportReads.forEach((r) => r.resolve()); });
  await flush();
  expect(result.current.data.reports).toEqual({ 'a-ada': { status: 'hidden' }, 'a-bo': { status: 'hidden' } });
  expect(Object.keys(result.current.data.marks).sort()).toEqual(['a-ada', 'a-bo']);
  await unmount();
});

test('a report read that fails leaves that athlete without a report and keeps the marks; a marks read that fails leaves the report', async () => {
  const { result, unmount } = await mount();
  await act(async () => {
    mockReportReads.find((r) => r.athleteId === 'a-ada').reject(new Error('offline'));
    mockReportReads.find((r) => r.athleteId === 'a-bo').resolve();
    mockMarkReads.find((r) => r.path.includes('a-ada')).resolve();
    mockMarkReads.find((r) => r.path.includes('a-bo')).reject(new Error('offline'));
  });
  await flush();
  expect(result.current.error).toBeNull();
  const { data } = result.current;
  expect(Object.keys(data.reports)).toEqual(['a-bo']);
  expect(Object.keys(data.marks)).toEqual(['a-ada']);
  await unmount();
});
