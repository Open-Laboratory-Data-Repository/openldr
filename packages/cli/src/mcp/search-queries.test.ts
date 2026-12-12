import { describe, expect, it, vi } from 'vitest';

// Built like command-list.test.ts: the real command list must build with no server and no database settings. The config loader and
// the context builders throw here, so a call to any of them fails the command.
const throwers = vi.hoisted(() => ({
  loadConfig: vi.fn(() => { throw new Error('loadConfig called'); }),
  createAppContext: vi.fn(() => { throw new Error('createAppContext called'); }),
  createDbContext: vi.fn(() => { throw new Error('createDbContext called'); }),
}));
vi.mock('@openldr/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openldr/config')>()),
  loadConfig: throwers.loadConfig,
}));
vi.mock('@openldr/bootstrap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openldr/bootstrap')>()),
  createAppContext: throwers.createAppContext,
  createDbContext: throwers.createDbContext,
}));

import { buildProgram } from '../program';
import { listCommands } from '../command-list';
import { searchCommands } from './tools';

// Ordinary phrases a person or a small model types, each with the command it must find. The first
// two are what Gemma typed in checklist row C1 on 2026-12-12; the old search answered with nothing,
// then with four commands that did not include `user create`.
const QUERIES: [query: string, command: string][] = [
  ['create user role', 'user create'],
  ['create a user', 'user create'],
  ['show all users', 'user list'],
  ['list users', 'user list'],
  ['check for an update', 'update check'],
  ['audit log', 'audit list'],
  ['list roles', 'roles list'],
  ['backup now', 'backup now'],
  ['new password for a user', 'sync job reset-password'],
];

describe('search on the real command list', () => {
  const rows = listCommands(buildProgram());
  it.each(QUERIES)('"%s" finds %s among the first three', (query, command) => {
    expect(searchCommands(rows, query, 'server').slice(0, 3).map((r) => r.path)).toContain(command);
  });
  it('still lists user create for "user role", after the commands with role in their name', () => {
    // Gemma's second try in row C1. The role commands fit it better, so they come first.
    expect(searchCommands(rows, 'user role', 'server').map((r) => r.path)).toContain('user create');
  });
  it('finds whoami from "who am i" where it is offered, on the laptop', () => {
    expect(searchCommands(rows, 'who am i', 'laptop')[0]!.path).toBe('whoami');
    // On the server whoami, health and user reset-password are not offered, so no query finds them.
    for (const q of ['who am i', 'health', 'user reset-password']) {
      expect(searchCommands(rows, q, 'server').map((r) => r.path)).not.toContain(q === 'who am i' ? 'whoami' : q);
    }
  });
  it('puts an exact command name first', () => {
    expect(searchCommands(rows, 'user create', 'server')[0]!.path).toBe('user create');
    expect(searchCommands(rows, 'roles list', 'server')[0]!.path).toBe('roles list');
  });
});
