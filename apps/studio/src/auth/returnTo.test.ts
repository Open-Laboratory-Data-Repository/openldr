import { afterEach, describe, expect, it } from 'vitest';
import { safeReturnPath, saveBrowserLocation, saveReturnPath, takeReturnPath } from './returnTo';

afterEach(() => { sessionStorage.clear(); });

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
    ['the callback itself', '/auth/callback?code=x'],
    ['empty', ''],
    ['too long', '/' + 'a'.repeat(2048)],
    ['not a string', 42],
  ])('refuses %s', (_name, value) => {
    expect(safeReturnPath(value)).toBeNull();
  });
});

describe('save and take', () => {
  it('returns the saved path once, then the start page', () => {
    saveReturnPath('/settings/sites');
    expect(takeReturnPath()).toBe('/settings/sites');
    expect(takeReturnPath()).toBe('/');
  });

  it('a normal sign-in from the start page goes to the start page', () => {
    saveReturnPath('/');
    expect(takeReturnPath()).toBe('/');
  });

  it('an unsafe path is not stored, and a stored unsafe value is not followed', () => {
    saveReturnPath('//evil.example');
    expect(takeReturnPath()).toBe('/');
    sessionStorage.setItem('openldr.signinReturn', 'https://evil.example');
    expect(takeReturnPath()).toBe('/');
  });

  it('strips the /studio basename from a browser location and ignores paths outside it', () => {
    saveBrowserLocation({ pathname: '/studio/settings/sites', search: '?a=1', hash: '#b' });
    expect(takeReturnPath()).toBe('/settings/sites?a=1#b');
    saveBrowserLocation({ pathname: '/api/me', search: '', hash: '' });
    expect(takeReturnPath()).toBe('/');
  });
});
