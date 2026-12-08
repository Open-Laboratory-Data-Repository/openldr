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
  return { root, home, cuTest, env: { ...process.env, CLI_RUN_HOME: home, CU_TEST: cuTest } };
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
    md = md.replace(new RegExp(`^\\| ${id} \\| (.*?) \\| \\| \\| \\|$`, 'm'), `| ${id} | $1 | ${score} | MCP | |`);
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
  assert.match(prompt, /the first row/);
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
  assert.match(prompt, /from A3 to/);
  assert.doesNotMatch(prompt, /preflight in "Before each run"/);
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
  assert.match(printSection('E', env).command, /^timeout 300m /);
  assert.match(printSection('B', env).command, /^timeout 90m /);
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
