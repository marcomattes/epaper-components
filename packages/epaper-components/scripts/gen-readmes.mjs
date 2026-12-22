// Generates per-component READMEs at `src/components/<name>/README.md` from
// the Custom Elements Manifest produced by `cem analyze`.
//
// Why: gives each component a versioned, source-of-truth README that browsers
// like GitHub render directly next to the source. The README is fully derived
// from JSDoc — never edit it by hand.
//
// Inputs:
//   • dist/custom-elements.json (must exist; run `cem analyze` first)
//   • src/components/<name>/<name>.ts, for the prose the manifest drops
//   • src/components/__tests__/__screenshots__/*-chromium-linux.png, the
//     visual-regression baselines
//
// Outputs:
//   • src/components/<name>/README.md, one per module, documenting every
//     custom element the module registers
//
// CI regenerates these files and fails on a difference, so the output has to
// be deterministic and already Prettier-formatted.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';
import ts from 'typescript';
// Both the site and these READMEs show one baseline per component and skip the
// ones that captured an empty container, so they share one index.
import { readShots } from '../../../apps/site/scripts/site-shots.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cemPath = resolve(root, 'dist/custom-elements.json');
const componentsDir = resolve(root, 'src/components');

if (!existsSync(cemPath)) {
  console.error(`[gen-readmes] ${cemPath} not found. Run "cem analyze" first.`);
  process.exit(1);
}

const cem = JSON.parse(readFileSync(cemPath, 'utf8'));

// Shot slugs are `<category>-<name>` with the hyphens of the component name
// removed: component file `input-number.ts` → slug `inputs-inputnumber`.
const { shots } = await readShots();
const screenshotByName = new Map(
  Object.values(shots).map((shot) => [shot.slug.split('-')[1], shot.file]),
);

/**
 * The version and prose of every class in a component source, by class name.
 *
 * Read from the source because the manifest has neither. The component JSDoc
 * puts `@since` above the prose, so a JSDoc parser reads everything up to the
 * next tag as the text of `@since`: the first line is the version, the rest is
 * the description. The analyzer follows that reading, does not emit `@since`,
 * and leaves `description` empty.
 */
function classDocs(sourcePath) {
  const docs = new Map();
  const source = ts.createSourceFile(
    sourcePath,
    readFileSync(sourcePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  source.forEachChild((node) => {
    if (!ts.isClassDeclaration(node) || !node.name) return;
    const since = ts.getJSDocTags(node).find((tag) => tag.tagName.text === 'since');
    const text = ts.getTextOfJSDocComment(since?.comment) ?? '';
    const [version = '', ...prose] = text
      .replaceAll(/\{@link\s+([^}\s]+)[^}]*\}/g, '`$1`')
      .split('\n');
    docs.set(node.name.text, { version: version.trim(), prose: prose.join('\n').trim() });
  });
  return docs;
}

const NONE = '_None._\n';

function escMd(s) {
  return String(s)
    .replaceAll('|', String.raw`\|`)
    .replaceAll(/\r?\n/g, ' ');
}

function attrsTable(attrs) {
  if (!attrs || attrs.length === 0) return NONE;
  const rows = attrs.map((a) => {
    const name = `\`${a.name}\``;
    const type = a.type?.text ? `\`${escMd(a.type.text)}\`` : '—';
    const def = a.default ? `\`${escMd(a.default)}\`` : '—';
    const desc = a.description ? escMd(a.description) : '';
    return `| ${name} | ${type} | ${def} | ${desc} |`;
  });
  return (
    ['| Attribute | Type | Default | Description |', '| --- | --- | --- | --- |', ...rows].join(
      '\n',
    ) + '\n'
  );
}

function eventsTable(all) {
  // The analyzer records a `dispatchEvent` whose event name is a variable as an
  // event called "undefined". The JSDoc `@fires` entries carry the real names.
  const events = (all ?? []).filter((e) => e.name && e.name !== 'undefined');
  if (events.length === 0) return NONE;
  const rows = events.map((e) => {
    const name = `\`${e.name}\``;
    const type = e.type?.text ? `\`${escMd(e.type.text)}\`` : '—';
    const desc = e.description ? escMd(e.description) : '';
    return `| ${name} | ${type} | ${desc} |`;
  });
  return ['| Event | Detail | Description |', '| --- | --- | --- |', ...rows].join('\n') + '\n';
}

function slotsTable(slots) {
  if (!slots || slots.length === 0) return NONE;
  const rows = slots.map((s) => {
    const name = s.name ? `\`${s.name}\`` : '_(default)_';
    const desc = s.description ? escMd(s.description) : '';
    return `| ${name} | ${desc} |`;
  });
  return ['| Slot | Description |', '| --- | --- |', ...rows].join('\n') + '\n';
}

function propertiesTable(members) {
  const props = (members ?? []).filter(
    (m) => m.kind === 'field' && m.privacy !== 'private' && m.privacy !== 'protected' && !m.static,
  );
  if (props.length === 0) return NONE;
  const rows = props.map((p) => {
    const name = `\`${p.name}\``;
    const type = p.type?.text ? `\`${escMd(p.type.text)}\`` : '—';
    const ro = p.readonly ? 'yes' : 'no';
    const desc = p.description ? escMd(p.description) : '';
    return `| ${name} | ${type} | ${ro} | ${desc} |`;
  });
  return (
    ['| Property | Type | Read-only | Description |', '| --- | --- | --- | --- |', ...rows].join(
      '\n',
    ) + '\n'
  );
}

/** The API tables of one element. A companion element lists only what it has. */
function apiSections(decl, level, includeEmpty) {
  const heading = '#'.repeat(level);
  const sections = [
    ['Attributes', attrsTable(decl.attributes), includeEmpty],
    ['Events', eventsTable(decl.events), includeEmpty],
    ['Slots', slotsTable(decl.slots), includeEmpty],
    ['Properties', propertiesTable(decl.members), false],
  ];
  return sections
    .filter(([, table, always]) => always || table !== NONE)
    .map(([title, table]) => `${heading} ${title}\n\n${table}`)
    .join('\n');
}

/** Summary, prose and version of one element. */
function intro(decl, docs) {
  const { version, prose } = docs.get(decl.name) ?? { version: '', prose: '' };
  const parts = [decl.summary, decl.description || prose, version && `Since ${version}.`];
  return parts
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join('\n\n');
}

function buildReadme(name, elements) {
  const docs = classDocs(resolve(componentsDir, name, `${name}.ts`));
  // The element the module is named after leads; it is not always declared first.
  const main = elements.find((d) => d.tagName === `e-${name}`) ?? elements[0];
  const companions = elements.filter((d) => d !== main);

  const screenshot = screenshotByName.get(name.replaceAll('-', ''));
  const image = screenshot
    ? `<p><img alt="${main.tagName} screenshot" src="../__tests__/__screenshots__/${screenshot}" width="480" /></p>\n\n`
    : '';

  return [
    '<!-- AUTO-GENERATED by scripts/gen-readmes.mjs from JSDoc + Custom Elements Manifest. DO NOT EDIT. -->',
    `# \`<${main.tagName}>\``,
    `${image}${intro(main, docs)}`,
    `> Source: [${name}.ts](./${name}.ts)`,
    apiSections(main, 2, true),
    ...companions.flatMap((decl) => [
      `## \`<${decl.tagName}>\``,
      intro(decl, docs),
      apiSections(decl, 3, false),
    ]),
  ].join('\n\n');
}

let written = 0;
let documented = 0;
for (const mod of cem.modules ?? []) {
  if (!mod.path?.startsWith('src/components/')) continue;
  const elements = (mod.declarations ?? []).filter((d) => d.kind === 'class' && d.customElement);
  if (elements.length === 0) continue;
  const name = basename(mod.path, '.ts');
  const outPath = resolve(componentsDir, name, 'README.md');
  const options = await prettier.resolveConfig(outPath);
  const content = await prettier.format(buildReadme(name, elements), {
    ...options,
    filepath: outPath,
  });
  writeFileSync(outPath, content, 'utf8');
  written++;
  documented += elements.length;
}

console.log(
  `[gen-readmes] Wrote ${written} README files covering ${documented} elements to src/components/`,
);
