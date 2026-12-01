/**
 * ReleaseAll (hq card 42): the run itself. While a run is going the control is
 * replaced by the running count and cannot start a second run; it returns when
 * the run ends. The hook's write is mocked with a promise the test settles.
 */
const mockRelease = jest.fn();
const mockExplain = jest.fn();
jest.mock('../../hooks/seasonReport', () => ({ releaseReports: (...a) => mockRelease(...a), readReleaseState: (...a) => mockExplain(...a) }));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ReleaseAll from './ReleaseAll';
import { revKey } from '../../data/seasonReport';

const rev = (n) => ({ seconds: 1764514800 + n, nanoseconds: n });
// Every report was imported at the same moment unless a test says otherwise: the fresh reads below carry it too.
const READY = [
  { athleteId: 'a1', householdId: 'h1', name: 'Ava Testwood', rev: rev(1) },
  { athleteId: 'a2', householdId: 'h1', name: 'Bo Testwood', rev: rev(1) },
  { athleteId: 'a3', householdId: 'h2', name: 'Cy Other', rev: rev(1) },
];
let gates;

async function mount(props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const onReleased = jest.fn();
  const onRefreshed = jest.fn();
  const show = (extra) => act(async () => { root.render(<ReleaseAll ready={READY} textApproved owner onReleased={onReleased} onRefreshed={onRefreshed} {...props} {...extra} />); });
  await show();
  const labels = () => [...container.querySelectorAll('button')].map((b) => b.textContent);
  const click = (label) => act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent === label).click(); });
  const settle = (i, fail) => act(async () => { gates[i][fail ? 'reject' : 'resolve'](); });
  return { container, labels, click, settle, onReleased, onRefreshed, rerender: show, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}

beforeEach(() => {
  gates = [];
  mockExplain.mockReset();
  mockRelease.mockReset();
  mockRelease.mockImplementation(() => new Promise((resolve, reject) => { gates.push({ resolve, reject }); }));
});

test('while a run is going the button is replaced by the running count, with no control to start a second run; it returns when the run ends', async () => {
  const r = await mount();
  expect(r.labels()).toEqual(['Release all ready (3)']);
  await r.click('Release all ready (3)');
  expect(r.labels()).toEqual(['Yes', 'Cancel']);
  await r.click('Yes');
  expect(r.labels()).toEqual([]); // no Yes, no Cancel, no Release all
  expect(r.text()).toContain('Released 0 of 3');
  expect(mockRelease).toHaveBeenCalledTimes(1); // the first household is in flight
  await r.settle(0);
  expect(r.labels()).toEqual([]);
  expect(r.text()).toContain('Released 2 of 3');
  expect(mockRelease).toHaveBeenCalledTimes(2);
  await r.settle(1);
  expect(r.text()).toContain('Done. Released 3 of 3.'); // finding 11: a line that says the run has ended
  expect(r.labels()).toEqual(['Release all ready (3)']); // the run is over
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2'], ['a3']]); // one run, each household once
  await r.unmount();
});

const REL = { status: 'released', importedAt: rev(1) };
const HID = { status: 'hidden', importedAt: rev(1) };
// The batch of the first household is refused; a1 goes alone, a2 is refused alone; a3 goes.
const refuseA2 = () => mockRelease.mockImplementation(async (ids) => { if (ids.length > 1 || ids[0] === 'a2') throw new Error('refused'); });

test('round 4, finding 2: a refused household is tried again one at a time: the sibling with nothing wrong is released, the refused one is listed with its real reason, and its row is refreshed', async () => {
  refuseA2();
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: HID, textApproved: true });
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2'], ['a1'], ['a2'], ['a3']]);
  expect(r.onReleased.mock.calls.map((c) => c[0])).toEqual([['a1'], ['a3']]);
  expect(r.text()).toContain('Done. Released 2 of 3.');
  expect(r.text()).toContain('Bo Testwood: Fitness mark missing');
  expect(r.text()).not.toContain('Ava Testwood: ');
  expect(r.text()).not.toContain('That did not save');
  expect(mockExplain).toHaveBeenCalledTimes(1);
  expect(mockExplain.mock.calls[0][0]).toBe('a2');
  expect(r.onRefreshed).toHaveBeenCalledWith('a2', { marks: { parallax: true, fitness: false }, report: HID, textApproved: true });
  expect(r.labels()).toEqual(['Release all ready (3)']);
  await r.unmount();
});

test('round 4, finding 2: the reason is the real one for each cause; the connection wording only when the reads fail too', async () => {
  const cases = [
    [{ marks: { parallax: false, fitness: true }, report: HID, textApproved: true }, 'Bo Testwood: Parallax mark missing'],
    [{ marks: { parallax: true, fitness: true }, report: HID, textApproved: false }, "Bo Testwood: The academy's text is not approved"],
    [{ marks: { parallax: true, fitness: true }, report: REL, textApproved: true }, 'Bo Testwood: Already released'],
    [{ marks: { parallax: false, fitness: false }, report: HID, textApproved: true }, 'Bo Testwood: Parallax mark missing, Fitness mark missing'],
  ];
  for (const [state, line] of cases) {
    refuseA2();
    mockExplain.mockResolvedValue(state);
    const r = await mount();
    await r.click('Release all ready (3)');
    await r.click('Yes');
    expect(r.text()).toContain(line);
    expect(r.text()).not.toContain('That did not save');
    await r.unmount();
  }
  refuseA2();
  mockExplain.mockRejectedValue(new Error('offline'));
  const off = await mount();
  await off.click('Release all ready (3)');
  await off.click('Yes');
  expect(off.text()).toContain('Bo Testwood: That did not save. Check your connection and try again.');
  expect(off.onRefreshed).not.toHaveBeenCalled();
  await off.unmount();
});

test('a single report that is alone in its household and refused is explained the same way', async () => {
  mockRelease.mockRejectedValue(new Error('refused'));
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: HID, textApproved: true });
  const r = await mount({ ready: [READY[2]] });
  await r.click('Release all ready (1)');
  await r.click('Yes');
  expect(r.text()).toContain('Cy Other: Fitness mark missing');
  expect(r.text()).toContain('Done. Released 0 of 1.');
  await r.unmount();
});

test('round 4, finding 11: the confirm moves focus to Cancel and its question is announced; when the run ends focus moves to the line that says so', async () => {
  const r = await mount();
  await r.click('Release all ready (3)');
  expect(document.activeElement.textContent).toBe('Cancel');
  expect(r.container.querySelector('[role="alert"]').textContent).toMatch(/^Release 3 reports\? You have not opened 3 of them on this device. The newest was imported Nov 30, 9:00.AM. Each family is emailed.$/);
  await r.click('Yes');
  await r.settle(0);
  await r.settle(1);
  const done = [...r.container.querySelectorAll('[role="status"]')].find((n) => n.textContent === 'Done. Released 3 of 3.');
  expect(done).toBeTruthy();
  expect(document.activeElement).toBe(done);
  await r.unmount();
});

test('round 4, finding 8: Release all ready is the outline button, with no glow', async () => {
  const r = await mount();
  const b = r.container.querySelector('button');
  expect(b.style.background).toBe('transparent');
  expect(b.style.boxShadow).toBe('');
  await r.unmount();
});

test('Cancel closes the confirm and releases nothing; a later run can start', async () => {
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Cancel');
  expect(mockRelease).not.toHaveBeenCalled();
  expect(r.labels()).toEqual(['Release all ready (3)']);
  await r.click('Release all ready (3)');
  await r.click('Yes');
  await r.settle(0);
  await r.settle(1);
  expect(mockRelease).toHaveBeenCalledTimes(2);
  await r.unmount();
});

test('Yes tapped twice before the first run has settled starts one run only: each household is written once', async () => {
  const r = await mount();
  await r.click('Release all ready (3)');
  const yes = [...r.container.querySelectorAll('button')].find((b) => b.textContent === 'Yes');
  // Both taps land before React has re-rendered: the same button, twice, inside one batch.
  await act(async () => { yes.click(); yes.click(); });
  expect(mockRelease).toHaveBeenCalledTimes(1); // one run: the first household only, once
  await r.settle(0);
  await r.settle(1);
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2'], ['a3']]); // each household's write happened once
  expect(r.onReleased).toHaveBeenCalledTimes(2);
  expect(r.labels()).toEqual(['Release all ready (3)']);
  await r.unmount();
});

test("round 5, fix 10: a refusal listed after a run is removed when that athlete's row changes state; the others stay", async () => {
  mockRelease.mockImplementation(async () => { throw new Error('refused'); });
  mockExplain.mockImplementation(async (id) => ({ marks: { parallax: true, fitness: id === 'a3' }, report: HID, textApproved: true }));
  const states = { a1: 'Hidden · waiting on Fitness', a2: 'Hidden · waiting on Fitness', a3: 'Hidden · ready to release' };
  const r = await mount({ rowStates: states });
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(r.text()).toContain('Ava Testwood: Fitness mark missing');
  expect(r.text()).toContain('Bo Testwood: Fitness mark missing');
  expect(r.text()).toContain('Cy Other: That did not save'); // a refusal with no reason found is listed too
  expect(r.container.querySelectorAll('[role="alert"]')).toHaveLength(3);
  await r.rerender({ rowStates: { ...states } }); // the same states: nothing is removed
  expect(r.container.querySelectorAll('[role="alert"]')).toHaveLength(3);
  await r.rerender({ rowStates: { ...states, a2: 'Hidden · ready to release' } }); // Bo's missing mark was ticked
  expect(r.text()).not.toContain('Bo Testwood: Fitness mark missing');
  expect(r.text()).toContain('Ava Testwood: Fitness mark missing');
  expect(r.container.querySelectorAll('[role="alert"]')).toHaveLength(2);
  expect(r.text()).toContain('Done. Released 0 of 3.');
  await r.unmount();
});

test('round 5, fix 10: with no row states given a refusal stays (the control behaves as before)', async () => {
  refuseA2();
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: HID, textApproved: true });
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(r.text()).toContain('Bo Testwood: Fitness mark missing');
  await r.rerender({});
  expect(r.text()).toContain('Bo Testwood: Fitness mark missing');
  await r.unmount();
});

test("round 5, fix 11: when the fresh reads after a run find the text not approved and the roster says so, the button is replaced by the off line; the run's result stays", async () => {
  mockRelease.mockImplementation(async () => { throw new Error('refused'); });
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: true }, report: HID, textApproved: false });
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(r.labels()).toEqual(['Release all ready (3)']); // the roster has not been told yet
  await r.rerender({ textApproved: false });
  expect(r.labels()).toEqual([]);
  expect(r.text()).toContain("Release all is off: the academy's text is not approved.");
  expect(r.text()).toContain('Done. Released 0 of 3.');
  expect(r.text()).toContain("Ava Testwood: The academy's text is not approved");
  await r.rerender({ textApproved: true });
  expect(r.labels()).toEqual(['Release all ready (3)']);
  expect(r.text()).not.toContain('Release all is off');
  await r.unmount();
});

// ---- round 11: each report is released against the importedAt the roster loaded ----------------------------------

test('round 11: every write names the revision the list loaded, a household batch and the one-at-a-time retry alike', async () => {
  refuseA2();
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: { ...HID, importedAt: rev(2) }, textApproved: true });
  const r = await mount({ ready: READY.map((x, i) => ({ ...x, rev: rev(i + 1) })) });
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(mockRelease.mock.calls.map((c) => [c[0], c[1]])).toEqual([
    [['a1', 'a2'], { a1: rev(1), a2: rev(2) }],
    [['a1'], { a1: rev(1) }],
    [['a2'], { a2: rev(2) }],
    [['a3'], { a3: rev(3) }],
  ]);
  await r.unmount();
});

test('round 11: a report imported again since the list loaded is not released: it is listed as changed, its row is refreshed, and the others still go', async () => {
  mockRelease.mockImplementation(async (ids) => { if (ids.includes('a2')) throw new Error('refused'); });
  const fresh = { marks: { parallax: true, fitness: true }, report: { ...HID, importedAt: rev(99) }, textApproved: true };
  mockExplain.mockResolvedValue(fresh);
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(r.text()).toContain('Bo Testwood: changed by a new import since this list loaded');
  expect(r.text()).not.toContain('Bo Testwood: That did not save');
  expect(r.text()).toContain('Done. Released 2 of 3.');
  expect(r.onReleased.mock.calls.map((c) => c[0])).toEqual([['a1'], ['a3']]);
  expect(r.onRefreshed).toHaveBeenCalledWith('a2', fresh); // the roster takes the new report: its next run carries the new revision
  expect(mockRelease.mock.calls.filter((c) => c[0].includes('a2')).map((c) => c[0])).toEqual([['a1', 'a2'], ['a2']]); // the same old revision is never sent again
  await r.unmount();
});

test('round 11: a refusal for another reason is still explained by its reason, and a changed report is not mistaken for one', async () => {
  mockRelease.mockImplementation(async (ids) => { if (ids.includes('a2')) throw new Error('refused'); });
  mockExplain.mockResolvedValue({ marks: { parallax: true, fitness: false }, report: HID, textApproved: true });
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Yes');
  expect(r.text()).toContain('Bo Testwood: Fitness mark missing');
  expect(r.text()).not.toContain('changed by a new import');
  await r.unmount();
});

// ---- round 14: a report imported again since the owner read it on this device is left out -------------------------------------

// `seen` is the importedAt key this device recorded for the owner (null: never opened here); `rev` is the report's current importedAt.
const current = (n) => revKey(rev(n));

test('round 14: a ready report whose importedAt differs from the one read on this device is not released: it is listed, stays hidden, and the others go', async () => {
  const ready = [
    { ...READY[0], rev: rev(1), seen: current(1) }, // opened, still the same import
    { ...READY[1], rev: rev(5), seen: current(1) }, // opened, then imported again
    { ...READY[2], rev: rev(3), seen: null }, // never opened on this device
  ];
  const r = await mount({ ready });
  await r.click('Release all ready (3)');
  expect(r.container.querySelector('[role="alert"]').textContent).toMatch(/^Release 2 reports\? You have not opened 1 of them on this device. The newest was imported Nov 30, 9:00.AM. Each family is emailed.$/);
  await r.click('Yes');
  await r.settle(0);
  await r.settle(1);
  expect(mockRelease.mock.calls.map((c) => [c[0], c[1]])).toEqual([[['a1'], { a1: rev(1) }], [['a3'], { a3: rev(3) }]]);
  expect(r.onReleased.mock.calls.map((c) => c[0])).toEqual([['a1'], ['a3']]);
  expect(r.text()).toContain('Bo Testwood: imported again since you read it');
  expect(r.text()).toContain('Done. Released 2 of 3.');
  expect(mockExplain).not.toHaveBeenCalled();
  await r.unmount();
});

test('round 14: when every ready report was opened on this device and is unchanged, the confirm says so and everything goes', async () => {
  const r = await mount({ ready: READY.map((x) => ({ ...x, seen: current(1) })) });
  await r.click('Release all ready (3)');
  expect(r.container.querySelector('[role="alert"]').textContent).toMatch(/^Release 3 reports\? You have opened all of them on this device. The newest was imported Nov 30, 9:00.AM. Each family is emailed.$/);
  await r.click('Yes');
  await r.settle(0);
  await r.settle(1);
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2'], ['a3']]);
  expect(r.text()).not.toContain('imported again');
  await r.unmount();
});

test('round 14: a report never opened on this device is released as before; the newest import named is the latest among those that go', async () => {
  const ready = [{ ...READY[0], rev: rev(1) }, { ...READY[1], rev: rev(400) }, { ...READY[2], rev: rev(9000), seen: current(1) }]; // the last was imported again
  const r = await mount({ ready });
  await r.click('Release all ready (3)');
  expect(r.container.querySelector('[role="alert"]').textContent).toMatch(/^Release 2 reports\? You have not opened 2 of them on this device. The newest was imported Nov 30, 9:06.AM./);
  await r.click('Yes');
  await r.settle(0);
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2']]);
  expect(mockRelease.mock.calls[0][1]).toEqual({ a1: rev(1), a2: rev(400) }); // each write still carries the importedAt the roster loaded
  expect(r.text()).toContain('Cy Other: imported again since you read it');
  await r.unmount();
});

test('round 14: when every ready report was imported again, the button lists them at once and releases nothing', async () => {
  const r = await mount({ ready: READY.map((x, i) => ({ ...x, rev: rev(10 + i), seen: current(1) })) });
  expect(r.labels()).toEqual(['Release all ready (3)']);
  await r.click('Release all ready (3)');
  expect(r.labels()).toEqual(['Release all ready (3)']); // no question to confirm: nothing would be released
  expect(mockRelease).not.toHaveBeenCalled();
  for (const name of ['Ava Testwood', 'Bo Testwood', 'Cy Other']) expect(r.text()).toContain(`${name}: imported again since you read it`);
  expect(r.text()).toContain('Done. Released 0 of 3.');
  await r.unmount();
});
