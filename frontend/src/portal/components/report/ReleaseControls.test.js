/**
 * ReleaseControls (hq card 42): Release and Pull back behind an inline confirm,
 * the reasons in place of the button, and a failed write that says so.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ReleaseControls from './ReleaseControls';

const HIDDEN = { status: 'hidden', importedAt: { seconds: 1764790440, nanoseconds: 0 } };
const RELEASED = { status: 'released' };
const BOTH = { parallax: true, fitness: true };

async function mount(props) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const onRelease = props.onRelease ?? jest.fn(async () => {});
  const onPullBack = props.onPullBack ?? jest.fn(async () => {});
  await act(async () => { root.render(<ReleaseControls marks={BOTH} textApproved {...props} onRelease={onRelease} onPullBack={onPullBack} />); });
  const buttons = () => [...container.querySelectorAll('button')];
  const click = (label) => act(async () => { buttons().find((b) => b.textContent === label).click(); });
  return { container, buttons, labels: () => buttons().map((b) => b.textContent), click, onRelease, onPullBack, text: () => container.textContent, unmount: () => act(async () => { root.unmount(); container.remove(); }) };
}

test('a hidden report that can be released: the button, then a confirm; Cancel goes back, Yes writes once', async () => {
  const r = await mount({ report: HIDDEN });
  expect(r.labels()).toEqual(['Release to the family']);
  await r.click('Release to the family');
  expect(r.text()).toContain('Release this report? The family is emailed.');
  expect(r.labels()).toEqual(['Yes', 'Cancel']);
  await r.click('Cancel');
  expect(r.onRelease).not.toHaveBeenCalled();
  expect(r.labels()).toEqual(['Release to the family']);
  await r.click('Release to the family');
  await r.click('Yes');
  expect(r.onRelease).toHaveBeenCalledTimes(1);
  expect(r.onPullBack).not.toHaveBeenCalled();
  await r.unmount();
});

test('a report that cannot be released shows its reasons, in order, and no button', async () => {
  const r = await mount({ report: HIDDEN, marks: { parallax: false, fitness: false }, textApproved: false });
  expect(r.labels()).toEqual([]);
  expect([...r.container.querySelectorAll('[role="note"] > *')].map((n) => n.textContent)).toEqual(['Parallax mark missing', 'Fitness mark missing', "The academy's text is not approved"]);
  await r.unmount();
});

test('a released report: Pull back behind its own confirm, then the pull-back write', async () => {
  const r = await mount({ report: RELEASED });
  expect(r.labels()).toEqual(['Pull back']);
  await r.click('Pull back');
  expect(r.text()).toContain('Pull this report back? The family will no longer see it.');
  await r.click('Yes');
  expect(r.onPullBack).toHaveBeenCalledTimes(1);
  expect(r.onRelease).not.toHaveBeenCalled();
  await r.unmount();
});

test('a write that fails says so in an alert and leaves the confirm open to try again', async () => {
  const r = await mount({ report: HIDDEN, onRelease: jest.fn(async () => { throw new Error('refused'); }) });
  await r.click('Release to the family');
  await r.click('Yes');
  expect([...r.container.querySelectorAll('[role="alert"]')].pop().textContent).toBe('That did not save. Check your connection and try again.');
  expect(r.labels()).toEqual(['Yes', 'Cancel']);
  expect(r.buttons().every((b) => !b.disabled)).toBe(true);
  await r.unmount();
});

test('while the write is going Yes and Cancel are off, so a second tap cannot send a second write', async () => {
  let finish;
  const onRelease = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
  const r = await mount({ report: HIDDEN, onRelease });
  await r.click('Release to the family');
  await r.click('Yes');
  expect(r.buttons().map((b) => b.disabled)).toEqual([true, true]);
  await act(async () => { finish(); });
  expect(onRelease).toHaveBeenCalledTimes(1);
  await r.unmount();
});

test('round 4, finding 10: with showTextReason off the unapproved text is not listed here; other reasons still are, and with none there is nothing', async () => {
  const none = await mount({ report: HIDDEN, textApproved: false, showTextReason: false });
  expect(none.container.innerHTML).toBe('');
  await none.unmount();
  const some = await mount({ report: HIDDEN, textApproved: false, showTextReason: false, marks: { parallax: false, fitness: true } });
  expect(some.text()).toBe('Parallax mark missing');
  await some.unmount();
  const on = await mount({ report: HIDDEN, textApproved: false });
  expect(on.text()).toBe("The academy's text is not approved");
  await on.unmount();
});

test('round 4, findings 11 and 14: the confirm moves focus to Cancel and its question is announced (role alert); Release and Pull back both', async () => {
  for (const [report, open] of [[HIDDEN, 'Release to the family'], [RELEASED, 'Pull back']]) {
    const r = await mount({ report });
    await r.click(open);
    expect(document.activeElement.textContent).toBe('Cancel');
    const alert = r.container.querySelector('[role="alert"]');
    expect(alert.textContent).toMatch(/^(Release|Pull) this report/);
    await r.unmount();
  }
});

test('round 5, fix 10: opening the Release or Pull back question tells the page, so it can clear the last result line', async () => {
  const onAsk = jest.fn();
  const r = await mount({ report: HIDDEN, onAsk });
  expect(onAsk).not.toHaveBeenCalled();
  await r.click('Release to the family');
  expect(onAsk).toHaveBeenCalledTimes(1);
  await r.click('Cancel');
  await r.unmount();
  const p = await mount({ report: RELEASED, onAsk });
  await p.click('Pull back');
  expect(onAsk).toHaveBeenCalledTimes(2);
  await p.unmount();
});
