import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

beforeEach(() => {
  vi.clearAllMocks();
  (fetchClientConfig as ReturnType<typeof vi.fn>).mockResolvedValue({ oidc: { issuerUrl: 'i', clientId: 'c', audience: null } });
  (getOidc as ReturnType<typeof vi.fn>).mockReturnValue({ handleCallback: vi.fn().mockResolvedValue({}), signinRedirect: vi.fn() });
});
afterEach(() => { sessionStorage.clear(); });

describe('CallbackPage', () => {
  it('returns to the direct link that started the sign-in, with its query and hash', async () => {
    sessionStorage.setItem('openldr.signinReturn', '/settings/sites?tab=users#site-a');
    renderCallback();
    await waitFor(() => expect(screen.getByText('at /settings/sites?tab=users#site-a')).toBeTruthy());
    expect(sessionStorage.getItem('openldr.signinReturn')).toBeNull();
  });

  it('a normal sign-in with nothing saved goes to the start page', async () => {
    renderCallback();
    await waitFor(() => expect(screen.getByText('at /')).toBeTruthy());
  });

  it.each([['https://evil.example/x'], ['//evil.example'], ['/\\evil.example'], ['/auth/callback']])(
    'ignores a saved unsafe target %s and goes to the start page', async (target) => {
      sessionStorage.setItem('openldr.signinReturn', target);
      renderCallback();
      await waitFor(() => expect(screen.getByText('at /')).toBeTruthy());
    });

  it('a failed exchange shows the error and keeps nothing for later', async () => {
    sessionStorage.setItem('openldr.signinReturn', '/settings/sites');
    (getOidc as ReturnType<typeof vi.fn>).mockReturnValue({ handleCallback: vi.fn().mockRejectedValue(new Error('x')), signinRedirect: vi.fn() });
    renderCallback();
    await waitFor(() => expect(screen.getByRole('button')).toBeTruthy());
    expect(screen.queryByText(/^at /)).toBeNull();
  });
});
