/**
 * The roster's intake-report line, its Report ready filter and Release all (hq
 * card 42; the rest of the roster is screens/AdminAthletes.test.js). The hook is
 * mocked with a state the test drives; hooks/athleteRoster.test.js covers its
 * reads, components/report/ReleaseAll.test.js the run itself.
 */
import React from 'react';
import { renderScreen } from './testRender';
import AdminAthletes from './AdminAthletes';

let mockRoster;
jest.mock('../hooks/athleteRoster', () => ({ useAthleteRoster: () => mockRoster }));
jest.mock('../data/calendar', () => ({ ...jest.requireActual('../data/calendar'), academyDateISO: () => '2026-11-23' }));

const AT = new Date('2026-11-12T22:00:00Z');
const mark = (byName, by = 'u-luke') => ({ athleteId: 'x', at: AT, by, byName });
const OWNER = { uid: 'u-owner', role: 'owner', byName: 'Pat' };

const baseData = (viewer = OWNER) => ({
  athletes: [
    { id: 'a-kim', name: 'Dana Kim', householdId: 'h-kim', dob: '2012-06-17', packageId: 't-12', billing: { status: 'active' } },
    { id: 'a-ada', name: 'Ada Moss', householdId: 'h-moss', dob: '2014-03-02', packageId: 'elite', billing: { status: 'pending' } },
    { id: 'a-bo', name: 'Bo Moss', householdId: 'h-moss', dob: '2017-09-09' },
  ],
  households: [{ id: 'h-kim', name: 'Kim family' }, { id: 'h-moss', name: 'Moss family' }],
  marks: {
    'a-kim': { parallaxIntake: mark('Luke'), fitnessAssessment: null },
    'a-ada': { parallaxIntake: null, fitnessAssessment: mark('Pat', 'u-owner') },
  },
  viewer,
});

beforeEach(() => {
  mockRoster = {
    data: baseData(), loading: false, error: null,
    retry: () => {}, tick: async () => 'done', undo: async () => {},
  };
});

const screen = (props) => renderScreen(<AdminAthletes bare role="owner" onBack={() => {}} onOpenHousehold={() => {}} {...props} />);

const READY = { status: 'hidden', releasedAt: null };
const withReports = (reports, viewer = OWNER) => {
  const d = baseData(viewer);
  d.marks['a-ada'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') };
  d.marks['a-bo'] = { parallaxIntake: null, fitnessAssessment: mark('Pat', 'u-owner') };
  mockRoster = { ...mockRoster, data: { ...d, reports } };
};

test('each row shows the report line: ready, waiting on a mark, released with a date; none when nothing is imported', async () => {
  withReports({ 'a-kim': READY, 'a-ada': READY, 'a-bo': { status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z') } });
  const r = await screen();
  const lines = [...r.container.querySelectorAll('[data-roster-report]')].map((n) => n.textContent);
  expect(lines).toEqual(['Hidden · waiting on Fitness', 'Hidden · ready to release', 'Released Dec 2']);
  expect(r.text()).toContain('Reports 1 ready · 1 released');
  await r.unmount();
  withReports({});
  const none = await screen();
  expect(none.container.querySelectorAll('[data-roster-report]')).toHaveLength(0);
  await none.unmount();
});

test('the Report ready filter keeps hidden reports with both marks', async () => {
  withReports({ 'a-kim': READY, 'a-ada': READY });
  const r = await screen();
  await r.click('Report ready');
  expect([...r.container.querySelectorAll('[data-roster-name]')].map((n) => n.textContent)).toEqual(['Ada Moss']);
  await r.unmount();
});

test('the owner sees Release all ready (N) behind a confirm; ops sees the lines and no control', async () => {
  withReports({ 'a-ada': READY });
  const r = await screen();
  expect(r.button('Release all ready (1)')).not.toBeNull();
  await r.click('Release all ready (1)');
  expect(r.text()).toContain('Release 1 reports? Each family is emailed.');
  await r.unmount();
  withReports({ 'a-ada': READY }, { uid: 'u-ops', role: 'ops', byName: 'Ops' });
  const ops = await screen({ role: 'ops' });
  expect(ops.container.querySelectorAll('[data-roster-report]')).toHaveLength(1);
  expect(ops.text()).not.toContain('Release all');
  await ops.unmount();
});
