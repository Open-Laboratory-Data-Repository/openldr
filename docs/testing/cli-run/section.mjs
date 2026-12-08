#!/usr/bin/env node
// Builds what one section run needs. Called by run-section.sh.
//   node section.mjs config <letter>    the MCP config JSON
//   node section.mjs prompt <letter>    the filled section prompt
//   node section.mjs minutes <letter>   the wall-clock limit in minutes
// Reads CLI_RUN_HOME, CU_TEST and CLI_RUN_CHECKOUT from the environment.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChecklist, firstUnscored } from './results.mjs';

const INSTALLS = ['site', 'central', 'standalone'];
const EXTRA_MINUTES = { E: 150 };

export function sectionRows(md, letter) {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${letter}. `));
  if (start < 0) return '';
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) { out.push(line); continue; }
    // Keep ID, Step, Pass when and Needs. The Dec 4 columns would tell the tester how a row was solved.
    const cells = line.trim().split(/(?<!\\)\|/).slice(1, 5);
    out.push(`|${cells.join('|')}|`);
  }
  return out.join('\n').trim();
}

export function mcpConfig({ home, cuTest, checkout }) {
  const browser = join(checkout, 'docs', 'testing', 'vscreen', 'cu-browser');
  const servers = {
    'cu-browser': { command: browser, args: [], env: { CU_BROWSER_OUT: join(home, 'browser') } },
    'cu-browser-2': { command: browser, args: ['2'], env: { CU_BROWSER_OUT: join(home, 'browser-2') } },
  };
  for (const name of INSTALLS) {
    const bin = join(cuTest, name, 'openldr');
    if (existsSync(bin)) servers[`openldr-${name}`] = { command: bin, args: ['mcp'] };
  }
  return { mcpServers: servers };
}

function plan({ home, checkout }, letter) {
  const checklistMd = readFileSync(join(checkout, 'docs', 'testing', 'computer-use-checklist.md'), 'utf8');
  const section = parseChecklist(checklistMd).sections.find((s) => s.letter === letter);
  if (!section) throw new Error(`no section ${letter} in the checklist`);
  const resultsFile = join(home, 'results.md');
  const resultsMd = existsSync(resultsFile) ? readFileSync(resultsFile, 'utf8') : '';
  const resume = firstUnscored(resultsMd, section);
  return { checklistMd, section, resume, resultsFile };
}

export function prompt(ctx, letter) {
  const { checklistMd, section, resume, resultsFile } = plan(ctx, letter);
  const resumed = resume !== null && resume !== section.ids[0];
  let note = '';
  if (resumed) {
    note = `An earlier session stopped inside this section. Before you score ${resume}, check what `
      + `${resume} may have changed before it stopped, and that the folders under ~/cu-test still `
      + 'match what the results file records.';
  } else if (letter === 'A') {
    note = 'Before A1, do the preflight in "Before each run" of the checklist, with 0.1.21 and 0.1.22 '
      + 'in place of 0.1.19 and 0.1.20, and write the result in the "Where a run is" block of your '
      + 'results file. If a preflight item is missing, stop: it is a setup gap, not a score.';
  }
  const template = readFileSync(join(ctx.checkout, 'docs', 'testing', 'cli-run', 'section-prompt.md'), 'utf8');
  const fill = {
    CHECKOUT: ctx.checkout,
    RESULTS: resultsFile,
    SECTION: `${section.letter}. ${section.title}`,
    RESUME_FROM: resumed ? resume : 'the first row',
    SECTION_NOTE: note,
    ROWS: sectionRows(checklistMd, letter),
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in fill ? fill[k] : m)).replace(/\n{3,}/g, '\n\n');
}

export function minutes(ctx, letter) {
  const { section, resume } = plan(ctx, letter);
  const left = resume === null ? 0 : section.ids.length - section.ids.indexOf(resume);
  return left * 15 + (EXTRA_MINUTES[letter] ?? 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, letter] = process.argv.slice(2);
  const ctx = {
    home: process.env.CLI_RUN_HOME,
    cuTest: process.env.CU_TEST,
    checkout: process.env.CLI_RUN_CHECKOUT,
  };
  if (cmd === 'config') console.log(JSON.stringify(mcpConfig(ctx), null, 2));
  else if (cmd === 'prompt') process.stdout.write(prompt(ctx, letter));
  else if (cmd === 'minutes') console.log(minutes(ctx, letter));
  else { console.error('usage: section.mjs config|prompt|minutes <letter>'); process.exit(2); }
}
