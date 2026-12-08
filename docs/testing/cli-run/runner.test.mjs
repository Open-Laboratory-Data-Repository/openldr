import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const runSection = join(here, 'run-section.sh');
const runAll = join(here, 'run-all.sh');
const results = join(here, 'results.mjs');
const checklist = join(here, '..', 'computer-use-checklist.md');

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'cli-run-test-'));
  const home = join(root, 'cli-run');
  const cuTest = join(root, 'cu-test');
  mkdirSync(home);
  mkdirSync(cuTest);
  // Never start a real tester from a test: any claude or section run fails at once.
  const guard = join(root, 'no-claude.sh');
  writeFileSync(guard, '#!/bin/sh\necho "test guard: no real run" >&2\nexit 99\n');
  chmodSync(guard, 0o755);
  return {
    root, home, cuTest,
    env: { ...process.env, CLI_RUN_HOME: home, CU_TEST: cuTest, CLAUDE_BIN: guard, RUN_SECTION: guard },
  };
}

function printSection(letter, env) {
  const out = execFileSync('bash', [runSection, letter, '--print'], { env, encoding: 'utf8' });
  const [config, command, prompt] = out.split('\n---\n');
  return { config: JSON.parse(config), command, prompt };
}

function fakeOpenldr(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'openldr'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(dir, 'openldr'), 0o755);
}

function scoreRows(file, scores) {
  let md = readFileSync(file, 'utf8');
  for (const [id, score] of Object.entries(scores)) {
    md = md.replace(new RegExp(`^\\| ${id} \\|.*$`, 'm'), `| ${id} | | ${score} | MCP | |`);
  }
  writeFileSync(file, md);
}

test('section A with no install has the browsers and no openldr server', () => {
  const { env } = setup();
  const { config, prompt } = printSection('A', env);
  const names = Object.keys(config.mcpServers);
  assert.ok(names.includes('cu-browser'));
  assert.ok(names.includes('cu-browser-2'));
  assert.equal(names.filter((n) => n.startsWith('openldr')).length, 0);
  assert.match(prompt, /these rows, in order: A1, A2, A3, A4, A5, A6, A7, A9, A8\./);
  assert.match(prompt, /preflight/i);
  assert.doesNotMatch(prompt, /\{\{/);
});

test('the prompt leaves out the Dec 4 scores and notes', () => {
  const { env } = setup();
  const { prompt } = printSection('Y', env);
  assert.match(prompt, /\| ID \| Goal \| Pass when \| Needs \|\n/);
  assert.match(prompt, /Missing features are what these rows are for/);
  assert.doesNotMatch(prompt, /Claude|Codex|Query guide,/);
});

test('section R gets an MCP server for the site and for central', () => {
  const { env, cuTest } = setup();
  fakeOpenldr(join(cuTest, 'site'));
  fakeOpenldr(join(cuTest, 'central'));
  const { config } = printSection('R', env);
  assert.deepEqual(config.mcpServers['openldr-site'], { command: join(cuTest, 'site', 'openldr'), args: ['mcp'] });
  assert.deepEqual(config.mcpServers['openldr-central'], { command: join(cuTest, 'central', 'openldr'), args: ['mcp'] });
  assert.ok(!('openldr-standalone' in config.mcpServers));
});

test('a half-done section resumes at its first unscored row', () => {
  const { env, home } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  scoreRows(join(home, 'results.md'), { A1: 'PASS', A2: 'PASS' });
  const { prompt } = printSection('A', env);
  assert.match(prompt, /these rows, in order: A3, A4, A5, A6, A7, A9, A8\./);
  assert.match(prompt, /If "Where a run is" shows no preflight result/);
  assert.match(prompt, /may have changed/);
});

test('the command line pins the model and the MCP config, without --bare', () => {
  const { env, home } = setup();
  const { config, command } = printSection('B', env);
  assert.match(command, /--model claude-sonnet-5-5/);
  assert.match(command, /--strict-mcp-config/);
  assert.match(command, /--mcp-config/);
  assert.doesNotMatch(command, /--bare/);
  assert.equal(config.mcpServers['cu-browser'].env.CU_BROWSER_OUT, join(home, 'browser'));
  assert.equal(config.mcpServers['cu-browser-2'].env.CU_BROWSER_OUT, join(home, 'browser-2'));
  assert.ok(existsSync(join(home, 'evidence')));
});

test('section E gets 150 extra minutes for E9 and E10', () => {
  const { env } = setup();
  assert.match(printSection('E', env).command, /^timeout -k 2m 300m /);
  assert.match(printSection('B', env).command, /^timeout -k 2m 90m /);
});

test('run-all stops before any section when a root row failed', () => {
  const { env, home, root } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  scoreRows(join(home, 'results.md'), { A1: 'PASS', A2: 'PASS', A3: 'BUG: x' });
  const calls = join(root, 'calls.txt');
  const fake = join(root, 'fake-section.sh');
  writeFileSync(fake, `#!/bin/sh\necho "$1" >> ${calls}\n`);
  chmodSync(fake, 0o755);
  const r = spawnSync('bash', [runAll], { env: { ...env, RUN_SECTION: fake }, encoding: 'utf8' });
  assert.match(r.stdout, /stopped: root row A3/);
  assert.ok(!existsSync(calls));
});

test('run-all stops when a section is still unfinished after two tries', () => {
  const { env, root } = setup();
  const calls = join(root, 'calls.txt');
  const fake = join(root, 'fake-section.sh');
  writeFileSync(fake, `#!/bin/sh\necho "$1" >> ${calls}\nexit 1\n`);
  chmodSync(fake, 0o755);
  const r = spawnSync('bash', [runAll], { env: { ...env, RUN_SECTION: fake }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(readFileSync(calls, 'utf8'), 'A\nA\n');
  assert.match(r.stdout, /stopped: section A unfinished after 2 tries/);
});

test('a resume lists only the unscored rows, not the scored ones after a gap', () => {
  const { env, home } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  scoreRows(join(home, 'results.md'), { B1: 'PASS', B3: 'PASS', B4: 'PASS', B5: 'PASS', B6: 'PASS' });
  const { prompt, command } = printSection('B', env);
  assert.match(prompt, /these rows, in order: B2\./);
  assert.match(command, /^timeout -k 2m 15m /);
});

test('the tester gets a checklist copy without the Dec 4 columns', () => {
  const { env, home } = setup();
  const { prompt } = printSection('A', env);
  const copy = join(home, 'checklist.md');
  assert.ok(existsSync(copy));
  assert.doesNotMatch(readFileSync(copy, 'utf8'), /\| Claude \|/);
  assert.match(prompt, new RegExp(copy.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('a missing ~/cu-test is not added and not created', () => {
  const { env, cuTest } = setup();
  execFileSync('rmdir', [cuTest]);
  const { command } = printSection('A', env);
  assert.ok(!command.includes(`--add-dir ${cuTest}`));
  assert.ok(!existsSync(cuTest));
});

test('run-all stops on a damaged results line instead of re-running', () => {
  const { env, home, root } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  const f = join(home, 'results.md');
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^\| C5 \|.*\n/m, ''));
  const calls = join(root, 'calls.txt');
  const fake = join(root, 'fake-section.sh');
  writeFileSync(fake, `#!/bin/sh\necho "$1" >> ${calls}\n`);
  chmodSync(fake, 0o755);
  const r = spawnSync('bash', [runAll], { env: { ...env, RUN_SECTION: fake }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /stopped: results file problems: C5: no line/);
  assert.ok(!existsSync(calls));
});

test('run-all exits non-zero and prints totals on a root stop', () => {
  const { env, home, root } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  scoreRows(join(home, 'results.md'), { A1: 'FAIL: x' });
  const fake = join(root, 'fake-section.sh');
  writeFileSync(fake, '#!/bin/sh\nexit 0\n');
  chmodSync(fake, 0o755);
  const r = spawnSync('bash', [runAll], { env: { ...env, RUN_SECTION: fake }, encoding: 'utf8' });
  assert.equal(r.status, 3);
  assert.match(r.stdout, /"secretLines"/);
});

test('run-all fails loudly when the checklist cannot be read', () => {
  const { env, root } = setup();
  const fake = join(root, 'fake-section.sh');
  writeFileSync(fake, '#!/bin/sh\nexit 0\n');
  chmodSync(fake, 0o755);
  const r = spawnSync('bash', [runAll], { env: { ...env, RUN_SECTION: fake, CLI_RUN_CHECKOUT: root }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /run finished/);
});

test('run-all refuses an unknown --from letter', () => {
  const { env } = setup();
  const r = spawnSync('bash', [runAll, '--from', 'Z'], { env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /run finished/);
});

test('a retry after a crash with no row scored still gets the recovery note', () => {
  const { env, home } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  mkdirSync(join(home, 'attempts'));
  writeFileSync(join(home, 'attempts', 'A'), '1\n');
  const { prompt } = printSection('A', env);
  assert.match(prompt, /may have changed/);
  assert.match(prompt, /preflight/);
});

test('the section prompt has no pointer to the goal audit', () => {
  const { env } = setup();
  assert.doesNotMatch(printSection('Y', env).prompt, /goal-audit/);
});

test('no standalone MCP server is offered', () => {
  const { env, cuTest } = setup();
  fakeOpenldr(join(cuTest, 'standalone'));
  const { config, command } = printSection('W', env);
  assert.ok(!('openldr-standalone' in config.mcpServers));
  assert.doesNotMatch(command, /openldr-standalone/);
});

test('run-all stops on a filled Stopped at line', () => {
  const { env, home, root } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  const f = join(home, 'results.md');
  writeFileSync(f, readFileSync(f, 'utf8').replace('| Stopped at (if stopped) | |', '| Stopped at (if stopped) | preflight: no v0.1.22 |'));
  const calls = join(root, 'calls.txt');
  const fake = join(root, 'fake-section.sh');
  writeFileSync(fake, `#!/bin/sh\necho "$1" >> ${calls}\n`);
  chmodSync(fake, 0o755);
  const r = spawnSync('bash', [runAll], { env: { ...env, RUN_SECTION: fake }, encoding: 'utf8' });
  assert.equal(r.status, 4);
  assert.match(r.stdout, /stopped: the tester wrote "Stopped at" in /);
  assert.doesNotMatch(r.stdout, /no v0\.1\.22/);
  assert.doesNotMatch(readFileSync(join(home, 'runner.txt'), 'utf8'), /no v0\.1\.22/);
  assert.ok(!existsSync(calls));
});

test('run-all refuses --from past an earlier unscored row', () => {
  const { env } = setup();
  const r = spawnSync('bash', [runAll, '--from', 'C'], { env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /stopped: section A has unscored rows before C/);
});

test('a lost results file after an earlier attempt stops both entry points', () => {
  const { env, home } = setup();
  mkdirSync(join(home, 'attempts'));
  writeFileSync(join(home, 'attempts', 'A'), '1\n');
  const one = spawnSync('bash', [runSection, 'A', '--print'], { env, encoding: 'utf8' });
  assert.notEqual(one.status, 0);
  assert.match(one.stderr, /results\.md is missing but an earlier run was started/);
  const all = spawnSync('bash', [runAll], { env, encoding: 'utf8' });
  assert.notEqual(all.status, 0);
  assert.match(all.stdout, /results\.md is missing but an earlier run was started/);
  assert.ok(!existsSync(join(home, 'results.md')));
});

test('a bad score is reported by row and kind, not by its text', () => {
  const { env, home } = setup();
  execFileSync('node', [results, 'init', checklist, join(home, 'results.md')]);
  const f = join(home, 'results.md');
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^\| A1 \|.*$/m, '| A1 | | s3cretValue99 | MCP | |'));
  const r = spawnSync('bash', [runAll], { env, encoding: 'utf8' });
  assert.match(r.stdout, /A1: unknown score/);
  assert.doesNotMatch(r.stdout + readFileSync(join(home, 'runner.txt'), 'utf8'), /s3cretValue99/);
});
