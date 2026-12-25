// Unit tests for the shared DOM/string helpers: the escaping contract, the
// "don't touch the DOM unless it changed" patch helpers and the cleanup
// registry.
import { describe, it, expect, vi } from 'vitest';
import {
  addCleanup,
  adoptAction,
  adoptContent,
  boolAttr,
  captureWrap,
  clampedNumAttr,
  cloneItemBody,
  define,
  EpaperElement,
  esc,
  html,
  intAttr,
  isContent,
  keepOutput,
  numAttr,
  observeItems,
  onGlobal,
  patchAttr,
  patchBoolAttr,
  patchClassModifier,
  patchText,
  randId,
  runCleanups,
  safeUrl,
  syncEyebrowTitle,
  upgradeProps,
  wrapContent,
  type EyebrowTitleRefs,
} from './dom';

/** Wait a turn so the `queueMicrotask` inside `observeItems` has run. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Detached element carrying the given attributes, for the *Attr readers. */
const elWith = (attrs: Record<string, string>): HTMLElement => {
  const el = document.createElement('div');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

/** Records DOM writes synchronously so a "no-op" claim can be proven. */
const watch = (el: Node, init: MutationObserverInit): (() => MutationRecord[]) => {
  const mo = new MutationObserver(() => {
    /* records are drained synchronously via takeRecords() */
  });
  mo.observe(el, init);
  return () => mo.takeRecords();
};

describe('esc', () => {
  it('escapes each of the five characters individually', () => {
    expect(esc('&')).toBe('&amp;');
    expect(esc('<')).toBe('&lt;');
    expect(esc('>')).toBe('&gt;');
    expect(esc('"')).toBe('&quot;');
    expect(esc("'")).toBe('&#039;');
  });

  it('escapes a combined string without double-escaping the ampersand', () => {
    expect(esc(`<a href="x" title='y'>Tom & Jerry</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#039;y&#039;&gt;Tom &amp; Jerry&lt;/a&gt;',
    );
  });

  it('maps null and undefined to the empty string', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
  });

  it('stringifies numbers, including zero and NaN', () => {
    expect(esc(0)).toBe('0');
    expect(esc(42)).toBe('42');
    expect(esc(-1.5)).toBe('-1.5');
    expect(esc(NaN)).toBe('NaN');
  });

  it('stringifies objects and escapes the result', () => {
    expect(esc({})).toBe('[object Object]');
    expect(esc({ toString: () => '<b>&</b>' })).toBe('&lt;b&gt;&amp;&lt;/b&gt;');
    expect(esc(['<', '>'])).toBe('&lt;,&gt;');
  });

  it('leaves an already-safe string untouched', () => {
    expect(esc('plain text 123')).toBe('plain text 123');
  });
});

describe('html tagged template', () => {
  it('escapes interpolated values but not the static markup', () => {
    const out = html`<p class="x">${'<script>'}</p>`;
    expect(out).toBe('<p class="x">&lt;script&gt;</p>');
  });

  it('handles the zero-values case (static template only)', () => {
    expect(html`just static markup`).toBe('just static markup');
  });

  it('handles a trailing static string after the last value', () => {
    expect(html`a${1}b`).toBe('a1b');
  });

  it('handles a template that ends on a value (empty trailing chunk)', () => {
    expect(html`a${'<'}`).toBe('a&lt;');
  });

  it('escapes every value in a multi-value template', () => {
    expect(html`${'&'}|${'<'}|${'>'}`).toBe('&amp;|&lt;|&gt;');
  });

  it('renders null and undefined values as empty', () => {
    expect(html`[${null}][${undefined}]`).toBe('[][]');
  });
});

describe('safeUrl', () => {
  it('passes relative URLs, fragments and ordinary schemes through verbatim', () => {
    for (const url of [
      '',
      '#a',
      '/a?b=c:d',
      './x:y',
      '//cdn.example/x',
      'https://example.com',
      'HTTP://example.com',
      'mailto:a@b.c',
      'tel:+49',
      'sms:+49',
      'blob:https://example.com/1',
      'app://kiosk/home',
    ]) {
      expect(safeUrl(url)).toBe(url);
    }
  });

  it('drops script-capable schemes, however they are disguised', () => {
    for (const url of [
      'javascript:x',
      ' \n JaVaScRiPt:x',
      'java\tscript:x',
      '\u0000javascript:x',
      'vbscript:x',
      'data:text/html,x',
    ]) {
      expect(safeUrl(url), JSON.stringify(url)).toBeNull();
    }
  });

  it('maps an absent attribute to null', () => {
    expect(safeUrl(null)).toBeNull();
  });
});

describe('boolAttr', () => {
  it('is false when the attribute is absent', () => {
    expect(boolAttr(elWith({}), 'open')).toBe(false);
  });

  it('is true when the attribute is present but empty', () => {
    expect(boolAttr(elWith({ open: '' }), 'open')).toBe(true);
  });

  it('is true for the literal string "true"', () => {
    expect(boolAttr(elWith({ open: 'true' }), 'open')).toBe(true);
  });

  it('is false for the explicit "false" opt-out', () => {
    expect(boolAttr(elWith({ open: 'false' }), 'open')).toBe(false);
  });

  it('is true for any other value', () => {
    expect(boolAttr(elWith({ open: 'no' }), 'open')).toBe(true);
  });
});

describe('numAttr', () => {
  it('falls back when the attribute is absent', () => {
    expect(numAttr(elWith({}), 'size', 7)).toBe(7);
  });

  it('falls back for an empty value', () => {
    expect(numAttr(elWith({ size: '' }), 'size', 7)).toBe(7);
  });

  it('falls back for a whitespace-only value', () => {
    expect(numAttr(elWith({ size: '   ' }), 'size', 7)).toBe(7);
  });

  it('falls back for non-numeric text', () => {
    expect(numAttr(elWith({ size: 'abc' }), 'size', 7)).toBe(7);
    expect(numAttr(elWith({ size: '12px' }), 'size', 7)).toBe(7);
  });

  it('falls back for Infinity and NaN', () => {
    expect(numAttr(elWith({ size: 'Infinity' }), 'size', 7)).toBe(7);
    expect(numAttr(elWith({ size: '-Infinity' }), 'size', 7)).toBe(7);
    expect(numAttr(elWith({ size: 'NaN' }), 'size', 7)).toBe(7);
  });

  it('reads integers, fractions and negatives', () => {
    expect(numAttr(elWith({ size: '42' }), 'size', 7)).toBe(42);
    expect(numAttr(elWith({ size: '2.5' }), 'size', 7)).toBe(2.5);
    expect(numAttr(elWith({ size: '-3' }), 'size', 7)).toBe(-3);
    expect(numAttr(elWith({ size: '0' }), 'size', 7)).toBe(0);
  });

  it('trims surrounding whitespace around a real number', () => {
    expect(numAttr(elWith({ size: ' 8 ' }), 'size', 7)).toBe(8);
  });
});

describe('intAttr', () => {
  it('falls back when the attribute is absent, empty or whitespace-only', () => {
    expect(intAttr(elWith({}), 'n', 3)).toBe(3);
    expect(intAttr(elWith({ n: '' }), 'n', 3)).toBe(3);
    expect(intAttr(elWith({ n: '  ' }), 'n', 3)).toBe(3);
  });

  it('falls back for non-numeric text, Infinity and NaN', () => {
    expect(intAttr(elWith({ n: 'abc' }), 'n', 3)).toBe(3);
    expect(intAttr(elWith({ n: 'Infinity' }), 'n', 3)).toBe(3);
    expect(intAttr(elWith({ n: 'NaN' }), 'n', 3)).toBe(3);
  });

  it('rejects fractions where numAttr accepts them', () => {
    expect(numAttr(elWith({ n: '2.5' }), 'n', 3)).toBe(2.5);
    expect(intAttr(elWith({ n: '2.5' }), 'n', 3)).toBe(3);
  });

  it('accepts integers, including negatives and zero', () => {
    expect(intAttr(elWith({ n: '42' }), 'n', 3)).toBe(42);
    expect(intAttr(elWith({ n: '-4' }), 'n', 3)).toBe(-4);
    expect(intAttr(elWith({ n: '0' }), 'n', 3)).toBe(0);
  });
});

describe('clampedNumAttr', () => {
  it('returns a value already inside the range unchanged', () => {
    expect(clampedNumAttr(elWith({ v: '5' }), 'v', 1, 0, 10)).toBe(5);
  });

  it('clamps below the minimum', () => {
    expect(clampedNumAttr(elWith({ v: '-20' }), 'v', 1, 0, 10)).toBe(0);
  });

  it('clamps above the maximum', () => {
    expect(clampedNumAttr(elWith({ v: '99' }), 'v', 1, 0, 10)).toBe(10);
  });

  it('clamps the fallback too when the attribute is absent or invalid', () => {
    expect(clampedNumAttr(elWith({}), 'v', 50, 0, 10)).toBe(10);
    expect(clampedNumAttr(elWith({ v: 'abc' }), 'v', -5, 0, 10)).toBe(0);
  });

  it('keeps the inclusive bounds', () => {
    expect(clampedNumAttr(elWith({ v: '0' }), 'v', 1, 0, 10)).toBe(0);
    expect(clampedNumAttr(elWith({ v: '10' }), 'v', 1, 0, 10)).toBe(10);
  });
});

describe('EpaperElement', () => {
  it('is HTMLElement itself in a browser', () => {
    // The stand-in only exists where there is no `HTMLElement` to extend, so
    // in a document this must be the real base — anything else would mean the
    // components are not actually HTML elements. The server-side branch is
    // covered by scripts/ssr-import-test.mjs, which runs in a bare Node
    // process where this file cannot.
    expect(EpaperElement).toBe(HTMLElement);
  });

  it('is a usable custom element base', () => {
    class Host extends EpaperElement {}
    define('x-dom-epaper-base', Host);
    const el = document.createElement('x-dom-epaper-base');
    expect(el).toBeInstanceOf(HTMLElement);
    expect(el).toBeInstanceOf(Host);
  });
});

describe('define', () => {
  it('registers the element once', () => {
    class First extends EpaperElement {}
    define('x-dom-define-a', First);
    expect(customElements.get('x-dom-define-a')).toBe(First);
  });

  it('is a no-op on a second call with the same tag', () => {
    class First extends EpaperElement {}
    class Second extends EpaperElement {}
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    define('x-dom-define-b', First);
    define('x-dom-define-b', Second);
    expect(customElements.get('x-dom-define-b')).toBe(First);
    expect(customElements.get('x-dom-define-b')).not.toBe(Second);
    warn.mockRestore();
  });

  it('warns once, naming the tag, when a different class claims it', () => {
    class First extends EpaperElement {}
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      define('x-dom-define-c', First);
      define('x-dom-define-c', First);
      expect(warn).not.toHaveBeenCalled();
      define('x-dom-define-c', class extends EpaperElement {});
      define('x-dom-define-c', class extends EpaperElement {});
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain('<x-dom-define-c>');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('randId', () => {
  it('honours the prefix', () => {
    expect(randId('ink-tip')).toMatch(/^ink-tip-[a-z0-9]+$/);
  });

  it('produces a different id on each call', () => {
    const ids = new Set(Array.from({ length: 50 }, () => randId('p')));
    expect(ids.size).toBe(50);
  });
});

describe('addCleanup / runCleanups', () => {
  it('runs every registered fn exactly once', () => {
    const host = {};
    const calls: string[] = [];
    addCleanup(host, () => calls.push('a'));
    addCleanup(host, () => calls.push('b'));
    addCleanup(host, () => calls.push('c'));
    runCleanups(host);
    expect(calls).toEqual(['a', 'b', 'c']);
  });

  it('clears the list so a second run is a no-op', () => {
    const host = {};
    const calls: string[] = [];
    addCleanup(host, () => calls.push('once'));
    runCleanups(host);
    runCleanups(host);
    expect(calls).toEqual(['once']);
  });

  it('is safe on a host that never registered anything', () => {
    expect(() => runCleanups({})).not.toThrow();
  });

  it('keeps running the remaining fns after one throws', () => {
    const host = {};
    const calls: string[] = [];
    addCleanup(host, () => calls.push('first'));
    addCleanup(host, () => {
      throw new Error('boom');
    });
    addCleanup(host, () => calls.push('third'));
    expect(() => runCleanups(host)).not.toThrow();
    expect(calls).toEqual(['first', 'third']);
  });

  it('keeps separate registries per host', () => {
    const a = {};
    const b = {};
    const calls: string[] = [];
    addCleanup(a, () => calls.push('a'));
    addCleanup(b, () => calls.push('b'));
    runCleanups(a);
    expect(calls).toEqual(['a']);
    runCleanups(b);
    expect(calls).toEqual(['a', 'b']);
  });
});

describe('onGlobal', () => {
  it('attaches a document listener and the returned remover detaches it', () => {
    const host = {};
    let hits = 0;
    const off = onGlobal(host, document, 'click', () => {
      hits += 1;
    });
    document.dispatchEvent(new MouseEvent('click'));
    expect(hits).toBe(1);
    off();
    document.dispatchEvent(new MouseEvent('click'));
    expect(hits).toBe(1);
  });

  it('attaches a window listener', () => {
    const host = {};
    let hits = 0;
    const off = onGlobal(host, window, 'resize', () => {
      hits += 1;
    });
    window.dispatchEvent(new Event('resize'));
    expect(hits).toBe(1);
    off();
    window.dispatchEvent(new Event('resize'));
    expect(hits).toBe(1);
  });

  it('detaches through runCleanups(host)', () => {
    const host = {};
    let docHits = 0;
    let winHits = 0;
    onGlobal(host, document, 'keydown', () => {
      docHits += 1;
    });
    onGlobal(host, window, 'resize', () => {
      winHits += 1;
    });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new Event('resize'));
    expect([docHits, winHits]).toEqual([1, 1]);

    runCleanups(host);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new Event('resize'));
    expect([docHits, winHits]).toEqual([1, 1]);
  });

  it('round-trips options so removal matches the capture-phase registration', () => {
    const host = {};
    const target = document.createElement('div');
    document.body.appendChild(target);
    const seen: string[] = [];
    const off = onGlobal(
      host,
      document,
      'click',
      (ev) => {
        seen.push(ev.eventPhase === Event.CAPTURING_PHASE ? 'capture' : 'other');
      },
      { capture: true },
    );

    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(seen).toEqual(['capture']);

    off();
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(seen).toEqual(['capture']);
    target.remove();
  });
});

describe('patchText', () => {
  it('writes when the text changed', () => {
    const el = document.createElement('span');
    patchText(el, 'hello');
    expect(el.textContent).toBe('hello');
    patchText(el, 'world');
    expect(el.textContent).toBe('world');
  });

  it('does not touch the DOM when the text is unchanged', () => {
    const el = document.createElement('span');
    el.textContent = 'same';
    const drain = watch(el, { childList: true, characterData: true, subtree: true });
    patchText(el, 'same');
    expect(drain()).toEqual([]);
  });

  it('does not touch the DOM when both are empty', () => {
    const el = document.createElement('span');
    const drain = watch(el, { childList: true, characterData: true, subtree: true });
    patchText(el, '');
    expect(drain()).toEqual([]);
    expect(el.childNodes).toHaveLength(0);
  });

  it('does write when the text really changes (observer sees it)', () => {
    const el = document.createElement('span');
    el.textContent = 'a';
    const drain = watch(el, { childList: true, characterData: true, subtree: true });
    patchText(el, 'b');
    expect(drain().length).toBeGreaterThan(0);
  });
});

describe('patchAttr', () => {
  it('sets a new attribute', () => {
    const el = document.createElement('div');
    patchAttr(el, 'aria-label', 'Close');
    expect(el.getAttribute('aria-label')).toBe('Close');
  });

  it('updates a changed attribute', () => {
    const el = elWith({ 'aria-label': 'Close' });
    patchAttr(el, 'aria-label', 'Open');
    expect(el.getAttribute('aria-label')).toBe('Open');
  });

  it('does not touch the DOM when the value is unchanged', () => {
    const el = elWith({ 'aria-label': 'Close' });
    const drain = watch(el, { attributes: true });
    patchAttr(el, 'aria-label', 'Close');
    expect(drain()).toEqual([]);
  });

  it('removes the attribute for null', () => {
    const el = elWith({ hidden: 'x' });
    patchAttr(el, 'hidden', null);
    expect(el.hasAttribute('hidden')).toBe(false);
  });

  it('removes the attribute for undefined', () => {
    const el = elWith({ hidden: 'x' });
    patchAttr(el, 'hidden', undefined);
    expect(el.hasAttribute('hidden')).toBe(false);
  });

  it('does not touch the DOM when clearing an already-absent attribute', () => {
    const el = document.createElement('div');
    const drain = watch(el, { attributes: true });
    patchAttr(el, 'aria-label', null);
    patchAttr(el, 'aria-label', undefined);
    expect(drain()).toEqual([]);
    expect(el.hasAttribute('aria-label')).toBe(false);
  });

  it('writes the empty string as a real value rather than removing', () => {
    const el = document.createElement('div');
    patchAttr(el, 'data-x', '');
    expect(el.getAttribute('data-x')).toBe('');
    expect(el.hasAttribute('data-x')).toBe(true);
  });
});

describe('patchBoolAttr', () => {
  it('adds the attribute when turning on', () => {
    const el = document.createElement('div');
    patchBoolAttr(el, 'hidden', true);
    expect(el.getAttribute('hidden')).toBe('');
  });

  it('removes the attribute when turning off', () => {
    const el = elWith({ hidden: '' });
    patchBoolAttr(el, 'hidden', false);
    expect(el.hasAttribute('hidden')).toBe(false);
  });

  it('does not touch the DOM when already on', () => {
    const el = elWith({ hidden: '' });
    const drain = watch(el, { attributes: true });
    patchBoolAttr(el, 'hidden', true);
    expect(drain()).toEqual([]);
    expect(el.hasAttribute('hidden')).toBe(true);
  });

  it('does not touch the DOM when already off', () => {
    const el = document.createElement('div');
    const drain = watch(el, { attributes: true });
    patchBoolAttr(el, 'hidden', false);
    expect(drain()).toEqual([]);
    expect(el.hasAttribute('hidden')).toBe(false);
  });

  it('preserves an existing non-empty value when already on', () => {
    const el = elWith({ hidden: 'until-found' });
    patchBoolAttr(el, 'hidden', true);
    expect(el.getAttribute('hidden')).toBe('until-found');
  });
});

describe('patchClassModifier', () => {
  it('adds the modifier class', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn';
    patchClassModifier(el, 'ink-btn--', 'primary');
    expect([...el.classList]).toEqual(['ink-btn', 'ink-btn--primary']);
  });

  it('swaps one modifier for another', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn ink-btn--primary';
    patchClassModifier(el, 'ink-btn--', 'ghost');
    expect(el.classList.contains('ink-btn--primary')).toBe(false);
    expect(el.classList.contains('ink-btn--ghost')).toBe(true);
  });

  it('removes the modifier when passed null', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn ink-btn--primary';
    patchClassModifier(el, 'ink-btn--', null);
    expect([...el.classList]).toEqual(['ink-btn']);
  });

  it('treats a modifier that cannot be a class token as absent', () => {
    const el = document.createElement('div');
    el.className = 'ink-x ink-x--old';
    expect(() => patchClassModifier(el, 'ink-x--', 'a b')).not.toThrow();
    expect(el.className).toBe('ink-x');
  });

  it('preserves unrelated classes, including other prefixes', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn ink-btn--primary is-loading ink-size--lg';
    patchClassModifier(el, 'ink-btn--', 'ghost');
    expect([...el.classList].sort()).toEqual(
      ['ink-btn', 'ink-btn--ghost', 'ink-size--lg', 'is-loading'].sort(),
    );
  });

  it('is a no-op when the modifier is already present', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn ink-btn--primary';
    const drain = watch(el, { attributes: true });
    patchClassModifier(el, 'ink-btn--', 'primary');
    expect(drain()).toEqual([]);
    expect(el.className).toBe('ink-btn ink-btn--primary');
  });

  it('is a no-op when clearing and no prefixed class exists', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn';
    const drain = watch(el, { attributes: true });
    patchClassModifier(el, 'ink-btn--', null);
    expect(drain()).toEqual([]);
  });

  it('drops every stale prefixed class when several are present', () => {
    const el = document.createElement('div');
    el.className = 'ink-btn ink-btn--a ink-btn--b';
    patchClassModifier(el, 'ink-btn--', 'c');
    expect([...el.classList]).toEqual(['ink-btn', 'ink-btn--c']);
  });
});

describe('captureWrap', () => {
  it('wraps the existing children in a span by default', () => {
    const host = document.createElement('div');
    host.innerHTML = '<b>one</b> two';
    const first = host.firstElementChild;
    const wrap = captureWrap(host);
    expect(wrap.tagName).toBe('SPAN');
    expect(host.children).toHaveLength(1);
    expect(host.firstElementChild).toBe(wrap);
    expect(wrap.firstElementChild).toBe(first);
    expect(wrap.textContent).toBe('one two');
  });

  it('accepts a custom wrapper tag', () => {
    const host = document.createElement('div');
    host.textContent = 'x';
    const wrap = captureWrap(host, 'div');
    expect(wrap.tagName).toBe('DIV');
    expect(wrap.textContent).toBe('x');
    expect(host.childNodes).toHaveLength(1);
  });

  it('produces an empty wrapper when the host had no children', () => {
    const host = document.createElement('div');
    const wrap = captureWrap(host, 'section');
    expect(wrap.tagName).toBe('SECTION');
    expect(wrap.childNodes).toHaveLength(0);
    expect(host.firstChild).toBe(wrap);
  });
});

describe('syncEyebrowTitle', () => {
  const emptyRefs = (): EyebrowTitleRefs => ({ eyebrow: null, titleEl: null });

  it('creates both elements when absent', () => {
    const left = document.createElement('div');
    const refs = syncEyebrowTitle(left, 'Label', 'Heading', emptyRefs());

    expect(refs.eyebrow).not.toBeNull();
    expect(refs.eyebrow!.tagName).toBe('DIV');
    expect(refs.eyebrow!.className).toBe('ink-card__eyebrow');
    expect(refs.eyebrow!.textContent).toBe('Label');

    expect(refs.titleEl).not.toBeNull();
    expect(refs.titleEl!.tagName).toBe('H3');
    expect(refs.titleEl!.className).toBe('ink-card__title');
    expect(refs.titleEl!.textContent).toBe('Heading');

    expect([...left.children].map((c) => c.className)).toEqual([
      'ink-card__eyebrow',
      'ink-card__title',
    ]);
  });

  it('inserts the eyebrow before existing content', () => {
    const left = document.createElement('div');
    const existing = document.createElement('p');
    left.appendChild(existing);
    syncEyebrowTitle(left, 'Label', null, emptyRefs());
    expect(left.firstElementChild!.className).toBe('ink-card__eyebrow');
    expect(left.lastElementChild).toBe(existing);
  });

  it('patches in place instead of recreating when both are present', () => {
    const left = document.createElement('div');
    const first = syncEyebrowTitle(left, 'A', 'B', emptyRefs());
    const second = syncEyebrowTitle(left, 'A2', 'B2', first);

    expect(second.eyebrow).toBe(first.eyebrow);
    expect(second.titleEl).toBe(first.titleEl);
    expect(second.eyebrow!.textContent).toBe('A2');
    expect(second.titleEl!.textContent).toBe('B2');
    expect(left.children).toHaveLength(2);
  });

  it('does not rewrite the text when it is unchanged', () => {
    const left = document.createElement('div');
    const refs = syncEyebrowTitle(left, 'A', 'B', emptyRefs());
    const drain = watch(left, { childList: true, characterData: true, subtree: true });
    syncEyebrowTitle(left, 'A', 'B', refs);
    expect(drain()).toEqual([]);
  });

  it('removes both elements when cleared', () => {
    const left = document.createElement('div');
    const refs = syncEyebrowTitle(left, 'A', 'B', emptyRefs());
    const eyebrowEl = refs.eyebrow!;
    const titleEl = refs.titleEl!;
    const cleared = syncEyebrowTitle(left, null, null, refs);

    expect(cleared.eyebrow).toBeNull();
    expect(cleared.titleEl).toBeNull();
    expect(eyebrowEl.isConnected).toBe(false);
    expect(titleEl.parentElement).toBeNull();
    expect(left.children).toHaveLength(0);
  });

  it('stays null when nothing exists and nothing is requested', () => {
    const left = document.createElement('div');
    const refs = syncEyebrowTitle(left, null, null, emptyRefs());
    expect(refs).toEqual({ eyebrow: null, titleEl: null });
    expect(left.children).toHaveLength(0);
  });

  it('handles the eyebrow and the title independently', () => {
    const left = document.createElement('div');
    const withBoth = syncEyebrowTitle(left, 'A', 'B', emptyRefs());
    const titleOnly = syncEyebrowTitle(left, null, 'B', withBoth);
    expect(titleOnly.eyebrow).toBeNull();
    expect(titleOnly.titleEl).toBe(withBoth.titleEl);
    expect([...left.children].map((c) => c.className)).toEqual(['ink-card__title']);

    const eyebrowOnly = syncEyebrowTitle(left, 'A', null, titleOnly);
    expect(eyebrowOnly.titleEl).toBeNull();
    expect(eyebrowOnly.eyebrow).not.toBeNull();
    expect([...left.children].map((c) => c.className)).toEqual(['ink-card__eyebrow']);
  });

  it('treats an empty string as "cleared"', () => {
    const left = document.createElement('div');
    const refs = syncEyebrowTitle(left, 'A', 'B', emptyRefs());
    const cleared = syncEyebrowTitle(left, '', '', refs);
    expect(cleared.eyebrow).toBeNull();
    expect(cleared.titleEl).toBeNull();
    expect(left.children).toHaveLength(0);
  });
});

describe('cloneItemBody', () => {
  const carrier = (html: string): HTMLElement => {
    const el = document.createElement('div');
    el.innerHTML = html;
    return el;
  };

  it('copies the carrier content into the target', () => {
    const target = document.createElement('div');
    cloneItemBody(carrier('<b>Shipped</b> today'), target);
    expect(target.innerHTML).toBe('<b>Shipped</b> today');
  });

  it('leaves the carrier untouched, since it stays the source of truth', () => {
    const item = carrier('<b>Shipped</b>');
    cloneItemBody(item, document.createElement('div'));
    expect(item.innerHTML).toBe('<b>Shipped</b>');
  });

  it('rewrites ids so the same one never appears twice in the document', () => {
    const item = carrier('<b id="code">EP-1</b><i id="x">y</i>');
    const target = document.createElement('div');
    cloneItemBody(item, target);
    const ids = [...target.querySelectorAll('[id]')].map((el) => el.id);
    expect(ids).toHaveLength(2);
    expect(ids).not.toContain('code');
    expect(ids).not.toContain('x');
    expect(new Set(ids).size).toBe(2);
    expect(target.textContent).toBe('EP-1y');
    // The authored carrier keeps its own ids; it is what a page script holds.
    expect([...item.querySelectorAll('[id]')].map((el) => el.id)).toEqual(['code', 'x']);
  });

  it('repoints references inside the copy at the copy, not at the hidden original', () => {
    const target = document.createElement('div');
    cloneItemBody(
      carrier('<label for="f">Ref</label><input id="f"><p aria-describedby="f note">n</p>'),
      target,
    );
    const input = target.querySelector('input')!;
    const label = target.querySelector('label')!;
    const p = target.querySelector('p')!;
    expect(input.id).not.toBe('f');
    expect(label.getAttribute('for')).toBe(input.id);
    // A token naming something outside the item is left alone, so a
    // page-level hint still resolves.
    expect(p.getAttribute('aria-describedby')).toBe(`${input.id} note`);
  });

  it('replaces whatever the target held before', () => {
    const target = document.createElement('div');
    target.innerHTML = '<span>stale</span>';
    cloneItemBody(carrier('fresh'), target);
    expect(target.innerHTML).toBe('fresh');
  });

  it('clears the target for an empty carrier', () => {
    const target = document.createElement('div');
    target.innerHTML = 'stale';
    cloneItemBody(carrier(''), target);
    expect(target.innerHTML).toBe('');
  });
});

describe('observeItems', () => {
  /**
   * Common shape most tests below need: a host with one plain child item,
   * wired to `observeItems` with the given options, plus a call counter.
   * Tests that need extra structure (a descendant node, an "output" child)
   * build that themselves rather than growing this helper with flags.
   */
  const watchItem = (
    options?: Parameters<typeof observeItems>[2],
  ): { host: HTMLDivElement; item: HTMLDivElement; calls: { count: number } } => {
    const host = document.createElement('div');
    const item = document.createElement('div');
    host.appendChild(item);
    const calls = { count: 0 };
    observeItems(host, () => calls.count++, options);
    return { host, item, calls };
  };

  it('syncs once for a childList change and coalesces a burst into one call', async () => {
    const host = document.createElement('div');
    let calls = 0;
    observeItems(host, () => {
      calls++;
    });
    host.append(document.createElement('span'), document.createElement('span'));
    await flush();
    expect(calls).toBe(1);
    host.remove();
  });

  it('ignores an attribute change when no attributeFilter is given', async () => {
    const { host, item, calls } = watchItem();

    item.setAttribute('data-x', 'y');
    await flush();
    expect(calls.count).toBe(0);
    host.remove();
  });

  it('honours a named attributeFilter and ignores attributes outside it', async () => {
    const { host, item, calls } = watchItem({ attributeFilter: ['term'] });

    item.setAttribute('data-other', 'x');
    await flush();
    expect(calls.count).toBe(0);

    item.setAttribute('term', 'x');
    await flush();
    expect(calls.count).toBe(1);
    host.remove();
  });

  it('attributeFilter: true watches every attribute, including on descendants', async () => {
    const host = document.createElement('div');
    const item = document.createElement('div');
    const link = document.createElement('a');
    item.appendChild(link);
    host.appendChild(item);
    let calls = 0;
    observeItems(host, () => calls++, { attributeFilter: true });

    // An attribute change on a descendant of the item, not the item itself.
    link.setAttribute('href', '/new');
    await flush();
    expect(calls).toBe(1);
    host.remove();
  });

  it('isOutput drops a batch that only touches the rendered subtree', async () => {
    const host = document.createElement('div');
    const output = document.createElement('div');
    host.appendChild(output);
    let calls = 0;
    observeItems(host, () => calls++, { isOutput: (n) => output.contains(n) });

    output.appendChild(document.createElement('span'));
    await flush();
    expect(calls).toBe(0);
    host.remove();
  });

  it('a genuine edit after mount still syncs', async () => {
    const host = document.createElement('div');
    const output = document.createElement('div');
    host.appendChild(output);
    const item = document.createElement('div');
    host.appendChild(item);
    let calls = 0;
    observeItems(host, () => calls++, {
      attributeFilter: true,
      isOutput: (n) => output.contains(n),
    });

    item.setAttribute('title', 'A');
    await flush();
    expect(calls).toBe(1);
    host.remove();
  });

  // Regression for a fragile self-write contract: `observer.takeRecords()`
  // used to run before `sync()`, so it could never drain what sync itself
  // just wrote. A sync that mutates the observed subtree (with no `isOutput`
  // to exclude it) used to re-trigger itself forever, one microtask at a
  // time. If this test hangs, the loop is back.
  it('does not loop when sync mutates the observed subtree and there is no isOutput', async () => {
    const host = document.createElement('div');
    const item = document.createElement('div');
    host.appendChild(item);
    let calls = 0;
    const sync = (): void => {
      calls++;
      item.setAttribute('data-n', String(calls));
    };
    observeItems(host, sync, { attributeFilter: ['data-n'] });

    item.setAttribute('data-n', 'trigger');
    await flush();
    await flush();
    await flush();
    expect(calls).toBe(1);
    host.remove();
  });

  // Same bug, the other shape the finding called out: `isOutput` is present,
  // but the self-write lands on the authored carrier itself (not "output")
  // using an attribute name the filter is watching.
  it('does not loop when sync writes a watched attribute onto the carrier, even with isOutput', async () => {
    const host = document.createElement('div');
    const output = document.createElement('div');
    host.appendChild(output);
    const carrier = document.createElement('div');
    host.appendChild(carrier);
    let calls = 0;
    const sync = (): void => {
      calls++;
      carrier.setAttribute('data-flag', String(calls));
    };
    observeItems(host, sync, {
      attributeFilter: ['data-flag'],
      isOutput: (n) => output.contains(n),
    });

    carrier.setAttribute('data-flag', 'trigger');
    await flush();
    await flush();
    await flush();
    expect(calls).toBe(1);
    host.remove();
  });

  it('stops syncing once disconnected through runCleanups', async () => {
    const { host, item, calls } = watchItem({ attributeFilter: ['term'] });

    item.setAttribute('term', 'a');
    await flush();
    expect(calls.count).toBe(1);

    runCleanups(host);
    item.setAttribute('term', 'b');
    await flush();
    expect(calls.count).toBe(1);
    host.remove();
  });
});

describe('observeItems stops for good on cleanup (v2.0.0)', () => {
  it('does not run a sync that was already scheduled when the host went away', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let syncs = 0;
    observeItems(host, () => {
      syncs++;
    });

    host.appendChild(document.createElement('span'));
    // Same task: the observer callback has not run yet, so the sync is only
    // about to be scheduled.
    runCleanups(host);
    host.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(syncs).toBe(0);
  });
});

describe('observeItems drops a sync cleaned up between schedule and run (v2.0.0)', () => {
  it('does not render into a subtree the page has already let go', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let syncs = 0;
    observeItems(host, () => {
      syncs++;
    });

    host.appendChild(document.createElement('span'));
    // The observer's own notification is already queued, so this lands after
    // the callback has scheduled its sync but before that sync runs — the one
    // ordering the `stopped` flag exists for.
    queueMicrotask(() => {
      runCleanups(host);
      host.remove();
    });
    await flush();

    expect(syncs).toBe(0);
  });
});

describe('cloneItemBody with an empty id (v2.0.0)', () => {
  it('leaves an id="" alone instead of minting a replacement for it', () => {
    const item = document.createElement('div');
    item.innerHTML = '<label id="" for="x">L</label><span id="x">y</span>';
    const copy = document.createElement('div');
    cloneItemBody(item, copy);

    const label = copy.querySelector('label')!;
    const input = copy.querySelector('span')!;
    // `[id]` matches an empty id, which names nothing and so has nothing to
    // rewrite; the real id beside it is still renamed and repointed.
    expect(label.getAttribute('id')).toBe('');
    expect(input.id).not.toBe('x');
    expect(label.getAttribute('for')).toBe(input.id);
  });
});

/** Run `fn` as if the parser were still working on the document. */
const whileLoading = async (fn: () => Promise<void> | void): Promise<void> => {
  Object.defineProperty(document, 'readyState', { configurable: true, value: 'loading' });
  try {
    await fn();
  } finally {
    delete (document as { readyState?: unknown }).readyState;
  }
};

const hostWith = (markup: string): HTMLElement => {
  const host = document.createElement('div');
  host.innerHTML = markup;
  document.body.appendChild(host);
  return host;
};

describe('isContent (v2.1.0)', () => {
  it('counts elements and text, but neither whitespace nor comments', () => {
    const host = hostWith('<b></b>text<!--c-->');
    host.append(' \n');
    expect([...host.childNodes].map(isContent)).toEqual([true, true, false, false]);
    host.remove();
  });
});

describe('adoptContent (v2.1.0)', () => {
  const own = (el: Element): boolean => el.classList.contains('own');
  const tail = (wrap: HTMLElement): HTMLElement => {
    const el = document.createElement('i');
    el.className = 'own';
    wrap.appendChild(el);
    return el;
  };

  it('moves the children, then whatever is added, around its own nodes', async () => {
    const host = hostWith('b');
    const wrap = wrapContent(host, 'span', 'root', { own });
    tail(wrap).textContent = '|';
    host.append('c', 'd');
    host.prepend('a');
    await flush();
    expect(host.innerHTML).toBe('<span class="root">abcd<i class="own">|</i></span>');
    host.remove();
  });

  it('puts first content in front of its own nodes', async () => {
    const host = hostWith('');
    const wrap = wrapContent(host, 'span', 'root', { own });
    tail(wrap);
    host.prepend('a');
    await flush();
    expect(wrap.innerHTML).toBe('a<i class="own"></i>');
    host.remove();
  });

  it('empties and restores a root that was replaced, and reports it', async () => {
    const host = hostWith('old');
    const settle = vi.fn();
    const wrap = wrapContent(host, 'span', 'root', { own, settle });
    const mark = tail(wrap);
    expect(settle).not.toHaveBeenCalled();

    host.textContent = 'new';
    await flush();
    expect([...host.childNodes]).toEqual([wrap]);
    expect(wrap.firstChild!.nodeValue).toBe('new');
    expect(wrap.lastChild).toBe(mark);
    expect(settle.mock.calls).toEqual([[true]]);

    host.append('er');
    await flush();
    expect(settle.mock.calls).toEqual([[true], [false]]);
    host.remove();
  });

  it('settles: a run that finds everything in place writes nothing', async () => {
    const host = hostWith('x');
    const wrap = document.createElement('span');
    const run = adoptContent(host, () => wrap, { root: '.root' });
    host.append('y');
    await flush();
    const writes = watch(host, { childList: true, subtree: true });
    run();
    await flush();
    expect(writes()).toEqual([]);
    host.remove();
  });

  it('adopts what was added while the host was detached', async () => {
    const host = hostWith('x');
    const wrap = wrapContent(host, 'span', 'root');
    host.remove();
    host.append('y');
    await flush();
    expect(wrap.textContent).toBe('xy');
  });

  it('unwraps previous output, leaving behind what it rendered itself', () => {
    const host = hostWith('\n<span class="root">x<b>y</b><i class="own"></i></span>\n');
    const wrap = wrapContent(host, 'span', 'root', { own });
    expect(host.children).toHaveLength(1);
    expect(wrap.innerHTML.trim()).toBe('x<b>y</b>');
    host.remove();
  });

  it('leaves the same class alone beside other content', () => {
    const markup = 'text <span class="root">x</span>';
    const host = hostWith(markup);
    const wrap = wrapContent(host, 'span', 'root');
    expect(wrap.innerHTML).toBe(markup);
    host.remove();
  });

  it('leaves a look-alike without the expected containers alone', () => {
    const host = hostWith('<div class="root">mine</div>');
    const root = document.createElement('div');
    root.innerHTML = '<p class="slot"></p>';
    const slot = root.firstElementChild!;
    adoptContent(host, () => root, { root: '.root', slots: ['.slot'], place: () => slot });
    expect(slot.innerHTML).toBe('<div class="root">mine</div>');
    host.remove();
  });

  it('waits for the parser before it takes previous output apart', async () => {
    const host = hostWith('<span class="root">first</span>');
    let wrap!: HTMLElement;
    await whileLoading(async () => {
      wrap = wrapContent(host, 'span', 'root');
      await flush();
      // The parser is still inside the old root and keeps writing to it.
      const old = host.querySelector('.root')!;
      expect(old).not.toBe(wrap);
      old.append(' second');
      host.append('\n');
      await flush();
      expect(host.children).toHaveLength(2);
    });
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(host.children).toHaveLength(1);
    expect(wrap.textContent!.trim()).toBe('first second');
    host.remove();
  });

  it('does not wait once the parser has moved past the host', async () => {
    const host = hostWith('<span class="root">x</span>');
    host.after(document.createElement('hr'));
    await whileLoading(() => {
      wrapContent(host, 'span', 'root');
    });
    expect(host.innerHTML).toBe('<span class="root">x</span>');
    host.nextSibling!.remove();
    host.remove();
  });

  it('adoptAction takes the action and drops the rest', async () => {
    const host = hostWith('text<b slot="action">go</b>');
    const root = document.createElement('div');
    root.innerHTML = '<p class="x__action"></p>';
    const action = adoptAction(host, root, 'x');
    host.append('late');
    await flush();
    expect(host.textContent).toBe('go');
    expect(action.className).toBe('x__action');
    host.remove();
  });
});

describe('keepOutput (v2.1.0)', () => {
  it('attaches the root, removes a previous one and is then idle', () => {
    const host = hostWith('<b></b><nav><ul class="out"></ul></nav>');
    const root = document.createElement('nav');
    root.innerHTML = '<ul class="out"></ul>';
    keepOutput(host, root, 'nav > .out');
    expect([...host.children].map((el) => el.localName)).toEqual(['b', 'nav']);
    expect(host.lastElementChild).toBe(root);
    const writes = watch(host, { childList: true });
    keepOutput(host, root, 'nav > .out');
    expect(writes()).toEqual([]);
    host.remove();
  });

  it('salvages from previous output only once the parser is done', async () => {
    const host = hostWith('<div class="out"><b></b></div>');
    const root = document.createElement('div');
    const take = vi.fn((stale: Element) => host.append(...stale.children));
    const sync = (): void => keepOutput(host, root, '.out', { take, sync });
    await whileLoading(sync);
    expect(take).not.toHaveBeenCalled();
    expect(host.children).toHaveLength(2);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(take).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.out')).toBeNull();
    expect(host.querySelector('b')).not.toBeNull();
    host.remove();
  });
});

describe('upgradeProps (v2.1.0)', () => {
  it('hands an own property to the accessor it shadows', () => {
    const seen: unknown[] = [];
    const proto = Object.create(HTMLElement.prototype, {
      data: { set: (v: unknown) => seen.push(v), configurable: true },
    }) as object;
    const el = document.createElement('div');
    Object.defineProperty(el, 'data', { value: 1, configurable: true, writable: true });
    Object.setPrototypeOf(el, proto);
    upgradeProps(el, ['data', 'missing']);
    expect(seen).toEqual([1]);
    expect(Object.hasOwn(el, 'data')).toBe(false);
  });
});
