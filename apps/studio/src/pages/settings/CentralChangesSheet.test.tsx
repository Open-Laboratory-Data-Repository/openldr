import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/i18n';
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
