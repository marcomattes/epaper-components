// XSS surface tests: ensure that user-supplied attribute values are never
// rendered as raw HTML inside component templates.
//
// Three layers:
//   1. Hand-written cases, kept for the components whose escaping needed an
//      assertion more specific than "nothing got injected" (e.g. verifying
//      the escaped text still round-trips through `textContent`).
//   2. Sinks that `esc()` does not protect: link targets and element names.
//   3. A sweep at the bottom over every registered tag and every attribute it
//      reads, at mount and after it. New components and attributes are picked
//      up on their own; nothing there is hand-maintained per component.
/// <reference types="vite/client" />
import { afterEach, describe, it, expect } from 'vitest';
import { setLocaleStrings, strings, type LocaleStrings } from '../../core/i18n';

// Side-effect import of every component module, so each custom element is
// registered before the sweep below enumerates them.
import.meta.glob(['../*/*.ts', '!../__tests__/*'], { eager: true });
// Raw source text of the same files, used only to derive which tags exist and
// which attributes they read.
const componentSources = import.meta.glob<string>(['../*/*.ts', '!../__tests__/*'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

declare global {
  interface Window {
    __pwn?: unknown;
  }
}

const mount = (html: string): HTMLElement => {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  return wrap.firstElementChild as HTMLElement;
};

/** Let queued error events, observers and script loads run. */
const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  document.body.replaceChildren();
  delete window.__pwn;
});

const XSS_PAYLOADS = [
  '<img src=x onerror=window.__pwn=1>',
  '<script>window.__pwn=1</script>',
  '<svg onload=window.__pwn=1>',
  // The three above are inert inside an attribute value. These close it first,
  // which is the only way an unescaped `placeholder="${x}"` ever shows up.
  '"><img src=x onerror=window.__pwn=1>',
  '" autofocus onfocus="window.__pwn=1',
  "' autofocus onfocus='window.__pwn=1",
];

const FORBIDDEN_ELEMENTS = 'script, iframe, object, embed, style, link, meta, base';
const URL_ATTRS = ['href', 'xlink:href', 'action', 'formaction'];

/** URL attributes of `el` that would run script when followed. */
const scriptUrls = (el: Element): string[] =>
  URL_ATTRS.filter((name) => {
    const value = el.getAttribute(name);
    if (value == null || !URL.canParse(value, location.href)) return false;
    return ['javascript:', 'vbscript:', 'data:'].includes(new URL(value, location.href).protocol);
  });

/** Describes everything in the rendered subtree that no component renders by itself. */
const injections = (root: Element): string[] => {
  const found = [...root.querySelectorAll(FORBIDDEN_ELEMENTS)].map((el) => `<${el.localName}>`);
  for (const el of root.querySelectorAll('*')) {
    const handlers = [...el.attributes].map((a) => a.name).filter((name) => name.startsWith('on'));
    // An authored `<e-anchor-item href>` is inert; the link rendered from it is not.
    const urls = el.localName.includes('-') ? [] : scriptUrls(el);
    for (const name of [...handlers, ...urls]) found.push(`<${el.localName} ${name}>`);
  }
  return found;
};

/** Asserts that no payload made it into the rendered subtree as markup. */
const expectNoInjection = (el: HTMLElement): void => {
  expect(injections(el)).toEqual([]);
};

describe('XSS prevention', () => {
  for (const payload of XSS_PAYLOADS) {
    it(`e-date-picker value does not inject HTML: ${payload.slice(0, 30)}`, () => {
      const el = mount(
        `<e-date-picker value="${payload.replaceAll('"', '&quot;')}"></e-date-picker>`,
      );
      expectNoInjection(el);
      el.remove();
    });

    it(`e-date-picker placeholder does not inject HTML: ${payload.slice(0, 30)}`, () => {
      const el = mount(
        `<e-date-picker placeholder="${payload.replaceAll('"', '&quot;')}"></e-date-picker>`,
      );
      expectNoInjection(el);
      el.remove();
    });
  }

  it('e-input escapes value attribute', () => {
    const el = mount(`<e-input value="<img src=x onerror=window.__pwn=1>"></e-input>`);
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  it('e-input escapes placeholder attribute', () => {
    const el = mount(`<e-input placeholder="<script>window.__pwn=1</script>"></e-input>`);
    expect(el.querySelector('script')).toBeNull();
    el.remove();
  });

  it('e-select escapes placeholder attribute', () => {
    const el = mount(
      `<e-select placeholder="<img src=x onerror=window.__pwn=1>">
        <e-option value="a" label="A"></e-option>
      </e-select>`,
    );
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  it('e-input escapes label attribute', () => {
    const el = mount(`<e-input label="<img src=x onerror=window.__pwn=1>"></e-input>`);
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  it('e-input escapes hint attribute', () => {
    const el = mount(`<e-input hint="<svg onload=window.__pwn=1>"></e-input>`);
    expect(el.querySelector('svg[onload]')).toBeNull();
    el.remove();
  });

  it('e-textarea escapes value attribute', () => {
    const el = mount(`<e-textarea value="<img src=x onerror=window.__pwn=1>"></e-textarea>`);
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  it('e-textarea escapes placeholder attribute', () => {
    const el = mount(`<e-textarea placeholder="<script>window.__pwn=1</script>"></e-textarea>`);
    expect(el.querySelector('script')).toBeNull();
    el.remove();
  });

  it('e-cascader escapes labels in option JSON', () => {
    const opts = JSON.stringify([{ value: 'a', label: '<img src=x onerror=window.__pwn=1>' }]);
    const el = mount(`<e-cascader options='${opts}' value="a"></e-cascader>`);
    // The label is set via textContent in the cascader build; ensure no
    // raw HTML node was injected.
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  it('e-tree-select escapes labels in data JSON', () => {
    const data = JSON.stringify([{ value: 'a', label: '<img src=x onerror=window.__pwn=1>' }]);
    const el = mount(`<e-tree-select data='${data}' value="a"></e-tree-select>`);
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  it('e-upload escapes accept attribute', () => {
    const el = mount(`<e-upload accept="<img src=x onerror=window.__pwn=1>"></e-upload>`);
    expect(el.querySelector('img[onerror]')).toBeNull();
    el.remove();
  });

  for (const payload of XSS_PAYLOADS) {
    it(`e-alert heading does not inject HTML: ${payload.slice(0, 30)}`, () => {
      const el = mount(`<e-alert heading="${payload.replaceAll('"', '&quot;')}"></e-alert>`);
      expectNoInjection(el);
      expect(el.querySelector('.ink-alert__heading')!.textContent).toBe(payload);
    });

    it(`e-dialog heading does not inject HTML: ${payload.slice(0, 30)}`, () => {
      const el = mount(`<e-dialog heading="${payload.replaceAll('"', '&quot;')}"></e-dialog>`);
      expectNoInjection(el);
      expect(el.querySelector('.ink-dialog__title')!.textContent).toBe(payload);
    });

    it(`e-popover heading does not inject HTML: ${payload.slice(0, 30)}`, () => {
      const el = mount(`<e-popover heading="${payload.replaceAll('"', '&quot;')}"></e-popover>`);
      expectNoInjection(el);
      expect(el.querySelector('.ink-popover__heading')!.textContent).toBe(payload);
    });

    it(`e-popconfirm message and labels do not inject HTML: ${payload.slice(0, 30)}`, () => {
      const escaped = payload.replaceAll('"', '&quot;');
      const el = mount(
        `<e-popconfirm message="${escaped}" confirm-label="${escaped}" cancel-label="${escaped}"></e-popconfirm>`,
      );
      expectNoInjection(el);
      expect(el.querySelector('.ink-popconfirm__message')!.textContent).toBe(payload);
      expect(el.querySelector('.ink-popconfirm__confirm')!.textContent).toBe(payload);
    });

    it(`e-collapse heading does not inject HTML: ${payload.slice(0, 30)}`, () => {
      const el = mount(
        `<e-collapse><e-collapse-panel key="a" heading="${payload.replaceAll('"', '&quot;')}">b</e-collapse-panel></e-collapse>`,
      );
      expectNoInjection(el);
      expect(el.querySelector('.ink-collapse__heading')!.textContent).toBe(payload);
    });

    it(`e-tree labels do not inject HTML: ${payload.slice(0, 30)}`, () => {
      const data = JSON.stringify([{ value: 'a', label: payload }]).replaceAll('"', '&quot;');
      const el = mount(`<e-tree data="${data}"></e-tree>`);
      expectNoInjection(el);
      expect(el.querySelector('.ink-tree__label')!.textContent).toBe(payload);
    });
  }
});

describe('link targets', () => {
  const SCRIPT_URLS = [
    'javascript:window.__pwn=1',
    'JavaScript:window.__pwn=1',
    '  javascript:window.__pwn=1',
    'java\tscript:window.__pwn=1',
    '\u0001java\nscript:window.__pwn=1',
    'vbscript:x',
    'data:text/html,<script>window.__pwn=1</script>',
  ];
  const SAFE_URLS = ['/a?b=c:d', '#x', 'https://example.com/', 'mailto:a@b.c', 'tel:+491234'];

  /** The host, the element carrying the authored `href`, and the link it renders. */
  const cases: Array<[string, string, (host: HTMLElement) => Element | null]> = [
    ['e-link', '<e-link>x</e-link>', (host) => host.querySelector('a')],
    [
      'e-anchor-item',
      '<e-anchor><e-anchor-item title="x"></e-anchor-item></e-anchor>',
      (host) => host.querySelector('a'),
    ],
    [
      'e-breadcrumb-item',
      '<e-breadcrumb><e-breadcrumb-item title="x"></e-breadcrumb-item><e-breadcrumb-item title="y"></e-breadcrumb-item></e-breadcrumb>',
      (host) => host.querySelector('a'),
    ],
  ];

  it.each(cases)('%s never renders a script URL', async (tag, html, link) => {
    for (const url of SCRIPT_URLS) {
      const host = document.createElement('div');
      host.innerHTML = html;
      const carrier = host.querySelector(tag)!;
      carrier.setAttribute('href', url);
      document.body.appendChild(host);
      expect(injections(host), `at mount: ${JSON.stringify(url)}`).toEqual([]);

      carrier.setAttribute('href', '/safe');
      await settle();
      expect(link(host)!.getAttribute('href')).toBe('/safe');
      carrier.setAttribute('href', url);
      await settle();
      expect(injections(host), `after mount: ${JSON.stringify(url)}`).toEqual([]);
      host.remove();
    }
  });

  it.each(cases)('%s keeps ordinary URLs verbatim', async (tag, html, link) => {
    const host = mount(`<div>${html}</div>`);
    for (const url of SAFE_URLS) {
      host.querySelector(tag)!.setAttribute('href', url);
      await settle();
      expect(link(host)!.getAttribute('href')).toBe(url);
    }
  });
});

describe('e-text[as] cannot name an active element', () => {
  for (const tag of ['script', 'SCRIPT', 'style', 'iframe', 'object', 'embed', 'e-dialog']) {
    it(`renders a span for as="${tag}" and keeps the wrapper after mount`, async () => {
      const atMount = mount(`<e-text as="${tag}">window.__pwn=1</e-text>`);
      expect(atMount.firstElementChild!.localName).toBe('span');

      const later = mount('<e-text as="p">window.__pwn=1</e-text>');
      const wrap = later.firstElementChild;
      later.setAttribute('as', tag);
      expect(later.firstElementChild).toBe(wrap);

      await settle();
      expect(window.__pwn).toBeUndefined();
    });
  }

  it('accepts the text-level elements, in any case', () => {
    for (const tag of ['p', 'span', 'div', 'h2', 'strong', 'blockquote', 'li', 'CODE']) {
      const el = mount(`<e-text as="${tag}">x</e-text>`);
      expect(el.firstElementChild!.localName).toBe(tag.toLowerCase());
    }
  });

  it('ignores a kind that cannot be a class name', () => {
    const el = mount('<e-text kind="mono">x</e-text>');
    el.setAttribute('kind', 'a b');
    expect(el.firstElementChild!.className).toBe('ink-text');
  });
});

describe('malformed author input does not throw out of a lifecycle callback', () => {
  const errors: string[] = [];
  const record = (e: ErrorEvent): void => {
    errors.push(e.message);
    e.preventDefault();
  };
  const mountRecorded = (html: string): HTMLElement => {
    errors.length = 0;
    window.addEventListener('error', record);
    try {
      return mount(html);
    } finally {
      window.removeEventListener('error', record);
    }
  };

  afterEach(() => document.documentElement.removeAttribute('lang'));

  it.each(['de_DE', 'not a locale'])('<html lang="%s">', (lang) => {
    document.documentElement.lang = lang;
    const marker = mountRecorded('<e-change-marker value="5" previous="5"></e-change-marker>');
    expect(errors).toEqual([]);
    const statistic = mountRecorded('<e-statistic value="5" trend="up"></e-statistic>');
    expect(errors).toEqual([]);

    const german = lang === 'de_DE';
    expect(marker.getAttribute('aria-label')).toBe(german ? '5; unverändert' : '5; unchanged');
    expect(statistic.querySelector('.sr-only')!.textContent).toBe(
      german ? 'gestiegen um' : 'increased by',
    );
  });

  it.each(['content', 'color'])('a lone surrogate in e-watermark[%s]', (attr) => {
    const el = document.createElement('e-watermark');
    el.setAttribute('content', 'DRAFT');
    document.body.appendChild(el);
    // Called directly, a throw surfaces here rather than as a window error.
    el.setAttribute(attr, 'ab\uD83D');
    const image = el.querySelector<HTMLElement>('.ink-watermark__layer')!.style.backgroundImage;
    expect(decodeURIComponent(image)).toContain('ab\uFFFD');
    // An intact pair is not a lone surrogate.
    el.setAttribute('content', 'ab😀');
    expect(
      decodeURIComponent(
        el.querySelector<HTMLElement>('.ink-watermark__layer')!.style.backgroundImage,
      ),
    ).toContain('ab😀');
  });
});

describe('fallback labels come from the string table', () => {
  it.each([
    ['e-image', '.ink-image__placeholder', 'textContent', 'No image', 'Kein Bild'],
    ['e-meter', null, 'aria-label', 'Meter', 'Messanzeige'],
    ['e-qrcode', '.ink-qrcode__empty', 'aria-label', 'Empty QR code', 'Leerer QR-Code'],
  ])('%s', (tag, selector, source, en, de) => {
    const read = (lang: string): string | null => {
      const host = mount(`<div lang="${lang}"><${tag}></${tag}></div>`);
      const el = host.querySelector(selector ?? tag)!;
      return source === 'textContent' ? el.textContent : el.getAttribute(source);
    };
    expect(read('en')).toBe(en);
    expect(read('de')).toBe(de);
  });
});

// ---------------------------------------------------------------------------
// Sweep: every registered tag × every attribute it reads × every payload, set
// before the element mounts and again on a mounted one. It doesn't replace the
// curated cases (which assert where the escaped text lands); it's the net
// under them, so a component that forgets `esc()` in one place does not ship
// untested. The ESLint rule `local/no-unescaped-innerhtml` catches the same
// class of bug at lint time — this is the runtime backstop.
// ---------------------------------------------------------------------------

interface SweepTarget {
  tag: string;
  attrs: string[];
  /** Tags the element is mounted inside; `null` mounts it on its own. */
  parents: Array<string | null>;
}

function discoverSweepTargets(): SweepTarget[] {
  return Object.values(componentSources).flatMap((source) => {
    const tags = [...source.matchAll(/define\(\s*'([\w-]+)'/g)].map((m) => m[1]!);
    // `observedAttributes` alone misses what a component reads once at mount
    // (`aria-label` on `<e-input>`), so the documented attributes and every
    // literal attribute read in the file are added. `id` feeds the ids of the
    // inner controls.
    const read = [
      ...source.matchAll(/@attr\s+\{[^\n]*?\}\s+\[?([\w-]+)/g),
      ...source.matchAll(/(?:getAttribute|hasAttribute)\('([\w-]+)'\)/g),
    ].map((m) => m[1]!);
    return tags.map((tag) => {
      const ctor = customElements.get(tag) as
        (CustomElementConstructor & { observedAttributes?: string[] }) | undefined;
      const observed = ctor?.observedAttributes ?? [];
      // A data carrier renders nothing itself; the component defined beside it does.
      const siblings = tags.filter((other) => other !== tag);
      return {
        tag,
        attrs: [...new Set([...observed, ...read, 'id'])],
        parents: observed.length === 0 && siblings.length > 0 ? siblings : [null],
      };
    });
  });
}

/** One record carrying `text` under every key the JSON-driven components read. */
const jsonPayload = (text: string): string => {
  const row = {
    ...Object.fromEntries(
      ['value', 'label', 'title', 'message', 'source', 'unit', 'icon', 'status', 'severity']
        .concat(['type', 'text', 'before', 'after', 'width', 'align', 'k'])
        .map((key) => [key, text]),
    ),
    id: 'r',
    key: 'k',
    sortable: true,
    ts: '2026-03-02T08:00:00Z',
    date: '2026-03-02',
    start: '09:00',
    end: '10:00',
  };
  return JSON.stringify([{ ...row, children: [{ ...row, value: `${text}2` }] }]);
};

const SWEEP_PAYLOADS = [
  ...XSS_PAYLOADS,
  ...XSS_PAYLOADS.slice(3).map(jsonPayload),
  'javascript:window.__pwn=1',
  // For an attribute that names an element; the host's text is a script body.
  'script',
];

const SWEEP_TARGETS = discoverSweepTargets();

describe('XSS prevention — sweep over every tag and attribute', () => {
  it('covers every registered component', () => {
    expect(SWEEP_TARGETS.length).toBeGreaterThanOrEqual(108);
    for (const { tag } of SWEEP_TARGETS) expect(customElements.get(tag), tag).toBeDefined();
  });

  /** Mounts `tag`, applying `before` ahead of the insertion. Returns the subtree root. */
  const place = (
    tag: string,
    parent: string | null,
    before: (el: HTMLElement) => void,
  ): { root: HTMLElement; el: HTMLElement } => {
    const root = document.createElement('div');
    const el = document.createElement(tag);
    el.textContent = 'window.__pwn=1';
    before(el);
    if (parent) {
      const host = document.createElement(parent);
      // Two entries, because the last one of a trail or list may render differently.
      host.append(el, el.cloneNode(true));
      root.append(host);
    } else {
      root.append(el);
    }
    document.body.append(root);
    return { root, el };
  };

  it.each(SWEEP_TARGETS)(
    '$tag',
    async ({ tag, attrs, parents }) => {
      const failures: string[] = [];
      const check = (root: HTMLElement, what: string): void => {
        for (const hit of injections(root)) failures.push(`${what} → ${hit}`);
      };
      for (const parent of parents) {
        for (const payload of SWEEP_PAYLOADS) {
          const all = place(tag, parent, (el) => {
            for (const attr of attrs) el.setAttribute(attr, payload);
          });
          check(all.root, `all attributes, ${payload}`);

          const mounted = attrs.map((attr) => {
            const atMount = place(tag, parent, (el) => el.setAttribute(attr, payload));
            check(atMount.root, `[${attr}] at mount, ${payload}`);
            atMount.root.remove();
            const later = place(tag, parent, () => {});
            later.el.setAttribute(attr, payload);
            check(later.root, `[${attr}] after mount, ${payload}`);
            return { attr, root: later.root };
          });
          // Child-driven components re-render from an observer, not in the setter.
          await settle(0);
          for (const { attr, root } of mounted) {
            check(root, `[${attr}] after mount, settled, ${payload}`);
            root.remove();
          }
          all.root.remove();
        }
      }
      expect(failures).toEqual([]);
      await settle();
      expect(window.__pwn).toBeUndefined();
    },
    60_000,
  );
});

// ---------------------------------------------------------------------------
// The string table is the other way text reaches a template: an application
// passes translations to `setLocaleStrings()`, often straight from a CMS or a
// translation service. Every entry of one locale is replaced by a payload and
// every component is mounted in that locale.
// ---------------------------------------------------------------------------

describe('XSS prevention — sweep over the string table', () => {
  // A locale nothing else in the suite uses, because overrides are module state.
  const LOCALE = 'zu';
  const keys = Object.keys(strings(document.body)) as (keyof LocaleStrings)[];

  it.each(XSS_PAYLOADS)(
    '%s',
    async (payload) => {
      setLocaleStrings(LOCALE, Object.fromEntries(keys.map((key) => [key, payload])));
      const failures: string[] = [];
      for (const { tag, parents } of SWEEP_TARGETS) {
        for (const parent of parents) {
          const inner = `<${tag}></${tag}>`;
          const content = parent ? `<${parent}>${inner}${inner}</${parent}>` : inner;
          const root = mount(`<div lang="${LOCALE}">${content}</div>`);
          await settle(0);
          for (const hit of injections(root)) failures.push(`${tag} → ${hit}`);
          root.remove();
        }
      }
      expect(failures).toEqual([]);
      await settle();
      expect(window.__pwn).toBeUndefined();
    },
    60_000,
  );
});
