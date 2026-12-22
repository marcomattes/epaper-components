# Contributing to EPaper

Thanks for the interest. EPaper is a small, opinionated component library —
contributions are welcome but the bar for adding surface area is high.

## Development setup

```sh
git clone <repo>
cd epaper-components
npm install
npm run dev          # local Vite demo at http://localhost:8085
npm run storybook    # Storybook at http://localhost:6006
npm test             # Vitest browser-mode interaction tests
npm run type-check   # tsc --noEmit, must be clean
npm run lint:check   # ESLint + Stylelint, zero warnings
npm run build        # Build dist/, CEM, web-types, vscode-data
```

## Project layout

This is an npm-workspaces monorepo. The component library lives in
`packages/epaper-components` — that is the only package published to npm.
Everything else is a private, unpublished workspace that consumes it.

```
packages/epaper-components/   the library
  src/
    core/        # Cross-cutting helpers (dom, base-form-control, icons, i18n,
                 # format, date, tree, data, slug, types).
    components/  # One directory per component, <name>/<name>.ts, each ending
                 # with `define(...)`. Its tests live in components/__tests__/.
    styles/      # tokens.css, base.css, components.css. Public CSS surface.
    stories/     # Storybook documentation. Not shipped.
    demo/        # Demo HTML wiring. Not shipped.
  scripts/       # Build steps and generators (CSS, declarations, tag map, READMEs).
apps/site/                     the docs/marketing site (epaper-components.dev)
apps/storybook/                 the Storybook runner (config only — stories live
                                 in packages/epaper-components/src/stories)
apps/sample-app/                validates README claims against a real build
apps/bookstore/                 a larger end-to-end example app
```

Core modules carry their unit tests beside them (`src/core/dom.test.ts`);
component tests are grouped by concern in `src/components/__tests__/` rather
than per component, so a new test usually joins an existing suite there.

Root-level `npm run <script>` commands (`dev`, `build`, `test`, `lint`,
`type-check`, `storybook`, …) delegate to the right workspace, so day-to-day
commands are unchanged regardless of which package the underlying work lives
in.

## Component conventions

Every component file follows this shape:

```ts
import { define, EpaperElement, esc } from '../../core/dom';
import { BaseFormControl } from '../../core/base-form-control'; // for form inputs

/**
 * @summary One-line description.
 * @since v2.0.0
 *
 * @attr {string} [foo] - Attribute description.
 * @fires {CustomEvent<{value: string}>} e-change - Event description.
 * @slot trigger - Slot description.
 *
 * @example
 * <e-foo></e-foo>
 */
export class EFoo extends EpaperElement {
  static observedAttributes = ['foo'];

  private _wired = false;

  connectedCallback() {
    if (this._wired) return;
    this._wired = true;
    // Render once. Use `esc()` for any user-supplied string.
  }

  attributeChangedCallback(_n: string, _o: string | null, _v: string | null) {
    // Surgical updates. Never re-render the whole subtree.
  }

  disconnectedCallback() {
    // If you attached document/window listeners, call runCleanups(this).
  }
}

define('e-foo', EFoo);
```

### Required for every component

1. **JSDoc** with `@summary`, `@since`, `@attr`, `@fires`, `@slot` and at least
   one `@example`. The CEM analyzer reads this to produce IDE integrations. No
   JSDoc → no autocomplete in VS Code or WebStorm. `@since` carries the version
   the element first shipped in and belongs on every exported class, including
   the compound carriers a parent registers alongside itself.
2. **Use `esc()`** from `core/dom.ts` for every interpolated user value.
   Skipping it is an XSS vector. ESLint flags unescaped interpolation into
   `innerHTML`; add a case to `security.test.ts` for a new component.
3. **Form controls** must extend `BaseFormControl`, implement `serialize()` and
   `parse()`, and call `internals.setFormValue(...)` on every change.
4. **Global listeners** (`document`/`window`) must be registered with
   `onGlobal(this, ...)` and torn down via `runCleanups(this)` in
   `disconnectedCallback`.
5. **No transitions, no `:hover`.** Use `:focus-visible` and
   `[aria-selected]`/`[data-active]` for state cues.
6. **Light DOM only.** No `attachShadow`. Style via `components.css` and
   tokens.
7. **Add a Storybook story** under `src/stories/<group>/`. Stories are also
   the a11y test bed.

`.agents/new-component.md` walks through every file a new component touches,
including the `exports` entry, which is added by hand. After changing JSDoc, run
`npm run build && npm run docs:components` and commit the regenerated component
READMEs; CI fails when they are out of date.

### Public API stability

Once a component has shipped a story and a test, its attributes, events,
slots, and exported class are part of the public API. Renames or removals
require a major version bump.

## Tests

Vitest runs in browser mode and needs the Chromium build that belongs to the
pinned Playwright version:

```sh
npx playwright install chromium
```

The devcontainer already contains it. To use another binary, set its path in the
`PLAYWRIGHT_EXECUTABLE_PATH` environment variable.

`screenshots.test.ts` compares pixels, so its baselines only match the Playwright
container that CI uses. With any other Chromium build these tests fail locally;
skip them and do not commit locally rendered PNGs. When a change alters a
component's appearance or adds a story, push the branch and run the **Update
visual baselines** workflow on it (Actions tab). It commits the new PNGs to the
branch.

Add cases to the suite in `src/components/__tests__/` that fits the concern; do
not create a new suite file per component. Cover at minimum:

- Rendering with default attributes.
- Attribute reactivity via `attributeChangedCallback`.
- Event emission with the documented detail shape.
- For form controls: `FormData` round-trip from a `<form>` parent.
- For interactive components: keyboard activation paths.
- For a frequently updated component: add or update a scenario in
  `refresh-budget.test.ts`. Value-only interactions must not replace the host
  subtree; keep mutation count, element churn and approximated dirty area under
  an explicit per-scenario budget.

Run only the refresh scenarios with `npm run test:refresh`. The dirty-area
metric is a browser-side approximation based on mutated elements' bounding
rectangles; physical ghosting and waveform choice still require panel testing.

## Coverage and SonarQube

`npm run test:coverage:ci` writes everything the analysis needs:

```
reports/coverage/lcov.info   coverage, read by sonar.javascript.lcov.reportPaths
reports/test/sonar.xml       test results, read by sonar.testExecutionReportPaths
reports/coverage/index.html  the report to actually look at while writing tests
```

All three Vitest projects — `unit`, `storybook` and `ssr` — run in one
invocation and V8 merges their coverage before writing, so a line exercised only
by a story counts as covered. `ssr` runs in a Node environment rather than the
browser; put a test there (`src/**/__ssr__/`) only when it asserts what happens
with no DOM, which is the one thing the browser projects cannot show.

The thresholds in `vitest.config.ts` are a **regression floor, not a target**.
They sit just below the measured numbers — 99% lines, 100% functions, 98%
statements, 92% branches — so that a drop fails the run. The margin is below one
point, so a handful of untested statements turns CI red. The ratchet on top of it is Sonar's quality gate on
_new_ code, which holds every line a pull request touches to a high bar.

Two settings have to move together. `coverage.include` in `vitest.config.ts`
decides which files are measured; `sonar.coverage.exclusions` in
`sonar-project.properties` has to exclude everything outside that set, because
Sonar scores a file with no coverage data as 0% rather than as unmeasured. If
you add a directory of production code, add it to both.

To reproduce the analysis locally against SonarQube Cloud, with a token from
**My Account → Security**:

```sh
npm run test:coverage:ci
SONAR_TOKEN=<token> npx sonarqube-scanner
```

CI does the same in the `sonar` job of `ci.yml`, which downloads the reports
from the test job rather than re-running the suite. The quality gate is
blocking. Analysis is skipped, not failed, when `SONAR_TOKEN` is absent — that
is the case for pull requests from forks.

## Style

- TypeScript is strict. No `any` outside escape hatches.
- Run `npm run format` before committing.
- One concern per commit. Reformat-only commits should be separate from logic
  changes.

## Documentation changes

- `README.md` — getting started, install, top-level API, framework integration.
- `OVERVIEW.md` — architecture, API conventions, event-detail contract, known
  limitations. Update when changing cross-cutting patterns or the public event
  contract.
- `THEMING.md` — CSS custom properties and class names.
- `CONTRIBUTING.md` — author conventions (this file).
- `CHANGELOG.md` — every user-visible change. Add an entry in the same PR
  under the appropriate `[Unreleased]` section. Follow
  [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
- `AGENTS.md` — only update if you change patterns that AI agents should
  follow (hard rules, file conventions). Day-to-day docs go in OVERVIEW.md.
  `CLAUDE.md` is a one-line stub that imports it for Claude Code; leave it
  alone.
- `.agents/*.md` — task-specific checklists (PR review, adding a component)
  that go deeper than `AGENTS.md`. Update these when the underlying rule
  changes; `.claude/skills/` and `.github/copilot-instructions.md` are thin
  pointers into these files and rarely need touching themselves.

## Releasing

Publishing is automated in `.github/workflows/release.yml`. Never run
`npm publish` from a laptop — npm authenticates the workflow via Trusted
Publishing (OIDC), and a local publish would ship without provenance.

**`dev` channel.** Every push to `main` publishes once CI is green, as
`<next-patch>-dev.<run number>` under the `dev` dist-tag:

```sh
npm i @marcomattes/epaper-components@dev
```

The version is stamped inside the job and never committed, so `main` always
carries the last stable version in `package.json`.

**`latest` channel.** `main` is protected by a ruleset that requires a pull
request, so the version bump goes through one like any other change. The tag
is created afterwards, on the merged commit:

1. Move the `[Unreleased]` entries in `CHANGELOG.md` into a
   `## [x.y.z] — YYYY-MM-DD` section. Those lines become the GitHub Release
   notes verbatim; without a matching section the notes fall back to a link.
   Commit this on a release branch.
2. On the same branch, run `npm run bump-version -- patch|minor|major`. It bumps
   the version, builds, commits `package.json` and `package-lock.json`, and
   prints the remaining steps. It refuses to run on `main`.
3. Open the pull request and merge it **with a merge commit**. A squash or
   rebase merge rewrites the bump commit, which would leave the tag pointing
   at an object that never reaches `main`.
4. `git checkout main && git pull`, then tag the merged commit and push it:

   ```sh
   git tag -a vx.y.z -m "Release vx.y.z"
   git push origin vx.y.z
   ```

The tag run is staged: it first refuses any tag whose name is not
`v<package.json version>`, then re-runs the full quality gate by calling
`ci.yml` as a reusable workflow, then publishes and creates the GitHub Release,
and finally installs the published version from the registry to smoke-test it
and redeploys the site from the tagged source. A tag with a prerelease part
(`v1.1.0-rc.1`) is published under `next` rather than `latest`.

The tag run also publishes the version to GitHub Packages, in a separate job.
That registry is the default in `publishConfig.registry`; the npm jobs pass
`--registry https://registry.npmjs.org/` explicitly. Installing from GitHub
Packages requires a token even for public packages, so npm is the documented
source.

If the smoke test fails, the package is already on npm — it verifies the
published artifact rather than gating it. Fix forward with a patch release
rather than unpublishing.

## Event detail contract

Use `{ value: T }` as the default shape for `e-change`. The following shapes
are intentional exceptions matching native HTML semantic types — keep using
them rather than coercing to `value`:

- Boolean state (checkbox, toggle): `{ checked: boolean }`
- File payloads (upload): `{ files: File[] }`
- Pure-positional pickers (dropdown): `{ index: number }` on `e-select`
- Wrapper events (button click): `{ originalEvent: MouseEvent }` on `e-click`.
  `<e-link>` is a styling wrapper around `<a>` and dispatches nothing of its
  own — the native `click` is the event to listen for.

If you introduce a new component, prefer `{ value: T }` unless one of the
exceptions clearly applies.
