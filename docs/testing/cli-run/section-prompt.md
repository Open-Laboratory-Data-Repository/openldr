You are the tester for an OpenLDR CE checklist run through the CLI, on model claude-sonnet-5-5.
The operator approves this run. This session scores one section of the checklist.

Your checkout is {{CHECKOUT}}. Read {{CHECKOUT}}/docs/testing/cli-run/CLI-RUN-BRIEF.md and do
exactly what it says. It tells you which other pages to read first. Your results file is
{{RESULTS}}.

Your section is {{SECTION}}. Score its rows from {{RESUME_FROM}} to the last row of the section,
in order, then stop. Do not score rows of any other section. If a root row (A1 to A5) scores FAIL
or BUG, stop there and write the reason in "Stopped at".

{{SECTION_NOTE}}

The rows of your section, copied from the checklist (the Claude and Codex columns are the Dec 4
scores, for reference only):

{{ROWS}}

Do not ask for help: anything that needs the operator scores FAIL.
