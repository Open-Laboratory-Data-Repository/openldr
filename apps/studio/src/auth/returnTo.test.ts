import { describe, expect, it } from 'vitest';
import { browserSigninState, returnPathFromState, safeReturnPath, signinState } from './returnTo';

describe('safeReturnPath', () => {
  it('keeps an internal path with its query and hash', () => {
    expect(safeReturnPath('/settings/sites?tab=users#site-a')).toBe('/settings/sites?tab=users#site-a');
  });

  it.each([
    ['external URL', 'https://evil.example/studio'],
    ['protocol-relative', '//evil.example/x'],
    ['backslash', '/\\evil.example'],
    ['no leading slash', 'settings/sites'],
    ['control character', '/settings\n/sites'],
    ['dot segment', '/settings/../auth/callback'],
    ['single dot segment', '/./settings'],
    ['encoded dot segment', '/settings/%2e%2e/admin'],
    ['the callback itself', '/auth/callback?code=x'],
    ['the callback with a trailing slash', '/auth/callback/'],
    ['the callback in capitals', '/Auth/Callback'],
    ['the callback percent-encoded', '/auth/%63allback'],
    ['a malformed escape', '/settings/%zz'],
    ['empty', ''],
    ['too long', '/' + 'a'.repeat(2048)],
    ['not a string', 42],
  ])('refuses %s', (_name, value) => {
    expect(safeReturnPath(value)).toBeNull();
  });
});

describe('sign-in state', () => {
  it('carries a direct link, and nothing for the start page', () => {
    expect(signinState('/settings/sites?a=1#b')).toEqual({ returnTo: '/settings/sites?a=1#b' });
    expect(signinState('/')).toBeUndefined();
    expect(signinState('//evil.example')).toBeUndefined();
  });

  it('strips the /studio basename from a browser location and ignores paths outside it', () => {
    expect(browserSigninState({ pathname: '/studio/settings/sites', search: '?a=1', hash: '#b' }))
      .toEqual({ returnTo: '/settings/sites?a=1#b' });
    expect(browserSigninState({ pathname: '/studio', search: '', hash: '' })).toBeUndefined();
    expect(browserSigninState({ pathname: '/api/me', search: '', hash: '' })).toBeUndefined();
    expect(browserSigninState({ pathname: '/studiox/a', search: '', hash: '' })).toBeUndefined();
  });

  it('the callback follows only a safe returnTo from its own request state', () => {
    expect(returnPathFromState({ returnTo: '/settings/sites' })).toBe('/settings/sites');
    expect(returnPathFromState({ returnTo: 'https://evil.example' })).toBe('/');
    expect(returnPathFromState({ returnTo: '/auth/callback/' })).toBe('/');
    expect(returnPathFromState(undefined)).toBe('/');
    expect(returnPathFromState('/settings/sites')).toBe('/');
  });
});
