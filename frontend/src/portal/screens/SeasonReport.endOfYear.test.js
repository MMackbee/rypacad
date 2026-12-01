/**
 * The intake report page, round 19 (hq card 42): Warrior and Artist are end-of-year metrics. A stored rating or focus on
 * either never reaches the page, in the cards or in the Summary; the note on the two numbers can carry a heading, keeps
 * its paragraph breaks and reads a leading **phrase** as bold in that note alone.
 */
const mockState = { value: null };
jest.mock('../hooks/seasonReport', () => ({
  ...jest.requireActual('../hooks/seasonReport'),
  useSeasonReport: () => mockState.value,
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import SeasonReport from './SeasonReport';

const TEXT = {
  approved: true,
  title: 'SAMPLE TEXT: Title',
  intro: 'SAMPLE TEXT: **intro** words.',
  areas: [1, 2, 3, 4].map((n) => ({
    title: `SAMPLE TEXT: Area ${n}`, body: `SAMPLE TEXT: body ${n}`,
    linkLabel: n === 3 ? 'SAMPLE TEXT: link three' : null, linkUrl: n === 3 ? 'https://example.com/three' : null,
  })),
  scale: 'SAMPLE TEXT: scale words',
  numbers: 'SAMPLE TEXT: numbers words',
  closing: 'SAMPLE TEXT: closing words',
};
const FOUR_PARAGRAPHS = [
  '**Predicted clubhead speed** SAMPLE TEXT: first paragraph\nwith a line break inside.',
  '**Power score** SAMPLE TEXT: second paragraph.',
  'SAMPLE TEXT: third paragraph with a stray ** pair ** inside.',
  'SAMPLE TEXT: fourth paragraph.',
];
const REPORT = {
  importedAt: { seconds: 1764514800, nanoseconds: 123456000 }, status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z'),
  ratings: { a1: 2, a2: 3, a3: 4, a4: 1 },
  focus: { a1: 'Sample focus one', a2: null, a3: 'STORED-FOCUS-THREE', a4: 'STORED-FOCUS-FOUR' },
  notes: { enjoyed: 'Sample note', swing: null, coach: null },
  predictedSpeed: 91.5, powerScore: 412, writtenBy: null,
};
const view = (over = {}, viewer = { uid: 'u', role: 'parent' }) => ({
  data: { athlete: { id: 'ava', name: 'Ava Testwood' }, viewer, staff: viewer.role !== 'parent', report: REPORT, text: TEXT, marks: { parallax: true, fitness: true }, ...over },
  loading: false, error: null,
});

async function mount() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter><SeasonReport athleteId="ava" onBack={() => {}} /></MemoryRouter>); });
  return { container, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}
const count = (s, part) => s.split(part).length - 1;

test('a stored Warrior or Artist rating and focus never appear, in the cards or in the Summary; "End-of-year metric" does, once per card and once per summary row', async () => {
  for (const viewer of [{ uid: 'u', role: 'parent' }, { uid: 'o', role: 'owner' }]) {
    mockState.value = view({}, viewer);
    const r = await mount();
    const t = r.text();
    expect(count(t, 'End-of-year metric')).toBe(4);
    for (const gone of ['4 of 5', '1 of 5', 'STORED-FOCUS-THREE', 'STORED-FOCUS-FOUR']) expect(t).not.toContain(gone);
    expect(r.container.innerHTML).not.toContain('STORED-FOCUS');
    // Scientist and Engineer are as before: rating and focus on the card, rating in the Summary.
    expect(count(t, '2 of 5')).toBe(2);
    expect(count(t, '3 of 5')).toBe(2);
    expect(count(t, 'Sample focus one')).toBe(2);
    // The two cards keep their text and link; the link still opens in a new tab.
    for (const s of ['SAMPLE TEXT: Area 3', 'SAMPLE TEXT: body 3', 'SAMPLE TEXT: Area 4', 'SAMPLE TEXT: body 4', 'SAMPLE TEXT: link three']) expect(t).toContain(s);
    const link = [...r.container.querySelectorAll('a')].find((a) => a.textContent === 'SAMPLE TEXT: link three');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    await r.unmount();
  }
});

test('a report with no Warrior or Artist rating at all (as the import now writes it) reads the same, and never says "Not rated" for those two', async () => {
  mockState.value = view({ report: { ...REPORT, ratings: { a1: 2, a2: null, a3: null, a4: null }, focus: { a1: null, a2: null, a3: null, a4: null } } });
  const r = await mount();
  expect(count(r.text(), 'End-of-year metric')).toBe(4);
  expect(count(r.text(), 'Not rated')).toBe(2); // Engineer only: card and summary row
  await r.unmount();
});

test('the note on the two numbers is headed by numbersTitle in the section heading style, above the numbers, and keeps four paragraphs with their line breaks', async () => {
  mockState.value = view({ text: { ...TEXT, numbersTitle: 'SAMPLE TEXT: numbers heading', numbers: FOUR_PARAGRAPHS.join('\n\n') } });
  const r = await mount();
  const h = [...r.container.querySelectorAll('h2')].find((x) => x.textContent === 'SAMPLE TEXT: numbers heading');
  expect(h).toBeTruthy();
  const area1 = [...r.container.querySelectorAll('h2')].find((x) => x.textContent === 'SAMPLE TEXT: Area 1');
  expect(h.style.cssText).toBe(area1.style.cssText); // the same heading style as the other headings
  const section = h.closest('section');
  expect(section.textContent.indexOf('SAMPLE TEXT: numbers heading')).toBe(0);
  expect(section.textContent.indexOf('Predicted clubhead speed')).toBeGreaterThan(0);
  const ps = [...section.querySelectorAll('p')].map((p) => p.textContent);
  expect(ps).toHaveLength(4);
  expect(ps[0]).toBe('Predicted clubhead speed SAMPLE TEXT: first paragraph\nwith a line break inside.');
  expect(ps[2]).toBe('SAMPLE TEXT: third paragraph with a stray ** pair ** inside.');
  expect(getComputedStyle(section.querySelectorAll('p')[0]).whiteSpace).toBe('pre-line');
  await r.unmount();
});

test('a leading **phrase** in the numbers note is bold (a React strong); a stray ** stays as written; the same marks anywhere else on the page are not read', async () => {
  mockState.value = view({ text: { ...TEXT, numbers: FOUR_PARAGRAPHS.join('\n\n') } });
  const r = await mount();
  expect([...r.container.querySelectorAll('strong')].map((s) => s.textContent).filter((s) => s !== 'Focus:')).toEqual(['Predicted clubhead speed', 'Power score']);
  expect(r.text()).toContain('SAMPLE TEXT: **intro** words.');
  expect(r.text()).toContain('a stray ** pair ** inside');
  await r.unmount();
});

test('with no numbersTitle the numbers section has no heading, as before; with neither number it is not shown at all, heading included', async () => {
  mockState.value = view({ text: { ...TEXT, numbers: FOUR_PARAGRAPHS.join('\n\n') } });
  const r = await mount();
  const tile = [...r.container.querySelectorAll('div')].find((d) => d.textContent === '91.5 mphPredicted clubhead speed' || d.textContent === 'Predicted clubhead speed91.5 mph');
  expect(tile).toBeTruthy();
  expect(tile.closest('section').querySelector('h2')).toBeNull();
  await r.unmount();
  mockState.value = view({ report: { ...REPORT, predictedSpeed: null, powerScore: null }, text: { ...TEXT, numbersTitle: 'SAMPLE TEXT: numbers heading', numbers: 'SAMPLE TEXT: numbers words' } });
  const none = await mount();
  expect(none.text()).not.toContain('SAMPLE TEXT: numbers heading');
  expect(none.text()).not.toContain('SAMPLE TEXT: numbers words');
  await none.unmount();
});
