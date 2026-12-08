import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// B3 of the Dec 8 CLI run: in French and Portuguese, whole pages stayed English, because their text
// was typed into the page instead of coming from en.ts, fr.ts and pt.ts. This finds such text: a JSX
// text node, or a placeholder, aria-label, title or label attribute, that starts like an English
// word. It parses each file with TypeScript, so text written beside {expr} and labels built from a
// template string count too. It cannot see text built outside JSX (toasts, errors); move those too.

const SRC = join(__dirname, '..');

/** Text that is a name, not a word to translate. */
const ALLOWED = new Set([
  'OpenLDR', 'LOINC', 'SNOMED CT', 'FHIR', 'SQL', 'CSV', 'JSON', 'PDF', 'XLSX', 'ICD-10', 'UCUM', 'DHIS2', 'WHONET',
  // Technical names and example codes shown as they are in every language.
  'UTC', 'Observation', 'INBOX', 'JavaScript', 'Excel', 'Apache-2.0', 'TZ_HFR', 'HIV VL', 'MICRO',
  // An example path in a placeholder, as source text.
  'D:\\\\terminology\\\\loinc',
  // Example SQL, a FHIR resource name and an HTTP header name, shown as they are.
  'select specimen_type, count(*) as n from lab_results group by specimen_type', 'DiagnosticReport ·', 'X-Webhook-Token:',
]);

/** Files that still have typed-in text. Only ever remove a file from this list. */
const NOT_YET: string[] = [];

// Attributes that never hold words a reader sees.
const NOT_TEXT = new Set([
  'className', 'id', 'href', 'to', 'type', 'value', 'variant', 'size', 'key', 'name', 'htmlFor', 'role', 'align', 'side',
  'src', 'accept', 'autoComplete', 'inputMode', 'rel', 'target', 'mode', 'orientation', 'i18nKey', 'defaultValue',
  'sideOffset', 'path', 'icon', 'fill', 'stroke', 'd', 'viewBox', 'xmlns', 'method', 'lang', 'dir', 'pattern', 'style',
  'classNames',
]);
/** Starts like an English word or sentence: a capital then lowercase, or two lowercase words in a row. */
const WORDS = /(^|[^A-Za-z])[A-Z][a-z]{2,}|\b[a-z]{2,} [a-z]{2,}\b/;
const LABEL_ATTR = /^(placeholder|aria-label|title|label)$/;

/** The attribute a node sits in, if any, stopping at a call (a t() argument is not typed-in text). */
function attributeOf(n: ts.Node): string | null | 'call' {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isCallExpression(p)) return 'call';
    if (ts.isJsxAttribute(p)) return p.name.getText();
    if (ts.isJsxElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxFragment(p)) return null;
    if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return 'call';
  }
  return 'call';
}

/** The typed-in text in one file's source: JSX text, text-like attributes, and string or template
 *  literals written straight into JSX. Parsed with TypeScript, so text beside {expr} counts too. */
function literalText(source: string): string[] {
  const file = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const add = (text: string) => { const t = text.replace(/\s+/g, ' ').trim(); if (t.length >= 3 && !ALLOWED.has(t)) found.push(t); };
  const visit = (n: ts.Node): void => {
    if (ts.isJsxText(n)) { if (WORDS.test(n.text)) add(n.text); }
    else if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer)) {
      const name = n.name.getText(); const v = n.initializer.text;
      if ((LABEL_ATTR.test(name) && /^([A-Z]|e\.g\.)/.test(v)) || (!NOT_TEXT.has(name) && !name.startsWith('data-') && /^[A-Z][a-z]+[ ,.!?]/.test(v))) add(v);
    } else if (ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isStringLiteral(n)) {
      const where = attributeOf(n);
      if (where !== 'call' && (where === null || !NOT_TEXT.has(where)) && !ts.isJsxAttribute(n.parent)) {
        const raw = ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ') : n.text;
        if (WORDS.test(raw) && / /.test(raw.trim())) add(raw);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return ['docs', 'i18n', 'node_modules', '__fixtures__'].includes(e.name) ? [] : sourceFiles(p);
    return p.endsWith('.tsx') && !/\.(test|stories)\.tsx$/.test(p) ? [p] : [];
  });
}

const files = new Map(sourceFiles(SRC).map((p) => [relative(SRC, p).split('\\').join('/'), literalText(readFileSync(p, 'utf8'))]));

describe('no English text typed into a Studio page', () => {
  it('finds text in a JSX node and in the four attributes, and skips names and arrows', () => {
    expect(literalText('<p>Search workflows</p>; <Input placeholder="Search terms…" aria-label="Term actions" />')).toEqual(['Search workflows', 'Search terms…', 'Term actions']);
    expect(literalText('<><span>LOINC</span> <b>{t("x")}</b> <i>ok</i></>; const f = () => Foo;')).toEqual([]);
  });

  it('finds text beside an expression, template labels, other text props and strings in JSX', () => {
    expect(literalText('<p>Next: {title}</p>')).toEqual(['Next:']);
    expect(literalText('<b aria-label={`Actions for ${name}`} />')).toEqual(['Actions for']);
    expect(literalText('<Confirm confirmLabel="Save anyway" />')).toEqual(['Save anyway']);
    expect(literalText('<Input placeholder="e.g. 2.82" />')).toEqual(['e.g. 2.82']);
    expect(literalText('<p>{busy ? "Run history" : t("x")}</p>')).toEqual(['Run history']);
    expect(literalText('<p className={`flex gap-2 ${x}`}>{t("a", { b: "Not this" })}</p>')).toEqual([]);
  });

  it('every file outside the list takes its text from the language files', () => {
    const offenders = [...files].filter(([f, text]) => text.length > 0 && !NOT_YET.includes(f));
    expect(offenders.map(([f]) => f), `typed-in text: ${JSON.stringify(Object.fromEntries(offenders.map(([f, t]) => [f, t.slice(0, 3)])), null, 1)}`).toEqual([]);
  });

  it('the list only names files that still have typed-in text', () => {
    const done = NOT_YET.filter((f) => (files.get(f)?.length ?? 0) === 0);
    expect(done, 'remove these from NOT_YET').toEqual([]);
  });
});
