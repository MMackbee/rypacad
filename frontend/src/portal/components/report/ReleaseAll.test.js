/**
 * ReleaseAll (hq card 42): the run itself. While a run is going the control is
 * replaced by the running count and cannot start a second run; it returns when
 * the run ends. The hook's write is mocked with a promise the test settles.
 */
const mockRelease = jest.fn();
jest.mock('../../hooks/seasonReport', () => ({ releaseReports: (...a) => mockRelease(...a) }));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ReleaseAll from './ReleaseAll';

const READY = [
  { athleteId: 'a1', householdId: 'h1', name: 'Ava Testwood' },
  { athleteId: 'a2', householdId: 'h1', name: 'Bo Testwood' },
  { athleteId: 'a3', householdId: 'h2', name: 'Cy Other' },
];
let gates;

async function mount(props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const onReleased = jest.fn();
  await act(async () => { root.render(<ReleaseAll ready={READY} textApproved owner onReleased={onReleased} {...props} />); });
  const labels = () => [...container.querySelectorAll('button')].map((b) => b.textContent);
  const click = (label) => act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent === label).click(); });
  const settle = (i, fail) => act(async () => { gates[i][fail ? 'reject' : 'resolve'](); });
  return { container, labels, click, settle, onReleased, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}

beforeEach(() => {
  gates = [];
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
  expect(r.text()).toContain('Released 3 of 3');
  expect(r.labels()).toEqual(['Release all ready (3)']); // the run is over
  expect(mockRelease.mock.calls.map((c) => c[0])).toEqual([['a1', 'a2'], ['a3']]); // one run, each household once
  await r.unmount();
});

test('a run that ends with a refusal also gives the control back, and the refused household stays listed', async () => {
  const r = await mount();
  await r.click('Release all ready (3)');
  await r.click('Yes');
  await r.settle(0, true);
  await r.settle(1);
  expect(r.labels()).toEqual(['Release all ready (3)']);
  expect(r.text()).toContain('Ava Testwood: That did not save');
  expect(r.text()).toContain('Bo Testwood: That did not save');
  expect(r.text()).toContain('Released 1 of 3');
  expect(r.onReleased).toHaveBeenCalledTimes(1);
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
