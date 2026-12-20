import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import type { OidcConfig } from '@/api';
import { setAccessToken, setUnauthorizedHandler } from './token';
import { browserSigninState, type SigninState } from './returnTo';

let singleton: OidcClient | null = null;
let singletonKey = '';

/** Returns a process-wide single OidcClient for the given config (one UserManager, shared PKCE state). */
export function getOidc(cfg: OidcConfig): OidcClient {
  const key = `${cfg.scopes ?? 'openid profile email'}|${cfg.resource ?? ''}|${cfg.mode ?? 'keycloak'}|${cfg.issuerUrl}|${cfg.clientId}|${cfg.audience ?? ''}`;
  if (!singleton || singletonKey !== key) { singleton = createOidc(cfg); singletonKey = key; }
  return singleton;
}

/** Test-only: reset the singleton between tests. */
export function __resetOidc(): void { singleton = null; singletonKey = ''; }

export interface OidcClient {
  /** `state` rides on this one request and comes back only on the user its callback completes. */
  signinRedirect(state?: SigninState): Promise<void>;
  handleCallback(): Promise<User | null>;
  signoutRedirect(): Promise<'local' | 'provider'>;
  getStoredUser(): Promise<User | null>;
}

/**
 * Keycloak's OIDC endpoints are fully deterministic from the realm issuer URL, so we can supply
 * them to oidc-client-ts directly instead of relying on discovery. This matters behind institutional
 * reverse proxies (e.g. a ministry gateway) that apply a "hide dotfiles" rule — `location ~ /\.` —
 * which 404s any path with a dot-prefixed segment, including `/.well-known/openid-configuration`.
 * Passing `metadata` short-circuits that discovery fetch; every endpoint below is a plain non-dot
 * path that proxies through normally. The issuer value stays exactly `cfg.issuerUrl` so it still
 * matches the `iss` claim on issued tokens.
 */
function keycloakMetadata(issuerUrl: string) {
  const base = issuerUrl.replace(/\/+$/, '');
  const oidc = `${base}/protocol/openid-connect`;
  return {
    issuer: base,
    authorization_endpoint: `${oidc}/auth`,
    token_endpoint: `${oidc}/token`,
    userinfo_endpoint: `${oidc}/userinfo`,
    end_session_endpoint: `${oidc}/logout`,
    jwks_uri: `${oidc}/certs`,
  };
}

export function createOidc(cfg: OidcConfig): OidcClient {
  const mgr = new UserManager({
    authority: cfg.issuerUrl,
    metadata: cfg.mode === 'oidc' ? undefined : keycloakMetadata(cfg.issuerUrl),
    client_id: cfg.clientId,
    redirect_uri: `${window.location.origin}/studio/auth/callback`,
    post_logout_redirect_uri: `${window.location.origin}/studio`,
    response_type: 'code',
    scope: cfg.scopes ?? 'openid profile email',
    resource: cfg.resource ?? undefined,
    extraTokenParams: cfg.resource ? { resource: cfg.resource } : undefined,
    automaticSilentRenew: true,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    extraQueryParams: cfg.audience ? { audience: cfg.audience } : undefined,
  });

  // Keep the token seam in sync on load + silent renew + expiry.
  mgr.events.addUserLoaded((u: User) => setAccessToken(u.access_token));
  mgr.events.addAccessTokenExpired(() => setAccessToken(null));

  // When any API call comes back 401 (silent-renew failed / SSO session ended), redirect to
  // login instead of leaving the UI showing raw "authentication required" errors. Guarded so
  // the many simultaneous 401s a page can emit don't fire multiple redirects, and debounced via
  // sessionStorage so a still-401 state right after login can't become a tight redirect loop.
  //
  // The guard must never LATCH. signinRedirect() resolves as soon as it has assigned
  // window.location; the navigation that follows is asynchronous and can simply never happen — a
  // backgrounded tab, a blocked navigation, an unreachable issuer. Clearing `reauthing` only in
  // .catch meant that in exactly that case it stayed true for the life of the tab: every later
  // notifyUnauthorized() returned early, no further redirect was ever attempted, and the session
  // could not recover on its own. The tab just sat there polling.
  //
  // So clear it however the call settles, plus on a timer for the case where it never settles at
  // all. This is surgical rather than a behaviour change: when the redirect really does navigate,
  // the page is torn down and this module state dies with it, so `reauthing` was already being
  // reset on every working path. The only case that changes is the stuck one. The sessionStorage
  // debounce, which survives the navigation, remains the actual rate limiter.
  const REAUTH_STUCK_TIMEOUT_MS = 15_000;
  let reauthing = false;
  const endReauth = (): void => { reauthing = false; };
  setUnauthorizedHandler(() => {
    if (reauthing) return;
    const last = Number(sessionStorage.getItem('oidc:last-reauth') ?? '0');
    if (Date.now() - last < 5000) return;
    sessionStorage.setItem('oidc:last-reauth', String(Date.now()));
    reauthing = true;
    setTimeout(endReauth, REAUTH_STUCK_TIMEOUT_MS);
    setAccessToken(null);
    // A session that ended mid-page comes back to the same page after signing in again.
    const state = browserSigninState(window.location);
    void mgr.signinRedirect(state ? { state } : undefined).finally(endReauth);
  });

  // The authorization code + PKCE state are single-use. React StrictMode invokes the
  // callback effect twice in dev; dedupe so the second invocation reuses the first
  // exchange instead of re-redeeming a consumed code (which Keycloak rejects).
  let callbackPromise: Promise<User | null> | null = null;

  return {
    async signinRedirect(state) { await mgr.signinRedirect(state ? { state } : undefined); },
    async handleCallback() {
      if (!callbackPromise) {
        callbackPromise = (async () => {
          const u = await mgr.signinCallback();
          if (u?.access_token) setAccessToken(u.access_token);
          return u ?? null;
        })();
      }
      return callbackPromise;
    },
    async signoutRedirect() {
      setUnauthorizedHandler(null);
      mgr.stopSilentRenew();
      setAccessToken(null);
      const endpoint = cfg.mode === 'oidc' ? await mgr.metadataService.getEndSessionEndpoint().catch(() => undefined) : true;
      if (!endpoint) {
        await mgr.removeUser();
        return 'local';
      }
      await mgr.signoutRedirect();
      return 'provider';
    },
    async getStoredUser() {
      const u = await mgr.getUser();
      if (!u || u.expired) return null;
      setAccessToken(u.access_token);
      return u;
    },
  };
}
