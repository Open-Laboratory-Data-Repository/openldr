#!/usr/bin/env node
// Builds what one section run needs. Called by run-section.sh.
//   node section.mjs config <letter>    the MCP config JSON
//   node section.mjs prompt <letter>    the filled section prompt
//   node section.mjs minutes <letter>   the wall-clock limit in minutes
// Reads CLI_RUN_HOME, CU_TEST and CLI_RUN_CHECKOUT from the environment.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChecklist, unscoredIds, stripChecklist } from './results.mjs';

// The standalone launcher has no openldr file to run as an MCP server (its CLI is
// "pnpm openldr-standalone cli -- ..."), so it has no MCP lane: the tester uses that command.
const INSTALLS = ['site', 'central'];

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

// Before results.md exists every row of the section is to do.
function buildEmpty(section) {
  return section.ids.map((id) => `| ${id} | | | | |`).join('\n');
}

function plan({ home, checkout }, letter) {
  const checklistMd = readFileSync(join(checkout, 'docs', 'testing', 'computer-use-checklist.md'), 'utf8');
  const section = parseChecklist(checklistMd).sections.find((s) => s.letter === letter);
  if (!section) throw new Error(`no section ${letter} in the checklist`);
  const resultsFile = join(home, 'results.md');
  const resultsMd = existsSync(resultsFile) ? readFileSync(resultsFile, 'utf8') : '';
  const todo = unscoredIds(resultsMd || buildEmpty(section), section);
  return { checklistMd, section, todo, resultsFile };
}

export function prompt(ctx, letter) {
  const { checklistMd, section, todo, resultsFile } = plan(ctx, letter);
  const tried = existsSync(join(ctx.home, 'attempts', letter));
  const resumed = todo.length > 0 && (todo.length < section.ids.length || tried);
  let note = '';
  if (resumed) {
    note = `An earlier session stopped inside this section. Before you score ${todo[0]}, check what `
      + `${todo[0]} may have changed before it stopped, and that the folders under ~/cu-test still `
      + 'match what the results file records. Rows of this section that already have a score stay as '
      + 'they are: do not redo them.'
      + (letter === 'A' ? ' If "Where a run is" shows no preflight result, do the preflight in "Before each run" '
        + 'first, with 0.1.21 and 0.1.22 in place of 0.1.19 and 0.1.20, and check what an earlier session '
        + 'may already have installed. A preflight gap is a setup stop: write "preflight: <what>" in '
        + '"Stopped at" and stop.' : '');
  } else if (letter === 'A') {
    note = 'Before A1, do the preflight in "Before each run" of the checklist, with 0.1.21 and 0.1.22 '
      + 'in place of 0.1.19 and 0.1.20, and write the result in the "Where a run is" block of your '
      + 'results file. If a preflight item is missing, it is a setup gap, not a score: write '
      + '"preflight: <what>" in "Stopped at" and stop.';
  }
  const template = readFileSync(join(ctx.checkout, 'docs', 'testing', 'cli-run', 'section-prompt.md'), 'utf8');
  const fill = {
    CHECKOUT: ctx.checkout,
    RESULTS: resultsFile,
    SECTION: `${section.letter}. ${section.title}`,
    ROWS_TO_DO: todo.join(', '),
    CHECKLIST: join(ctx.home, 'checklist.md'),
    SECTION_NOTE: note,
    ROWS: sectionRows(stripChecklist(checklistMd), letter),
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in fill ? fill[k] : m)).replace(/\n{3,}/g, '\n\n');
}

export function minutes(ctx, letter) {
  const { todo } = plan(ctx, letter);
  // 15 minutes a row; E9 and E10 get 90, so 75 more each.
  const extra = ['E9', 'E10'].filter((id) => todo.includes(id)).length * 75;
  return todo.length * 15 + extra;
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
