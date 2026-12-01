/**
 * The /portal/reports/:athleteId/:reportId route (hq card 42): who reaches
 * the intake report. The harness (mocks, the mount helper) is
 * PortalRoutes.combine.test.js without its Combine mocks.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PortalRoutes from './PortalRoutes';

const mockLive = { value: false };
const mockUser = { value: null };
const mockDeferred = { value: false };
jest.mock('./StatesHarness', () => ({ __esModule: true, default: () => 'HARNESS' }));
jest.mock('./screens/CoachDashboard', () => ({ __esModule: true, default: ({ role }) => `COACH HOME as ${role}` }));
jest.mock('./screens/SpecialistDay', () => ({ __esModule: true, default: () => 'MY SESSIONS' }));
jest.mock('./screens/AuthAction', () => ({ __esModule: true, default: () => 'AUTH ACTION' }));
jest.mock('./screens/AthleteDashboard', () => ({ __esModule: true, default: () => 'ATHLETE HOME' }));
jest.mock('./screens/ParentDashboard', () => ({ __esModule: true, default: () => 'FAMILY HOME' }));
jest.mock('./hooks/live', () => ({ ...jest.requireActual('./hooks/live'), isLive: () => mockLive.value }));
jest.mock('./hooks/researchConsent', () => ({ useResearchConfirm: () => ({ data: { pending: [] }, loading: false, error: null }), saveResearchConsent: async () => ({}) }));
jest.mock('./hooks/useAuthSession', () => {
  const { useEffect, useState } = require('react');
  return {
    ...jest.requireActual('./hooks/useAuthSession'),
    __esModule: true,
    default: function useMockSession() {
      const [loading, setLoading] = useState(mockDeferred.value);
      useEffect(() => { if (loading) setLoading(false); }, [loading]);
      const user = loading ? null : mockUser.value;
      return { user, provisioned: Boolean(user), loading, signOut: async () => {}, refresh: () => {} };
    },
  };
});
// The report's data: loading, so the real route renders its own screen (the Back link and 'Loading…').
const mockReportArgs = [];
jest.mock('./hooks/seasonReport', () => ({
  ...jest.requireActual('./hooks/seasonReport'),
  useSeasonReport: (...args) => { mockReportArgs.push(args); return { data: null, loading: true, error: null }; },
}));

function Spy({ onLoc }) { onLoc(useLocation()); return null; }

async function mount(path) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const loc = { current: null };
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Spy onLoc={(l) => { loc.current = l; }} />
        <Routes><Route path="/portal/*" element={<PortalRoutes />} /></Routes>
      </MemoryRouter>
    );
  });
  // lazy() resolves its chunk on a microtask.
  for (let i = 0; i < 5; i += 1) await act(async () => { await Promise.resolve(); });
  return {
    container,
    pathname: () => loc.current.pathname,
    unmount: async () => { await act(async () => { root.unmount(); }); container.remove(); },
  };
}

afterEach(() => {
  mockLive.value = false;
  mockUser.value = null;
  mockDeferred.value = false;
});

const signIn = (user) => { mockLive.value = true; mockUser.value = user; };
const PATH = '/portal/reports/ava/2026-27-intake';

test('a parent, a coach, the mental coach, ops and the owner open a report', async () => {
  for (const role of ['parent', 'coach', 'mental', 'ops', 'owner']) {
    signIn({ uid: `u-${role}`, role });
    const r = await mount(PATH);
    expect(r.container.textContent).toContain('Loading…');
    expect(mockReportArgs[mockReportArgs.length - 1]).toEqual(['ava', '2026-27-intake']);
    await r.unmount();
  }
});

test("the self-managed adult opens a report; a child's own login is turned away", async () => {
  signIn({ uid: 'u-self', role: 'athlete', athleteId: 'ava', selfManaged: true });
  const adult = await mount(PATH);
  expect(adult.container.textContent).toContain('Loading…');
  await adult.unmount();
  signIn({ uid: 'u-kid', role: 'athlete', athleteId: 'ava', selfManaged: false });
  const kid = await mount(PATH);
  expect(kid.pathname()).toBe('/portal/home');
  expect(kid.container.textContent).not.toContain('Loading…');
  await kid.unmount();
});

test('a signed-out visitor is sent to sign in', async () => {
  mockLive.value = true;
  mockUser.value = null;
  const r = await mount(PATH);
  expect(r.pathname()).toBe('/portal/signin');
  await r.unmount();
});

test('Back from a deep link leaves the report', async () => {
  signIn({ uid: 'u-p', role: 'parent' });
  const r = await mount(PATH);
  await act(async () => { [...r.container.querySelectorAll('button')].find((b) => b.textContent.includes('Back')).click(); });
  for (let i = 0; i < 5; i += 1) await act(async () => { await Promise.resolve(); });
  expect(r.pathname()).not.toBe(PATH);
  await r.unmount();
});
