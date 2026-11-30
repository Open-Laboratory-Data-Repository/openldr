import { describe, expect, it } from 'vitest';
import type { PinnedServer, ServerCertificate } from './cert-trust';
import type { Screen } from './controller';
import { RemoteController, STUDIO_LOAD_TRIES, type RemoteDeps } from './remote-controller';
import type { Settings } from './settings';
import { STRINGS } from './strings';

const FP_A = Array.from({ length: 32 }, () => 'AA').join(':');
const FP_B = Array.from({ length: 32 }, () => 'BB').join(':');
const ADDRESS = 'https://labpc:3443/studio/';

type Probe = 'ok' | 'no-answer' | 'untrusted';

/** Lets every pending promise and immediate run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
}

interface Options {
  settings?: Settings;
  /** Answers to probe, in order. The last one repeats. */
  probes?: Probe[];
  /** A probe of its own, for a test that holds it open. */
  probe?: (address: string, pin: PinnedServer | undefined) => Promise<Probe>;
  /** True when this process is one the app started again by itself. */
  relaunched?: boolean;
  certificate?: ServerCertificate;
  /** Makes saveSettings throw while it is true. */
  saveFails?: { now: boolean };
  /** Slice 4: what the server says its version is. */
  serverVersion?: string | null;
  /** Slice 4: a version check of its own, for a test that holds one open. */
  serverVersionCall?: (address: string) => Promise<string | null>;
}

function harness(o: Options = {}) {
  let settings: Settings = o.settings ?? { startAtSignIn: false };
  const screens: Screen[] = [];
  const pins: Array<PinnedServer | undefined> = [];
  const probed: string[] = [];
  /** The pin each probe was run with. */
  const probePins: Array<PinnedServer | undefined> = [];
  let relaunches = 0;
  const read: Array<[string, number]> = [];
  const exits: number[] = [];
  const logs: string[] = [];
  const saves: Settings[] = [];
  /** Waits the controller is in. A test lets one go by calling tick(). */
  const sleeps: Array<() => void> = [];
  const answers = [...(o.probes ?? ['ok'])];
  const offers: Array<string | null> = [];
  const deps: RemoteDeps = {
    probe: o.probe ?? (async (address, pin) => {
      probed.push(address);
      probePins.push(pin);
      return answers.length > 1 ? (answers.shift() as Probe) : (answers[0] as Probe);
    }),
    readCertificate: async (host, port) => {
      read.push([host, port]);
      return o.certificate ?? { ok: true, fingerprint: FP_A };
    },
    pin: (server) => void pins.push(server),
    relaunch: () => void relaunches++,
    ...(o.relaunched ? { relaunched: true } : {}),
    loadSettings: () => ({ ...settings }),
    saveSettings: (s) => {
      if (o.saveFails?.now) throw new Error('disk full');
      settings = { ...s };
      saves.push({ ...s });
    },
    show: (screen) => void screens.push(screen),
    sleep: () => new Promise<void>((done) => void sleeps.push(done)),
    exit: (code) => void exits.push(code),
    log: (line) => void logs.push(line),
    strings: STRINGS.en,
    pollMs: 10_000,
    ownVersion: '0.1.15',
    serverVersion: o.serverVersionCall ?? (async () => (o.serverVersion === undefined ? '0.1.15' : o.serverVersion)),
    offerUpdate: (v) => void offers.push(v),
  };
  const controller = new RemoteController(deps);
  /** Lets every wait that is open now end, as a clock moving on by one poll would. */
  const tick = async (): Promise<void> => {
    for (const done of sleeps.splice(0)) done();
    await settle();
  };
  return { controller, screens, pins, probed, probePins, read, exits, logs, saves, sleeps, tick, offers, settings: () => settings, last: () => screens.at(-1), relaunches: () => relaunches };
}

const saved = (fingerprint?: string): Settings => ({ startAtSignIn: false, mode: 'connect', server: { address: ADDRESS, ...(fingerprint ? { fingerprint } : {}) } });

describe('RemoteController, connecting for the first time', () => {
  it('with no saved server, shows the connect screen', async () => {
    const h = harness();
    await h.controller.start();
    expect(h.screens).toEqual([{ screen: 'connect' }]);
    expect(h.probed).toEqual([]);
    expect(h.controller.address()).toBeUndefined();
  });

  it('offers Back on the connect screen only while no mode is saved', async () => {
    const fresh = harness();
    await fresh.controller.start();
    expect(fresh.last()).toEqual({ screen: 'connect' });
    const chosen = harness({ settings: { startAtSignIn: false, mode: 'connect' } });
    await chosen.controller.start();
    expect(chosen.last()).toEqual({ screen: 'connect', fixed: true });
  });

  it.each([
    ['http://labpc', 'not-https'],
    ['', 'empty'],
    ['lab pc', 'unreadable'],
  ] as const)('shows the problem and keeps the text when %j is refused', async (typed, problem) => {
    const h = harness();
    await h.controller.connect(typed);
    expect(h.last()).toEqual({ screen: 'connect', value: typed, problem });
    expect(h.probed).toEqual([]);
    expect(h.saves).toEqual([]);
  });

  it('connects without a question when Electron already trusts the certificate', async () => {
    const h = harness({ probes: ['ok'] });
    await h.controller.connect('LabPC:3443');
    expect(h.screens).toEqual([{ screen: 'studio', address: ADDRESS }]);
    expect(h.read).toEqual([]);
    expect(h.settings().server).toEqual({ address: ADDRESS });
    expect(h.controller.address()).toBe(ADDRESS);
    expect(h.probed).toEqual([ADDRESS]);
  });

  it('never reads a certificate for the http address on this PC', async () => {
    const h = harness({ probes: ['ok'] });
    await h.controller.connect('http://127.0.0.1:3000');
    expect(h.read).toEqual([]);
    expect(h.last()).toEqual({ screen: 'studio', address: 'http://127.0.0.1:3000/studio/' });
    const off = harness({ probes: ['no-answer'] });
    await off.controller.connect('http://127.0.0.1:3000');
    expect(off.read).toEqual([]);
    expect(off.last()).toEqual({ screen: 'connect', value: 'http://127.0.0.1:3000', problem: 'no-answer' });
  });

  it('says nothing answered when the probe gets no answer, and saves nothing', async () => {
    const h = harness({ probes: ['no-answer'] });
    await h.controller.connect('labpc:3443');
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443', problem: 'no-answer' });
    expect(h.settings().server).toBeUndefined();
  });

  it('says nothing answered when the certificate cannot be read', async () => {
    const h = harness({ probes: ['untrusted'], certificate: { ok: false } });
    await h.controller.connect('labpc:3443');
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443', problem: 'no-answer' });
  });

  it('asks about an untrusted certificate, then saves and pins it on yes', async () => {
    const h = harness({ probes: ['untrusted', 'ok'] });
    await h.controller.connect('labpc:3443');
    expect(h.last()).toEqual({ screen: 'certificate', address: ADDRESS, fingerprint: FP_A, changed: false });
    expect(h.read).toEqual([['labpc', 3443]]);
    // Nothing is saved or pinned before the person answers.
    expect(h.settings().server).toBeUndefined();
    expect(h.pins.filter(Boolean)).toEqual([]);
    await h.controller.trust(true);
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_A });
    // The first check ran with nothing accepted, the second with the certificate the person accepted.
    expect(h.probePins).toEqual([undefined, { host: 'labpc', fingerprint: FP_A }]);
    // The window's own pin is set once, when Studio is about to be shown.
    expect(h.pins).toEqual([{ host: 'labpc', fingerprint: FP_A }]);
  });

  it('goes back to the connect screen on no, and saves nothing', async () => {
    const h = harness({ probes: ['untrusted'] });
    await h.controller.connect('labpc:3443');
    await h.controller.trust(false);
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443' });
    expect(h.saves).toEqual([]);
    expect(h.pins.filter(Boolean)).toEqual([]);
  });

  it('gives up after one refused try and says the certificate could not be accepted', async () => {
    const h = harness({ probes: ['untrusted', 'untrusted'] });
    await h.controller.connect('labpc:3443');
    await h.controller.trust(true);
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443', problem: 'certificate' });
    expect(h.probed).toHaveLength(2);
    // The certificate the person accepted did not work, so it is not kept, and the window never got it.
    expect(h.settings().server).toBeUndefined();
    expect(h.pins).toEqual([]);
  });

  it('checks another server with nothing accepted, whatever was pinned for the last one', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    await h.controller.connect('other.example:3443');
    // The pin for labpc must play no part when another host is checked.
    const i = h.probed.indexOf('https://other.example:3443/studio/');
    expect(i).toBeGreaterThan(0);
    expect(h.probePins[i]).toBeUndefined();
  });

  it('answering the certificate screen twice does nothing the second time', async () => {
    const h = harness({ probes: ['untrusted', 'ok'] });
    await h.controller.connect('labpc:3443');
    await h.controller.trust(true);
    const before = h.screens.length;
    await h.controller.trust(true);
    await h.controller.trust(false);
    expect(h.screens).toHaveLength(before);
  });
});

describe('RemoteController, with a saved server', () => {
  it('pins it and shows Studio', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    expect(h.probePins).toEqual([{ host: 'labpc', fingerprint: FP_A }]);
    expect(h.pins).toEqual([{ host: 'labpc', fingerprint: FP_A }]);
    expect(h.screens).toEqual([{ screen: 'starting', note: 'checking' }, { screen: 'studio', address: ADDRESS }]);
    expect(h.controller.address()).toBe(ADDRESS);
  });

  it('pins nothing for a saved server with no fingerprint', async () => {
    const h = harness({ settings: saved(), probes: ['ok'] });
    await h.controller.start();
    expect(h.pins).toEqual([undefined]);
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
  });

  it('at start, shows the unreachable screen, then Studio once the server answers', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['no-answer', 'no-answer', 'ok'] });
    void h.controller.start();
    await settle();
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    await h.tick();
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    await h.tick();
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    expect(h.probed).toHaveLength(3);
    // The unreachable screen is shown once, not once per try.
    expect(h.screens.filter((s) => s.screen === 'unreachable')).toHaveLength(1);
  });

  it('asks again when the saved certificate no longer matches, and keeps the old one until yes', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['untrusted', 'ok'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    expect(h.last()).toEqual({ screen: 'certificate', address: ADDRESS, fingerprint: FP_B, changed: true });
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_A });
    // Studio has not been shown, so the window has no pin yet.
    expect(h.pins).toEqual([]);
    await h.controller.trust(true);
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_B });
    expect(h.probePins.at(-1)).toEqual({ host: 'labpc', fingerprint: FP_B });
    expect(h.pins).toEqual([{ host: 'labpc', fingerprint: FP_B }]);
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
  });

  it('keeps the old certificate when the person says no to a changed one', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['untrusted'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    await h.controller.trust(false);
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_A });
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    // Nothing is tried again by itself: a refused certificate is not a server that is off.
    await h.tick();
    expect(h.probed).toHaveLength(1);
  });

  it('does not loop when the saved certificate is refused but has not changed', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['untrusted'], certificate: { ok: true, fingerprint: FP_A } });
    await h.controller.start();
    expect(h.last()).toEqual({ screen: 'connect', value: ADDRESS, problem: 'certificate', fixed: true });
    await h.tick();
    expect(h.probed).toHaveLength(1);
  });

  it('asks about a certificate that was trusted by the system before and is not now', async () => {
    const h = harness({ settings: saved(), probes: ['untrusted'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    expect(h.last()).toEqual({ screen: 'connect', value: ADDRESS, problem: 'certificate', fixed: true });
  });

  it('runs no probe while Studio is shown', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    for (let i = 0; i < 10; i++) await h.tick();
    expect(h.probed).toHaveLength(1);
    expect(h.sleeps).toHaveLength(0);
    expect(h.screens.filter((s) => s.screen === 'studio')).toHaveLength(1);
  });

  it('studioFailed shows the unreachable screen and brings Studio back when the server answers', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok', 'no-answer', 'ok'] });
    await h.controller.start();
    void h.controller.studioFailed();
    await settle();
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    expect(h.controller.address()).toBeUndefined();
    await h.tick();
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    await h.tick();
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
  });

  it('stops after three failed Studio loads in a row while the server answers', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    for (let i = 1; i < STUDIO_LOAD_TRIES; i++) {
      void h.controller.studioFailed();
      await settle();
      await h.tick();
      expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    }
    await h.controller.studioFailed();
    expect(h.last()).toEqual({ screen: 'error', message: STRINGS.en.studioWillNotLoad });
    // It has stopped. Nothing more is tried by itself.
    const probes = h.probed.length;
    await h.tick();
    expect(h.probed).toHaveLength(probes);
  });

  it('a Studio page that loads resets the count of failed loads', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    for (let round = 0; round < STUDIO_LOAD_TRIES * 2; round++) {
      void h.controller.studioFailed();
      await settle();
      await h.tick();
      expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
      h.controller.studioLoaded();
    }
    expect(h.screens.some((s) => s.screen === 'error')).toBe(false);
  });

  it('retry tries at once, from the unreachable screen and from the error screen', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['no-answer', 'ok'] });
    void h.controller.start();
    await settle();
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    await h.controller.retry();
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    // The wait the first try was in must not act when it ends.
    const count = h.screens.length;
    await h.tick();
    expect(h.screens).toHaveLength(count);
  });

  it('ignores a probe answer that comes back after the server was changed', async () => {
    let release: (answer: Probe) => void = () => {};
    const h = harness({ settings: saved(FP_A), probe: () => new Promise<Probe>((done) => { release = done; }) });
    void h.controller.start();
    await settle();
    h.controller.changeServer();
    expect(h.last()).toEqual({ screen: 'connect', value: ADDRESS, fixed: true });
    release('ok');
    await settle();
    expect(h.last()).toEqual({ screen: 'connect', value: ADDRESS, fixed: true });
    expect(h.controller.address()).toBeUndefined();
  });

  it('changeServer forgets the server and its pin, and fills the old address in', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    h.controller.changeServer();
    expect(h.settings().server).toBeUndefined();
    expect(h.settings().mode).toBe('connect');
    expect(h.pins.at(-1)).toBeUndefined();
    expect(h.last()).toEqual({ screen: 'connect', value: ADDRESS, fixed: true });
    expect(h.controller.address()).toBeUndefined();
  });

  it('quit exits with 0 and stops any waiting', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['no-answer'] });
    void h.controller.start();
    await settle();
    await h.controller.quit();
    expect(h.exits).toEqual([0]);
    const count = h.screens.length;
    const probes = h.probed.length;
    await h.tick();
    expect(h.screens).toHaveLength(count);
    expect(h.probed).toHaveLength(probes);
  });

  it('never gives a bridge address or a data folder', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    expect(h.controller.bridgeAddress()).toBeUndefined();
    expect(h.controller.dataDir()).toBeUndefined();
  });

  it('records connect as the mode with the first server it saves, and not before', async () => {
    // Until a server works, the person can still go back to the choice of mode.
    const h = harness({ probes: ['no-answer', 'ok'] });
    await h.controller.start();
    await h.controller.connect('labpc:3443');
    expect(h.settings().mode).toBeUndefined();
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443', problem: 'no-answer' });
    await h.controller.connect('labpc:3443');
    expect(h.settings()).toEqual({ startAtSignIn: false, mode: 'connect', server: { address: ADDRESS } });
    // Forgetting the server later keeps the mode.
    h.controller.changeServer();
    expect(h.settings().mode).toBe('connect');
  });

  it('keeps every other setting when it saves the server', async () => {
    const h = harness({ settings: { startAtSignIn: true, window: { width: 900, height: 700 }, mode: 'connect', lock: { salt: 'ab', hash: 'cd' } }, probes: ['ok'] });
    await h.controller.connect('labpc:3443');
    expect(h.settings()).toEqual({ startAtSignIn: true, window: { width: 900, height: 700 }, mode: 'connect', lock: { salt: 'ab', hash: 'cd' }, server: { address: ADDRESS } });
  });

  it('saves nothing when the person quits while the accepted certificate is still being checked', async () => {
    let calls = 0;
    let release: (answer: Probe) => void = () => {};
    const h = harness({ probe: () => (++calls === 1 ? Promise.resolve('untrusted' as Probe) : new Promise<Probe>((done) => { release = done; })) });
    await h.controller.connect('labpc:3443');
    void h.controller.trust(true);
    await settle();
    // The check is on its way. Nothing is on disk yet.
    expect(h.saves).toEqual([]);
    await h.controller.quit();
    release('ok');
    await settle();
    expect(h.saves).toEqual([]);
    expect(h.settings().server).toBeUndefined();
    expect(h.screens.some((x) => x.screen === 'studio')).toBe(false);
  });

  it('keeps the server it had when a certificate accepted for another server does not work', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok', 'untrusted', 'untrusted'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    await h.controller.connect('other.example:3443');
    await h.controller.trust(true);
    expect(h.last()).toEqual({ screen: 'connect', value: 'other.example:3443', problem: 'certificate', fixed: true });
    // The earlier server and its certificate are untouched, and the window's pin never moved.
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_A });
    expect(h.pins).toEqual([{ host: 'labpc', fingerprint: FP_A }]);
    expect(h.probePins.at(-1)).toEqual({ host: 'other.example', fingerprint: FP_B });
  });

  it('keeps the old certificate when a changed one was accepted and then did not work', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['untrusted', 'untrusted'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    await h.controller.trust(true);
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_A });
    expect(h.pins).toEqual([]);
  });

  it('says so when the server cannot be saved, drops the pin, and works on the next try', async () => {
    const saveFails = { now: true };
    const h = harness({ probes: ['untrusted', 'ok', 'untrusted', 'ok'], saveFails });
    await h.controller.connect('labpc:3443');
    await h.controller.trust(true);
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443', problem: 'not-saved' });
    expect(h.pins).toEqual([]);
    expect(h.controller.address()).toBeUndefined();
    expect(h.logs.join(' ')).toContain('disk full');
    saveFails.now = false;
    await h.controller.connect('labpc:3443');
    await h.controller.trust(true);
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_A });
  });

  it('says so when a trusted server cannot be saved', async () => {
    const h = harness({ probes: ['ok'], saveFails: { now: true } });
    await h.controller.connect('labpc:3443');
    expect(h.last()).toEqual({ screen: 'connect', value: 'labpc:3443', problem: 'not-saved' });
    expect(h.controller.address()).toBeUndefined();
  });

  it('still shows the connect screen when forgetting the server cannot be saved', async () => {
    const saveFails = { now: false };
    const h = harness({ settings: saved(FP_A), probes: ['ok'], saveFails });
    await h.controller.start();
    saveFails.now = true;
    h.controller.changeServer();
    expect(h.last()).toEqual({ screen: 'connect', value: ADDRESS, problem: 'not-saved', fixed: true });
    expect(h.pins.at(-1)).toBeUndefined();
  });

  // Electron keeps its answer about a certificate until the app ends. So the window can hold a
  // refusal from before the person accepted a certificate, and only a new process forgets it.
  it('starts the app again when the window refuses a certificate that a fresh check accepts', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    await h.controller.studioFailed('certificate');
    expect(h.relaunches()).toBe(1);
    expect(h.probePins.at(-1)).toEqual({ host: 'labpc', fingerprint: FP_A });
    // It shows nothing more and counts no failed load: the new process takes over.
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
  });

  it('does not start again a second time, and goes on as for any failed load', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'], relaunched: true });
    await h.controller.start();
    void h.controller.studioFailed('certificate');
    await settle();
    expect(h.relaunches()).toBe(0);
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
  });

  it('does not start again when a fresh check refuses the certificate too', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok', 'untrusted'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    void h.controller.studioFailed('certificate');
    await settle();
    expect(h.relaunches()).toBe(0);
    expect(h.last()).toEqual({ screen: 'unreachable', address: ADDRESS });
    // After the wait it finds the changed certificate and asks.
    await h.tick();
    expect(h.last()).toEqual({ screen: 'certificate', address: ADDRESS, fingerprint: FP_B, changed: true });
  });

  it('does not start again for a failed load that is not about the certificate', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    void h.controller.studioFailed();
    await settle();
    expect(h.relaunches()).toBe(0);
    expect(h.probed).toHaveLength(1);
  });
});

// Electron keeps a yes as well as a no. Once the window has shown Studio with a certificate
// accepted, that certificate stays accepted in the window until the app ends, whatever the pin is
// set to afterwards. So an acceptance that is withdrawn or replaced needs a new process before
// Studio is shown again.
describe('RemoteController, an accepted certificate that is withdrawn or replaced', () => {
  it('starts the app again before Studio is shown from another server', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'] });
    await h.controller.start();
    expect(h.last()).toEqual({ screen: 'studio', address: ADDRESS });
    h.controller.changeServer();
    expect(h.relaunches()).toBe(0);
    await h.controller.connect('https://other:3443');
    // The new server is saved, so the new process goes straight to it.
    expect(h.settings().server).toEqual({ address: 'https://other:3443/studio/' });
    expect(h.relaunches()).toBe(1);
    expect(h.screens.filter((x) => x.screen === 'studio')).toEqual([{ screen: 'studio', address: ADDRESS }]);
    expect(h.controller.address()).toBeUndefined();
  });

  it('starts the app again when a changed certificate is accepted while the app runs', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok', 'untrusted', 'untrusted', 'ok'], certificate: { ok: true, fingerprint: FP_B } });
    await h.controller.start();
    void h.controller.studioFailed('certificate');
    await settle();
    await h.tick();
    expect(h.last()).toEqual({ screen: 'certificate', address: ADDRESS, fingerprint: FP_B, changed: true });
    await h.controller.trust(true);
    expect(h.settings().server).toEqual({ address: ADDRESS, fingerprint: FP_B });
    expect(h.relaunches()).toBe(1);
    expect(h.screens.filter((x) => x.screen === 'studio')).toHaveLength(1);
  });

  it('needs no new start to come back to the same server with the same certificate', async () => {
    // The system does not trust this server: only a check with the accepted certificate passes.
    const h = harness({ settings: saved(FP_A), probe: async (_address, pin) => (pin === undefined ? 'untrusted' : 'ok') });
    await h.controller.start();
    void h.controller.studioFailed();
    await settle();
    await h.tick();
    expect(h.screens.filter((x) => x.screen === 'studio')).toHaveLength(2);
    h.controller.changeServer();
    await h.controller.connect(ADDRESS);
    await h.controller.trust(true);
    expect(h.screens.filter((x) => x.screen === 'studio')).toHaveLength(3);
    expect(h.relaunches()).toBe(0);
  });

  it('needs no new start when no certificate was accepted in this run', async () => {
    const h = harness({ settings: saved(), probes: ['ok'] });
    await h.controller.start();
    h.controller.changeServer();
    await h.controller.connect('https://other:3443');
    expect(h.relaunches()).toBe(0);
    expect(h.last()).toEqual({ screen: 'studio', address: 'https://other:3443/studio/' });
  });

  it('starts again even in a process the app already started again', async () => {
    const h = harness({ settings: saved(FP_A), probes: ['ok'], relaunched: true });
    await h.controller.start();
    h.controller.changeServer();
    await h.controller.connect('https://other:3443');
    expect(h.relaunches()).toBe(1);
  });
});

// Central management slice 4: in connect mode the app updates itself, and only when asked.
describe('RemoteController and a newer server', () => {
  const saved: Settings = { startAtSignIn: false, mode: 'connect', server: { address: 'https://labpc:3443/studio/' } };

  it('offers an update once Studio shows from a server that runs a newer version', async () => {
    const h = harness({ settings: saved, serverVersion: '0.1.16' });
    await h.controller.start();
    await settle();
    expect(h.offers).toEqual(['0.1.16']);
    expect(h.controller.updateOffer()).toBe('0.1.16');
  });

  it('offers nothing when the server runs the same or an older version, or does not say', async () => {
    for (const v of ['0.1.15', '0.1.14', null, 'latest']) {
      const h = harness({ settings: saved, serverVersion: v });
      await h.controller.start();
      await settle();
      expect(h.controller.updateOffer()).toBeNull();
      expect(h.offers.every((o) => o === null)).toBe(true);
    }
  });

  it('clears the offer when the person changes server (Codex #737)', async () => {
    const h = harness({ settings: saved, serverVersion: '0.1.16' });
    await h.controller.start();
    await settle();
    h.controller.changeServer();
    expect(h.controller.updateOffer()).toBeNull();
    expect(h.offers.at(-1)).toBeNull();
  });

  it('drops a slow answer from the old server, so it cannot replace the new server\'s offer (Codex #737)', async () => {
    let answerA: (v: string | null) => void = () => {};
    const h = harness({
      settings: saved,
      serverVersionCall: (address) => (address.includes('labpc')
        ? new Promise<string | null>((done) => { answerA = done; })
        : Promise.resolve('0.1.17')),
    });
    await h.controller.start();
    await settle();
    h.controller.changeServer();
    await h.controller.connect('https://other:3443');
    await settle();
    expect(h.controller.updateOffer()).toBe('0.1.17');
    answerA('0.1.16');
    await settle();
    expect(h.controller.updateOffer()).toBe('0.1.17');
    expect(h.offers.at(-1)).toBe('0.1.17');
  });
});
