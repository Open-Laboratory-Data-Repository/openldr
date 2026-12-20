// Where to go after an OIDC sign-in. The redirect to the identity provider leaves the app, and the
// callback used to land everyone on the start page, so a direct link such as /settings/sites was
// lost on any page load that had to sign in first (seen on Central, benchmark V80, 2026-12-21).
//
// The path travels in the sign-in request's own state (oidc-client-ts stores it with that one
// request and hands it back only to the callback that completes it), so an abandoned or
// overlapping attempt cannot steer a later sign-in. It is router-relative, below the /studio
// basename. Only a canonical internal path is ever followed; anything else goes to the start page.

const BASENAME = '/studio';
const MAX = 2048;
const ORIGIN = 'http://studio.invalid';

/** The state this app puts on a sign-in request. */
export interface SigninState { returnTo?: string }

function isCallback(pathname: string): boolean {
  let decoded = pathname;
  try { decoded = decodeURIComponent(pathname); } catch { return true; }
  const canonical = decoded.toLowerCase().replace(/\/+$/, '');
  return canonical === '/auth/callback' || canonical.startsWith('/auth/callback/');
}

/**
 * The path, query and hash as the router sees them, or null when it is not a canonical internal
 * path: it must start with one slash, hold no backslash, control character or dot segment (plain
 * or encoded), not be the callback in any spelling, and be at most 2048 characters.
 */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try { url = new URL(value, ORIGIN); } catch { return null; }
  if (url.origin !== ORIGIN) return null;
  const rawPath = value.split(/[?#]/, 1)[0];
  // The URL parser removes dot segments. A path it changed was not canonical.
  if (url.pathname !== rawPath) return null;
  if (/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(rawPath)) return null;
  if (isCallback(url.pathname)) return null;
  return value;
}

/** The state for a sign-in started from a router location. The start page needs no state. */
export function signinState(path: string): SigninState | undefined {
  const safe = safeReturnPath(path);
  return safe && safe !== '/' ? { returnTo: safe } : undefined;
}

/** The same for code outside the router: strip the /studio basename from a browser location. */
export function browserSigninState(location: Pick<Location, 'pathname' | 'search' | 'hash'>): SigninState | undefined {
  const { pathname, search, hash } = location;
  if (pathname !== BASENAME && !pathname.startsWith(BASENAME + '/')) return undefined;
  return signinState((pathname.slice(BASENAME.length) || '/') + search + hash);
}

/** Where the callback goes: the request's own safe return path, else the start page. */
export function returnPathFromState(state: unknown): string {
  const returnTo = state && typeof state === 'object' ? (state as SigninState).returnTo : undefined;
  return safeReturnPath(returnTo) ?? '/';
}
