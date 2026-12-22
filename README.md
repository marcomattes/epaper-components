# EPaper

[![npm version](https://img.shields.io/npm/v/@marcomattes/epaper-components.svg?style=flat-square&logo=npm)](https://www.npmjs.com/package/@marcomattes/epaper-components)
[![npm downloads](https://img.shields.io/npm/dm/@marcomattes/epaper-components.svg?style=flat-square&logo=npm)](https://www.npmjs.com/package/@marcomattes/epaper-components)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@marcomattes/epaper-components?style=flat-square&label=gzip)](https://bundlephobia.com/package/@marcomattes/epaper-components)
[![CI](https://img.shields.io/github/actions/workflow/status/marcomattes/epaper-components/ci.yml?branch=main&style=flat-square&logo=github&label=CI)](https://github.com/marcomattes/epaper-components/actions/workflows/ci.yml)
[![Quality Gate](https://img.shields.io/sonar/quality_gate/marcomattes_epaper-components?server=https%3A%2F%2Fsonarcloud.io&style=flat-square&logo=sonarqubecloud&label=quality%20gate)](https://sonarcloud.io/summary/new_code?id=marcomattes_epaper-components)
[![Coverage](https://img.shields.io/sonar/coverage/marcomattes_epaper-components?server=https%3A%2F%2Fsonarcloud.io&style=flat-square&logo=sonarqubecloud)](https://sonarcloud.io/component_measures?id=marcomattes_epaper-components&metric=coverage)
[![Website](https://img.shields.io/website?url=https%3A%2F%2Fepaper-components.dev&style=flat-square&label=epaper-components.dev)](https://epaper-components.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Custom Elements Manifest](https://img.shields.io/badge/CEM-1.0-blueviolet?style=flat-square)](https://github.com/webcomponents/custom-elements-manifest)
[![License: MIT](https://img.shields.io/npm/l/@marcomattes/epaper-components.svg?style=flat-square)](./LICENSE)
[![Provenance](https://img.shields.io/badge/npm-provenance-success?style=flat-square&logo=npm)](https://docs.npmjs.com/generating-provenance-statements)

> **[Site](https://epaper-components.dev/)** ·
> **[Storybook](https://epaper-components.dev/storybook/)**

EPaper is a component library of plain custom elements for user interfaces that
run on electrophoretic (e-paper, e-ink) displays. It ships 108 registered elements, a three-layer
CSS token system, strict TypeScript types and a Custom Elements Manifest. There
is no framework dependency and no runtime dependency at all; components extend
`EpaperElement` — a thin `HTMLElement` subclass that stands in for it where
there is no DOM, so the package imports cleanly in Node — or the shared
`BaseFormControl`, and render into the light DOM.

## Design constraints

Electrophoretic display controllers (EPDCs) drive pixels through a multi-step
waveform rather than refreshing a backlit matrix at a fixed frame rate. Full
panel refreshes take roughly 200–800 ms and are visible as a flash, partial
refreshes of a dirty rectangle take roughly 30–80 ms, and intermediate pixel
states persist as ghosting until a subsequent refresh clears them. Panels are
reflective, typically run at 150–300 ppi without sub-pixel anti-aliasing, and
render either in grayscale (Carta) or in a five-color gamut (Kaleido).

Those properties rule out a number of techniques that are unremarkable on
emissive displays, and the library is designed around that rather than around a
visual style. The sections below document each decision together with the
hardware behaviour it follows from.

### Animations and transitions

CSS transitions and animations produce intermediate pixel states that the
waveform cannot resolve cleanly, so they leave ghosting that survives several
refresh cycles. Both are therefore disabled globally in the base reset:

```css
/* src/styles/base.css */
.ink-page,
.ink-page *,
.ink-page *::before,
.ink-page *::after {
  transition: none !important;
  animation: none !important;
}
```

The source tree contains no `@keyframes` rules, and state changes are applied as
direct DOM mutations inside event handlers rather than through an animation
pipeline. Two components use `requestAnimationFrame`, both to coalesce
high-frequency input into a single write per frame rather than to animate
anything: `<e-splitter>` batches pointer-drag updates, and `<e-anchor>` batches
scroll-position updates. Without that coalescing each pointer or scroll event
would trigger its own partial refresh.

### Interaction states

Capacitive touch layers on e-paper hardware report contact, not proximity, so
there is no hover state to style; the library contains no `:hover` rule.
Opacity values and mid-tone greys are also avoided for state changes, because
partial-tone pixels dither inconsistently between refreshes and the same element
can end up rendering differently after a redraw. Interaction state is encoded in
primitives that survive 1-bit rendering:

| State    | Encoding                                                     |
| -------- | ------------------------------------------------------------ |
| Focus    | 3px solid `--ink-fg` outline + 2px offset (`:focus-visible`) |
| Pressed  | Foreground/background inversion on `:active`                 |
| Selected | `[aria-selected]` / `[aria-checked]` + flat fill flip        |
| Disabled | Diagonal hatch fill via `--ink-hatch-disabled`               |
| Error    | 3px border + `--ink-hatch-error` fill                        |

The hatch patterns are defined once in
[src/styles/tokens.css](packages/epaper-components/src/styles/tokens.css) and reused across every control,
so a disabled control reads as disabled at any refresh depth:

```css
--ink-hatch-disabled: repeating-linear-gradient(45deg, var(--ink-fg) 0 1px, transparent 1px 4px);
--ink-hatch-error: repeating-linear-gradient(45deg, var(--ink-fg) 0 1px, transparent 1px 5px);
--ink-hatch-cover: repeating-linear-gradient(45deg, var(--ink-bg) 0 2px, var(--ink-fg) 2px 6px);
```

Selection inverts the two ink colors (`background: var(--ink-fg); color: var(--ink-bg)`)
instead of tinting, for the same reason.

### DOM updates

Because the EPDC tracks dirty rectangles, the cost of an update scales with the
area that changed. Replacing a subtree marks a large region dirty and typically
forces a full refresh; mutating a single attribute or text node stays within a
partial refresh.

Components therefore render once in `connectedCallback`, guarded by a `_wired`
flag against double initialisation, and afterwards mutate through four typed
patch helpers in [src/core/dom.ts](packages/epaper-components/src/core/dom.ts). Each helper compares the
incoming value against the current one and returns early when they match:

```ts
patchText(node, value); // textContent, only on diff
patchAttr(el, name, value); // setAttribute / removeAttribute, only on diff
patchBoolAttr(el, name, on); // boolean attribute toggle, only on diff
patchClassModifier(el, prefix, mod); // BEM-style modifier swap, only on diff
```

The practical effect is that an `attributeChangedCallback` routed through
`patchAttr` costs nothing when a framework re-asserts a value it already set,
which is a common pattern in reactive renderers and would otherwise cause a
refresh per render pass.

Data-driven components work the same way: `<e-table>` and `<e-calendar>` patch
the cells that changed when new data arrives, and `<e-select>` syncs its option
rows. A structural change still rebuilds the component's own subtree, for example
another set of `columns` on `<e-table>` or a new `orientation` on `<e-steps>`.

### Light DOM

No component calls `attachShadow`; everything renders into the light tree via
`this.innerHTML`, with `esc()` applied to interpolated values. There are three
reasons, and all of them are specific to the deployment targets this library
expects:

1. **Native form participation.** Form-associated custom elements need the
   `<form>` to reach `name` and `value`. Shadow DOM complicates the `FormData`
   walk and requires additional focus-delegation handling.
2. **Restricted runtimes.** E-paper kiosks and readers frequently ship stripped
   or outdated browser builds in which Shadow DOM support is incomplete.
3. **Overridable styling.** The rendered tree is inspectable and can be
   restyled with ordinary selectors, without exposing a `::part` surface for
   every internal node.

### Form-associated controls

Eighteen components extend `BaseFormControl`
([src/core/base-form-control.ts](packages/epaper-components/src/core/base-form-control.ts)), which sets
`static formAssociated = true` and wires `ElementInternals` so that the control
participates in `FormData`, `form.reset()` and constraint validation without
additional JavaScript:

> `<e-input>`, `<e-textarea>`, `<e-input-number>`, `<e-pin-input>`,
> `<e-keypad>`, `<e-slider>`, `<e-rating>`, `<e-checkbox>`,
> `<e-checkbox-group>`, `<e-radio-group>`, `<e-toggle>`, `<e-select>`,
> `<e-cascader>`, `<e-tree-select>`, `<e-date-picker>`, `<e-time-picker>`,
> `<e-signature>`, `<e-upload>`.

`<e-button>` renders a native `<button>`, so `type="submit"` and `type="reset"`
act on the surrounding form and Enter in a field submits it. Together this allows
a form to be built and submitted from plain HTML, which matters for kiosk deployments that ship no application
framework.

### Stroke weights and icon geometry

At 150–300 ppi without sub-pixel anti-aliasing, 1px strokes lose contrast
against the reflective substrate and can disappear entirely after a partial
refresh. The token layer sets minimum weights accordingly:

```css
--ink-border-width: 2px; /* default */
--ink-border-width-strong: 4px; /* emphasis */
--ink-border-width-hair: 1px; /* only for inert dividers */
--ink-border-width-error: 3px; /* validation */
--ink-focus-width: 3px; /* focus ring */
```

The 66 icons in [src/core/icons.ts](packages/epaper-components/src/core/icons.ts) are rendered as stroked
paths with `stroke-width="2" fill="none" stroke-linecap="square" stroke-linejoin="miter"`.
Filled shapes are avoided below 32px because they dither visibly on Kaleido
panels, and square caps avoid the rounded endpoint artifacts that remain
visible into the next refresh.

### Touch target sizes

```css
--ink-control-h-sm: 36px;
--ink-control-h-md: 44px; /* default */
--ink-control-h-lg: 48px;
```

The 44px default follows the iOS Human Interface Guidelines minimum, which at
300 ppi corresponds to about 3.7 mm of physical glass. Capacitive layers
laminated onto e-paper modules generally resolve touch less precisely than those
on OLED panels, so the larger default is a reasonable baseline rather than a
generous one. It is a default, not a floor: compact controls opt into
`--ink-control-h-sm` deliberately — `<e-chip>` is 36px — and dense grids such
as the calendar's day cells size to content rather than to a control token.

### Color on Kaleido panels

Kaleido is the color e-paper panel family currently in production. Its native
gamut is exposed as flat tokens, without gradients or alpha compositing, since
both would be resolved through dithering:

```css
--kaleido-red: #d11a1a;
--kaleido-orange: #e26a1b;
--kaleido-yellow: #e8c81c;
--kaleido-green: #1f8a3b;
--kaleido-blue: #1e4fb8;
```

`<e-kaleido>` ([src/components/kaleido/kaleido.ts](packages/epaper-components/src/components/kaleido/kaleido.ts)) is a
diagnostic component that renders those colors alongside a Bayer-8 dithered
preview, so a swatch can be evaluated against its likely hardware rendering
before it ships.

### Typography

| Role        | Stack         | Line-height    | Rationale                                            |
| ----------- | ------------- | -------------- | ---------------------------------------------------- |
| Long prose  | `--ink-serif` | `1.6`          | Serifs remain legible on reflective grayscale.       |
| Body / UI   | `--ink-sans`  | `1.55`         | Above the web norm of ~1.3, since reading is slower. |
| Data / code | `--ink-mono`  | `1.55`         | Tabular alignment in forms and tables.               |
| Headings    | `--ink-sans`  | `1.15` (tight) | Density in toolbars and headers.                     |

### Where this library is not a good fit

The constraints above exclude several common UI patterns. If a project needs any
of the following, a conventional component library is the better choice:

- Shimmer effects or spinning progress indicators, which depend on motion.
  `<e-skeleton>` and `<e-progress>` exist as static placeholders — an outline
  block and a bar or step indicator that redraw once, with no animated variant.
- Hover-driven menus and tooltips, which have no input equivalent on e-paper.
  `<e-popover>` and `<e-dropdown>` cover the tap-driven equivalents; a true
  hover tooltip has nothing to bind to.
- Soft drop shadows and decorative color gradients or alpha compositing, which
  dither unpredictably; this is why Kaleido swatches are flat tokens with no
  gradient or alpha (see below). It does not rule out the library's own
  1-bit hatch fills, which are `repeating-linear-gradient`s of two flat colors
  rather than a blended one, or the `opacity: 0` used to keep a native
  `<input>` interactive while visually hidden under a styled control.
- Color-coded status indicators, since Carta is grayscale and Kaleido provides
  roughly five reliably distinguishable colors.
- Interaction at 60 fps, which the panel hardware cannot deliver.

## Install

```sh
npm install @marcomattes/epaper-components
```

Unreleased work is published continuously from `main` under the `dev` dist-tag.
It is useful for verifying a fix before it appears in a release, and is not
intended for production:

```sh
npm install @marcomattes/epaper-components@dev
```

## Quick start

The library ships three CSS layers — tokens, base reset and component styles.
They are separate so that consumers can replace the token layer or skip the
reset. For static HTML the combined bundle is the shortest path; the path below
assumes `node_modules` is reachable from the document, so in a served
application either copy the file into the public directory or point the tag at
your own asset path.

A bare specifier such as `@marcomattes/epaper-components/button` is a Node.js
resolution convention read from the package's `exports` map; a plain
`<script type="module">` cannot resolve it on its own. Either import the
built files by their real path under `dist/`, as below, or add an
[import map](https://developer.mozilla.org/docs/Web/HTML/Reference/Elements/script/type/importmap)
that reproduces the `exports` map's `import` targets one subpath at a time —
a single prefix mapping does not work here because the barrel resolves to
`dist/index.js` while every other subpath resolves under `dist/components/`.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <!-- Combined and minified: tokens + base + components, about 14 KB gzip. -->
    <link
      rel="stylesheet"
      href="node_modules/@marcomattes/epaper-components/dist/styles/epaper.min.css"
    />
    <script type="module">
      // Register only the components you use, by their built path. A leading
      // "./" is required — without it these would be bare specifiers, which
      // only a bundler or an import map can resolve.
      import './node_modules/@marcomattes/epaper-components/dist/components/button.js';
      import './node_modules/@marcomattes/epaper-components/dist/components/input.js';
      import './node_modules/@marcomattes/epaper-components/dist/components/form.js';
    </script>
  </head>
  <body class="ink-page">
    <e-form>
      <e-form-item label="Name">
        <e-input name="name" required></e-input>
      </e-form-item>
      <!-- e-button defaults to type="button"; a form submit control needs type="submit" explicitly. -->
      <e-button type="submit" variant="primary">Save</e-button>
    </e-form>
  </body>
</html>
```

In a project with a bundler, import the layers individually so that tokens
remain overridable through plain CSS:

```ts
import '@marcomattes/epaper-components/styles/tokens.css';
import '@marcomattes/epaper-components/styles/base.css';
import '@marcomattes/epaper-components/styles/components.css';

import '@marcomattes/epaper-components/button';
import '@marcomattes/epaper-components/input';
import '@marcomattes/epaper-components/select';
```

Importing the barrel registers every component at once:

```ts
import '@marcomattes/epaper-components';
```

This also applies to named imports. Every module registers its element as a side
effect, so `import { EButton } from '@marcomattes/epaper-components'` bundles the
whole library. Import from the subpath, or use `import type` for types.

### CommonJS and Jest

The package is ESM only, and its `exports` map declares no condition for
`require()`. Node reports that as `ERR_PACKAGE_PATH_NOT_EXPORTED: Package subpath
'./button' is not defined by "exports"`, which reads as if the path were wrong.
From CommonJS use a dynamic `import()`. Jest in its default CommonJS mode fails
the same way; run it with
[native ESM](https://jestjs.io/docs/ecmascript-modules).

## Stylesheets

Two distributions of the same three layers ship in the package:

| Subpath                                                        | Resolves to                                | When to use                              |
| -------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| `@marcomattes/epaper-components/tokens.css`                    | `src/styles/tokens.css` (source)           | Bundlers (Vite, Rollup, webpack 5).      |
| `@marcomattes/epaper-components/base.css`                      | `src/styles/base.css` (source)             | Bundlers.                                |
| `@marcomattes/epaper-components/components.css`                | `src/styles/components.css`                | Bundlers.                                |
| `@marcomattes/epaper-components/themes/mono-high-contrast.css` | `src/styles/themes/mono-high-contrast.css` | Optional high-contrast monochrome theme. |
| `@marcomattes/epaper-components/themes/kaleido.css`            | `src/styles/themes/kaleido.css`            | Optional Kaleido panel theme.            |
| `@marcomattes/epaper-components/styles.min.css`                | `dist/styles/epaper.min.css`               | Combined, minified bundle.               |
| `@marcomattes/epaper-components/tokens.min.css`                | `dist/styles/tokens.min.css`               | Standalone minified token layer.         |
| `@marcomattes/epaper-components/base.min.css`                  | `dist/styles/base.min.css`                 | Standalone minified reset.               |
| `@marcomattes/epaper-components/components.min.css`            | `dist/styles/components.min.css`           | Standalone minified component CSS.       |

The minified files are produced by [Lightning CSS](https://lightningcss.dev/)
(see [scripts/build-css.mjs](packages/epaper-components/scripts/build-css.mjs)) during `npm run build`, and
each one ships with a sibling `*.min.css.map`. Importing the unminified sources
keeps them readable and allows them to pass through a consumer's own CSS
pipeline.

### The pre-upgrade state

`base.css` hides custom elements that have no registration yet:

```css
.ink-page :not(:defined) {
  visibility: hidden;
}
```

Until its module has run, a custom element is an unstyled inline box holding
whatever the author wrote between the tags — raw label text, options as run-on
prose, no borders. Without this rule the page paints that first and then snaps
to the real layout once the script registers the element. On an EPDC that second
paint is a full refresh, which is exactly what the surgical-update rules
elsewhere in this library exist to avoid.

`:not(:defined)` matches only unregistered custom elements; built-in elements
always count as defined, so nothing authored in plain HTML is affected. It does
not distinguish this library's elements from anyone else's, though — a
third-party custom element nested inside `.ink-page` is held back on the same
terms, and stays hidden if its own script never registers it. CSS cannot match a
tag prefix, so the alternative would be a generated list of all 108 tags.

The other side of the trade is that a page whose script never arrives shows
nothing at all. Where either case matters, hand the unregistered elements their
content back:

```html
<noscript>
  <style>
    .ink-page :not(:defined) {
      visibility: visible;
    }
  </style>
</noscript>
```

Sizes of the minified files:

| File                         |     raw |    gzip |
| ---------------------------- | ------: | ------: |
| `tokens.min.css`             |  2.0 KB |  0.7 KB |
| `base.min.css`               |  1.8 KB |  0.7 KB |
| `components.min.css`         | 95.0 KB | 13.4 KB |
| `epaper.min.css`             | 98.7 KB | 14.3 KB |
| `mono-high-contrast.min.css` |  1.0 KB |  0.4 KB |
| `kaleido.min.css`            |  1.0 KB |  0.4 KB |

## Subpath imports and bundle size

Every one of the 83 component modules is shipped as a separate ES module under
`@marcomattes/epaper-components/<tag>`, and the barrel entry registers all 108
of the elements they define. The `sideEffects` allowlist in `package.json`
covers the component modules and the public CSS files, so importing a single
subpath pulls in that component, the components it renders and the shared core,
in Vite, Rollup, esbuild and webpack 5.

Compound elements that a parent component registers alongside itself — such as
`<e-form-item>` (registered by `form.ts`) or `<e-option>` (registered by
`select.ts`) — do not get their own subpath; importing the parent module
registers them too. `package.json` exposes 113 subpaths in total: the barrel,
84 component entries covering all 108 tags between them, five core-helper
entries, 22 CSS/source-map entries and the Custom Elements Manifest.

| Goal               | Import                                                           |
| ------------------ | ---------------------------------------------------------------- |
| Just one component | `import '@marcomattes/epaper-components/button';`                |
| Type imports only  | `import type { EButton } from '@marcomattes/epaper-components';` |
| Whole library      | `import '@marcomattes/epaper-components';`                       |

Bundling the full library through esbuild produces 67.7 KB brotli, `<e-button>`
alone 2.9 KB and `<e-input>` alone 6.2 KB. `npm run size` enforces a budget on each
of the three in CI. The CSS files are declared as having side effects, since they
apply globally, and are never tree-shaken.

## Forms

The 18 `BaseFormControl` subclasses listed
[above](#form-associated-controls) are [form-associated custom
elements](https://web.dev/articles/more-capable-form-controls). Giving one a
`name` attribute is enough for it to participate in submission, `FormData` and
`form.reset()`. Other interactive components such as `<e-segmented>`, `<e-chip>`
and `<e-tabs>` fire `e-change` but submit nothing.

`required` reports `valueMissing` for empty text, selection and file controls and
for unchecked checkbox and toggle controls. The text and number controls also
mirror their native input constraints through `ElementInternals.setValidity()`.
`<e-time-picker>` is never empty: without a `value` it starts at `00:00`, submits
that, and satisfies `required`. Where "no time chosen" has to be distinguishable,
use `<e-input type="time">`. `form.reset()` restores every control's
`default-value` attribute (or `default-checked` for
`<e-checkbox>`/`<e-toggle>`/`<e-radio>`), not its initial `value`.

```html
<form id="profile">
  <e-input name="email" type="email" required></e-input>
  <e-checkbox name="newsletter" label="Subscribe"></e-checkbox>
  <e-toggle name="dark-mode"></e-toggle>
  <e-select name="region">
    <e-option value="eu" label="Europe"></e-option>
    <e-option value="us" label="USA"></e-option>
  </e-select>
  <e-radio-group name="size">
    <e-radio value="s" label="S"></e-radio>
    <e-radio value="m" label="M"></e-radio>
  </e-radio-group>
  <e-checkbox-group name="topics" value="a,b">
    <e-cbox-option value="a" label="A"></e-cbox-option>
    <e-cbox-option value="b" label="B"></e-cbox-option>
  </e-checkbox-group>
  <e-date-picker name="birthday"></e-date-picker>
  <e-time-picker name="alarm"></e-time-picker>
  <button type="submit">Submit</button>
</form>

<script type="module">
  import '@marcomattes/epaper-components';
  document.getElementById('profile').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    // Object.fromEntries(fd) keeps only the last value for a repeated key,
    // which silently drops all but one of a checkbox-group's selections.
    // Read multi-value fields with getAll() instead:
    const data = Object.fromEntries(fd);
    data.topics = fd.getAll('topics');
    console.log(data);
  });
</script>
```

Form controls also expose the standard `name`, `value`, `disabled`, `required`,
`readOnly`, `form`, `labels`, `validity`, `validationMessage`, `willValidate`,
`checkValidity()` and `reportValidity()` members, and `focus()` moves focus to the
inner control.

## Events

Components communicate through `CustomEvent`s with an `e-` prefix, all of them
bubbling, and a typed `detail` payload. Because the names are shared, a listener
on a container also receives the events of the components nested inside it: an
`e-close` listener on `<e-dialog>` also hears an `<e-tag>` being dismissed in the
dialog's content. Check `event.target` before acting on one. The default is an `e-change` event
carrying `{ value: T }`; the following contracts differ from that default and
are stable API. There are 16 distinct event names in total:

| Event            | Detail                                                  | Fired by                                                                                                                                 |
| ---------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `e-change`       | `{ value: string }`                                     | `e-input`, `e-textarea`, `e-select`, `e-date-picker`, `e-time-picker`, `e-tree-select`, `e-tabs`, `e-segmented`, `e-menu`, `e-anchor`, … |
| `e-change`       | `{ value: string[] }`                                   | `e-cascader`, `e-checkbox-group`, `e-collapse`                                                                                           |
| `e-change`       | `{ value: number }`                                     | `e-pagination`, `e-input-number`, `e-slider`, `e-rating`                                                                                 |
| `e-change`       | `{ value: boolean }`                                    | `e-chip`, `e-redline`                                                                                                                    |
| `e-change`       | `{ value: number, band: 'low' \| 'normal' \| 'high' }`  | `e-meter`, when the clamped value crosses into another threshold band                                                                    |
| `e-change`       | `{ checked: boolean }`                                  | `e-checkbox`, `e-toggle`                                                                                                                 |
| `e-change`       | `{ files: File[] }`                                     | `e-upload`                                                                                                                               |
| `e-input`        | `{ value: string }`                                     | `e-input`, `e-textarea`, `e-pin-input`, before the committed `e-change`                                                                  |
| `e-input`        | `{ value: number }`                                     | `e-slider`, while dragging                                                                                                               |
| `e-click`        | `{ originalEvent: MouseEvent }`                         | `e-button`                                                                                                                               |
| `e-click`        | `{ value: number }`                                     | `e-back-top`; `value` is the scroll position when the button was pressed                                                                 |
| `e-select`       | `{ index: number }`                                     | `e-dropdown`                                                                                                                             |
| `e-select`       | `{ index: number, value: string }`                      | `e-float-button`, when a group action is activated                                                                                       |
| `e-select`       | `{ value: string }`                                     | `e-tree`, on row activation                                                                                                              |
| `e-select`       | `{ value: number[] }`                                   | `e-table`, when the row selection changes                                                                                                |
| `e-open`         | `{ value: true }`                                       | `e-dialog`, `e-popover`                                                                                                                  |
| `e-close`        | `{ value: string }`                                     | `e-tag`, `e-alert`, when the dismiss control is activated                                                                                |
| `e-close`        | `{ value: false }`                                      | `e-popover`                                                                                                                              |
| `e-close`        | `{ value: false, reason: DialogCloseReason }`           | `e-dialog`; `reason` says what dismissed it                                                                                              |
| `e-confirm`      | `{ value: true }`                                       | `e-popconfirm`                                                                                                                           |
| `e-cancel`       | `{ value: false }`                                      | `e-popconfirm`, on cancel, `Escape` or an outside click                                                                                  |
| `e-expand`       | `{ value: string, expanded: boolean }`                  | `e-tree`, when a node expands or collapses                                                                                               |
| `e-check`        | `{ value: string[] }`                                   | `e-tree`; every fully checked node, parents included, in document order                                                                  |
| `e-load`         | `{ value: 'src' \| 'fallback' \| 'placeholder' }`       | `e-image`, when a source finishes rendering                                                                                              |
| `e-sort`         | `{ key: string, direction: 'asc' \| 'desc' \| 'none' }` | `e-table`, on a header sort click (the component never reorders rows itself)                                                             |
| `e-submit`       | `{ form: HTMLFormElement }`                             | `e-form` (the native submit is `preventDefault`-ed)                                                                                      |
| `e-invalid`      | `{ controls: HTMLElement[], form: HTMLFormElement }`    | `e-form`, once per blocked submission, listing the controls that failed constraint validation                                            |
| `e-error`        | `{ error: Error, source: string }`                      | `e-table`, `e-cascader`, `e-tree`, `e-tree-select`, `e-calendar`, `e-agenda`, `e-form` on malformed JSON attributes                      |
| `e-error`        | `{ value: string }`                                     | `e-image`, `e-card-image`, when a source fails to load; `value` is the URL                                                               |
| `e-month-change` | `{ year: number, month: number }`                       | `e-calendar`, when the displayed month moves. `month` is zero-based, like `Date#getMonth`                                                |

The complete per-component list, including slots and attributes, is generated
into `dist/custom-elements.json`. For typed listeners the package exports an
`EChangeDetail<T>` helper. Because `'e-change'` isn't a key of
`HTMLElementEventMap`, `addEventListener` falls back to its untyped overload,
whose listener parameter type is `Event` — a listener typed to take
`CustomEvent<EChangeDetail<T>>` directly is narrower, and TypeScript's `strict`
mode rejects the assignment (`Argument of type '(e: CustomEvent<...>) => void'
is not assignable to parameter of type 'EventListenerOrEventListenerObject'`).
Type the parameter as `Event` and narrow inside the body instead:

```ts
import type { EChangeDetail } from '@marcomattes/epaper-components';

el.addEventListener('e-change', (e: Event) => {
  const { value } = (e as CustomEvent<EChangeDetail<string>>).detail;
  console.log(value);
});
```

## Theming

CSS custom properties are the public theming surface; the registry is documented
in [THEMING.md](./THEMING.md).

## E-paper data display

Seven display components cover persistent dashboard states without animation or
color-only meaning:

| Component         | Purpose                                                        |
| ----------------- | -------------------------------------------------------------- |
| `e-meter`         | Bounded measurement rendered as discrete segments.             |
| `e-sparkline`     | Monochrome mini-chart with a readable trend cue.               |
| `e-status-board`  | Keyed KPI matrix that patches changed cells in place.          |
| `e-change-marker` | Compact current value with a cue only when it changed.         |
| `e-last-updated`  | Relative update age with fresh, stale and expired states.      |
| `e-diff`          | Persistent previous/current comparison without color reliance. |
| `e-event-log`     | Keyed event/alarm list that inserts new rows in place.         |

`e-last-updated` deliberately starts no timer. Update its `now` attribute from
the application's existing refresh cycle, or call `refresh()` when a panel
redraw is already planned.

`e-event-log` is keyed by the `id` of each row. A new event is inserted as a
single node and an existing row is patched in place, so a live alarm list costs
a partial refresh of one row rather than a full-page flash — which is why it
replaces the `e-timeline` / `e-list` / `e-table` improvisations that live logs
used before.

## Schedules, retail labels and kiosk input

| Component     | Purpose                                                                              |
| ------------- | ------------------------------------------------------------------------------------ |
| `e-agenda`    | Day or week agenda on a proportional time axis, with the free stretches labelled.    |
| `e-price`     | Retail price with split major/minor typography, strike-through original, base price. |
| `e-barcode`   | EAN-13, EAN-8, UPC-A and Code 128 as 1-bit SVG, from a self-contained encoder.       |
| `e-rating`    | Star or smiley rating with 48px targets and full keyboard control.                   |
| `e-slider`    | Range slider with a wide grip, a printed readout and optional tick marks.            |
| `e-pin-input` | Fixed-length code entry as digit boxes, with auto-advance and paste support.         |
| `e-signature` | Signature pad on a canvas, submitted as a PNG `File`.                                |
| `e-keypad`    | On-screen numeric keypad, optionally typing into the control named by `for`.         |

`e-agenda` reads the same `{date, title, start?, end?, status?}` entries as
`e-calendar` — an entry without `start` is an all-day entry — and its "now"
marker is drawn only from the `now` attribute, so, like `e-last-updated`, it
owns no timer. `e-calendar` fires `e-month-change` when the displayed month
moves, which is the hook for loading that month's entries and writing them back
to `events`.

The five kiosk controls are all form-associated: they participate in `<form>`
submission, `FormData`, reset and BFCache restore like every other control in
the library.

## TypeScript and IDE integration

- **TypeScript:** importing the package augments `HTMLElementTagNameMap`, so
  `document.querySelector('e-button')` is typed as `EButton`. The declarations
  resolve under `moduleResolution` `bundler`, `node16` and `nodenext`.
- **VS Code:** `dist/vscode.html-custom-data.json` provides tag and attribute
  completion in plain HTML. The package's `contributes.html.customData` entry
  is the manifest field VS Code _extensions_ use — npm does not install it as
  one, so VS Code never reads it from a dependency automatically. Point the
  workspace at the file explicitly in `.vscode/settings.json`:
  ```json
  {
    "html.customData": [
      "./node_modules/@marcomattes/epaper-components/dist/vscode.html-custom-data.json"
    ]
  }
  ```
- **WebStorm:** `dist/web-types.json` provides the same in JetBrains IDEs via the
  `web-types` field.
- **Custom Elements Manifest:** `dist/custom-elements.json` follows the
  [CEM 1.0 schema](https://github.com/webcomponents/custom-elements-manifest).

## Browser support

| Browser      | Minimum | Limited by                                              |
| ------------ | ------- | ------------------------------------------------------- |
| Chrome, Edge | 94      | Class static blocks in the published modules            |
| Firefox      | 98      | `ElementInternals` and `<dialog>`                       |
| Safari       | 16.4    | Form-associated custom elements and class static blocks |

An older browser fails to parse the modules, so nothing registers and a polyfill
does not help. E-paper devices often ship an old WebView; check its version
first. `<e-status-board>` and `<e-diff>` use a container query for their
single-column layout, which needs Chrome 105 or Firefox 110; below that they keep
the wide layout.

## Framework integration

The components are plain custom elements, so every framework can render them. They
are not framework-aware, though. Most of them build their own DOM inside the
element, and a framework that keeps updating the children it rendered there can
break. Read [Known limitations with frameworks](#known-limitations-with-frameworks)
before putting dynamic children into a component.

### Server-side rendering

Every entry point — the barrel and each subpath — can be imported without a DOM,
for example during a Next.js, Nuxt, Astro or SvelteKit render. Registration is
skipped because there is no `customElements` registry, and no `typeof window`
guard is needed to keep the server from throwing.

On the client the order matters. **Hydrate first, then load the library.** With a
top-level import the elements upgrade before the framework hydrates. It then finds
the rendered DOM where it expects the authored children, and React reports
"Hydration failed", discards the server markup and renders the tree again. Load
the library from an effect at the root of the application, which runs after
hydration:

```tsx
'use client';
import { useEffect } from 'react';

export function RegisterEpaper() {
  useEffect(() => {
    void import('@marcomattes/epaper-components');
  }, []);
  return null;
}
```

The top-level imports in the framework examples below are for client-rendered
pages.

Server rendering does not produce the components' own markup. They build their
subtree in `connectedCallback`, which runs only in a browser, so the server emits
the custom element tag with the authored children inside it. This has two
consequences:

- **The first paint is the pre-upgrade one.** `base.css` hides not-yet-registered
  elements (`.ink-page :not(:defined)`) so a page repaints once instead of
  flashing unstyled content and then snapping into place — on an e-paper panel
  that second repaint is a full refresh, not a free one. The trade is that a
  page whose script never arrives shows nothing; the rule is one line to undo,
  see [Stylesheets](#stylesheets).
- **Do not pre-render the components' own output.** A snapshot of the rendered
  subtree, fed back in as server HTML, is not adopted on upgrade — the component
  renders again around it and you get the markup twice over. Ship the authored
  form (`<e-button>Save</e-button>`), not the upgraded one.

### React

React 19 attaches a listener for any function prop that starts with `on` and uses
the rest of the name verbatim as the event name. For `e-change` the prop is
therefore `one-change`. `onE-change` listens for an event called `E-change` and
never fires, and `onSubmit` observes the native `submit`, not `e-submit`.

```tsx
import { useState } from 'react';
import '@marcomattes/epaper-components/button';
import '@marcomattes/epaper-components/input';

export function EmailField() {
  const [email, setEmail] = useState('');
  return (
    <>
      <e-input
        name="email"
        type="email"
        label="E-mail"
        required
        one-change={(e) => setEmail(e.detail.value)}
      />
      <e-button variant="primary" disabled={email === ''}>
        Save
      </e-button>
    </>
  );
}
```

React 18 does not do this. Attach the listener through a ref there:

```tsx
const ref = useRef<EInput>(null);

useEffect(() => {
  const el = ref.current;
  if (!el) return;
  const onChange = (e: Event) => setEmail((e as CustomEvent<{ value: string }>).detail.value);
  el.addEventListener('e-change', onChange);
  return () => el.removeEventListener('e-change', onChange);
}, []);
```

React 19 sets a prop as a property if the element has one of that name, and as an
attribute otherwise. An object or array without a matching property ends up as
`"[object Object]"`, so it matters which properties exist:

| Element                                     | Settable properties                                 |
| ------------------------------------------- | --------------------------------------------------- |
| The 18 form controls                        | `name`, `value`, `disabled`, `required`, `readOnly` |
| `<e-checkbox>`, `<e-toggle>`                | additionally `checked`                              |
| `<e-cascader>`, `<e-tree-select>`           | additionally `data`, and `options` as an alias      |
| `<e-table>`                                 | `data`, `columns`                                   |
| `<e-tree>`                                  | `data`, `value`                                     |
| `<e-calendar>`, `<e-agenda>`                | `events`                                            |
| `<e-tabs>`, `<e-collapse>`, `<e-segmented>` | `value`                                             |
| `<e-button>`                                | `type`, `disabled`                                  |

Everything else is an attribute. Pass JSON attributes without a property, such as
`data` on `<e-status-board>`, as `JSON.stringify(...)`. React reserves `key` and
does not forward it, so identify an `<e-tab>` or `<e-collapse-panel>` with `value`
in JSX.

TypeScript needs the [JSX types](#typescript-jsx-augmentation) below.

### Vue 3

Vue needs to be told which tags to leave alone, after which the `@` shorthand
binds custom events directly:

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue';
export default {
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag.startsWith('e-'),
        },
      },
    }),
  ],
};
```

```vue
<script setup lang="ts">
import '@marcomattes/epaper-components/select';
const onChange = (e: CustomEvent<{ value: string }>) => console.log(e.detail.value);
</script>

<template>
  <e-select name="region" @e-change="onChange">
    <e-option value="eu" label="Europe" />
    <e-option value="us" label="USA" />
  </e-select>
</template>
```

### Angular 17+

Angular requires `CUSTOM_ELEMENTS_SCHEMA` once per component and accepts
hyphenated event names in its standard binding syntax:

```ts
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import '@marcomattes/epaper-components/checkbox';

@Component({
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: ` <e-checkbox name="agree" (e-change)="onChange($event)"></e-checkbox> `,
})
export class AgreeFormComponent {
  onChange(e: CustomEvent<{ checked: boolean }>) {
    console.log(e.detail.checked);
  }
}
```

### Svelte 5

Svelte treats any hyphenated tag as a custom element, so no configuration is
needed. Event binding uses the `on:` directive; it is deprecated in Svelte 5 in
favour of `onclick`-style properties, but remains the only syntax that can
express a hyphenated event name such as `e-change`:

```svelte
<script lang="ts">
  import '@marcomattes/epaper-components/toggle';
  function onChange(e: CustomEvent<{ checked: boolean }>) {
    console.log(e.detail.checked);
  }
</script>

<e-toggle name="dark" on:e-change={onChange} />
```

### TypeScript JSX augmentation

The shipped `dist/elements.d.ts` augments `HTMLElementTagNameMap`, which covers
`document.createElement` and `document.querySelector`. JSX typing is
framework-specific and belongs in the consuming project. Declare the attributes
and events you use next to React's own HTML attributes; without them `name`,
`type` or `variant` are type errors. For React 19:

```ts
// src/types/epaper-jsx.d.ts
import type { DetailedHTMLProps, HTMLAttributes } from 'react';
import type { EButton, EInput, EChangeDetail } from '@marcomattes/epaper-components';

type EpaperProps<E extends HTMLElement, Props> = DetailedHTMLProps<HTMLAttributes<E>, E> & Props;

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'e-button': EpaperProps<
        EButton,
        {
          type?: 'button' | 'submit' | 'reset';
          variant?: 'primary' | 'secondary' | 'destructive';
          disabled?: boolean;
          'one-click'?: (e: CustomEvent<{ originalEvent: MouseEvent }>) => void;
        }
      >;
      'e-input': EpaperProps<
        EInput,
        {
          name?: string;
          type?: string;
          label?: string;
          required?: boolean;
          disabled?: boolean;
          'one-change'?: (e: CustomEvent<EChangeDetail<string>>) => void;
        }
      >;
    }
  }
}
```

### Known limitations with frameworks

These follow from rendering into the light DOM.

**Conditional children break containers.** `<e-card>`, `<e-alert>`, `<e-dialog>`,
`<e-form>`, `<e-popover>`, `<e-result>` and similar components move their authored
children into an internal wrapper. React still expects those nodes directly under
the element, so inserting or removing one later throws `NotFoundError` from
`insertBefore` or `removeChild`. Text children of `<e-button>`, `<e-tag>`,
`<e-chip>`, `<e-link>`, `<e-text>` and `<e-title>` do not throw, but changing the
text replaces the rendered control with a bare text node.

What works:

- Keep the child list static and put what changes into one plain element of your
  own: `<e-card><div>{content}</div></e-card>`.
- Change the framework key to re-mount the element: `<e-button key={label}>`.
  This costs a repaint of the element.
- Prefer attributes (`label`, `title`, `value`) over children where a component
  offers both.
- Components that read child elements as data — `<e-select>`, `<e-tabs>`,
  `<e-timeline>`, `<e-menu>`, `<e-radio-group>` — leave them in place. Adding,
  removing and reordering keyed items works there.

**Cloned entry content.** The content of `<e-timeline-item>`, `<e-desc-item>` and
`<e-collapse-panel>` is displayed as a clone. Listeners attached to the authored
nodes do not fire, and a named form field inside is submitted twice. Use event
delegation, and keep form fields out of these elements.

**Rendered markup is not a round trip.** `cloneNode(true)`, or reading `outerHTML`
and parsing it again, copies the rendered subtree, and the copy wraps it a second
time. Create a new element from the authored markup.

**Define the elements after the HTML is parsed.** A component reads its children
when it connects. If the library is already defined while the parser is still
streaming the document, for example from an `async` script, an element can connect
before its children exist. A plain `<script type="module">` is deferred and safe.

**Inside another component's shadow root** the page's stylesheets do not apply.
Load the library's CSS in that root as well.

## Status

The current major is 2.x. Component attributes, events, slots and exported classes
are public API and follow [Semantic Versioning](https://semver.org/); breaking
changes require a major version and an entry in
[`CHANGELOG.md`](./CHANGELOG.md), which also documents the known limitations of
the current release.

## Repository

An npm-workspaces monorepo: one published package, four unpublished apps.

```
packages/
  epaper-components/       # The published package.
    src/
      core/                # Cross-cutting helpers: dom, icons, base-form-control,
                           # types, date, format, i18n.
      components/          # One directory per component; each calls define(...)
                           # at module scope.
      styles/              # Base CSS layers and optional panel themes.
                           # Public CSS surface.
      stories/             # Storybook documentation; not shipped.
      demo/                # Demo HTML wiring; not shipped.
apps/
  storybook/               # Storybook configuration; the stories live in the package.
  site/                    # Source of epaper-components.dev.
  sample-app/              # Runtime + compiled checks that this README stays accurate.
  bookstore/               # Larger end-to-end example app.
```

### Companion docs

| File                                   | Audience             | Purpose                                                                                                              |
| -------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`OVERVIEW.md`](./OVERVIEW.md)         | Users + contributors | Architecture deep-dive, API conventions, event-detail contract, framework-integration cheatsheet, known limitations. |
| [`THEMING.md`](./THEMING.md)           | Users                | CSS custom-property registry and override patterns.                                                                  |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Contributors         | Component-author conventions, release process and PR checklist.                                                      |
| [`CHANGELOG.md`](./CHANGELOG.md)       | Everyone             | Version history, migrations, and known limitations.                                                                  |
| [`SECURITY.md`](./SECURITY.md)         | Everyone             | Supported versions and how to report a vulnerability.                                                                |
| [`AGENTS.md`](./AGENTS.md)             | AI agents            | Working guide for Claude Code and similar tools.                                                                     |

## Development

```sh
npm install
npm run dev               # Vite playground (packages/epaper-components/src/demo) on http://localhost:8085
npm run storybook         # Storybook on :6006
npm run test              # Vitest in watch mode (browser/Chromium via Playwright)
npm run test:ci           # Vitest single run, CI-friendly
npm run test:refresh      # E-paper mutation and dirty-area budgets
npm run test:coverage     # Watch mode + v8 coverage report
npm run test:coverage:ci  # Single run + v8 coverage report
npm run test-storybook    # Run Storybook a11y/interaction tests
npm run build             # ES bundles + d.ts + minified CSS + CEM + tag map
npm run build-storybook   # Static Storybook for hosting
npm run analyze           # Re-emit custom-elements.json + elements.d.ts
npm run lint              # ESLint + Stylelint
npm run lint:check        # the same with --max-warnings=0 (CI gate)
npm run type-check        # tsc --noEmit
npm run format            # Prettier write
npm run format:check      # Prettier check (CI gate)
npm run size              # size-limit budget check on dist/
npm run size:why          # size-limit with bundle-analyzer
npm run docs:components   # Regenerate the component READMEs (needs dist/, CI checks the result)
npm run validate:sample-app        # this README's runtime claims, against dist/, in Chromium
npm run validate:sample-app:types  # this README's TypeScript snippets, strict-compiled against dist/ (bundler + nodenext)
```

### Build pipeline

`npm run build` runs four stages in order:

1. **`vite build`** emits per-component ES modules to `dist/components/*.js`, the
   barrel `dist/index.js` and shared chunks under `dist/chunks/`, each with a
   source map.
2. **`node scripts/build-css.mjs`** copies the base layers and optional themes
   from `src/styles/` to `dist/styles/`, runs them through Lightning CSS, writes
   `*.min.css` plus `*.min.css.map`, and concatenates the three base layers into
   `dist/styles/epaper.min.css`.
3. **`tsc -p tsconfig.build.json`** emits the `.d.ts` files into `dist/`, and
   `node scripts/flatten-dts.mjs` flattens them to match the `exports` map and adds
   the file extensions that `nodenext` resolution requires.
4. **`cem analyze` and `node scripts/gen-tag-map.mjs`** produce
   `dist/custom-elements.json`, `dist/web-types.json`,
   `dist/vscode.html-custom-data.json`, `dist/vscode.css-custom-data.json` and
   `dist/elements.d.ts`, which carries the `HTMLElementTagNameMap` augmentation.

### Static analysis and coverage

[SonarQube Cloud](https://sonarcloud.io/project/overview?id=marcomattes_epaper-components)
analyses every pull request and every push to `main`. The scan is the `sonar`
job in `.github/workflows/ci.yml`; it does not run the suite itself but consumes
the reports the test job produced, so the numbers on the dashboard are the
numbers CI actually measured:

| Report                       | Produced by             | Read via                            |
| ---------------------------- | ----------------------- | ----------------------------------- |
| `reports/coverage/lcov.info` | `@vitest/coverage-v8`   | `sonar.javascript.lcov.reportPaths` |
| `reports/test/sonar.xml`     | `vitest-sonar-reporter` | `sonar.testExecutionReportPaths`    |

There is only one test runner. Playwright is not a second suite — it is the
browser provider Vitest drives in browser mode, and two of the three Vitest
projects, `unit` (`src/**/*.test.ts`) and `storybook` (the a11y and interaction
stories), run in that same Chromium instance within a single `vitest run`. The
third, `ssr` (`src/**/__ssr__/`), runs in a Node environment instead: it covers
the paths that only exist where there is no DOM, which a browser cannot reach.
V8 collects coverage per project and merges it before writing, so `lcov.info` is
already the union of all three; nothing has to be combined afterwards. Should a genuinely separate
runner ever be added, `sonar.javascript.lcov.reportPaths` takes a
comma-separated list and Sonar unions the files itself.

`sonar-project.properties` holds the full configuration. The one rule to
remember when editing it: `sonar.coverage.exclusions` must mirror
`coverage.include` in `vitest.config.ts`. Sonar reads a source file with no
entry in `lcov.info` as 0% covered rather than as unmeasured, so a path that the
test run deliberately ignores has to be excluded on the Sonar side too.

The quality gate is blocking — `sonar.qualitygate.wait=true` makes a failing
gate fail the job instead of turning the badge red after CI has already passed.
Analysis needs a `SONAR_TOKEN` repository secret; without one the job logs a
notice and skips, which is what happens on pull requests from forks.

## Contributing

Pull requests are welcome; see [CONTRIBUTING.md](./CONTRIBUTING.md) for the
component-author conventions. Before opening one, confirm that
`npm run lint:check`, `npm run type-check`, `npm run test:ci` and `npm run build`
pass locally. CI runs the same checks plus Prettier and the size-limit budgets on
every pull request and on every push to `main`. CodeQL analysis runs alongside
it through GitHub's code scanning default setup, which is configured in the
repository settings rather than as a workflow file.

## Releasing

Releases are handled by `.github/workflows/release.yml`, which serves two npm
channels.

Every push to `main` that passes CI publishes a `<next-patch>-dev.<build>`
version under the `dev` dist-tag. The version is written inside the job and is
never committed, so `package.json` on `main` always reflects the last release.

A pushed tag matching `v<package.json version>` runs the release path in four
stages, each gating the next:

1. **Guard** confirms that the tag name matches the version in `package.json`
   and resolves the target dist-tag. A tag on a commit that was never bumped
   fails here, within seconds.
2. **Checks** runs the quality gate by calling `ci.yml` as a reusable workflow,
   so the release gate and the pull-request gate are the same definition rather
   than two copies.
3. **Release** publishes to npm with
   [provenance](https://docs.npmjs.com/generating-provenance-statements) through
   OIDC trusted publishing, and creates a GitHub Release whose notes are the
   matching `CHANGELOG.md` section, with the packed tarball attached.
4. **Update** installs the freshly published version from the registry into an
   empty project, registers the elements in jsdom to confirm the artifact works
   as shipped, verifies the provenance attestation, and redeploys the site and
   Storybook from the tagged source. The same version is also published to GitHub
   Packages.

Tags carrying a prerelease part, such as `v1.1.0-rc.1`, are published under the
`next` dist-tag instead of `latest`. The site is additionally redeployed after
the complete staged CI has passed on every push to `main`.

`main` requires a pull request, so the version bump is merged before the tag is
pushed; [CONTRIBUTING.md](./CONTRIBUTING.md) documents the exact sequence.

## Cross-browser testing

Every component story is tested on Chrome, Edge and desktop WebKit through
BrowserStack. Firefox and mobile WebKit can be run locally but are held out of the
CI matrix; `.github/workflows/browserstack.yml` records why next to the
`platform:` list. The suite rejects runtime and
rendering failures and also enforces that every registered custom element is
covered by Storybook. See [BROWSERSTACK.md](./BROWSERSTACK.md) for the complete
matrix, CI setup, reports, and local commands.

## License

MIT. See [LICENSE](./LICENSE).
