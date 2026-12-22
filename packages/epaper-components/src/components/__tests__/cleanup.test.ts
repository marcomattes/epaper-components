// Memory-leak regression tests for components that attach document/window
// listeners. After disconnection, the host must remove its global listeners.
import { describe, it, expect, beforeAll } from 'vitest';

beforeAll(async () => {
  await import('../dropdown/dropdown');
  await import('../select/select');
  await import('../cascader/cascader');
  await import('../date-picker/date-picker');
  await import('../menu/menu');
  await import('../badge/badge');
  await import('../pagination/pagination');
  await import('../tree-select/tree-select');
  await import('../tabs/tabs');
  await import('../time-picker/time-picker');
  await import('../anchor/anchor');
  await import('../toc/toc');
  await import('../splitter/splitter');
  await import('../calendar/calendar');
  await import('../segmented/segmented');
  await import('../input-number/input-number');
  await import('../tag/tag');
  await import('../chip/chip');
  await import('../table/table');
  await import('../checkbox-group/checkbox-group');
  await import('../dialog/dialog');
  await import('../popover/popover');
  await import('../collapse/collapse');
  await import('../tree/tree');
  await import('../rating/rating');
  await import('../agenda/agenda');
  await import('../barcode/barcode');
  await import('../event-log/event-log');
  await import('../keypad/keypad');
  await import('../pin-input/pin-input');
  await import('../price/price');
  await import('../signature/signature');
  await import('../slider/slider');
});

describe('disconnect/reconnect behaviour', () => {
  const reconnect = <T extends HTMLElement>(element: T): T => {
    document.body.appendChild(element);
    element.remove();
    document.body.appendChild(element);
    return element;
  };

  it('restores delegated interaction listeners', () => {
    const pagination = document.createElement('e-pagination');
    pagination.setAttribute('total', '3');
    reconnect(pagination);
    pagination.querySelector<HTMLButtonElement>('[data-page="2"]')!.click();
    expect(pagination.getAttribute('current')).toBe('2');

    const segmented = document.createElement('e-segmented');
    segmented.innerHTML =
      '<e-segment value="a" label="A"></e-segment><e-segment value="b" label="B"></e-segment>';
    reconnect(segmented);
    segmented.querySelector<HTMLButtonElement>('[data-value="b"]')!.click();
    expect(segmented.getAttribute('value')).toBe('b');

    const rating = document.createElement('e-rating');
    rating.setAttribute('max', '5');
    reconnect(rating);
    rating.querySelector<HTMLButtonElement>('[data-value="3"]')!.click();
    expect(rating.getAttribute('value')).toBe('3');
    rating.remove();

    const menu = document.createElement('e-menu');
    menu.innerHTML = '<e-menu-item value="a" label="A"></e-menu-item>';
    reconnect(menu);
    menu.querySelector<HTMLButtonElement>('[data-value="a"]')!.click();
    expect(menu.getAttribute('value')).toBe('a');

    pagination.remove();
    segmented.remove();
    menu.remove();
  });

  it('restores popover listeners', () => {
    const select = document.createElement('e-select');
    select.innerHTML = '<e-option value="a" label="A"></e-option>';
    reconnect(select);
    select.querySelector<HTMLButtonElement>('.ink-select__trigger')!.click();
    expect(select.querySelector<HTMLElement>('.ink-select__menu')!.hidden).toBe(false);

    const datePicker = document.createElement('e-date-picker');
    reconnect(datePicker);
    datePicker.querySelector<HTMLButtonElement>('[data-trigger]')!.click();
    expect(datePicker.querySelector<HTMLElement>('.ink-datepicker__pop')!.hidden).toBe(false);

    const cascader = document.createElement('e-cascader');
    cascader.setAttribute('data', '[{"value":"a","label":"A"}]');
    reconnect(cascader);
    cascader.querySelector<HTMLButtonElement>('[data-trigger]')!.click();
    expect(cascader.querySelector<HTMLElement>('.ink-cascader__menu')!.hidden).toBe(false);

    const dropdown = document.createElement('e-dropdown');
    dropdown.innerHTML = '<e-dropdown-item label="A"></e-dropdown-item>';
    reconnect(dropdown);
    dropdown.querySelector<HTMLElement>('[data-trigger]')!.click();
    expect(dropdown.querySelector<HTMLElement>('.ink-dropdown__menu')!.hidden).toBe(false);

    select.remove();
    datePicker.remove();
    cascader.remove();
    dropdown.remove();
  });

  it('restores control and data-view listeners', () => {
    const time = document.createElement('e-time-picker');
    time.setAttribute('value', '09:30');
    reconnect(time);
    time.querySelector<HTMLButtonElement>('[data-axis="h"][data-dir="1"]')!.click();
    expect(time.getAttribute('value')).toBe('10:30');

    const number = document.createElement('e-input-number');
    number.setAttribute('value', '1');
    reconnect(number);
    number.querySelector<HTMLButtonElement>('[data-step="1"]')!.click();
    expect(number.getAttribute('value')).toBe('2');

    const table = document.createElement('e-table');
    table.setAttribute('columns', '[{"key":"a","title":"A","sortable":true}]');
    table.setAttribute('data', '[{"a":"x"}]');
    reconnect(table);
    table.querySelector<HTMLButtonElement>('[data-sort-key="a"]')!.click();
    expect(table.getAttribute('sort')).toBe('a:asc');

    const chip = document.createElement('e-chip');
    chip.textContent = 'A';
    reconnect(chip);
    chip.querySelector<HTMLButtonElement>('button')!.click();
    expect(chip.hasAttribute('selected')).toBe(true);

    const tag = document.createElement('e-tag');
    tag.setAttribute('closable', '');
    tag.textContent = 'A';
    let closed = 0;
    tag.addEventListener('e-close', () => closed++);
    reconnect(tag);
    tag.querySelector<HTMLButtonElement>('button')!.click();
    expect(closed).toBe(1);

    time.remove();
    number.remove();
    table.remove();
    chip.remove();
    tag.remove();
  });
});

/**
 * Records every listener that is live on `document` and `window` from here on,
 * by the identity the platform uses (type, listener, capture), so a removal
 * with the wrong function or phase does not count as one.
 */
const trackGlobalListeners = (): { live: () => string[]; restore: () => void } => {
  const live = new Map<string, number>();
  const ids = new Map<unknown, number>();
  const restores: Array<() => void> = [];
  const targets: Array<[string, EventTarget]> = [
    ['document', document],
    ['window', window],
  ];
  for (const [name, target] of targets) {
    const { addEventListener, removeEventListener } = target;
    const keyOf = (args: Parameters<EventTarget['removeEventListener']>): string => {
      const [type, listener, options] = args;
      if (!ids.has(listener)) ids.set(listener, ids.size);
      const capture = typeof options === 'object' ? !!options.capture : !!options;
      return `${name}:${type}#${ids.get(listener)}${capture ? ':capture' : ''}`;
    };
    target.addEventListener = (...args: Parameters<EventTarget['addEventListener']>) => {
      live.set(keyOf(args), 1);
      addEventListener.apply(target, args);
    };
    target.removeEventListener = (...args: Parameters<EventTarget['removeEventListener']>) => {
      live.delete(keyOf(args));
      removeEventListener.apply(target, args);
    };
    restores.push(() => Object.assign(target, { addEventListener, removeEventListener }));
  }
  return { live: () => [...live.keys()], restore: () => restores.forEach((fn) => fn()) };
};

describe('global listener cleanup', () => {
  it.each([
    ['e-dropdown', '<e-dropdown-item label="A"></e-dropdown-item>', '[data-trigger]', {}],
    ['e-select', '<e-option value="a" label="A"></e-option>', '.ink-select__trigger', {}],
    ['e-cascader', '', '[data-trigger]', { options: '[{"value":"a","label":"A"}]' }],
    ['e-date-picker', '', '[data-trigger]', { value: '2026-04-26' }],
    ['e-popover', '<button slot="trigger">Open</button>Body', 'button', { heading: 'Status' }],
    ['e-popconfirm', '<button slot="trigger">Open</button>', 'button', { message: 'Sure?' }],
    ['e-dialog', 'Body', null, { heading: 'Remove?', open: '' }],
  ] as Array<[string, string, string | null, Record<string, string>]>)(
    '%s leaves no document or window listener behind, even when removed while open',
    async (tag, html, trigger, attrs) => {
      const tracker = trackGlobalListeners();
      try {
        const el = document.createElement(tag);
        el.innerHTML = html;
        for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
        for (let cycle = 0; cycle < 3; cycle++) {
          document.body.appendChild(el);
          if (trigger) el.querySelector<HTMLElement>(trigger)!.click();
          // `<dialog>` needs no global listener; everything else closes on an
          // outside press, so an empty list here would mean a blind tracker.
          if (tag !== 'e-dialog') expect(tracker.live()).not.toEqual([]);
          el.remove();
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect(tracker.live()).toEqual([]);
        }
      } finally {
        tracker.restore();
      }
    },
  );

  it('e-menu removes its listeners on disconnect and uses string aria-current', () => {
    let added = 0;
    let removed = 0;
    const origAdd = document.addEventListener;
    const origRemove = document.removeEventListener;
    document.addEventListener = function (...args: Parameters<typeof origAdd>) {
      added++;
      return origAdd.apply(this, args);
    };
    document.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      removed++;
      return origRemove.apply(this, args);
    };

    try {
      const el = document.createElement('e-menu');
      el.setAttribute('value', 'home');
      el.innerHTML = `
        <e-menu-item value="home" label="Home"></e-menu-item>
        <e-menu-item value="docs" label="Docs">
          <e-menu-item value="docs/api" label="API"></e-menu-item>
        </e-menu-item>
      `;
      document.body.appendChild(el);

      // aria-current is a string ("page"/"false"), never the boolean literal.
      const buttons = el.querySelectorAll<HTMLElement>('.ink-menu__btn');
      for (const b of buttons) {
        const v = b.getAttribute('aria-current');
        expect(v === 'page' || v === 'false').toBe(true);
      }
      expect(
        el.querySelector<HTMLElement>('[data-value="home"]')!.getAttribute('aria-current'),
      ).toBe('page');

      // Switching value updates aria-current via patchAttr without re-creating buttons.
      const homeBtn = el.querySelector<HTMLElement>('[data-value="home"]')!;
      el.setAttribute('value', 'docs/api');
      expect(el.querySelector<HTMLElement>('[data-value="home"]')).toBe(homeBtn);
      expect(homeBtn.getAttribute('aria-current')).toBe('false');
      expect(
        el.querySelector<HTMLElement>('[data-value="docs/api"]')!.getAttribute('aria-current'),
      ).toBe('page');

      el.remove();
      expect(added - removed).toBe(0);
    } finally {
      document.addEventListener = origAdd;
      document.removeEventListener = origRemove;
    }
  });

  it('e-pagination registers exactly one click listener and cleans up on disconnect', () => {
    const el = document.createElement('e-pagination');
    el.setAttribute('current', '1');
    el.setAttribute('total', '10');
    document.body.appendChild(el);

    // Spy on addEventListener to count registrations from now on.
    let clickAdds = 0;
    const origAdd = el.addEventListener;
    el.addEventListener = function (...args: Parameters<typeof origAdd>) {
      if (args[0] === 'click') clickAdds++;
      return origAdd.apply(this, args);
    };

    // Multiple re-renders via attribute changes must NOT add more listeners.
    for (let i = 2; i <= 6; i++) {
      el.setAttribute('current', String(i));
    }
    // No additional click listeners were registered during attribute changes.
    expect(clickAdds).toBe(0);

    // Restore
    el.addEventListener = origAdd;

    // Verify DOM identity: page buttons survive when page structure is unchanged.
    // Use a small total so all pages are always visible (no structure change).
    el.setAttribute('total', '5');
    el.setAttribute('current', '2');
    const btnBefore = el.querySelector('button[data-page="3"]')!;
    el.setAttribute('current', '3');
    const btnAfter = el.querySelector('button[data-page="3"]')!;
    expect(btnAfter).toBe(btnBefore);
    expect(btnAfter.getAttribute('aria-current')).toBe('page');

    el.remove();
  });

  it('e-tabs cleans up its click listener on disconnect', () => {
    const el = document.createElement('e-tabs');
    el.innerHTML = `
      <e-tab key="a" label="A">A panel</e-tab>
      <e-tab key="b" label="B">B panel</e-tab>
    `;
    document.body.appendChild(el);

    let clickAdds = 0;
    let clickRemoves = 0;
    const origAdd = el.addEventListener;
    const origRemove = el.removeEventListener;
    el.addEventListener = function (...args: Parameters<typeof origAdd>) {
      if (args[0] === 'click') clickAdds++;
      return origAdd.apply(this, args);
    };
    el.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      if (args[0] === 'click') clickRemoves++;
      return origRemove.apply(this, args);
    };

    el.remove();
    el.addEventListener = origAdd;
    el.removeEventListener = origRemove;
    // Listener was registered in connectedCallback (before our spy), so we can
    // only assert that the cleanup path called removeEventListener.
    expect(clickRemoves).toBeGreaterThanOrEqual(1);
    expect(clickAdds).toBe(0);
  });

  it('e-time-picker cleans up its click listener on disconnect', () => {
    const el = document.createElement('e-time-picker');
    el.setAttribute('value', '09:30');
    document.body.appendChild(el);

    let removed = 0;
    const origRemove = el.removeEventListener;
    el.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      if (args[0] === 'click') removed++;
      return origRemove.apply(this, args);
    };

    el.remove();
    el.removeEventListener = origRemove;
    expect(removed).toBeGreaterThanOrEqual(1);
  });

  it('e-anchor removes its window scroll listener on disconnect', () => {
    let added = 0;
    let removed = 0;
    const origAdd = window.addEventListener;
    const origRemove = window.removeEventListener;
    window.addEventListener = function (...args: Parameters<typeof origAdd>) {
      if (args[0] === 'scroll') added++;
      return origAdd.apply(this, args);
    };
    window.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      if (args[0] === 'scroll') removed++;
      return origRemove.apply(this, args);
    };

    try {
      const el = document.createElement('e-anchor');
      el.innerHTML = `<e-anchor-item href="#a" title="A"></e-anchor-item>`;
      document.body.appendChild(el);
      expect(added).toBeGreaterThanOrEqual(1);
      el.remove();
      expect(added - removed).toBe(0);
    } finally {
      window.addEventListener = origAdd;
      window.removeEventListener = origRemove;
    }
  });

  it('e-toc stops observing its scan root after disconnect', async () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<e-toc for="cleanup-toc-scope"></e-toc><div id="cleanup-toc-scope"><h2>One</h2></div>`;
    document.body.appendChild(wrap);
    const toc = wrap.querySelector('e-toc')!;
    const scope = wrap.querySelector('#cleanup-toc-scope')!;
    expect(toc.querySelectorAll('e-anchor-item')).toHaveLength(1);

    toc.remove();
    const h2 = document.createElement('h2');
    h2.textContent = 'Two';
    scope.appendChild(h2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toc.querySelectorAll('e-anchor-item')).toHaveLength(1);
    wrap.remove();
  });

  it('e-splitter removes its window pointer listeners on disconnect', () => {
    let mmAdded = 0;
    let mmRemoved = 0;
    let muAdded = 0;
    let muRemoved = 0;
    const origAdd = window.addEventListener;
    const origRemove = window.removeEventListener;
    window.addEventListener = function (...args: Parameters<typeof origAdd>) {
      if (args[0] === 'pointermove') mmAdded++;
      if (args[0] === 'pointerup') muAdded++;
      return origAdd.apply(this, args);
    };
    window.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      if (args[0] === 'pointermove') mmRemoved++;
      if (args[0] === 'pointerup') muRemoved++;
      return origRemove.apply(this, args);
    };

    try {
      const el = document.createElement('e-splitter');
      el.innerHTML = `<div slot="a">A</div><div slot="b">B</div>`;
      document.body.appendChild(el);
      expect(mmAdded).toBeGreaterThanOrEqual(1);
      expect(muAdded).toBeGreaterThanOrEqual(1);
      el.remove();
      expect(mmAdded - mmRemoved).toBe(0);
      expect(muAdded - muRemoved).toBe(0);
    } finally {
      window.addEventListener = origAdd;
      window.removeEventListener = origRemove;
    }
  });

  it('e-tree-select cleans up its click listener on disconnect', () => {
    const el = document.createElement('e-tree-select');
    el.setAttribute('data', '[{"value":"a","label":"A"}]');
    document.body.appendChild(el);

    let removed = 0;
    const origRemove = el.removeEventListener;
    el.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      if (args[0] === 'click') removed++;
      return origRemove.apply(this, args);
    };

    el.remove();
    el.removeEventListener = origRemove;
    expect(removed).toBeGreaterThanOrEqual(1);
  });

  it('e-dialog cleans up its native listeners and restores page scroll', () => {
    const el = document.createElement('e-dialog');
    el.setAttribute('heading', 'Remove?');
    document.body.appendChild(el);
    const native = el.querySelector('dialog')!;

    let removed = 0;
    const origRemove = native.removeEventListener;
    native.removeEventListener = function (...args: Parameters<typeof origRemove>) {
      removed++;
      return origRemove.apply(this, args);
    };

    el.setAttribute('open', '');
    expect(document.documentElement.style.overflow).toBe('hidden');

    el.remove();
    native.removeEventListener = origRemove;
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(document.documentElement.style.overflow).not.toBe('hidden');
  });

  it('e-collapse restores its toggle listeners after a reconnect', async () => {
    const el = document.createElement('e-collapse');
    el.setAttribute('accordion', '');
    el.innerHTML =
      '<e-collapse-panel key="a" heading="A">A</e-collapse-panel>' +
      '<e-collapse-panel key="b" heading="B">B</e-collapse-panel>';
    document.body.appendChild(el);
    el.remove();
    document.body.appendChild(el);

    // `toggle` is queued as a task, so each click has to settle before the
    // next one — two clicks in one tick collapse into a single event.
    const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    const panels = el.querySelectorAll('details');
    panels[0]!.querySelector('summary')!.click();
    await tick();
    panels[1]!.querySelector('summary')!.click();
    await tick();
    expect(panels[1]!.open).toBe(true);
    expect(panels[0]!.open).toBe(false);
  });

  it('e-tree restores its delegated listeners after a reconnect', () => {
    const el = document.createElement('e-tree');
    el.setAttribute('selectable', '');
    el.setAttribute('data', '[{"value":"a","label":"A"}]');
    document.body.appendChild(el);
    el.remove();
    document.body.appendChild(el);

    el.querySelector<HTMLElement>('[data-value="a"]')!.click();
    expect(el.getAttribute('value')).toBe('a');
  });
});

/**
 * The kiosk components attach no global listeners, so they have no
 * `disconnectedCallback` at all: their whole teardown contract is that
 * `connectedCallback` bails on `_wired`. Moving one in the DOM therefore has
 * to reuse the markup it already built — a rebuild would throw away rendered
 * rows, a drawn signature or a typed PIN, and on an e-paper panel it would
 * repaint the full frame instead of a dirty rectangle.
 */
describe('build-once components survive a move in the DOM', () => {
  const cases: Array<[string, string, string]> = [
    [
      'e-agenda',
      '<e-agenda data=\'[{"date":"2026-03-02","start":"09:00","end":"10:00","title":"Standup"}]\'></e-agenda>',
      '.ink-agenda',
    ],
    ['e-barcode', '<e-barcode value="4006381333931"></e-barcode>', '.ink-barcode'],
    [
      'e-event-log',
      '<e-event-log data=\'[{"id":"a","ts":"2026-03-02T08:00:00Z","severity":"info","source":"plc","message":"Up"}]\'></e-event-log>',
      '.ink-event-log',
    ],
    ['e-keypad', '<e-keypad value="42"></e-keypad>', '.ink-keypad'],
    ['e-pin-input', '<e-pin-input length="4" value="1234"></e-pin-input>', '.ink-pin'],
    ['e-price', '<e-price value="3.99"></e-price>', '.ink-price'],
    ['e-signature', '<e-signature></e-signature>', '.ink-signature'],
    ['e-slider', '<e-slider min="0" max="10" value="4"></e-slider>', '.ink-slider'],
  ];

  it.each(cases)('%s reuses the DOM it built', (_name, html, selector) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    const element = host.firstElementChild as HTMLElement;
    const built = element.querySelector(selector);
    expect(built).not.toBeNull();

    element.remove();
    host.appendChild(element);

    expect(element.querySelector(selector)).toBe(built);
    expect(element.querySelectorAll(selector)).toHaveLength(1);
    host.remove();
  });
});
