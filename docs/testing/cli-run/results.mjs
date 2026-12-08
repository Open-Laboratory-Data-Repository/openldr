#!/usr/bin/env node
// Reads the computer-use checklist and the results file of the run through the CLI.
// Usage:
//   node results.mjs init <checklist.md> <results.md>
//   node results.mjs totals <results.md> <checklist.md>
//   node results.mjs sections <checklist.md>         (one line per section: letter and row count)
//   node results.mjs resume <results.md> <checklist.md> <letter>
//   node results.mjs rootstop <results.md> <checklist.md>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROW = /^\|\s*([A-Z][0-9]+)\s*\|/;

// Splits a table line on pipes that are not escaped, and drops the outer empty cells.
function cells(line) {
  const parts = line.trim().split(/(?<!\\)\|/).map((c) => c.trim());
  return parts.slice(1, parts.at(-1) === '' ? -1 : undefined);
}

export function parseChecklist(md) {
  const sections = [];
  const dec4 = {};
  const roots = [];
  let current = null;
  for (const line of md.split('\n')) {
    const h = line.match(/^## ([A-Z])\. (.+)$/);
    if (h) {
      current = { letter: h[1], title: h[2].trim(), ids: [] };
      sections.push(current);
      continue;
    }
    if (line.startsWith('## ')) { current = null; continue; }
    const m = line.match(ROW);
    if (!m || !current) continue;
    const c = cells(line);
    current.ids.push(m[1]);
    dec4[m[1]] = c[4] ?? '';
    if ((c[1] ?? '').includes('**root**')) roots.push(m[1]);
  }
  return { sections: sections.filter((s) => s.ids.length > 0), dec4, roots };
}

export function buildResults(checklist) {
  const out = [
    '# Checklist run through the CLI',
    '',
    '## Where a run is',
    '',
    '| | Value |',
    '|---|---|',
    ...['Model (exact ID)', 'Started (date, time)', 'Releases', 'Install kind and settings',
      'Preflight', 'Last row done', 'Stopped at (if stopped)', 'Total score',
      'PASS / FAIL / BUG / BLOCKED counts'].map((k) => `| ${k} | |`),
    '',
  ];
  for (const s of checklist.sections) {
    out.push(`## ${s.letter}. ${s.title}`, '', '| ID | Dec 4 Claude | CLI run | Via | Note |',
      '|----|--------------|---------|-----|------|');
    for (const id of s.ids) out.push(`| ${id} | ${checklist.dec4[id] ?? ''} | | | |`);
    out.push('');
  }
  return out.join('\n');
}

export function readScores(md) {
  const scores = {};
  for (const line of md.split('\n')) {
    const m = line.match(ROW);
    if (!m) continue;
    const c = cells(line);
    if (c.length < 5) continue;
    scores[m[1]] = { score: c[2], via: c[3], note: c[4] };
  }
  return scores;
}

export function firstUnscored(md, section) {
  const scores = readScores(md);
  return section.ids.find((id) => !scores[id] || scores[id].score === '') ?? null;
}

export function rootStop(md, roots) {
  const scores = readScores(md);
  return roots.find((id) => /^(FAIL|BUG)\b/.test(scores[id]?.score ?? '')) ?? null;
}

export function totals(md, ids) {
  const scores = readScores(md);
  const t = { score: 0, pass: 0, fail: 0, bug: 0, blocked: 0, missing: [], viaCliOnly: 0, viaBrowser: 0 };
  for (const id of ids) {
    const s = scores[id];
    if (!s || s.score === '') { t.missing.push(id); continue; }
    if (/^PASS\b/.test(s.score)) { t.pass += 1; t.score += 1; }
    else if (/^FAIL\b/.test(s.score)) { t.fail += 1; t.score -= 1; }
    else if (/^BUG\b/.test(s.score)) t.bug += 1;
    else if (/^BLOCKED\b/.test(s.score)) t.blocked += 1;
    const via = s.via.split('+').map((v) => v.trim()).filter(Boolean);
    if (via.length > 0 && via.every((v) => v === 'MCP' || v === 'CLI')) t.viaCliOnly += 1;
    if (via.includes('browser')) t.viaBrowser += 1;
  }
  return t;
}

export function secretLike(md) {
  const scores = readScores(md);
  return Object.entries(scores)
    .filter(([, s]) => /[A-Za-z0-9]{16,}/.test(s.note) && /[0-9]/.test(s.note.match(/[A-Za-z0-9]{16,}/)[0]))
    .map(([id]) => id);
}

function allIds(checklist) {
  return checklist.sections.flatMap((s) => s.ids);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const read = (p) => readFileSync(p, 'utf8');
  if (cmd === 'init') {
    writeFileSync(b, buildResults(parseChecklist(read(a))));
  } else if (cmd === 'totals') {
    const md = read(a);
    console.log(JSON.stringify({ ...totals(md, allIds(parseChecklist(read(b)))), secretLike: secretLike(md) }, null, 2));
  } else if (cmd === 'sections') {
    for (const s of parseChecklist(read(a)).sections) console.log(`${s.letter} ${s.ids.length}`);
  } else if (cmd === 'resume') {
    const s = parseChecklist(read(b)).sections.find((x) => x.letter === c);
    if (!s) { console.error(`no section ${c}`); process.exit(2); }
    console.log(firstUnscored(read(a), s) ?? '');
  } else if (cmd === 'rootstop') {
    console.log(rootStop(read(a), parseChecklist(read(b)).roots) ?? '');
  } else {
    console.error('usage: results.mjs init|totals|sections|resume|rootstop ...');
    process.exit(2);
  }
}
