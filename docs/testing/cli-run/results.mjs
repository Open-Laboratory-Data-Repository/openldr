#!/usr/bin/env node
// Reads the computer-use checklist and the results file of the run through the CLI.
// Usage:
//   node results.mjs init <checklist.md> <results.md>
//   node results.mjs totals <results.md> <checklist.md> [<progress.log>]
//   node results.mjs sections <checklist.md>         (one line per section: letter and row count)
//   node results.mjs resume <results.md> <checklist.md> <letter>
//   node results.mjs rootstop <results.md> <checklist.md>
//   node results.mjs problems <results.md> <checklist.md>    (gone, broken, duplicate or unknown-score rows)
//   node results.mjs stopped <results.md>                    (the "Stopped at" value)
//   node results.mjs strip <checklist.md> <out.md>          (the checklist without the Dec 4 columns)
//   node results.mjs dec4 <results.md> <checklist.md>        (fill the Dec 4 column, after the run)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROW = /^\|\s*([A-Z][0-9]+)\s*\|/;

// Splits a table line on pipes that are not escaped, and drops the outer empty cells.
function cells(line) {
  const parts = line.trim().split(/(?<!\\)\|/).map((c) => c.trim());
  return parts.slice(1, parts.at(-1) === '' ? -1 : undefined);
}

// Writes cells back as a table line, an empty cell as "| |".
function line(c) {
  return `|${c.map((x) => (x === '' ? ' ' : ` ${x} `)).join('|')}|`;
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
    // The Dec 4 cell stays empty during the run: its notes say how each row was solved.
    for (const id of s.ids) out.push(`| ${id} | | | | |`);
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

export function fillDec4(md, checklist) {
  return md.split('\n').map((text) => {
    const m = text.match(ROW);
    if (!m || !(m[1] in checklist.dec4)) return text;
    const c = cells(text);
    if (c.length < 5) return text;
    c[1] = checklist.dec4[m[1]];
    return line(c);
  }).join('\n');
}

// Drops the Claude and Codex columns from every table whose header has them, and the pointer to the
// earlier goal audit, which names how those rows were solved.
export function stripChecklist(md) {
  let drop = [];
  return md.split('\n').filter((text) => !text.includes('goal-audit-')).map((text) => {
    if (!text.startsWith('|')) { drop = []; return text; }
    const c = cells(text);
    if (c.includes('Claude') || c.includes('Codex')) drop = c.map((x, i) => (x === 'Claude' || x === 'Codex' ? i : -1)).filter((i) => i >= 0);
    if (drop.length === 0) return text;
    return line(c.filter((_, i) => !drop.includes(i)));
  }).join('\n');
}

// A score as the tester may write it: in backticks, in bold, in any case.
function kind(score) {
  const s = score.replace(/[`*]/g, '').trim().toUpperCase();
  if (s === '') return 'empty';
  for (const k of ['PASS', 'FAIL', 'BUG', 'BLOCKED']) if (new RegExp(`^${k}\\b`).test(s)) return k.toLowerCase();
  return 'unknown';
}

export function unscoredIds(md, section) {
  const scores = readScores(md);
  return section.ids.filter((id) => scores[id] && kind(scores[id].score) === 'empty');
}

export function firstUnscored(md, section) {
  return unscoredIds(md, section)[0] ?? null;
}

export function damaged(md, ids) {
  const scores = readScores(md);
  return ids.filter((id) => !scores[id]);
}

// Everything wrong with the results tables, one line each, in checklist order.
export function problems(md, ids) {
  const lines = {};
  for (const text of md.split('\n')) {
    const m = text.match(ROW);
    if (m) (lines[m[1]] ??= []).push(cells(text));
  }
  const out = [];
  for (const id of ids) {
    const found = lines[id] ?? [];
    if (found.length === 0) { out.push(`${id}: no line`); continue; }
    if (found.length > 1) { out.push(`${id}: ${found.length} lines`); continue; }
    const c = found[0];
    if (c.length !== 5) { out.push(`${id}: ${c.length} cells, expected 5`); continue; }
    // The text itself stays in results.md: it may hold anything, so it is not copied into logs.
    if (kind(c[2]) === 'unknown') out.push(`${id}: unknown score`);
  }
  const known = new Set(ids);
  for (const id of Object.keys(lines)) if (!known.has(id)) out.push(`${id}: not a checklist row`);
  return out;
}

export function stoppedAt(md) {
  const m = md.match(/^\|\s*Stopped at \(if stopped\)\s*\|(.*)\|\s*$/m);
  return m ? m[1].trim() : '';
}

export function rootStop(md, roots) {
  const scores = readScores(md);
  return roots.find((id) => ['fail', 'bug'].includes(kind(scores[id]?.score ?? ''))) ?? null;
}

export function totals(md, ids) {
  const scores = readScores(md);
  const t = { score: 0, pass: 0, fail: 0, bug: 0, blocked: 0, missing: [], unknown: [], viaCliOnly: 0, viaBrowser: 0 };
  for (const id of ids) {
    const s = scores[id];
    const k = s ? kind(s.score) : 'empty';
    if (k === 'empty') { t.missing.push(id); continue; }
    if (k === 'pass') { t.pass += 1; t.score += 1; }
    else if (k === 'fail') { t.fail += 1; t.score -= 1; }
    else if (k === 'bug') t.bug += 1;
    else if (k === 'blocked') t.blocked += 1;
    else t.unknown.push(id);
    const via = s.via.split('+').map((v) => v.trim()).filter(Boolean);
    if (via.length > 0 && via.every((v) => v === 'MCP' || v === 'CLI')) t.viaCliOnly += 1;
    if (via.includes('browser')) t.viaBrowser += 1;
  }
  return t;
}

// Line numbers (from 1) of lines that may hold a password, key or token. A heuristic for the operator
// to read before anything is committed or published, not a guarantee.
const SECRET_PATTERNS = [
  /(?<![A-Za-z0-9])(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{16,}(?![A-Za-z0-9])/, // long mixed run
  /\b(sk|pk|ghp|gho|xox[bpa])[-_][A-Za-z0-9_-]{10,}/, // prefixed keys and tokens
  /\b(password|passwd|secret|token|api[ _-]?key|client secret)\b\s*(is|was|:|=)\s*\S*[0-9!@#$%^&*][^\s|]*/i,
];
export function secretLines(text) {
  return text.split('\n').flatMap((l, i) => {
    const hit = SECRET_PATTERNS.some((re) => {
      const m = l.match(re);
      // A git commit ID (7 to 40 hex) is not a secret.
      return m && !/^[0-9a-f]{7,40}$/.test(m[0]);
    });
    return hit ? [i + 1] : [];
  });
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
    const checklist = parseChecklist(read(b));
    const log = c && existsSync(c) ? read(c) : '';
    console.log(JSON.stringify({
      ...totals(md, allIds(checklist)),
      problems: problems(md, allIds(checklist)),
      secretLines: secretLines(md),
      secretLinesInLog: secretLines(log),
    }, null, 2));
  } else if (cmd === 'sections') {
    for (const s of parseChecklist(read(a)).sections) console.log(`${s.letter} ${s.ids.length}`);
  } else if (cmd === 'resume') {
    const s = parseChecklist(read(b)).sections.find((x) => x.letter === c);
    if (!s) { console.error(`no section ${c}`); process.exit(2); }
    console.log(firstUnscored(read(a), s) ?? '');
  } else if (cmd === 'problems') {
    console.log(problems(read(a), allIds(parseChecklist(read(b)))).join('; '));
  } else if (cmd === 'stopped') {
    console.log(stoppedAt(read(a)));
  } else if (cmd === 'strip') {
    writeFileSync(b, stripChecklist(read(a)));
  } else if (cmd === 'dec4') {
    writeFileSync(a, fillDec4(read(a), parseChecklist(read(b))));
  } else if (cmd === 'unscored') {
    const s = parseChecklist(read(b)).sections.find((x) => x.letter === c);
    if (!s) { console.error(`no section ${c}`); process.exit(2); }
    console.log(unscoredIds(read(a), s).join(' '));
  } else if (cmd === 'rootstop') {
    console.log(rootStop(read(a), parseChecklist(read(b)).roots) ?? '');
  } else {
    console.error('usage: results.mjs init|totals|sections|resume|rootstop ...');
    process.exit(2);
  }
}
