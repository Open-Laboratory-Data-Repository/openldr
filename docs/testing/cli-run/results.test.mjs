import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseChecklist, buildResults, readScores, firstUnscored, rootStop, totals, secretLines,
  unscoredIds, damaged, fillDec4, stripChecklist, problems, stoppedAt,
} from './results.mjs';

const checklistPath = fileURLToPath(new URL('../computer-use-checklist.md', import.meta.url));
const real = readFileSync(checklistPath, 'utf8');

const head = '| ID | Dec 4 Claude | CLI run | Via | Note |\n|----|----|----|----|----|\n';
const row = (id, score = '', via = '', note = '') => `| ${id} | PASS | ${score} | ${via} | ${note} |\n`;

test('parseChecklist reads the real checklist', () => {
  const c = parseChecklist(real);
  const ids = c.sections.flatMap((s) => s.ids);
  assert.equal(ids.length, 197);
  assert.equal(new Set(ids).size, 197);
  assert.equal(c.sections[0].letter, 'A');
  assert.equal(c.sections[0].ids[0], 'A1');
  assert.equal(c.sections.at(-1).letter, 'U');
  assert.deepEqual(c.roots, ['A1', 'A2', 'A3', 'A4', 'A5']);
  assert.equal(c.dec4.A1, 'PASS');
  assert.ok(c.dec4.B3.startsWith('BUG'));
});

test('parseChecklist keeps an escaped pipe inside a cell', () => {
  const c = parseChecklist(real);
  assert.ok(c.sections.find((s) => s.letter === 'V').ids.includes('V1'));
  assert.ok(c.dec4.V1.length > 0);
  assert.ok(!c.dec4.V1.startsWith('|'));
});

test('buildResults gives every row an empty score', () => {
  const c = parseChecklist(real);
  const scores = readScores(buildResults(c));
  const ids = c.sections.flatMap((s) => s.ids);
  assert.equal(Object.keys(scores).length, 197);
  for (const id of ids) assert.equal(scores[id].score, '');
  assert.match(buildResults(c), /Where a run is/);
});

test('firstUnscored finds the resume row', () => {
  const s = { ids: ['A1', 'A2', 'A3'] };
  assert.equal(firstUnscored(head + row('A1', 'PASS', 'MCP') + row('A2') + row('A3'), s), 'A2');
  assert.equal(firstUnscored(head + row('A1', 'PASS') + row('A2', 'PASS') + row('A3', 'FAIL: x'), s), null);
});

test('rootStop names a root row scored FAIL or BUG', () => {
  const roots = ['A1', 'A2', 'A3', 'A4', 'A5'];
  const ok = ['A1', 'A2', 'A4', 'A5'].map((id) => row(id, 'PASS')).join('');
  assert.equal(rootStop(head + ok + row('A3', 'BUG: x'), roots), 'A3');
  assert.equal(rootStop(head + ok + row('A3', 'PASS') + row('C1', 'FAIL: x'), roots), null);
});

test('a damaged table leaves the damaged rows unscored and missing', () => {
  const md = head + row('A1', 'PASS', 'MCP') + '| A3 | PASS | PASS |\n';
  const scores = readScores(md);
  assert.ok(!('A2' in scores));
  assert.ok(!('A3' in scores));
  assert.deepEqual(totals(md, ['A1', 'A2', 'A3']).missing, ['A2', 'A3']);
});

test('totals counts scores and the Via column', () => {
  const md = head + row('A1', 'PASS', 'MCP') + row('A2', 'PASS', 'browser') + row('A3', 'FAIL: x', 'CLI')
    + row('A4', 'BUG: y', 'MCP+browser') + row('A5', 'BLOCKED by A2 (z)', '');
  const t = totals(md, ['A1', 'A2', 'A3', 'A4', 'A5']);
  assert.equal(t.score, 1);
  assert.equal(t.pass, 2);
  assert.equal(t.fail, 1);
  assert.equal(t.bug, 1);
  assert.equal(t.blocked, 1);
  assert.equal(t.viaCliOnly, 2);
  assert.equal(t.viaBrowser, 2);
  assert.deepEqual(t.missing, []);
});

test('secretLines flags lines that look like a password or key', () => {
  assert.deepEqual(secretLines(head + row('C1', 'PASS', 'MCP', 'temporary password was bP5mJZQf4UqZvkeS')), [3]);
  assert.deepEqual(secretLines('ok\nthe password is Hunter2!pass\n'), [2]);
  assert.deepEqual(secretLines('key sk-ant-abc_def-ghijklmnop1 used\n'), [1]);
  assert.deepEqual(secretLines(head + row('C1', 'PASS', 'MCP', 'the temporary password was shown once')), []);
  assert.deepEqual(secretLines('| Model (exact ID) | claude-sonnet-5-5 |\nfixtures at 68efeed28\n'), []);
});

test('the results file carries no Dec 4 notes until fillDec4', () => {
  const c = parseChecklist(real);
  const md = buildResults(c);
  assert.doesNotMatch(md, /Add field|Laboratory\.tsx/);
  for (const id of Object.keys(readScores(md))) assert.match(md, new RegExp(`^\\| ${id} \\| \\|`, 'm'));
  const filled = fillDec4(md, c);
  assert.match(filled, /^\| A1 \| PASS \| \| \| \|$/m);
  assert.ok(filled.includes(`| B3 | ${c.dec4.B3} |`));
});

test('stripChecklist removes the Claude and Codex columns everywhere', () => {
  const stripped = stripChecklist(real);
  assert.doesNotMatch(stripped, /\| Claude \||\| Codex \|/);
  assert.doesNotMatch(stripped, /Laboratory\.tsx|Add field/);
  assert.match(stripped, /^\| A1 \| Prepare the host .*\| Docker runs; .*\| \|$/m);
  assert.equal(parseChecklist(stripped).sections.flatMap((s) => s.ids).length, 197);
  assert.deepEqual(parseChecklist(stripped).roots, ['A1', 'A2', 'A3', 'A4', 'A5']);
});

test('scores in backticks, bold or another case still count', () => {
  const md = head + row('A1', '`FAIL: x`') + row('A2', '**PASS**') + row('A3', 'Pass') + row('A4', '`BUG: y`')
    + row('A5', 'done');
  assert.equal(rootStop(md, ['A1', 'A2']), 'A1');
  const t = totals(md, ['A1', 'A2', 'A3', 'A4', 'A5']);
  assert.equal(t.pass, 2);
  assert.equal(t.fail, 1);
  assert.equal(t.bug, 1);
  assert.deepEqual(t.unknown, ['A5']);
});

test('unscoredIds lists only gaps, and damaged lists rows whose line is gone', () => {
  const md = head + row('C5') + row('C6', 'PASS') + row('C8');
  const s = { ids: ['C5', 'C6', 'C7', 'C8'] };
  assert.deepEqual(unscoredIds(md, s), ['C5', 'C8']);
  assert.equal(firstUnscored(md, s), 'C5');
  assert.deepEqual(damaged(md, s.ids), ['C7']);
});

test('stripChecklist leaves tables without Dec 4 columns as they are', () => {
  const stripped = stripChecklist(real);
  const scores = (md) => md.slice(md.indexOf('## Scores'), md.indexOf('## Before each run'));
  assert.equal(scores(stripped), scores(real));
  assert.doesNotMatch(stripped, /=> \(x ===/);
});

test('stripChecklist drops the pointer to the earlier goal audit', () => {
  const stripped = stripChecklist(real);
  assert.doesNotMatch(stripped, /goal-audit/);
  assert.match(stripped, /Missing features are what these rows are for/);
});

test('problems reports unknown scores, broken rows, duplicates and gone rows', () => {
  const md = head + row('A1', 'OOPS') + '| A2 | | PASS | MCP | x | extra |\n' + row('A3', 'FAIL: x') + row('A3', 'PASS')
    + row('A5', 'PASS', 'MCP', 'used a \\| b');
  const p = problems(md, ['A1', 'A2', 'A3', 'A4', 'A5']);
  assert.deepEqual(p, ['A1: unknown score "OOPS"', 'A2: 6 cells, expected 5', 'A3: 2 lines', 'A4: no line']);
});

test('a note with an escaped pipe still reads as one row', () => {
  const s = readScores(head + row('A5', 'PASS', 'MCP', 'used a \\| b'));
  assert.equal(s.A5.score, 'PASS');
  assert.equal(s.A5.note, 'used a \\| b');
});

test('stoppedAt reads the Stopped at line', () => {
  const md = '| Stopped at (if stopped) | preflight: v0.1.22 not published |\n';
  assert.equal(stoppedAt(md), 'preflight: v0.1.22 not published');
  assert.equal(stoppedAt('| Stopped at (if stopped) | |\n'), '');
});
