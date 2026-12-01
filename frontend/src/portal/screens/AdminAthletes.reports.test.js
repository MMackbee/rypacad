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
const mockRelease = jest.fn(async () => {});
const mockExplain = jest.fn();
jest.mock('../hooks/seasonReport', () => ({
  ...jest.requireActual('../hooks/seasonReport'),
  releaseReports: (...a) => mockRelease(...a),
  readReleaseState: (...a) => mockExplain(...a),
}));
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

// Imported 2026-12-03 2:14 PM on the academy's clock.
const IMPORTED = { seconds: Date.UTC(2026, 11, 3, 20, 14) / 1000, nanoseconds: 0 };
const READY = { status: 'hidden', releasedAt: null, importedAt: IMPORTED };
const withReports = (reports, viewer = OWNER) => {
  const d = baseData(viewer);
  d.marks['a-ada'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') };
  d.marks['a-bo'] = { parallaxIntake: null, fitnessAssessment: mark('Pat', 'u-owner') };
  mockRoster = { ...mockRoster, data: { ...d, reports } };
};

test('each row shows the report line: ready, waiting on a mark, released with a date; none when nothing is imported', async () => {
  withReports({ 'a-kim': READY, 'a-ada': READY, 'a-bo': { status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z') } });
  const r = await screen({ onOpenReport: () => {} });
  const lines = [...r.container.querySelectorAll('[data-roster-report]')].map((n) => n.textContent);
  // Finding 1 (round 4): released carries a check mark (hidden does not); finding 14: the control is named with its athlete.
  expect(lines).toEqual([
    expect.stringMatching(/^Hidden · waiting on Fitness · imported Dec 3, 2:14.PM$/), expect.stringMatching(/^Hidden · ready to release · imported Dec 3, 2:14.PM$/), '✓ Released Dec 2',
  ]);
  const buttons = [...r.container.querySelectorAll('[data-roster-report] button')];
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    expect.stringMatching(/^Intake report, Dana Kim: Hidden · waiting on Fitness · imported Dec 3, 2:14.PM$/), expect.stringMatching(/^Intake report, Ada Moss: Hidden · ready to release · imported Dec 3, 2:14.PM$/), 'Intake report, Bo Moss: Released Dec 2',
  ]);
  for (const b of buttons) expect(parseInt(b.style.fontSize, 10)).toBeGreaterThanOrEqual(14);
  expect(buttons[2].style.fontWeight).toBe('400');
  expect(buttons[1].style.fontWeight).toBe('500');
  expect(buttons[2].querySelector('[aria-hidden="true"]').textContent.trim()).toBe('✓');
  expect(buttons[1].querySelector('[aria-hidden="true"]')).toBeNull();
  expect(buttons[1].style.color).not.toBe(buttons[2].style.color);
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
  expect(r.text()).toContain('Release 1 reports? You have not opened 1 of them on this device. The newest was imported Dec 3, 2:14');
  expect(r.text()).toContain('Each family is emailed.');
  await r.unmount();
  withReports({ 'a-ada': READY }, { uid: 'u-ops', role: 'ops', byName: 'Ops' });
  const ops = await screen({ role: 'ops' });
  expect(ops.container.querySelectorAll('[data-roster-report]')).toHaveLength(1);
  expect(ops.container.querySelector('[data-roster-report]').textContent).toMatch(/^Hidden · ready to release · imported Dec 3, 2:14.PM$/);
  expect(ops.container.querySelector('[data-roster-report]').getAttribute('aria-label')).toMatch(/^Intake report, Ada Moss: Hidden · ready to release · imported Dec 3, 2:14.PM$/);
  expect(ops.text()).not.toContain('Release all');
  await ops.unmount();
});

test('round 4, finding 9: the four filter chips wrap onto more lines at narrow widths; none is scrolled out of view', async () => {
  withReports({});
  const r = await screen();
  const group = r.container.querySelector('[role="group"][aria-label="Filter"]');
  expect(group.style.flexWrap).toBe('wrap');
  expect(group.style.overflowX).toBe('');
  expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Everyone', 'Parallax not done', 'Fitness not done', 'Report ready']);
  await r.unmount();
});

test('round 4, findings 2 and 11: a refused report is explained from fresh reads, its row line and the ready count follow, and the run says it has ended', async () => {
  withReports({ 'a-ada': READY, 'a-bo': READY });
  mockRoster.data.marks['a-bo'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') };
  mockRelease.mockReset();
  mockRelease.mockImplementation(async (ids) => { if (ids.length > 1 || ids[0] === 'a-bo') throw new Error('refused'); });
  // The Fitness mark of Bo was deleted behind the page.
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: { id: '2026-27-intake', status: 'hidden', importedAt: IMPORTED }, textApproved: true });
  const r = await screen();
  expect(r.text()).toContain('Release all ready (2)');
  await r.click('Release all ready (2)');
  await r.click('Yes');
  expect(r.text()).toContain('Done. Released 1 of 2.');
  expect(r.text()).toContain('Bo Moss: Fitness mark missing');
  const lines = [...r.container.querySelectorAll('[data-roster-report]')].map((n) => n.textContent);
  expect(lines[0]).toMatch(/^✓ Released /);
  expect(lines[1]).toMatch(/^Hidden · waiting on Fitness · imported Dec 3, 2:14.PM$/);
  expect(r.text()).toContain('Reports 0 ready · 1 released');
  expect(r.text()).not.toContain('Release all ready (');
  await r.unmount();
});

test("round 5, fix 11: a run that finds the text not approved turns Release all into the off line at once; the refused report's row is not offered again", async () => {
  withReports({ 'a-ada': READY, 'a-bo': READY });
  mockRoster.data.marks['a-bo'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') };
  mockRelease.mockReset();
  mockRelease.mockImplementation(async () => { throw new Error('refused'); });
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: true }, report: { id: '2026-27-intake', status: 'hidden', importedAt: IMPORTED }, textApproved: false });
  const r = await screen();
  await r.click('Release all ready (2)');
  await r.click('Yes');
  expect(r.text()).toContain('Done. Released 0 of 2.');
  expect(r.text()).toContain("Ada Moss: The academy's text is not approved");
  expect(r.text()).toContain("Release all is off: the academy's text is not approved.");
  expect(r.button('Release all ready (2)')).toBeNull();
  await r.unmount();
});

test("round 5, fix 10: ticking the mark a refusal named removes that refusal from the roster", async () => {
  withReports({ 'a-ada': READY, 'a-bo': READY });
  mockRoster.data.marks['a-bo'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') };
  mockRelease.mockReset();
  mockRelease.mockImplementation(async (ids) => { if (ids.length > 1 || ids[0] === 'a-bo') throw new Error('refused'); });
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: { id: '2026-27-intake', status: 'hidden', importedAt: IMPORTED }, textApproved: true });
  const r = await screen();
  await r.click('Release all ready (2)');
  await r.click('Yes');
  expect(r.text()).toContain('Bo Moss: Fitness mark missing');
  expect(r.text()).toContain('Hidden · waiting on Fitness');
  await r.click('Fitness assessment: Bo Moss'); // the owner ticks the missing mark
  expect(r.text()).not.toContain('Bo Moss: Fitness mark missing');
  expect(r.text()).toContain('Done. Released 1 of 2.');
  expect([...r.container.querySelectorAll('[data-roster-report]')].map((n) => n.textContent)[1]).toMatch(/^Hidden · ready to release · imported Dec 3, 2:14.PM$/);
  await r.unmount();
});

test('round 11: Release all carries the importedAt each report had when the roster loaded', async () => {
  const revAda = { seconds: 1764514800, nanoseconds: 111000 };
  const revBo = { seconds: 1764514900, nanoseconds: 222000 };
  withReports({ 'a-ada': { ...READY, importedAt: revAda }, 'a-bo': { ...READY, importedAt: revBo } });
  mockRoster.data.marks['a-bo'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') };
  mockRelease.mockReset();
  mockRelease.mockImplementation(async () => {});
  const r = await screen();
  await r.click('Release all ready (2)');
  await r.click('Yes');
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(mockRelease.mock.calls[0][0]).toEqual(['a-ada', 'a-bo']);
  expect(mockRelease.mock.calls[0][1]).toEqual({ 'a-ada': revAda, 'a-bo': revBo });
  await r.unmount();
});

// ---- round 14: Release all leaves out a report imported again since the owner read it on this device -------------------------

const readKey = (t) => `${t.seconds}.${String(t.nanoseconds).padStart(9, '0')}`;
const READ_STORE = 'rypReportReads';
const bothMarked = () => { mockRoster.data.marks['a-bo'] = { parallaxIntake: mark('Luke'), fitnessAssessment: mark('Pat', 'u-owner') }; };

test('round 14: a ready report imported again since the owner read it is not released; it is listed and stays hidden, and the others go', async () => {
  window.localStorage.clear();
  const readAt = { seconds: IMPORTED.seconds - 3600, nanoseconds: 0 };
  withReports({ 'a-ada': READY, 'a-bo': READY });
  bothMarked();
  window.localStorage.setItem(READ_STORE, JSON.stringify({ 'u-owner': [['a-ada', readKey(IMPORTED)], ['a-bo', readKey(readAt)]] }));
  mockRelease.mockReset();
  mockRelease.mockImplementation(async () => {});
  const r = await screen();
  await r.click('Release all ready (2)');
  expect(r.text()).toContain('Release 1 reports? You have opened all of them on this device. The newest was imported Dec 3, 2:14');
  await r.click('Yes');
  expect(mockRelease.mock.calls.map((c) => [c[0], c[1]])).toEqual([[['a-ada'], { 'a-ada': IMPORTED }]]);
  expect(r.text()).toContain('Bo Moss: imported again since you read it');
  expect(r.text()).toContain('Done. Released 1 of 2.');
  const lines = [...r.container.querySelectorAll('[data-roster-report]')].map((n) => n.textContent);
  expect(lines[0]).toMatch(/^✓ Released /);
  expect(lines[1]).toMatch(/^Hidden · ready to release · imported Dec 3, 2:14.PM$/);
  await r.unmount();
});

test('round 14: a report never opened on this device is released as before, and a record kept for another account counts for nothing', async () => {
  window.localStorage.clear();
  withReports({ 'a-ada': READY, 'a-bo': READY });
  bothMarked();
  window.localStorage.setItem(READ_STORE, JSON.stringify({ 'u-someone-else': [['a-ada', readKey({ seconds: 1, nanoseconds: 0 })], ['a-bo', readKey({ seconds: 1, nanoseconds: 0 })]] }));
  mockRelease.mockReset();
  mockRelease.mockImplementation(async () => {});
  const r = await screen();
  await r.click('Release all ready (2)');
  expect(r.text()).toContain('Release 2 reports? You have not opened 2 of them on this device.');
  await r.click('Yes');
  expect(mockRelease.mock.calls[0][0]).toEqual(['a-ada', 'a-bo']);
  expect(r.text()).not.toContain('imported again');
  await r.unmount();
});

test('round 14: a report with no import time is not counted ready, is not released, and the roster line says why', async () => {
  window.localStorage.clear();
  withReports({ 'a-ada': READY, 'a-bo': { status: 'hidden', releasedAt: null } });
  bothMarked();
  mockRelease.mockReset();
  mockRelease.mockImplementation(async () => {});
  const r = await screen();
  expect(r.text()).toContain('Release all ready (1)');
  expect(r.text()).toContain('Reports 1 ready · 0 released');
  expect([...r.container.querySelectorAll('[data-roster-report]')].map((n) => n.textContent)[1]).toBe('Hidden · No import time: run the import again');
  await r.click('Release all ready (1)');
  await r.click('Yes');
  expect(mockRelease.mock.calls[0][0]).toEqual(['a-ada']);
  await r.unmount();
});
