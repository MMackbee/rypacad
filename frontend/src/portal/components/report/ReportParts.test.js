/**
 * ReportParts (hq card 42): the pieces of the report page. Text is rendered as
 * text (a React text node), a link only when it is https, a note keeps its
 * line breaks, and a missing number or text draws nothing.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { color } from '../../tokens';
import { AreaCard, NumberTile, Paragraphs, RatingMark, Section, SummaryList } from './ReportParts';

// Built at run time: the lint rule against script URLs is about code, not a fixture.
const SCRIPT_URL = ['java', 'script:alert(1)'].join('');

async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(element); });
  return { container, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}

test('Paragraphs: a blank line starts a paragraph, a single break stays (pre-line); empty or non-text draws nothing', async () => {
  const r = await mount(<Paragraphs text={'one\nstill one\n\ntwo'} />);
  const ps = [...r.container.querySelectorAll('p')];
  expect(ps.map((p) => p.textContent)).toEqual(['one\nstill one', 'two']);
  expect(getComputedStyle(ps[0]).whiteSpace).toBe('pre-line');
  await r.unmount();
  for (const text of ['', '  \n\n ', null, undefined, 4]) {
    const e = await mount(<Paragraphs text={text} />);
    expect(e.container.innerHTML).toBe('');
    await e.unmount();
  }
});

test('Section: a heading with its text; nothing when there is neither text nor children', async () => {
  const r = await mount(<Section title="Rating scale" text="Five steps." />);
  expect(r.container.querySelector('h2').textContent).toBe('Rating scale');
  expect(r.text()).toContain('Five steps.');
  await r.unmount();
  const none = await mount(<Section title="Rating scale" text="" />);
  expect(none.container.innerHTML).toBe('');
  await none.unmount();
  const kids = await mount(<Section title="Numbers"><span>child</span></Section>);
  expect(kids.text()).toContain('child');
  await kids.unmount();
});

test('RatingMark: the words carry it; five steps, hidden from a screen reader, with as many filled as the rating', async () => {
  const r = await mount(<RatingMark rating={4} />);
  expect(r.text()).toBe('4 of 5');
  const steps = [...r.container.querySelectorAll('[aria-hidden="true"] > span')];
  expect(steps).toHaveLength(5);
  expect(steps.filter((s) => s.style.background && s.style.background !== 'transparent')).toHaveLength(4);
  await r.unmount();
  for (const rating of [null, undefined, 0, 6, 2.5]) {
    const n = await mount(<RatingMark rating={rating} />);
    expect(n.text()).toBe('Not rated');
    // Finding 3 (round 4): an area with no rating shows the words alone, no five-step mark at all.
    expect(n.container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(0);
    await n.unmount();
  }
});

test('AreaCard: title, rating, body and focus; the link is https only, opens in a new tab with noopener noreferrer', async () => {
  const area = { title: 'SAMPLE TEXT: Area', body: 'SAMPLE TEXT: body', linkLabel: 'SAMPLE TEXT: link', linkUrl: 'https://example.com/x' };
  const r = await mount(<AreaCard area={area} rating={3} focus="Sample focus" focusLabel="Focus" />);
  expect(r.container.querySelector('h2').textContent).toBe('SAMPLE TEXT: Area');
  expect(r.text()).toContain('3 of 5');
  expect(r.text()).toContain('Focus: Sample focus');
  const a = r.container.querySelector('a');
  expect(a.getAttribute('href')).toBe('https://example.com/x');
  expect(a.getAttribute('target')).toBe('_blank');
  expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  await r.unmount();
});

test('AreaCard: no link for a script or http address, or a link without a label; no focus line without focus', async () => {
  for (const linkUrl of [SCRIPT_URL, 'http://example.com/x', 'https://exa mple.com', null]) {
    const r = await mount(<AreaCard area={{ title: 'T', body: 'B', linkLabel: 'L', linkUrl }} rating={null} focus={null} focusLabel="Focus" />);
    expect(r.container.querySelector('a')).toBeNull();
    expect(r.text()).not.toContain('Focus:');
    await r.unmount();
  }
  const noLabel = await mount(<AreaCard area={{ title: 'T', body: 'B', linkLabel: null, linkUrl: 'https://example.com/x' }} rating={5} focus={null} focusLabel="Focus" />);
  expect(noLabel.container.querySelector('a')).toBeNull();
  await noLabel.unmount();
});

test('SummaryList and NumberTile: a row per area with its focus only when there is one; a number with its unit', async () => {
  const r = await mount(<SummaryList rows={[{ key: 'a1', title: 'T1', rating: '4 of 5', focus: 'Sample focus' }, { key: 'a2', title: 'T2', rating: 'Not rated', focus: null }]} />);
  const items = [...r.container.querySelectorAll('li')];
  // Finding 5 (round 4): the focus line begins with its label. Round 5, fix 8: the rating is the normal weight in the accent (its own test below).
  expect(items.map((li) => li.textContent)).toEqual(['T14 of 5Focus: Sample focus', 'T2Not rated']);
  const rating = items[0].querySelectorAll('div')[1];
  expect(rating.textContent).toBe('4 of 5');
  expect(rating.style.fontWeight).toBe('400');
  expect(rating.style.color).not.toBe(items[0].querySelectorAll('div')[0].style.color);
  await r.unmount();
  // Finding 4 (round 4): the value sits above its label, so two values line up whatever the labels wrap to.
  const n = await mount(<NumberTile label="Predicted clubhead speed" value="91.5" unit="mph" />);
  expect(n.text()).toBe('91.5 mphPredicted clubhead speed');
  expect(n.container.firstChild.firstChild.textContent).toBe('91.5 mph');
  await n.unmount();
  const bare = await mount(<NumberTile label="Power score" value="412" />);
  expect(bare.text()).toBe('412Power score');
  await bare.unmount();
});

test('round 5, fix 8: in the summary the area title keeps the stronger weight; the rating is the normal weight in the accent the steps use, 4.5:1 or better on the page', async () => {
  const r = await mount(<SummaryList rows={[{ key: 'a1', title: 'T1', rating: '4 of 5', focus: null }]} />);
  const [title, rating] = r.container.querySelectorAll('li div');
  expect(title.style.fontWeight).toBe('600');
  expect(rating.style.fontWeight).toBe('400');
  expect(rating.style.color).toBe('rgb(0, 175, 81)'); // color.primary, the steps' green
  expect(rating.style.color).not.toBe(title.style.color);
  await r.unmount();
  // The rating sits on the page background: contrast of the two tokens (WCAG relative luminance).
  const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  expect(ratio(color.primary, color.bg)).toBeGreaterThanOrEqual(4.5);
});
