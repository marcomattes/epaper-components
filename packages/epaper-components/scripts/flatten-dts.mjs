// `tsc -p tsconfig.build.json` mirrors the source tree into dist/, so with
// each component living in its own `src/components/<name>/<name>.ts`
// folder, it emits `dist/components/<name>/<name>.d.ts` — nested, with
// import specifiers to match (`../../core/dom`, `../button/button`, and
// `dist/index.d.ts`'s barrel re-exports pointing at `./components/<name>/<name>`).
// The rest of the build (vite's `dist/components/<name>.js` entries) and the
// package's `exports` map both expect the flat pre-restructure shape, so
// this step moves each declaration file up a level, rewrites the import
// specifiers that assumed the nested location, and removes the now-empty
// folder.
//
// It then gives every relative specifier its file extension. The sources use
// `moduleResolution: Bundler` and import without one, and `tsc` copies the
// specifier into the declaration as written. A consumer on `nodenext` or
// `node16` cannot resolve that, and with `skipLibCheck: true` TypeScript does
// not report it: the affected types silently become `any`.
import { readdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import process from 'node:process';

const distDir = resolve('dist');
const componentsDir = resolve(distDir, 'components');

if (existsSync(componentsDir)) {
  const names = readdirSync(componentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(resolve(componentsDir, name, `${name}.d.ts`)));

  for (const name of names) {
    const from = resolve(componentsDir, name, `${name}.d.ts`);
    const to = resolve(componentsDir, `${name}.d.ts`);
    let content = readFileSync(from, 'utf8');
    // `../../core/x` -> `../core/x` (one level shallower once flattened).
    content = content.replaceAll('../../core/', '../core/');
    // `import '../other/other';` / `from '../other/other'` -> `./other`
    // (a same-folder sibling once flattened), for cross-component imports
    // like dropdown.ts's `import '../button/button'`.
    content = content.replace(/(['"])\.\.\/([a-zA-Z0-9-]+)\/\2\1/g, '$1./$2$1');
    writeFileSync(to, content, 'utf8');
    rmSync(resolve(componentsDir, name), { recursive: true });
  }

  const indexDtsPath = resolve(distDir, 'index.d.ts');
  if (existsSync(indexDtsPath)) {
    let indexContent = readFileSync(indexDtsPath, 'utf8');
    indexContent = indexContent.replace(
      /from '\.\/components\/([a-zA-Z0-9-]+)\/\1'/g,
      "from './components/$1'",
    );
    writeFileSync(indexDtsPath, indexContent, 'utf8');
  }

  console.log(`[flatten-dts] Flattened ${names.length} component declaration file(s).`);
}

/** `from './x'`, `import './x'` and `import('./x')`, relative specifiers only. */
const RELATIVE_SPECIFIER_RE = /(\bfrom\s+|\bimport\s+|\bimport\()(['"])(\.\.?\/[^'"]+)\2/g;

/** The specifier with the extension Node's ESM resolution needs, or null. */
function withExtension(fileDir, specifier) {
  const target = resolve(fileDir, specifier);
  if (specifier.endsWith('.js')) {
    return existsSync(target.replace(/\.js$/, '.d.ts')) ? specifier : null;
  }
  if (existsSync(`${target}.d.ts`)) return `${specifier}.js`;
  if (existsSync(resolve(target, 'index.d.ts'))) return `${specifier}/index.js`;
  return null;
}

const unresolved = [];
let rewritten = 0;
const declarations = readdirSync(distDir, { recursive: true })
  .filter((file) => file.endsWith('.d.ts'))
  .map((file) => resolve(distDir, file));

for (const file of declarations) {
  const before = readFileSync(file, 'utf8');
  const after = before.replace(RELATIVE_SPECIFIER_RE, (match, keyword, quote, specifier) => {
    const next = withExtension(dirname(file), specifier);
    if (next === null) {
      unresolved.push(`${relative(distDir, file)}: ${specifier}`);
      return match;
    }
    return `${keyword}${quote}${next}${quote}`;
  });
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    rewritten++;
  }
}

// Failing here is deliberate: a specifier that resolves to nothing would ship
// as an `any`, and no other build step looks at it.
if (unresolved.length > 0) {
  console.error('[flatten-dts] Relative imports without a declaration file:');
  for (const entry of unresolved) console.error(`  ${entry}`);
  process.exit(1);
}
console.log(`[flatten-dts] Added file extensions in ${rewritten} declaration file(s).`);
