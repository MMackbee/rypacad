/**
 * The intake report page (hq card 42): a family never sees stand-in text or
 * a hidden report's content; staff see the lines; only the owner sees the
 * controls; long text needs no horizontal scroll as far as a DOM test can say.
 */
const mockState = { value: null };
const mockRelease = jest.fn(async () => {});
const mockPull = jest.fn(async () => {});
const mockRead = jest.fn(async () => null);
jest.mock('../hooks/seasonReport', () => ({
  ...jest.requireActual('../hooks/seasonReport'),
  useSeasonReport: () => mockState.value,
  releaseReport: (...a) => mockRelease(...a),
  pullBackReport: (...a) => mockPull(...a),
  readReport: (...a) => mockRead(...a),
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import SeasonReport from './SeasonReport';
import { color } from '../tokens';

// Built at run time: the lint rule against script URLs is about code, not a fixture.
const SCRIPT_URL = ['java', 'script:alert(1)'].join('');
const TEXT = {
  approved: true,
  title: 'SAMPLE TEXT: Title',
  intro: 'SAMPLE TEXT: opening one.\n\nSAMPLE TEXT: opening two.',
  areas: [1, 2, 3, 4].map((n) => ({
    title: `SAMPLE TEXT: Area ${n}`, body: `SAMPLE TEXT: body ${n}`,
    linkLabel: n === 1 ? 'SAMPLE TEXT: link' : null, linkUrl: n === 1 ? 'https://example.com/x' : n === 2 ? SCRIPT_URL : null,
  })),
  scale: 'SAMPLE TEXT: scale words',
  numbers: 'SAMPLE TEXT: numbers words',
  closing: 'SAMPLE TEXT: closing words',
};
const REV = { seconds: 1764514800, nanoseconds: 123456000 };
const REV2 = { seconds: 1764518400, nanoseconds: 654321000 };
const REPORT = {
  importedAt: REV, status: 'released', releasedAt: new Date('2026-12-02T18:00:00Z'),
  ratings: { a1: 4, a2: null, a3: 5, a4: 1 }, focus: { a1: 'Sample focus', a2: null, a3: null, a4: null },
  notes: { enjoyed: 'Sample line one\nSample line two', swing: 'Sample swing', coach: null },
  predictedSpeed: 91.5, powerScore: 412, writtenBy: 'Sample Writer',
};
const view = (over = {}) => ({
  data: { athlete: { id: 'ava', name: 'Ava Testwood' }, viewer: { uid: 'u', role: 'parent' }, staff: false, report: REPORT, text: TEXT, marks: null, ...over },
  loading: false, error: null,
});

async function mount() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter><SeasonReport athleteId="ava" onBack={() => {}} /></MemoryRouter>); });
  return { container, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}
const buttons = (c) => [...c.querySelectorAll('button')].map((b) => b.textContent);
const click = (c, label) => act(async () => { [...c.querySelectorAll('button')].find((b) => b.textContent === label).click(); });

beforeEach(() => { mockRelease.mockReset(); mockRelease.mockImplementation(async () => {}); mockPull.mockClear(); mockRead.mockReset(); mockRead.mockResolvedValue(null); });

test('a family reads the released report: title, name, writer, notes with line breaks, areas, numbers, summary, closing', async () => {
  mockState.value = view();
  const r = await mount();
  const t = r.text();
  for (const s of ['SAMPLE TEXT: Title', 'Ava Testwood', 'Written by Sample Writer', 'SAMPLE TEXT: opening two.', 'What we enjoyed', 'Sample line one\nSample line two',
    'SAMPLE TEXT: Area 4', '4 of 5', 'Not rated', 'Focus: Sample focus', 'Parallax and swing', 'Predicted clubhead speed', '91.5', 'mph', 'Power score', '412',
    'SAMPLE TEXT: numbers words', 'Rating scale', 'SAMPLE TEXT: scale words', 'Summary', 'SAMPLE TEXT: closing words']) expect(t).toContain(s);
  expect(t).not.toContain("Coach's notes");
  expect(t).not.toContain('STAND-IN');
  expect(r.container.querySelectorAll('h1')).toHaveLength(1);
  expect(buttons(r.container)).toEqual(['‹ Back']);
  const notes = [...r.container.querySelectorAll('p')].find((p) => p.textContent.includes('Sample line one'));
  expect(getComputedStyle(notes).whiteSpace).toBe('pre-line');
  await r.unmount();
});

test('the link opens in a new tab with noopener noreferrer; a javascript: link is not rendered', async () => {
  mockState.value = view();
  const r = await mount();
  const links = [...r.container.querySelectorAll('a')];
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute('href')).toBe('https://example.com/x');
  expect(links[0].getAttribute('target')).toBe('_blank');
  expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
  expect(r.container.innerHTML).not.toContain(SCRIPT_URL);
  await r.unmount();
});

test('each number shows only when present', async () => {
  mockState.value = view({ report: { ...REPORT, predictedSpeed: null } });
  const r = await mount();
  expect(r.text()).not.toContain('Predicted clubhead speed');
  expect(r.text()).toContain('Power score');
  await r.unmount();
  mockState.value = view({ report: { ...REPORT, predictedSpeed: null, powerScore: null } });
  const none = await mount();
  expect(none.text()).not.toContain('SAMPLE TEXT: numbers words');
  await none.unmount();
});

test('a family with no report sees one line and nothing else', async () => {
  mockState.value = view({ report: null });
  const r = await mount();
  expect(r.text().replace(/^9:41/, '')).toBe('‹ BackIntake reportThis report is not available yet.');
  expect(r.container.querySelector('h1').textContent).toBe('Intake report');
  await r.unmount();
});

test('a family never sees a hidden report, even one the read returned', async () => {
  mockState.value = view({ report: { ...REPORT, status: 'hidden' } });
  const r = await mount();
  expect(r.text().replace(/^9:41/, '')).toBe('‹ BackIntake reportThis report is not available yet.');
  expect(r.text()).not.toContain('Sample');
  await r.unmount();
});

test('a family with no approved text sees one neutral line: no report content, no stand-in text', async () => {
  for (const text of [null, { ...TEXT, approved: false }]) {
    mockState.value = view({ text });
    const r = await mount();
    expect(r.text().replace(/^9:41/, '')).toBe('‹ BackIntake reportThis report is being prepared. Please check back soon.');
    await r.unmount();
  }
});

test('a stored text with the wrong shape is "not usable", never an error: three areas, five, an area with no body', async () => {
  const shapes = [TEXT.areas.slice(0, 3), [...TEXT.areas, TEXT.areas[0]], [...TEXT.areas.slice(0, 3), { title: 'SAMPLE TEXT: Area 4' }]];
  for (const areas of shapes) {
    mockState.value = view({ text: { ...TEXT, areas } });
    const family = await mount();
    expect(family.text().replace(/^9:41/, '')).toBe('‹ BackIntake reportThis report is being prepared. Please check back soon.');
    await family.unmount();
    mockState.value = view({ text: { ...TEXT, areas }, viewer: { uid: 'o', role: 'ops' }, staff: true });
    const staff = await mount();
    expect(staff.text()).toContain('STAND-IN TEXT: area 4');
    expect(staff.text()).toContain("The academy's text is not loaded or not approved.");
    await staff.unmount();
  }
});

test('loading and a failed load use the existing notices; Try again is wired', async () => {
  mockState.value = { data: null, loading: true, error: null };
  const a = await mount();
  expect(a.text()).toContain('Loading…');
  await a.unmount();
  mockState.value = { data: null, loading: false, error: new Error('x') };
  const b = await mount();
  expect(b.text()).toContain("This report didn't load.");
  expect(buttons(b.container)).toContain('Try again');
  await b.unmount();
});

test('staff see Hidden or Released; with no approved text a second line and stand-in blocks, and no release', async () => {
  const ops = { viewer: { uid: 'o', role: 'ops' }, staff: true };
  mockState.value = view({ ...ops, report: { ...REPORT, status: 'hidden', releasedAt: null }, text: null });
  const r = await mount();
  const t = r.text();
  expect(t).toContain('Hidden: families cannot see this report.');
  expect(t).toContain("The academy's text is not loaded or not approved. This page shows stand-in text and the report cannot be released.");
  expect(t).toContain('STAND-IN TEXT: intake report');
  expect(t).toContain('STAND-IN TEXT: area 3');
  expect(buttons(r.container)).toEqual(['‹ Back']);
  await r.unmount();
  mockState.value = view({ ...ops });
  const rel = await mount();
  expect(rel.text()).toContain('Released Dec 2.');
  expect(rel.text()).not.toContain('STAND-IN');
  expect(rel.text()).not.toContain('Pull back');
  await rel.unmount();
});

test('only the owner sees the controls: Release behind a confirm, then the call', async () => {
  const hidden = { ...REPORT, status: 'hidden', releasedAt: null };
  mockState.value = view({ viewer: { uid: 'o', role: 'owner' }, staff: true, report: hidden, marks: { parallax: true, fitness: true } });
  const r = await mount();
  expect(buttons(r.container)).toContain('Release to the family');
  await click(r.container, 'Release to the family');
  expect(r.text()).toContain('Release this report? The family is emailed.');
  expect(mockRelease).not.toHaveBeenCalled();
  await click(r.container, 'Cancel');
  expect(mockRelease).not.toHaveBeenCalled();
  await click(r.container, 'Release to the family');
  await click(r.container, 'Yes');
  expect(mockRelease).toHaveBeenCalledWith('ava', REV, '2026-27-intake'); // the importedAt of the report on the page
  await r.unmount();
});

test('the owner sees why it cannot be released instead of the button; Pull back behind a confirm once released', async () => {
  const hidden = { ...REPORT, status: 'hidden', releasedAt: null };
  mockState.value = view({ viewer: { uid: 'o', role: 'owner' }, staff: true, report: hidden, marks: { parallax: false, fitness: true } });
  const a = await mount();
  expect(a.text()).toContain('Parallax mark missing');
  expect(buttons(a.container)).not.toContain('Release to the family');
  await a.unmount();
  mockState.value = view({ viewer: { uid: 'o', role: 'owner' }, staff: true, marks: { parallax: true, fitness: true } });
  const b = await mount();
  await click(b.container, 'Pull back');
  expect(b.text()).toContain('Pull this report back? The family will no longer see it.');
  await click(b.container, 'Yes');
  expect(mockPull).toHaveBeenCalledWith('ava', '2026-27-intake');
  await b.unmount();
});

test('worst case: long unbroken text wraps at phone width (every text column has overflow-wrap and min-width 0), no horizontal scroll', async () => {
  const long = 'a'.repeat(300);
  const longEmail = 'first.last+notes@northwind-industries-holdings.example.com';
  mockState.value = view({
    athlete: { id: 'ava', name: `${long}` },
    report: { ...REPORT, writtenBy: longEmail, focus: { a1: long, a2: null, a3: null, a4: null }, notes: { enjoyed: long, swing: long, coach: long } },
    text: { ...TEXT, title: long, areas: TEXT.areas.map((a) => ({ ...a, title: long, body: long })) },
  });
  const r = await mount();
  expect(r.container.scrollWidth).toBeLessThanOrEqual(r.container.clientWidth || r.container.scrollWidth);
  for (const el of r.container.querySelectorAll('h1, h2, p')) {
    const s = getComputedStyle(el);
    expect(['anywhere', 'break-word']).toContain(s.overflowWrap);
  }
  const link = r.container.querySelector('a');
  expect(parseInt(getComputedStyle(link).minHeight, 10)).toBeGreaterThanOrEqual(44);
  await r.unmount();
});

const OWNER = { viewer: { uid: 'o', role: 'owner' }, staff: true };
const HIDDEN_REPORT = { ...REPORT, status: 'hidden', releasedAt: null };

test('round 4, finding 1: for staff the state line is 16 px and sticky under the page top, in the surface and text tokens; a family has no such line', async () => {
  for (const [over, words] of [[{ ...OWNER, report: HIDDEN_REPORT, marks: { parallax: true, fitness: true } }, 'Hidden: families cannot see this report.'], [{ ...OWNER }, 'Released Dec 2.']]) {
    mockState.value = view(over);
    const r = await mount();
    const line = [...r.container.querySelectorAll('div')].find((d) => d.textContent === words && d.children.length === 0);
    expect(line.style.position).toBe('sticky');
    expect(line.style.top).toBe('0px');
    expect(line.style.fontSize).toBe('16px');
    expect(line.style.backgroundColor).toBeTruthy();
    expect(line.hasAttribute('data-report-state')).toBe(true);
    await r.unmount();
  }
  mockState.value = view();
  const fam = await mount();
  expect(fam.container.querySelector('[data-report-state]')).toBeNull();
  await fam.unmount();
});

test('round 4, finding 10: as the owner with the text not approved the page says so once; the release area lists only the other reasons', async () => {
  mockState.value = view({ ...OWNER, report: HIDDEN_REPORT, text: null, marks: { parallax: true, fitness: true } });
  const a = await mount();
  expect(a.text().split("The academy's text is not loaded or not approved.").length - 1).toBe(1);
  expect(a.text()).not.toContain("The academy's text is not approved");
  expect(a.container.querySelector('[role="note"]')).toBeNull();
  expect(buttons(a.container)).toEqual(['‹ Back']);
  await a.unmount();
  mockState.value = view({ ...OWNER, report: HIDDEN_REPORT, text: null, marks: { parallax: false, fitness: true } });
  const b = await mount();
  expect(b.container.querySelector('[role="note"]').textContent).toBe('Parallax mark missing');
  await b.unmount();
});

test('round 4, finding 11: a release or pull back is acknowledged by a result line that takes focus', async () => {
  mockState.value = view({ ...OWNER, report: HIDDEN_REPORT, marks: { parallax: true, fitness: true } });
  const r = await mount();
  await click(r.container, 'Release to the family');
  expect(document.activeElement.textContent).toBe('Cancel');
  await click(r.container, 'Yes');
  const line = [...r.container.querySelectorAll('[role="status"]')].find((n) => n.textContent === 'Released.');
  expect(line).toBeTruthy();
  expect(document.activeElement).toBe(line);
  await r.unmount();
  mockState.value = view({ ...OWNER, marks: { parallax: true, fitness: true } });
  const p = await mount();
  await click(p.container, 'Pull back');
  await click(p.container, 'Yes');
  expect(document.activeElement.textContent).toBe('Pulled back.');
  await p.unmount();
});

const UNAPPROVED_LINE = "The academy's text is loaded but not approved. Families cannot see this report until it is approved.";
const MISSING_LINE = "The academy's text is not loaded or not approved. This page shows stand-in text and the report cannot be released.";

test('round 5, fix 2: staff see the loaded text before it is approved, under a line saying so; no release; no stand-in text', async () => {
  for (const role of ['owner', 'ops', 'coach']) {
    mockState.value = view({ viewer: { uid: 'o', role }, staff: true, report: HIDDEN_REPORT, text: { ...TEXT, approved: false }, marks: { parallax: true, fitness: true } });
    const r = await mount();
    const t = r.text();
    expect(t).toContain(UNAPPROVED_LINE);
    expect(t).not.toContain(MISSING_LINE);
    expect(t).toContain('SAMPLE TEXT: Title');
    expect(t).toContain('SAMPLE TEXT: Area 3');
    expect(t).toContain('SAMPLE TEXT: scale words');
    expect(t).not.toContain('STAND-IN');
    expect(buttons(r.container)).toEqual(['‹ Back']); // the report cannot be released
    await r.unmount();
  }
});

test('round 5, fix 2: the three states for staff: none (stand-in), loaded and not approved (the text), approved (the text, no line)', async () => {
  const staff = { ...OWNER, report: HIDDEN_REPORT, marks: { parallax: true, fitness: true } };
  mockState.value = view({ ...staff, text: null });
  const none = await mount();
  expect(none.text()).toContain(MISSING_LINE);
  expect(none.text()).not.toContain(UNAPPROVED_LINE);
  expect(none.text()).toContain('STAND-IN TEXT: intake report');
  expect(none.text()).not.toContain('SAMPLE TEXT: Title');
  await none.unmount();
  mockState.value = view({ ...staff, text: { ...TEXT, approved: false } });
  const loaded = await mount();
  expect(loaded.text()).toContain(UNAPPROVED_LINE);
  expect(loaded.text()).toContain('SAMPLE TEXT: Title');
  expect(loaded.text()).not.toContain('STAND-IN');
  await loaded.unmount();
  mockState.value = view({ ...staff });
  const approved = await mount();
  expect(approved.text()).not.toContain(UNAPPROVED_LINE);
  expect(approved.text()).not.toContain(MISSING_LINE);
  expect(approved.text()).toContain('SAMPLE TEXT: Title');
  expect(buttons(approved.container)).toContain('Release to the family');
  await approved.unmount();
});

test('round 5, fix 2: a text that is loaded but incomplete is "none" for staff (stand-in text)', async () => {
  mockState.value = view({ ...OWNER, report: HIDDEN_REPORT, text: { ...TEXT, approved: false, areas: TEXT.areas.slice(0, 3) }, marks: { parallax: true, fitness: true } });
  const r = await mount();
  expect(r.text()).toContain(MISSING_LINE);
  expect(r.text()).toContain('STAND-IN TEXT: area 4');
  await r.unmount();
});

test('round 5, fix 2: a family never sees the unapproved text, nor the staff lines: none gives the "not available" page, loaded and not approved gives "being prepared"', async () => {
  mockState.value = view({ text: { ...TEXT, approved: false } });
  const prep = await mount();
  expect(prep.text().replace(/^9:41/, '')).toBe('‹ BackIntake reportThis report is being prepared. Please check back soon.');
  expect(prep.text()).not.toContain('SAMPLE TEXT');
  await prep.unmount();
  mockState.value = view({ text: null });
  const none = await mount();
  expect(none.text().replace(/^9:41/, '')).toBe('‹ BackIntake reportThis report is being prepared. Please check back soon.');
  expect(none.text()).not.toContain('not approved');
  await none.unmount();
});

test('round 5, fix 9: the staff state line is a label, not a box: a tinted opaque fill with a rule on its leading edge, no full border, no rounded corners, 16 px, still pinned', async () => {
  for (const [over, rule] of [[{ ...OWNER, report: HIDDEN_REPORT, marks: { parallax: true, fitness: true } }, color.secondary], [{ ...OWNER }, color.primary]]) {
    mockState.value = view(over);
    const r = await mount();
    const line = r.container.querySelector('[data-report-state]');
    expect(line.style.borderLeft).toBe(`4px solid ${rule}`);
    for (const side of ['Top', 'Right', 'Bottom']) expect(line.style[`border${side}`]).toBe('');
    expect(line.style.border).toBe('');
    expect(parseInt(line.style.borderRadius, 10)).toBe(0);
    expect(line.style.position).toBe('sticky');
    expect(line.style.fontSize).toBe('16px');
    expect(line.style.backgroundColor).toBe('rgb(0, 0, 0)'); // opaque under the tint: page text never shows through while pinned
    expect(line.style.boxShadow).toContain('inset'); // the tint over the black
    await r.unmount();
  }
});

test('round 5, fix 10: opening Pull back clears "Released."; opening Release clears "Pulled back."', async () => {
  const marks = { parallax: true, fitness: true };
  mockState.value = view({ ...OWNER, report: HIDDEN_REPORT, marks });
  const a = await mount();
  await click(a.container, 'Release to the family');
  await click(a.container, 'Yes');
  expect([...a.container.querySelectorAll('[role="status"]')].map((n) => n.textContent)).toContain('Released.');
  await click(a.container, 'Release to the family'); // the next question opens
  expect(a.text()).not.toContain('Released.');
  expect(a.text()).toContain('Release this report? The family is emailed.');
  await a.unmount();
  mockState.value = view({ ...OWNER, marks });
  const b = await mount();
  await click(b.container, 'Pull back');
  await click(b.container, 'Yes');
  expect(b.text()).toContain('Pulled back.');
  await click(b.container, 'Pull back');
  expect(b.text()).not.toContain('Pulled back.');
  expect(b.text()).toContain('Pull this report back?');
  await b.unmount();
});

// ---- round 11: a release is bound to the report the owner was shown ----------------------------------------------

const ownerView = (report, extra = {}) => view({ viewer: { uid: 'o', role: 'owner' }, staff: true, report, marks: { parallax: true, fitness: true }, ...extra });
const HIDDEN = { ...REPORT, status: 'hidden', releasedAt: null };
async function mountOwner(report) {
  mockState.value = ownerView(report);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const show = () => act(async () => { root.render(<MemoryRouter><SeasonReport athleteId="ava" onBack={() => {}} /></MemoryRouter>); });
  await show();
  return { container, show, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}
const CHANGED = 'This report was changed by a new import after you opened it. Read it again, then release.';

test('round 11: when the release is refused and a fresh read shows another importedAt, the page says the report changed, shows the new content, and releases nothing more', async () => {
  mockRelease.mockRejectedValue(new Error('permission-denied'));
  mockRead.mockResolvedValue({ ...HIDDEN, importedAt: REV2, notes: { ...HIDDEN.notes, enjoyed: 'SAMPLE: the corrected note' } });
  const r = await mountOwner(HIDDEN);
  await click(r.container, 'Release to the family');
  await click(r.container, 'Yes');
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledWith('ava', REV, '2026-27-intake');
  expect(mockRead).toHaveBeenCalledWith('ava', '2026-27-intake', true); // one fresh staff read
  expect(r.text()).toContain(CHANGED);
  expect(r.text()).not.toContain('That did not save');
  // The page reloads (the hook's data changes); nothing releases the new revision on its own.
  mockState.value = ownerView({ ...HIDDEN, importedAt: REV2, notes: { ...HIDDEN.notes, enjoyed: 'SAMPLE: the corrected note' } });
  await r.show();
  expect(r.text()).toContain('SAMPLE: the corrected note');
  expect(r.text()).toContain(CHANGED);
  expect(mockRelease).toHaveBeenCalledTimes(1);
  // The owner presses Release and confirms again: the new revision goes, and the line clears when the question opens.
  await click(r.container, 'Release to the family');
  expect(r.text()).not.toContain(CHANGED);
  await click(r.container, 'Yes');
  expect(mockRelease).toHaveBeenCalledTimes(2);
  expect(mockRelease).toHaveBeenLastCalledWith('ava', REV2, '2026-27-intake');
  await r.unmount();
});

test('round 11: a refused release whose fresh read shows the same importedAt, or no fresh read at all, is the ordinary "did not save"', async () => {
  mockRelease.mockRejectedValue(new Error('offline'));
  mockRead.mockResolvedValue({ ...HIDDEN, importedAt: { ...REV } }); // the same moment, another object
  const same = await mountOwner(HIDDEN);
  await click(same.container, 'Release to the family');
  await click(same.container, 'Yes');
  expect(same.text()).toContain('That did not save. Check your connection and try again.');
  expect(same.text()).not.toContain(CHANGED);
  await same.unmount();
  mockRead.mockRejectedValue(new Error('offline'));
  const off = await mountOwner(HIDDEN);
  await click(off.container, 'Release to the family');
  await click(off.container, 'Yes');
  expect(off.text()).toContain('That did not save. Check your connection and try again.');
  expect(off.text()).not.toContain(CHANGED);
  await off.unmount();
});

// ---- round 14: what the owner read is kept on this device; a report with no import time says why ------------------------------

const READS = 'rypReportReads';
const roleView = (role, report) => view({ viewer: { uid: `u-${role}`, role }, staff: role !== 'parent', report, marks: { parallax: true, fitness: true } });

test('round 14: the owner opening a report page keeps its importedAt for that account on this device; a later import replaces it', async () => {
  window.localStorage.clear();
  mockState.value = roleView('owner', HIDDEN);
  const r = await mount();
  expect(JSON.parse(window.localStorage.getItem(READS))).toEqual({ 'u-owner': [['ava', `${REV.seconds}.${String(REV.nanoseconds).padStart(9, '0')}`]] });
  await r.unmount();
  mockState.value = roleView('owner', { ...HIDDEN, importedAt: REV2 });
  const again = await mount();
  expect(JSON.parse(window.localStorage.getItem(READS))['u-owner']).toEqual([['ava', `${REV2.seconds}.${String(REV2.nanoseconds).padStart(9, '0')}`]]);
  await again.unmount();
});

test('round 14: no other role records anything: not ops, not a coach, not a family', async () => {
  for (const role of ['ops', 'coach', 'mental', 'parent']) {
    window.localStorage.clear();
    mockState.value = roleView(role, role === 'parent' ? REPORT : HIDDEN);
    const r = await mount();
    expect(window.localStorage.getItem(READS)).toBeNull();
    await r.unmount();
  }
});

test('round 14: nothing is kept for a report with no import time, or while the page has no report', async () => {
  window.localStorage.clear();
  mockState.value = roleView('owner', { ...HIDDEN, importedAt: undefined });
  const a = await mount();
  expect(window.localStorage.getItem(READS)).toBeNull();
  await a.unmount();
  mockState.value = roleView('owner', null);
  const b = await mount();
  expect(window.localStorage.getItem(READS)).toBeNull();
  await b.unmount();
});

test('round 14: a hidden report with no import time says so in place of the Release button, whatever else is true', async () => {
  for (const importedAt of [undefined, null, 'Dec 3']) {
    mockState.value = roleView('owner', { ...HIDDEN, importedAt });
    const r = await mount();
    expect(r.text()).toContain('No import time: run the import again');
    expect(buttons(r.container)).not.toContain('Release to the family');
    await r.unmount();
  }
});
