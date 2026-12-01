/**
 * The cards (home, athlete page) and Release all (hq card 42). The hooks'
 * reads are mocked; hooks/seasonReport.test.js pins the reads themselves.
 */
const mockReports = { value: {} };
const mockRelease = jest.fn(async () => {});
jest.mock('../../hooks/seasonReport', () => ({
  ...jest.requireActual('../../hooks/seasonReport'),
  useReports: (ids) => ({ data: Object.fromEntries(ids.map((id) => [id, mockReports.value[id] ?? null])), loading: false, error: null }),
  useOwnAthlete: (on) => ({ data: on ? { id: 'ava', name: 'Ava Testwood' } : null }),
  releaseReports: (...a) => mockRelease(...a),
  readReleaseState: async () => ({ marks: { parallax: true, fitness: false }, report: { status: 'hidden', importedAt: { seconds: 1764514800, nanoseconds: 0 } }, textApproved: true }),
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { ReportHomeCards, ReportStateCard } from './ReportCards';
import ReleaseAll, { groupByHousehold } from './ReleaseAll';

const REL = { status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z') };
const HID = { status: 'hidden', releasedAt: null };

async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter>{element}</MemoryRouter>); });
  const click = (label) => act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent === label).click(); });
  return { container, text: () => container.textContent, click, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}
beforeEach(() => { mockRelease.mockClear(); mockRelease.mockImplementation(async () => {}); });

test('home: two athletes with two released reports show two cards; hidden and none show nothing', async () => {
  mockReports.value = { ava: REL, bo: REL, cy: HID };
  const r = await mount(<ReportHomeCards athletes={[{ id: 'ava', name: 'Ava Testwood' }, { id: 'bo', name: 'Bo Testwood' }, { id: 'cy', name: 'Cy Testwood' }]} />);
  expect(r.text()).toContain("Ava's intake report");
  expect(r.text()).toContain("Bo's intake report");
  expect(r.text()).not.toContain('Cy');
  expect([...r.container.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Open report', 'Open report']);
  // Finding 7 (round 4): the family's card uses the outline button, as the staff card does: no fill, no glow.
  for (const b of r.container.querySelectorAll('button')) {
    expect(b.style.background).toBe('transparent');
    expect(b.style.boxShadow).toBe('');
  }
  await r.unmount();
  mockReports.value = {};
  const none = await mount(<ReportHomeCards athletes={[{ id: 'ava', name: 'Ava' }]} />);
  expect(none.text()).toBe('');
  await none.unmount();
});

test("home, the self-managed adult: their own athlete's released report", async () => {
  mockReports.value = { ava: REL };
  const r = await mount(<ReportHomeCards self />);
  expect(r.text()).toContain("Ava's intake report");
  await r.unmount();
});

test('athlete page: a family sees the released card only; staff see the state and open it', async () => {
  mockReports.value = { ava: REL };
  const fam = await mount(<ReportStateCard athleteId="ava" name="Ava Testwood" role="parent" />);
  expect(fam.text()).toContain("Ava's intake report");
  expect(fam.container.querySelector('button').style.background).toBe('transparent');
  await fam.unmount();
  mockReports.value = { ava: HID };
  const famHidden = await mount(<ReportStateCard athleteId="ava" name="Ava Testwood" role="parent" />);
  expect(famHidden.text()).toBe('');
  await famHidden.unmount();
  const states = [[null, 'Nothing imported', false], [HID, 'Hidden: families cannot see this report.', true], [REL, 'Released Dec 2.', true]];
  for (const [report, line, opens] of states) {
    mockReports.value = { ava: report };
    const s = await mount(<ReportStateCard athleteId="ava" name="Ava Testwood" role="owner" />);
    expect(s.text()).toContain('Intake report');
    expect(s.text()).toContain(line);
    expect(s.container.querySelectorAll('button').length).toBe(opens ? 1 : 0);
    await s.unmount();
  }
});

const IMPORTED = { seconds: 1764514800, nanoseconds: 0 };
const READY = [
  { athleteId: 'a1', householdId: 'h1', name: 'Ava Testwood', rev: IMPORTED },
  { athleteId: 'a2', householdId: 'h1', name: 'Bo Testwood', rev: IMPORTED },
  { athleteId: 'a3', householdId: 'h2', name: 'Cy Other', rev: IMPORTED },
];

test('Release all: the confirm says how many, a household goes in one batched write, a refusal leaves it listed and the rest go on', async () => {
  mockRelease.mockImplementation(async (ids) => { if (ids.includes('a1')) throw new Error('refused'); });
  const done = jest.fn();
  const r = await mount(<ReleaseAll ready={READY} textApproved owner onReleased={done} />);
  await r.click('Release all ready (3)');
  expect(r.text()).toContain('Release 3 reports? You have not opened 3 of them on this device. The newest was imported Nov 30, 9:00');
  expect(r.text()).toContain('Each family is emailed.');
  expect(mockRelease).not.toHaveBeenCalled();
  await r.click('Yes');
  // Round 4: the refused household is tried again one at a time, so the sibling is released.
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2'], ['a1'], ['a2'], ['a3']]);
  expect(done.mock.calls.map((c) => c[0])).toEqual([['a2'], ['a3']]);
  expect(r.text()).toContain('Done. Released 2 of 3.');
  expect(r.text()).toContain('Ava Testwood: Fitness mark missing');
  expect(r.text()).not.toContain('Bo Testwood:');
  await r.unmount();
});

test('Release all: nothing for ops or with nothing ready; one line while the text is not approved', async () => {
  const ops = await mount(<ReleaseAll ready={READY} textApproved owner={false} onReleased={() => {}} />);
  expect(ops.text()).toBe('');
  await ops.unmount();
  const none = await mount(<ReleaseAll ready={[]} textApproved owner onReleased={() => {}} />);
  expect(none.text()).toBe('');
  await none.unmount();
  const off = await mount(<ReleaseAll ready={READY} textApproved={false} owner onReleased={() => {}} />);
  expect(off.text()).toBe("Release all is off: the academy's text is not approved.");
  expect(off.container.querySelectorAll('button')).toHaveLength(0);
  await off.unmount();
});

test('groupByHousehold: one group per household, in order', () => {
  expect(groupByHousehold(READY).map((g) => g.map((r) => r.athleteId))).toEqual([['a1', 'a2'], ['a3']]);
  expect(groupByHousehold([{ athleteId: 'x', householdId: null }, { athleteId: 'y', householdId: null }]).map((g) => g.length)).toEqual([1, 1]);
});
