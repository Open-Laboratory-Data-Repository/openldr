import { describe, it, expect, vi } from 'vitest';
import { updateAfterStop, type UpdateAfterStopDeps } from './update-after-stop.js';

const deps = (over: Partial<UpdateAfterStopDeps> = {}): UpdateAfterStopDeps => ({
  run: vi.fn(async () => {}),
  restart: vi.fn(),
  print: vi.fn(),
  recordFailure: vi.fn(),
  ...over,
});
const base = {
  version: '0.1.16', installKind: 'launcher' as const, dataDir: '/data', system: 'linux-x64' as const, platform: 'linux' as const,
  standaloneDir: '/opt/openldr-desktop/resources/app/apps/standalone', argv: ['start', '--data-dir', '/data', '--port', '3000'], pid: 77,
};

describe('updateAfterStop (a launcher on its own, central management slice 4)', () => {
  it('runs the update with the launcher as both start and stop command, restarting with the same arguments', async () => {
    const d = deps();
    expect(await updateAfterStop(d, base)).toBe('updating');
    expect(d.run).toHaveBeenCalledWith(expect.objectContaining({
      version: '0.1.16', dataDir: '/data', installRoot: '/opt/openldr-desktop', appPid: 77, appOnly: false,
      markerRel: 'resources/openldr-release.json',
      start: { command: '/opt/openldr-desktop/openldr-standalone', args: ['start', '--data-dir', '/data', '--port', '3000'] },
      stop: '/opt/openldr-desktop/openldr-standalone',
      helperDir: '/opt/openldr-desktop/resources/app/apps/desktop/update',
    }));
    expect(d.restart).not.toHaveBeenCalled();
  });

  it('an update that cannot run starts OpenLDR again, with the reason printed', async () => {
    const d = deps({ run: vi.fn(async () => { throw new Error('Not enough free disk space for a copy of the database'); }) });
    expect(await updateAfterStop(d, base)).toBe('restarted');
    expect(d.restart).toHaveBeenCalledWith(['start', '--data-dir', '/data', '--port', '3000']);
    expect(String((d.print as ReturnType<typeof vi.fn>).mock.calls[0]![0])).toContain('Not enough free disk space');
  });

  it('the desktop app runs its own update, so the launcher leaves it alone', async () => {
    const d = deps();
    expect(await updateAfterStop(d, { ...base, installKind: 'desktop' })).toBe('desktop');
    expect(d.run).not.toHaveBeenCalled();
  });

  it('a system no release is built for records the failure, then starts OpenLDR again (Codex #731)', async () => {
    const d = deps();
    expect(await updateAfterStop(d, { ...base, system: null })).toBe('restarted');
    expect(d.run).not.toHaveBeenCalled();
    expect(d.recordFailure).toHaveBeenCalledWith('/data', '0.1.16', expect.stringContaining('cannot update itself on this system'));
    expect(d.restart).toHaveBeenCalled();
  });
});
