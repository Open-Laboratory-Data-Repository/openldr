import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/i18n';
import type * as api from '@/api';
import type { CentralChangesView } from '@/api';
import { CentralChangesSheet } from './CentralChangesSheet';

const waiting: CentralChangesView = {
  revision: 3,
  receivedAt: '2026-11-30T11:00:00.000Z',
  state: 'waiting',
  result: null,
  steps: [
    { kind: 'plugin', id: 'lab-bench', from: '0.6.2', to: '0.6.7', capabilities: ['fhir:read', 'net:egress'], problem: null },
    { kind: 'pack', id: 'lab-profile', from: null, to: '0.1.0', capabilities: [], problem: 'lab-profile@0.1.0 was not found in any enabled registry' },
    { kind: 'setting', id: 'syncIntervalMinutes', from: '15', to: '30', problem: null },
    { kind: 'setting', id: 'updateCheckEnabled', from: 'on', to: 'off', problem: null },
  ],
};

describe('CentralChangesSheet', () => {
  it('says each change in plain words, with its permissions and any problem under it', () => {
    render(<CentralChangesSheet view={waiting} open onOpenChange={() => {}} />);
    expect(screen.getByText('Update lab-bench 0.6.2 to 0.6.7')).toBeTruthy();
    expect(screen.getByText('Permissions: fhir:read, net:egress')).toBeTruthy();
    expect(screen.getByText('Install lab-profile 0.1.0')).toBeTruthy();
    expect(screen.getByText('lab-profile@0.1.0 was not found in any enabled registry')).toBeTruthy();
    expect(screen.getByText('Set sync interval to 30 minutes')).toBeTruthy();
    expect(screen.getByText('Turn the update check off')).toBeTruthy();
  });

  it('a revision with nothing to change says so', () => {
    render(<CentralChangesSheet view={{ ...waiting, steps: [] }} open onOpenChange={() => {}} />);
    expect(screen.getByText(/already matches/)).toBeTruthy();
  });

  it('after an apply, each step shows done or failed with its error', () => {
    const failed: CentralChangesView = {
      ...waiting,
      state: 'failed',
      result: {
        revision: 3, outcome: 'failed', by: 'site-admin', at: '2026-11-30T12:00:00.000Z',
        steps: [
          { kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: true, error: null },
          { kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: false, error: 'not found' },
        ],
      },
    };
    render(<CentralChangesSheet view={failed} open onOpenChange={() => {}} />);
    expect(screen.getByText('plugin lab-bench 0.6.7: done')).toBeTruthy();
    expect(screen.getByText('pack lab-profile 0.1.0: failed: not found')).toBeTruthy();
  });
});

// Central management slice 4: an OpenLDR update in the plan.
describe('CentralChangesSheet and an OpenLDR update', () => {
  const update = (first: boolean): api.CentralChangeStep => ({ kind: 'openldr', id: 'openldr', from: '0.1.14', to: '0.1.16', first, problem: null });

  it('lists the update in the order the server sends: last, or first with the rest after the restart', () => {
    const last = render(<CentralChangesSheet view={{ ...waiting, steps: [...waiting.steps!, update(false)] }} open onOpenChange={() => {}} />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items.at(-1)).toBe('Update OpenLDR 0.1.14 to 0.1.16');
    last.unmount();
    render(<CentralChangesSheet view={{ ...waiting, steps: [update(true), ...waiting.steps!] }} open onOpenChange={() => {}} />);
    expect(screen.getAllByRole('listitem')[0]!.textContent).toBe('Update OpenLDR 0.1.14 to 0.1.16, then the rest after the restart');
  });

  it('while the update runs, says so', () => {
    render(<CentralChangesSheet view={{ ...waiting, state: 'updating', updatingTo: '0.1.16', steps: [] }} open onOpenChange={() => {}} />);
    expect(screen.getByText('OpenLDR is updating to 0.1.16. It restarts by itself. Sign in again in a few minutes.')).toBeTruthy();
  });

  it('after it, the update step names OpenLDR, done or failed with its error', () => {
    const done: CentralChangesView = {
      ...waiting, state: 'failed',
      result: { revision: 3, outcome: 'failed', by: 'site-admin', at: '2026-11-30T12:00:00.000Z', steps: [
        { kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: 'The update did not start.' },
      ] },
    };
    render(<CentralChangesSheet view={done} open onOpenChange={() => {}} />);
    expect(screen.getByText('OpenLDR 0.1.16: failed: The update did not start.')).toBeTruthy();
  });
});

