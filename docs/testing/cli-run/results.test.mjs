import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseChecklist, buildResults, readScores, firstUnscored, rootStop, totals, secretLike,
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

test('secretLike flags a note that looks like a password', () => {
  assert.deepEqual(secretLike(head + row('C1', 'PASS', 'MCP', 'temporary password was bP5mJZQf4UqZvkeS')), ['C1']);
  assert.deepEqual(secretLike(head + row('C1', 'PASS', 'MCP', 'the temporary password was shown once')), []);
});
