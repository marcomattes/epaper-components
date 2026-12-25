// Shared DOM/string helpers used by every component.

/**
 * Stringifies anything for `esc()`. Deliberately mirrors `String(s ?? '')`'s
 * behavior — including a bare object falling back to "[object Object]" and a
 * custom `toString()` being honored — just without the literal `String(x)`
 * call on a non-primitive that trips static "may stringify as an object"
 * analysis; `Object.prototype.toString` runs the same either way.
 */
function stringify(s: unknown): string {
  if (typeof s === 'string') return s;
  if (s == null) return '';
  return (s as { toString(): string }).toString();
}

export const esc = (s: unknown): string =>
  stringify(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

/**
 * Minimal HTML template helper. Interpolated values are always escaped;
 * authored markup belongs in the static template strings.
 */
export const html = (strings: TemplateStringsArray, ...values: unknown[]): string =>
  strings.reduce<string>((acc, s, i) => acc + s + (i < values.length ? esc(values[i]) : ''), '');

/**
 * Schemes that run or carry script when a link is followed. Everything else is
 * left alone: `mailto:`, `tel:`, `sms:`, `blob:` and a kiosk shell's own
 * deep-link scheme are ordinary link targets.
 */
const SCRIPT_SCHEMES = new Set(['javascript:', 'vbscript:', 'data:']);

/**
 * Return `url` when it is safe to write into an `href`, else `null`.
 *
 * The scheme is read by the platform's own URL parser rather than a pattern,
 * because that parser also drops the leading whitespace, embedded tabs and
 * mixed case (`" Java\tScript:"`) a pattern has to be taught about one by one.
 *
 * For link targets only. An `<img src>` never executes a script URL, so image
 * components write their source through unfiltered.
 */
export function safeUrl(url: string | null): string | null {
  if (url == null) return null;
  let scheme: string;
  try {
    scheme = new URL(url).protocol;
  } catch {
    // No scheme of its own, so it resolves against the page and cannot be a
    // script URL.
    return url;
  }
  return SCRIPT_SCHEMES.has(scheme) ? null : url;
}

export const boolAttr = (el: Element, name: string): boolean =>
  el.hasAttribute(name) && el.getAttribute(name) !== 'false';

export function numAttr(el: Element, name: string, dflt: number): number {
  const v = el.getAttribute(name);
  if (v == null || v.trim() === '') return dflt;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : dflt;
}

/** Read a finite integer attribute, falling back for fractions and invalid input. */
export function intAttr(el: Element, name: string, dflt: number): number {
  const parsed = numAttr(el, name, dflt);
  return Number.isInteger(parsed) ? parsed : dflt;
}

/** Read a finite number attribute and clamp it to an inclusive range. */
export function clampedNumAttr(
  el: Element,
  name: string,
  dflt: number,
  min: number,
  max: number,
): number {
  return Math.min(max, Math.max(min, numAttr(el, name, dflt)));
}

/**
 * The base class every component extends, instead of `HTMLElement` directly.
 *
 * In a browser this *is* `HTMLElement` — same object, no wrapper, no cost. On a
 * server (Next.js, Nuxt, Astro, a Vitest node-environment suite) there is no
 * `HTMLElement` binding at all, and a bare `class E extends HTMLElement` throws
 * `ReferenceError` while the module is still being evaluated. That made every
 * import of this library — the barrel and every subpath alike — unusable in a
 * server render, even from a file the framework only ever runs on the client.
 *
 * Extending this instead makes the import a no-op outside a browser: the
 * classes are constructed but never registered (see {@link define}) and never
 * instantiated, because an upgrade can only happen in a document. Nothing else
 * in the library touches a DOM global at module scope, so an SSR pass now
 * imports cleanly and the components upgrade on the client as usual.
 *
 * The stand-in carries no behaviour. It is never instantiated server-side, so
 * it only has to be a constructor that keeps `extends` and the subclass type
 * valid, which `Object` already is.
 */
export const EpaperElement: typeof HTMLElement =
  typeof HTMLElement === 'undefined' ? (Object as unknown as typeof HTMLElement) : HTMLElement;

/** Tags already reported by {@link define}, so each collision warns once. */
const COLLISIONS = new Set<string>();

/**
 * Register a custom element, once. Silently does nothing where there is no
 * `customElements` registry — see {@link EpaperElement} for why.
 *
 * The first registration wins. A *different* constructor under a taken name
 * means a second copy of the library (or a foreign element) is on the page and
 * half of it is not running, so that case is reported once per tag.
 */
export const define = (name: string, ctor: CustomElementConstructor): void => {
  if (typeof customElements === 'undefined') return;
  const existing = customElements.get(name);
  if (!existing) {
    customElements.define(name, ctor);
  } else if (existing !== ctor && !COLLISIONS.has(name)) {
    COLLISIONS.add(name);
    console.warn(
      `[epaper-components] <${name}> is already registered by a different class; keeping the first one. Is the library loaded twice?`,
    );
  }
};

/** Unique-enough DOM id for an aria relationship, drawn from the platform CSPRNG. */
export const randId = (prefix: string): string => {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return `${prefix}-${bytes[0].toString(36)}`;
};

/**
 * Tiny per-element cleanup registry used by components that attach global
 * listeners (document/window). Prevents the per-mount memory leaks that come
 * from anonymous handlers on `document.addEventListener`.
 *
 * Components call `addCleanup(this, fn)` when wiring; on `disconnectedCallback`
 * they call `runCleanups(this)` which invokes every registered fn once.
 */
const CLEANUPS = new WeakMap<object, Array<() => void>>();

export function addCleanup(host: object, fn: () => void): void {
  let arr = CLEANUPS.get(host);
  if (!arr) {
    arr = [];
    CLEANUPS.set(host, arr);
  }
  arr.push(fn);
}

/**
 * Drop a single previously registered cleanup without running it. Used by
 * components that re-register a listener while mounted (e.g. re-pointing a
 * scroll target) so the registry does not grow with every rebind.
 */
export function removeCleanup(host: object, fn: () => void): void {
  const arr = CLEANUPS.get(host);
  if (!arr) return;
  const i = arr.indexOf(fn);
  if (i !== -1) arr.splice(i, 1);
}

export function runCleanups(host: object): void {
  const arr = CLEANUPS.get(host);
  if (!arr) return;
  for (const fn of arr) {
    try {
      fn();
    } catch {
      /* ignore cleanup failures */
    }
  }
  arr.length = 0;
}

/**
 * Attach a global listener to `document` or `window` and auto-register the
 * removal under the host's cleanup registry. The host should call
 * `runCleanups(this)` from its `disconnectedCallback`.
 */
export function onGlobal<K extends keyof DocumentEventMap>(
  host: object,
  target: Document,
  type: K,
  listener: (ev: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function onGlobal<K extends keyof WindowEventMap>(
  host: object,
  target: Window,
  type: K,
  listener: (ev: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function onGlobal(
  host: object,
  target: Document | Window,
  type: string,
  listener: EventListener,
  options?: AddEventListenerOptions,
): () => void {
  target.addEventListener(type, listener, options);
  const remove = (): void => target.removeEventListener(type, listener, options);
  addCleanup(host, remove);
  return remove;
}

/**
 * Watch a host's authored data-carrier children (`<e-timeline-item>`,
 * `<e-desc-item>`, `<e-option>`, …) and re-run `sync` when they change.
 *
 * Components that read their entries from child elements used to do so once,
 * in `connectedCallback`, which froze them: an item appended later never
 * rendered. This gives them a single reactive contract instead.
 *
 * Two things make it safe to observe a host that also renders into itself:
 *
 * - `isOutput` marks the component's own rendered subtree. An incoming batch
 *   of records that only touches it is dropped, so it never even schedules a
 *   sync.
 * - Whatever `sync` itself writes — into the rendered output, or directly
 *   onto an authored carrier (e.g. hiding it with `display: none`, or an
 *   attribute `attributeFilter` is watching) — is drained with
 *   `observer.takeRecords()` right after `sync()` returns, still inside the
 *   same microtask. That empties the observer's pending record queue before
 *   the browser's own "notify mutation observers" step gets a chance to run,
 *   so those self-caused records never reach this callback and can't
 *   schedule a follow-up sync. This is what actually makes a sync loop-proof:
 *   `isOutput` alone cannot, since a self-write that lands on the carrier
 *   itself isn't "output" and would otherwise come back as a normal,
 *   `relevant` record in some future callback.
 *
 * Records that survive both of the above are coalesced into one `sync()` per
 * microtask, so a burst of appends repaints once rather than once per item —
 * the same reasoning as the patch helpers below.
 *
 * `attributeFilter` accepts either a list of attribute names to watch, or
 * `true` to watch every attribute in the subtree. Pass `true` when an edit
 * worth reacting to can land anywhere inside an item's markup — e.g. an
 * `href` on a link inside its default-slot content — rather than only on
 * the item element's own named attributes.
 *
 * The observer is disconnected through the host's cleanup registry, so a
 * component that already calls `runCleanups(this)` in `disconnectedCallback`
 * needs no extra teardown.
 */
export function observeItems(
  host: HTMLElement,
  sync: () => void,
  opts: { attributeFilter?: string[] | true; isOutput?: (node: Node) => boolean } = {},
): MutationObserver {
  const { attributeFilter, isOutput } = opts;
  let queued = false;
  let stopped = false;

  const observer = new MutationObserver((records) => {
    if (queued || stopped) return;
    const relevant = isOutput ? records.some((r) => !isOutput(r.target)) : records.length > 0;
    if (!relevant) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      // A sync scheduled in the same task the host was removed in would
      // otherwise still run, one microtask after `runCleanups` disconnected
      // the observer — rendering into a detached subtree that nothing will
      // ever paint, on a component the page has already let go.
      if (stopped) return;
      sync();
      // Drain records `sync()` itself just produced before the browser's own
      // microtask can deliver them back to this callback — see doc comment.
      observer.takeRecords();
    });
  });

  observer.observe(host, {
    childList: true,
    subtree: true,
    characterData: true,
    ...(attributeFilter
      ? { attributes: true, ...(attributeFilter === true ? {} : { attributeFilter }) }
      : {}),
  });
  addCleanup(host, () => {
    stopped = true;
    observer.disconnect();
  });
  return observer;
}

/** Attributes whose value is one id, or a space-separated list of them. */
const IDREF_ATTRS = [
  'for',
  'headers',
  'list',
  'aria-labelledby',
  'aria-describedby',
  'aria-controls',
  'aria-owns',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
] as const;

const IDREF_SELECTOR = IDREF_ATTRS.map((attr) => `[${attr}]`).join(',');

/**
 * Copy a data carrier's child nodes into `target`, replacing whatever was
 * there before.
 *
 * The nodes are cloned rather than moved, because the carrier stays in the
 * light DOM as the component's source of truth (see {@link observeItems}) and
 * must keep its own content to re-sync from. Cloning an `id` verbatim would
 * put the same one in the document twice, which is invalid HTML and quietly
 * breaks `getElementById`; dropping it instead broke the other half, because
 * a `label[for]` or `aria-describedby` inside the copy then pointed at the
 * *hidden* authored element rather than at the visible one beside it. So each
 * id is rewritten to a fresh one and every reference within the copy is
 * repointed at it. The authored element keeps its own id and remains the one a
 * page script addresses; edits to it flow back through the observer.
 *
 * Form controls are the one thing not to put in an item body: the authored
 * carrier is only hidden, not removed, so a named field inside it stays a
 * submitting member of its form and the copy submits alongside it.
 */
export function cloneItemBody(item: Element, target: Element): void {
  const fragment = document.createDocumentFragment();
  for (const node of item.childNodes) fragment.appendChild(node.cloneNode(true));
  const renamed = renameIds(fragment);
  if (renamed.size > 0) repointIdRefs(fragment, renamed);
  target.replaceChildren(fragment);
}

/** Give every id in the copy a fresh one; returns old → new. */
function renameIds(fragment: DocumentFragment): Map<string, string> {
  const renamed = new Map<string, string>();
  for (const el of fragment.querySelectorAll('[id]')) {
    const previous = el.getAttribute('id');
    if (!previous) continue;
    const next = randId('ink-clone');
    renamed.set(previous, next);
    el.setAttribute('id', next);
  }
  return renamed;
}

/**
 * Point every reference inside the copy at the copy's own ids.
 *
 * Both single-id (`for`, `list`) and id-list (`aria-labelledby`, `headers`)
 * attributes split the same way; a token naming an element outside the item is
 * left alone so a page-level hint still resolves.
 */
function repointIdRefs(fragment: DocumentFragment, renamed: Map<string, string>): void {
  for (const el of fragment.querySelectorAll(IDREF_SELECTOR)) {
    for (const attr of IDREF_ATTRS) {
      const value = el.getAttribute(attr);
      if (value == null) continue;
      const remapped = value
        .split(/\s+/)
        .filter(Boolean)
        .map((token) => renamed.get(token) ?? token)
        .join(' ');
      if (remapped !== value) el.setAttribute(attr, remapped);
    }
  }
}

/* ----------------------------------------------------------------------- *
 * Reactive patch helpers (E-paper friendly).
 *
 * These helpers mutate the DOM only when the new value actually differs from
 * the current value. That keeps the dirty-rectangle small so the EPDC can
 * choose a fast partial-refresh waveform (DU/A2, ~30-80 ms) instead of a
 * full GC16 flash (~200-800 ms). They never replace whole subtrees: child
 * nodes keep their identity, which is exactly what e-paper browsers reward.
 * ----------------------------------------------------------------------- */

/** Set `node.textContent` only if it changed. */
export function patchText(node: Node, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

/** Set or remove an attribute only if the value actually changed. */
export function patchAttr(el: Element, name: string, value: string | null | undefined): void {
  const cur = el.getAttribute(name);
  if (value == null) {
    if (cur !== null) el.removeAttribute(name);
  } else if (cur !== value) {
    el.setAttribute(name, value);
  }
}

/** Toggle a boolean attribute. */
export function patchBoolAttr(el: Element, name: string, on: boolean): void {
  const has = el.hasAttribute(name);
  if (on && !has) el.setAttribute(name, '');
  else if (!on && has) el.removeAttribute(name);
}

/**
 * Maintain a single class with the given `prefix` (e.g. `ink-btn--`). Removes
 * any existing class starting with `prefix` and adds `prefix + modifier` when
 * `modifier` is non-null. Other classes are preserved. A modifier containing
 * whitespace cannot be a class token — `classList.add` throws on it — and is
 * treated as absent.
 */
export function patchClassModifier(el: Element, prefix: string, modifier: string | null): void {
  // Snapshot first: classList is live, so removing during iteration would skip
  // whichever class shifts into the freed index. One `remove` call also records
  // one attribute mutation instead of one per stale class.
  const stale = [...el.classList].filter((c) => c.startsWith(prefix) && c !== prefix + modifier);
  if (stale.length > 0) el.classList.remove(...stale);
  if (modifier && !/\s/.test(modifier) && !el.classList.contains(prefix + modifier)) {
    el.classList.add(prefix + modifier);
  }
}

/** Wrap current children in a new element; returns the wrapper. */
export function captureWrap(host: HTMLElement, tag = 'span'): HTMLElement {
  const wrap = document.createElement(tag);
  while (host.firstChild) wrap.appendChild(host.firstChild);
  host.appendChild(wrap);
  return wrap;
}

/* ----------------------------------------------------------------------- *
 * Ownership of the light DOM.
 *
 * A component renders into the same children list its author writes to, so it
 * cannot assume that list is touched once, by itself, on connect. The children
 * may arrive later (a parser still streaming the page, an `append()`), they may
 * be replaced wholesale (`textContent = …`), and a host may start out holding
 * the output of another instance (`cloneNode(true)`, an `outerHTML` round trip,
 * pre-rendered HTML). `adoptContent` handles that for components that move
 * their children into a wrapper, `keepOutput` for those that render next to
 * their data carriers.
 *
 * Previous output is recognised by the class of the rendered root as a direct
 * child of the host. No marker attribute is needed.
 * ----------------------------------------------------------------------- */

/**
 * Whether the parser may still be inside `host`, in which case `retry` runs
 * once the document is complete. Unwrapping previous output earlier would
 * detach the container the parser is writing to and lose the rest of it.
 */
function stillParsing(host: Node, retry: () => void): boolean {
  if (document.readyState !== 'loading') return false;
  for (let node: Node | null = host; node; node = node.parentNode) {
    if (node.nextSibling) return false;
  }
  // `once` removes it again, and the event fires a single time per document.
  document.addEventListener('DOMContentLoaded', retry, { once: true });
  return true;
}

/** An element or non-blank text; whitespace and comments are not content. */
export const isContent = (n: Node): boolean =>
  n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue!.trim() !== '');

/**
 * The one element among `nodes`, apart from `out` and blank text, else null.
 * Previous output is only taken as such when it is all there is: beside other
 * content the same class may well be the author's own markup.
 */
function onlyElement(nodes: Node[], out: Node): Element | null {
  const solid = nodes.filter((n) => n !== out && isContent(n));
  return solid.length === 1 && solid[0]!.nodeType === 1 ? (solid[0] as Element) : null;
}

/** Where a wrapper component puts its author's nodes; see {@link adoptContent}. */
export interface ContentLayout {
  /** Selector that identifies the rendered root among the host's children. */
  root: string;
  /** Selectors, relative to the root, of the containers holding authored nodes. Default: the root. */
  slots?: string[];
  /** Whether an element inside such a container was rendered by the component. */
  own?: (el: Element) => boolean;
  /** The container for an authored node, or null when the callback dealt with it itself. Default: the root. */
  place?: (node: Node) => Element | null;
  /** Runs after content changed later on; `reseated` when the root had been removed from the host. */
  settle?: (reseated: boolean) => void;
}

/**
 * Move a host's children into its freshly built root, attach the root, and keep
 * doing so for every node that later lands directly in the host.
 *
 * A root that was removed along with the content (`host.textContent = 'Saving'`)
 * is emptied of the old content and put back, so the component keeps its nodes,
 * listeners and state. `root` is a getter because some components swap it.
 *
 * The observer watches only the host's own child list and is collected with it,
 * so there is nothing to tear down and content added while detached is adopted
 * too. A run that finds everything in place writes nothing, which is why the
 * records it causes itself cannot loop.
 *
 * Returns that run, for a component that must not wait for the observer.
 */
export function adoptContent(
  host: HTMLElement,
  root: () => HTMLElement,
  layout: ContentLayout,
): () => void {
  const { slots, own, place = root, settle } = layout;
  const containers = (out: Element): Element[] =>
    slots ? slots.flatMap((s) => [...out.querySelectorAll(`:scope > ${s}`)]) : [out];
  const authored = (box: Element): Node[] =>
    [...box.childNodes].filter((n) => !(n.nodeType === 1 && own?.(n as Element)));

  /** Insert `nodes` before or after what the author already has in each container. */
  const insert = (nodes: Node[], lead: boolean): void => {
    const refs = new Map<Element, Node | null>();
    for (const node of nodes) {
      const box = place(node);
      if (!box) continue;
      if (!refs.has(box)) {
        const kids = authored(box);
        const after = kids.length > 0 ? kids.at(-1)!.nextSibling : box.firstChild;
        refs.set(box, lead && kids.length > 0 ? kids[0]! : after);
      }
      box.insertBefore(node, refs.get(box)!);
    }
  };

  let mounted = false;
  const run = (): void => {
    const out = root();
    const seated = out.parentNode === host;
    let nodes: Node[] = [...host.childNodes];
    if (seated && nodes.length === 1) return;

    const stale = onlyElement(nodes, out);
    if (stale?.matches(layout.root) && containers(stale).length > 0) {
      if (stillParsing(host, run)) nodes = seated ? [out] : [];
      else {
        nodes = nodes.flatMap((n) => (n === stale ? containers(stale).flatMap(authored) : [n]));
        stale.remove();
      }
    }

    if (seated) {
      const at = nodes.indexOf(out);
      insert(nodes.slice(0, at), true);
      insert(nodes.slice(at + 1), false);
    } else {
      containers(out).flatMap(authored).forEach(dropNode);
      insert(nodes, false);
      host.appendChild(out);
    }
    if (mounted) settle?.(!seated);
  };

  run();
  mounted = true;
  new MutationObserver(run).observe(host, { childList: true });
  return run;
}

/** `place` result for a node the component has no room for. */
export function dropNode(node: Node): null {
  node.parentNode!.removeChild(node);
  return null;
}

/** {@link adoptContent} for a component that takes nothing but `slot="action"` children. */
export function adoptAction(host: HTMLElement, root: HTMLElement, className: string): HTMLElement {
  const action = root.querySelector<HTMLElement>(`.${className}__action`)!;
  adoptContent(host, () => root, {
    root: `.${className}`,
    slots: [`.${className}__action`],
    place: (node) => ((node as Element).slot === 'action' ? action : dropNode(node)),
  });
  return action;
}

/** {@link adoptContent} for a component whose rendered root is itself the container. */
export function wrapContent(
  host: HTMLElement,
  tag: string,
  className: string,
  layout?: Omit<ContentLayout, 'root'>,
): HTMLElement {
  const wrap = document.createElement(tag);
  wrap.className = className;
  adoptContent(host, () => wrap, { root: `.${className}`, ...layout });
  return wrap;
}

/**
 * Keep exactly one rendered root beside a host's data carriers: attach `root`
 * when it is missing and remove whatever a previous instance rendered.
 * Called at the top of a component's `sync`, so it covers the first connect,
 * a wholesale replacement of the carriers and output that arrives late.
 *
 * `selector` finds that output relative to the host. `salvage` is for the
 * components that move authored nodes into it: it gets the old root to take
 * them back out, once the parser is done with it, and `sync` runs again then.
 */
export function keepOutput(
  host: HTMLElement,
  root: HTMLElement,
  selector: string,
  salvage?: { take: (stale: Element) => void; sync: () => void },
): void {
  for (const match of host.querySelectorAll(`:scope > ${selector}`)) {
    let stale = match;
    while (stale.parentElement !== host) stale = stale.parentElement!;
    if (stale === root || (salvage && stillParsing(host, salvage.sync))) continue;
    salvage?.take(stale);
    stale.remove();
  }
  if (root.parentNode !== host) host.appendChild(root);
}

/**
 * Re-assign properties that were set before the element was defined. Such a
 * value is an own property that shadows the accessor for good.
 */
export function upgradeProps(host: HTMLElement, names: readonly string[]): void {
  const own = host as unknown as Record<string, unknown>;
  for (const name of names) {
    if (!Object.hasOwn(host, name)) continue;
    const value = own[name];
    delete own[name];
    own[name] = value;
  }
}

/** Current eyebrow/title child elements tracked by {@link syncEyebrowTitle}'s caller. */
export interface EyebrowTitleRefs {
  eyebrow: HTMLElement | null;
  titleEl: HTMLElement | null;
}

/**
 * Shared by `e-card` and `e-card-image`: syncs the optional eyebrow label and
 * title heading inside a card header's left column, creating/removing each
 * element only as needed. Returns the (possibly updated) refs for the caller
 * to store back on its instance.
 */
export function syncEyebrowTitle(
  left: HTMLElement,
  eyebrow: string | null,
  title: string | null,
  refs: EyebrowTitleRefs,
): EyebrowTitleRefs {
  let { eyebrow: eyebrowEl, titleEl } = refs;
  if (eyebrow) {
    if (!eyebrowEl) {
      eyebrowEl = document.createElement('div');
      eyebrowEl.className = 'ink-card__eyebrow';
      left.insertBefore(eyebrowEl, left.firstChild);
    }
    patchText(eyebrowEl, eyebrow);
  } else if (eyebrowEl) {
    eyebrowEl.remove();
    eyebrowEl = null;
  }
  if (title) {
    if (!titleEl) {
      titleEl = document.createElement('h3');
      titleEl.className = 'ink-card__title';
      left.appendChild(titleEl);
    }
    patchText(titleEl, title);
  } else if (titleEl) {
    titleEl.remove();
    titleEl = null;
  }
  return { eyebrow: eyebrowEl, titleEl };
}
