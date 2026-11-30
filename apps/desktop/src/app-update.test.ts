import { describe, expect, it, vi } from 'vitest';
import { appStartMarker, createAppUpdater, type AppUpdaterDeps } from './app-update';

const deps = (over: Partial<AppUpdaterDeps> = {}): AppUpdaterDeps => ({
  offer: () => '0.1.16',
  run: vi.fn(async () => {}),
  exit: vi.fn(),
  failed: vi.fn(),
  log: vi.fn(),
  ...over,
});

describe('createAppUpdater (the tray item, Codex #737)', () => {
  it('a second click while the first update downloads does nothing', async () => {
    let finish: () => void = () => {};
    const d = deps({ run: vi.fn(() => new Promise<void>((done) => { finish = done; })) });
    const update = createAppUpdater(d);
    const first = update();
    await update();
    expect(d.run).toHaveBeenCalledTimes(1);
    finish();
    await first;
    expect(d.exit).toHaveBeenCalledTimes(1);
    await update();
    expect(d.run).toHaveBeenCalledTimes(1);
  });

  it('after a failure the person is told, and can try again', async () => {
    const run = vi.fn(async () => { throw new Error('Not enough free disk space'); });
    const d = deps({ run });
    const update = createAppUpdater(d);
    await update();
    expect(d.failed).toHaveBeenCalledWith('0.1.16', 'Not enough free disk space');
    expect(d.exit).not.toHaveBeenCalled();
    await update();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('with nothing on offer there is nothing to run', async () => {
    const d = deps({ offer: () => null });
    await createAppUpdater(d)();
    expect(d.run).not.toHaveBeenCalled();
  });
});

describe('appStartMarker (Codex #737)', () => {
  it('marks nothing until the window has loaded a page, and marks once', () => {
    const mark = vi.fn(() => true);
    const m = appStartMarker(mark, () => {});
    // A failed load never calls loaded(), so the helper keeps waiting and then rolls back.
    expect(mark).not.toHaveBeenCalled();
    m.loaded();
    m.loaded();
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it('a mark that throws is logged, not thrown', () => {
    const log = vi.fn();
    appStartMarker(() => { throw new Error('disk full'); }, log).loaded();
    expect(String(log.mock.calls[0]![0])).toContain('disk full');
  });
});
