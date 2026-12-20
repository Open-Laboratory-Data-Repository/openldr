import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import '@/i18n';

vi.mock('@/api', () => ({ fetchClientConfig: vi.fn() }));
vi.mock('./oidc', () => ({ getOidc: vi.fn() }));

import { fetchClientConfig } from '@/api';
import { getOidc } from './oidc';
import { CallbackPage } from './CallbackPage';

function Where() {
  const { pathname, search, hash } = useLocation();
  return <p>at {pathname + search + hash}</p>;
}

function renderCallback() {
  render(
    <MemoryRouter initialEntries={['/auth/callback?code=c&state=s']}>
      <Routes>
        <Route path="/auth/callback" element={<CallbackPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** The callback completes one request; its user carries that request's own state. */
function completes(state: unknown) {
  (getOidc as ReturnType<typeof vi.fn>).mockReturnValue({
    handleCallback: vi.fn().mockResolvedValue({ access_token: 't', state }),
    signinRedirect: vi.fn(),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (fetchClientConfig as ReturnType<typeof vi.fn>).mockResolvedValue({ oidc: { issuerUrl: 'i', clientId: 'c', audience: null } });
});

describe('CallbackPage', () => {
  it('returns to the direct link its own sign-in request carried, with query and hash', async () => {
    completes({ returnTo: '/settings/sites?tab=users#site-a' });
    renderCallback();
    await waitFor(() => expect(screen.getByText('at /settings/sites?tab=users#site-a')).toBeTruthy());
  });

  it('a normal sign-in with no state goes to the start page', async () => {
    completes(undefined);
    renderCallback();
    await waitFor(() => expect(screen.getByText('at /')).toBeTruthy());
  });

  it('a stale path from another tab-wide store is never followed: only the request state counts', async () => {
    // An abandoned attempt that wrote anywhere else must not steer this callback.
    sessionStorage.setItem('openldr.signinReturn', '/settings/sites');
    completes(undefined);
    renderCallback();
    await waitFor(() => expect(screen.getByText('at /')).toBeTruthy());
    sessionStorage.clear();
  });

  it.each([['https://evil.example/x'], ['//evil.example'], ['/\\evil.example'], ['/auth/callback/'], ['/a/../auth/callback']])(
    'ignores an unsafe returnTo %s and goes to the start page', async (target) => {
      completes({ returnTo: target });
      renderCallback();
      await waitFor(() => expect(screen.getByText('at /')).toBeTruthy());
    });

  it('a failed exchange shows the error and navigates nowhere', async () => {
    (getOidc as ReturnType<typeof vi.fn>).mockReturnValue({ handleCallback: vi.fn().mockRejectedValue(new Error('x')), signinRedirect: vi.fn() });
    renderCallback();
    await waitFor(() => expect(screen.getByRole('button')).toBeTruthy());
    expect(screen.queryByText(/^at /)).toBeNull();
  });
});
