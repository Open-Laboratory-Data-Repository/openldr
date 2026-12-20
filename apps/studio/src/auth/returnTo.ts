// Where to go after an OIDC sign-in. The redirect to the identity provider leaves the app, and the
// callback used to land everyone on the start page, so a direct link such as /settings/sites was
// lost on any page load that had to sign in first (seen on Central, benchmark V80, 2026-12-21).
//
// The path is router-relative (below the /studio basename) and kept only in this tab. Only an
// internal path is ever returned: one leading slash, no backslash or control character, not the
// callback itself, and a bounded length. Anything else falls back to the start page.

const KEY = 'openldr.signinReturn';
const BASENAME = '/studio';
const MAX = 2048;
const CALLBACK = '/auth/callback';

/** The path, query and hash as the router sees them, or null when it is not a safe internal path. */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  const path = value.split(/[?#]/, 1)[0];
  if (path === CALLBACK || path.startsWith(CALLBACK + '/')) return null;
  return value;
}

/** Remember where this tab was going before it leaves for the identity provider. */
export function saveReturnPath(path: string): void {
  const safe = safeReturnPath(path);
  try {
    if (safe && safe !== '/') sessionStorage.setItem(KEY, safe);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage is blocked. The sign-in then ends on the start page, as before.
  }
}

/** The same for code outside the router: strip the /studio basename from a browser location. */
export function saveBrowserLocation(location: Pick<Location, 'pathname' | 'search' | 'hash'>): void {
  const { pathname, search, hash } = location;
  if (pathname !== BASENAME && !pathname.startsWith(BASENAME + '/')) return;
  saveReturnPath((pathname.slice(BASENAME.length) || '/') + search + hash);
}

/** Read and forget the saved path. Always returns somewhere safe to go. */
export function takeReturnPath(): string {
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: nothing was saved.
  }
  return safeReturnPath(stored) ?? '/';
}
