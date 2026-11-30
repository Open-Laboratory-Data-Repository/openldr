import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/i18n';

vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return { ...actual, fetchSiteHealthOne: vi.fn() };
});
import * as api from '@/api';
import { SiteReportSheet } from './SiteReportSheet';

const report = {
  reportedAt: '2026-11-30T10:00:00.000Z',
  version: '0.1.15',
  installKind: 'desktop',
  intervalMinutes: 15,
  bundles: Array.from({ length: 30 }, (_, i) => ({ id: i === 0 ? 'lab-bench' : `plugin-${i}`, version: i === 0 ? '0.6.7' : '1.0.0', type: 'plugin', status: 'enabled' })),
  sync: {
    mode: 'bidirectional',
    push: { lastSuccessAt: '2026-11-30T09:59:00.000Z', lastErrorAt: null, lastError: null, lastOkAt: null },
    pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T09:58:00.000Z', lastError: 'central responded 503', lastOkAt: null },
    pendingPush: 3,
    oldestPendingAt: '2026-11-30T09:00:00.000Z',
    quarantined: 1,
    divergences: 0,
  },
  diskFreeBytes: 12_500_000_000,
};

// As central sends them for `report`: one rule, worked out by site-health.ts (Codex #599).
const directions = { push: { failed: false, workedAt: '2026-11-30T09:59:00.000Z' }, pull: { failed: true, workedAt: null } };

beforeEach(() => vi.clearAllMocks());

describe('SiteReportSheet', () => {
  it('shows the report: version, kind, sync state, free disk, and a plugin row', async () => {
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: 'Northern Lab', status: 'active', health: 'warning', receivedAt: '2026-11-30T10:00:00.000Z', report, directions });
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    expect(await screen.findByText('0.1.15')).toBeTruthy();
    expect(api.fetchSiteHealthOne).toHaveBeenCalledWith('lab-north');
    expect(screen.getByText('Desktop app')).toBeTruthy();
    expect(screen.getByText('Needs a look')).toBeTruthy();
    expect(screen.getByText(/central responded 503/)).toBeTruthy();
    expect(screen.getByText('11.6 GB')).toBeTruthy();
    expect(screen.getByText('lab-bench')).toBeTruthy();
    expect(screen.getByText('0.6.7')).toBeTruthy();
  });

  it('shows when it reported and how old the oldest waiting record is, as relative times', async () => {
    const now = Date.now();
    const r = { ...report, sync: { ...report.sync, oldestPendingAt: new Date(now - 2 * 3_600_000).toISOString() } };
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: new Date(now - 5 * 60_000).toISOString(), report: r, directions });
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    expect(await screen.findByText(/5 minutes ago/)).toBeTruthy();
    expect(screen.getByText(/3, oldest about 2 hours old/)).toBeTruthy();
  });

  it('says when each direction last worked instead of Never, and shows an error only while it is the latest', async () => {
    const now = Date.now();
    const ago = (m: number) => new Date(now - m * 60_000).toISOString();
    const r = {
      ...report,
      sync: {
        ...report.sync,
        // Push: quiet cycles finish fine, no records moved.
        push: { lastSuccessAt: null, lastErrorAt: null, lastError: null, lastOkAt: ago(2) },
        // Pull: failed 10 minutes ago, then a cycle finished fine 5 minutes ago.
        pull: { lastSuccessAt: null, lastErrorAt: ago(10), lastError: 'central responded 403', lastOkAt: ago(5) },
      },
    };
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: ago(1), report: r, directions: { push: { failed: false, workedAt: ago(2) }, pull: { failed: false, workedAt: ago(5) } } });
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    expect(await screen.findByText('Worked 2 minutes ago')).toBeTruthy();
    expect(screen.getByText('Worked 5 minutes ago')).toBeTruthy();
    expect(screen.queryByText(/403/)).toBeNull();
    expect(screen.queryByText('Never')).toBeNull();
  });

  it("shows central's outcome, not its own reading of the times (a tie inside one millisecond)", async () => {
    const r = { ...report, sync: { ...report.sync, pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T10:00:00.123999Z', lastError: 'late 403', lastOkAt: '2026-11-30T10:00:00.123001Z' } } };
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'warning', receivedAt: '2026-11-30T10:01:00.000Z', report: r,
      directions: { push: directions.push, pull: { failed: true, workedAt: '2026-11-30T10:00:00.123001Z' } } });
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    expect(await screen.findByText(/late 403/)).toBeTruthy();
  });

  it('says Not run yet for a direction that has not finished a cycle', async () => {
    const r = { ...report, sync: { ...report.sync, push: { lastSuccessAt: null, lastErrorAt: null, lastError: null, lastOkAt: null } } };
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: new Date().toISOString(), report: r, directions: { push: { failed: false, workedAt: null }, pull: directions.pull } });
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    expect(await screen.findByText('Not run yet')).toBeTruthy();
  });

  it('pages the plugins table', async () => {
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: '2026-11-30T10:00:00.000Z', report, directions });
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    await screen.findByText('lab-bench');
    // 30 bundles, 25 to a page by default: the last ones are on page 2.
    expect(screen.queryByText('plugin-29')).toBeNull();
    expect(screen.getByText(/of 30/)).toBeTruthy();
  });

  it('shows the empty state for a site that has not reported', async () => {
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-south', name: null, status: 'active', health: 'never', receivedAt: null, report: null, directions: null });
    render(<SiteReportSheet siteId="lab-south" open onOpenChange={() => {}} />);
    expect(await screen.findByText('This site has not reported yet.')).toBeTruthy();
  });

  it('tells an unreadable stored report apart from a site that never reported', async () => {
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-south', name: null, status: 'active', health: 'never', receivedAt: '2026-11-30T10:00:00.000Z', report: null, directions: null });
    render(<SiteReportSheet siteId="lab-south" open onOpenChange={() => {}} />);
    expect(await screen.findByText('The last report could not be read. The next one replaces it.')).toBeTruthy();
    expect(screen.queryByText('This site has not reported yet.')).toBeNull();
    // When it arrived stays visible.
    expect(screen.getByText(/Reported/)).toBeTruthy();
    expect(screen.getByText(new RegExp(new Date('2026-11-30T10:00:00.000Z').toLocaleString().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
  });

  it('says so when the report cannot load', async () => {
    (api.fetchSiteHealthOne as any).mockRejectedValue(new Error('500'));
    render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
    expect(await screen.findByText('Could not load the report.')).toBeTruthy();
  });
});
