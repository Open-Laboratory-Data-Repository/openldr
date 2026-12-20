import { describe, it, expect, vi, beforeEach } from 'vitest';

const signinRedirect = vi.fn();
const signoutRedirect = vi.fn();
const signinCallback = vi.fn();
const getUser = vi.fn();
const removeUser = vi.fn();
const getEndSessionEndpoint = vi.fn();
const addUserLoaded = vi.fn();
const addAccessTokenExpired = vi.fn();
vi.mock('oidc-client-ts', () => ({
  UserManager: vi.fn().mockImplementation(() => ({
    signinRedirect, signoutRedirect, signinCallback, getUser, removeUser,
    metadataService: { getEndSessionEndpoint }, stopSilentRenew: vi.fn(),
    events: { addUserLoaded, addAccessTokenExpired },
  })),
  WebStorageStateStore: vi.fn(),
}));
vi.mock('./token', () => ({ setAccessToken: vi.fn(), getAccessToken: vi.fn(), setUnauthorizedHandler: vi.fn() }));
import { UserManager } from 'oidc-client-ts';
import { setAccessToken, setUnauthorizedHandler } from './token';
import { createOidc, getOidc, __resetOidc } from './oidc';

const oidcCfg = { issuerUrl: 'https://kc/realms/openldr', clientId: 'openldr-web', audience: 'openldr-api' };

beforeEach(() => {
  vi.clearAllMocks();
  __resetOidc();
  sessionStorage.clear();
});

describe('createOidc 401 handler', () => {
  it('registers a handler that clears the token + redirects to login, once per debounce window', () => {
    signinRedirect.mockResolvedValue(undefined);
    createOidc(oidcCfg);
    const handler = vi.mocked(setUnauthorizedHandler).mock.calls[0]?.[0];
    expect(handler).toBeTypeOf('function');
    handler!();
    handler!(); // second call inside the debounce/guard window must NOT redirect again
    expect(setAccessToken).toHaveBeenCalledWith(null);
    expect(signinRedirect).toHaveBeenCalledTimes(1);
  });

  it('a 401 mid-page puts that page on the new sign-in request, so the callback returns there', () => {
    signinRedirect.mockResolvedValue(undefined);
    window.history.pushState({}, '', '/studio/settings/sites?tab=users#site-a');
    createOidc(oidcCfg);
    vi.mocked(setUnauthorizedHandler).mock.calls[0]?.[0]!();
    expect(signinRedirect).toHaveBeenCalledWith({ state: { returnTo: '/settings/sites?tab=users#site-a' } });
    window.history.pushState({}, '', '/');
  });

  it('signinRedirect passes its state to the manager, and none when there is none', async () => {
    signinRedirect.mockResolvedValue(undefined);
    const client = createOidc(oidcCfg);
    await client.signinRedirect({ returnTo: '/settings/sites' });
    expect(signinRedirect).toHaveBeenLastCalledWith({ state: { returnTo: '/settings/sites' } });
    await client.signinRedirect();
    expect(signinRedirect).toHaveBeenLastCalledWith(undefined);
  });

  it('two overlapping callbacks share one exchange (deduplication kept)', async () => {
    signinCallback.mockResolvedValue({ access_token: 't', state: { returnTo: '/settings/sites' } });
    const client = createOidc(oidcCfg);
    const [a, b] = await Promise.all([client.handleCallback(), client.handleCallback()]);
    expect(signinCallback).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(a?.state).toEqual({ returnTo: '/settings/sites' });
  });

  // Regression: the guard used to be cleared only in .catch, so a signinRedirect that RESOLVED
  // without navigating away (backgrounded tab, blocked navigation, unreachable issuer) latched it
  // true for the life of the tab. Every later 401 returned early, no redirect was ever retried,
  // and the session could not recover — the tab sat polling silently instead of re-authenticating.
  it('retries after a signinRedirect that resolves without navigating away', async () => {
    signinRedirect.mockResolvedValue(undefined);
    createOidc(oidcCfg);
    const handler = vi.mocked(setUnauthorizedHandler).mock.calls[0]?.[0];

    handler!();
    await vi.waitFor(() => expect(signinRedirect).toHaveBeenCalledTimes(1));
    await Promise.resolve(); // let the .finally settle the guard

    // Past the sessionStorage debounce window, the next 401 must try again.
    sessionStorage.setItem('oidc:last-reauth', String(Date.now() - 10_000));
    handler!();
    expect(signinRedirect).toHaveBeenCalledTimes(2);
  });

  it('recovers even when signinRedirect never settles at all', () => {
    vi.useFakeTimers();
    try {
      signinRedirect.mockReturnValue(new Promise(() => { /* never settles */ }));
      createOidc(oidcCfg);
      const handler = vi.mocked(setUnauthorizedHandler).mock.calls[0]?.[0];

      handler!();
      expect(signinRedirect).toHaveBeenCalledTimes(1);

      // Still inside the stuck-timeout: the guard legitimately holds.
      vi.advanceTimersByTime(6_000);
      handler!();
      expect(signinRedirect).toHaveBeenCalledTimes(1);

      // Past it: the guard releases and re-auth is attempted again.
      vi.advanceTimersByTime(10_000);
      handler!();
      expect(signinRedirect).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('createOidc', () => {
  it('configures UserManager with authority/client/redirect/pkce', () => {
    createOidc(oidcCfg);
    const settings = (UserManager as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(settings.authority).toBe('https://kc/realms/openldr');
    expect(settings.client_id).toBe('openldr-web');
    expect(settings.redirect_uri).toContain('/auth/callback');
    expect(settings.response_type).toBe('code');
  });
  it('supplies explicit Keycloak metadata so OIDC discovery (.well-known) is never fetched', () => {
    // Institutional proxies commonly block any path segment starting with a dot (a "hide
    // dotfiles" rule), which 404s Keycloak's /.well-known/openid-configuration and breaks
    // login. Deriving the endpoints from the realm issuer avoids the discovery request.
    createOidc(oidcCfg);
    const settings = (UserManager as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const base = 'https://kc/realms/openldr';
    expect(settings.metadata).toMatchObject({
      issuer: base,
      authorization_endpoint: `${base}/protocol/openid-connect/auth`,
      token_endpoint: `${base}/protocol/openid-connect/token`,
      userinfo_endpoint: `${base}/protocol/openid-connect/userinfo`,
      end_session_endpoint: `${base}/protocol/openid-connect/logout`,
      jwks_uri: `${base}/protocol/openid-connect/certs`,
    });
    // No metadata URL should be configured — presence of `metadata` short-circuits discovery,
    // but an explicit undefined metadataUrl documents that .well-known is intentionally unused.
    expect(JSON.stringify(settings.metadata)).not.toContain('.well-known');
  });
  it('handleCallback stores the access token', async () => {
    signinCallback.mockResolvedValue({ access_token: 'tok', expired: false });
    const oidc = createOidc(oidcCfg);
    const u = await oidc.handleCallback();
    expect(setAccessToken).toHaveBeenCalledWith('tok');
    expect(u?.access_token).toBe('tok');
  });
  it('getStoredUser returns null when expired', async () => {
    getUser.mockResolvedValue({ access_token: 'tok', expired: true });
    const oidc = createOidc(oidcCfg);
    expect(await oidc.getStoredUser()).toBeNull();
  });
});

describe('getOidc', () => {
  it('returns the same instance for the same config (singleton)', () => {
    const a = getOidc(oidcCfg);
    const b = getOidc(oidcCfg);
    expect(a).toBe(b);
    // Only one UserManager should have been created
    expect((UserManager as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it('returns a new instance when config changes', () => {
    const a = getOidc(oidcCfg);
    const b = getOidc({ ...oidcCfg, clientId: 'other-client' });
    expect(a).not.toBe(b);
    expect((UserManager as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
  });

  it('__resetOidc clears the singleton so next call creates a fresh instance', () => {
    const a = getOidc(oidcCfg);
    __resetOidc();
    const b = getOidc(oidcCfg);
    expect(a).not.toBe(b);
  });
});

describe('generic OIDC', () => {
  it('uses discovery without Keycloak paths', () => {
    createOidc({ ...oidcCfg, mode: 'oidc' });
    expect(vi.mocked(UserManager).mock.calls[0][0].metadata).toBeUndefined();
  });
  it('replaces the singleton when mode changes', () => {
    expect(getOidc(oidcCfg)).not.toBe(getOidc({ ...oidcCfg, mode: 'oidc' }));
  });
  it('clears stored user without redirect when logout metadata is absent', async () => {
    getEndSessionEndpoint.mockResolvedValue(undefined);
    const result = await createOidc({ ...oidcCfg, mode: 'oidc' }).signoutRedirect();
    expect(result).toBe('local');
    expect(removeUser).toHaveBeenCalledOnce();
    expect(setAccessToken).toHaveBeenCalledWith(null);
    expect(signoutRedirect).not.toHaveBeenCalled();
  });
});


it('passes provider scopes and resource through to authorization and token exchange', () => {
  createOidc({ ...oidcCfg, mode: 'oidc', scopes: 'openid api', resource: 'https://api.example/' });
  expect(vi.mocked(UserManager).mock.calls[0][0]).toMatchObject({ scope: 'openid api', resource: 'https://api.example/' });
});
it('replaces singleton when provider scopes or resource change', () => {
  expect(getOidc(oidcCfg)).not.toBe(getOidc({ ...oidcCfg, scopes: 'openid api' }));
  expect(getOidc(oidcCfg)).not.toBe(getOidc({ ...oidcCfg, resource: 'https://api.example/' }));
});
it('sends the resource in the real library token request', async () => {
  const { OidcClient } = await vi.importActual<typeof import('oidc-client-ts')>('oidc-client-ts');
  const { webcrypto } = await import('node:crypto');
  vi.stubGlobal('crypto', webcrypto);
  const requests: { url: string; body: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, body: String(init?.body ?? '') });
    if (url.endsWith('/.well-known/openid-configuration')) return new Response(JSON.stringify({ issuer: 'https://idp.example', authorization_endpoint: 'https://idp.example/authorize', token_endpoint: 'https://idp.example/token' }), { headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }));
  try {
    createOidc({ issuerUrl: 'https://idp.example', clientId: 'studio', audience: null, mode: 'oidc', scopes: 'openid api', resource: 'https://api.example/' });
    const settings = vi.mocked(UserManager).mock.calls[0][0];
    const client = new OidcClient({ ...settings, userStore: undefined } as never);
    const request = await client.createSigninRequest({});
    expect(new URL(request.url).searchParams.get('resource')).toBe('https://api.example/');
    await expect(client.processSigninResponse(`${settings.redirect_uri}?code=fixture&state=${request.state.id}`)).rejects.toThrow();
    const token = requests.find((r) => r.url === 'https://idp.example/token');
    expect(token).toBeDefined();
    expect(new URLSearchParams(token!.body).get('resource')).toBe('https://api.example/');
  } finally { vi.unstubAllGlobals(); }
});
