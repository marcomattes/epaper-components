import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import '../../styles/tokens.css';
import '../../styles/components.css';
import '../../styles/themes/mono-high-contrast.css';
import '../../styles/themes/kaleido.css';

beforeAll(async () => {
  await import('../alert/alert');
  await import('../rating/rating');
  await import('../pin-input/pin-input');
  await import('../keypad/keypad');
  await import('../signature/signature');
  await import('../badge/badge');
  await import('../breadcrumb/breadcrumb');
  await import('../button/button');
  await import('../checkbox/checkbox');
  await import('../chip/chip');
  await import('../date-picker/date-picker');
  await import('../input/input');
  await import('../pagination/pagination');
  await import('../radio-group/radio-group');
  await import('../segmented/segmented');
  await import('../splitter/splitter');
  await import('../status-pill/status-pill');
  await import('../steps/steps');
  await import('../tabs/tabs');
  await import('../tag/tag');
  await import('../time-picker/time-picker');
  await import('../toggle/toggle');
  await import('../tree-select/tree-select');
});

afterEach(() => {
  document.querySelectorAll('[data-theme-test]').forEach((node) => node.remove());
});

const token = (element: Element, name: string): string =>
  getComputedStyle(element).getPropertyValue(name).trim();

describe('panel theme packs', () => {
  it('scopes the high-contrast monochrome tokens to a container', () => {
    const outer = document.createElement('div');
    outer.dataset['themeTest'] = '';
    outer.className = 'ink-page';
    const themed = document.createElement('section');
    themed.className = 'ink-theme--mono-high-contrast';
    outer.appendChild(themed);
    document.body.appendChild(outer);

    expect(token(outer, '--ink-border-width')).toBe('2px');
    expect(token(themed, '--ink-border-width')).toBe('3px');
    expect(token(themed, '--ink-focus-width')).toBe('4px');
    expect(token(themed, '--ink-control-h-md')).toBe('48px');
    expect(token(themed, '--ink-accent')).toBe('#000');
  });

  it('maps Kaleido status tokens without removing non-color error cues', () => {
    const root = document.createElement('div');
    root.dataset['themeTest'] = '';
    root.dataset['inkTheme'] = 'kaleido';
    root.className = 'ink-page';
    root.innerHTML = '<e-alert variant="error" heading="Failure"></e-alert>';
    document.body.appendChild(root);

    const alert = root.querySelector<HTMLElement>('.ink-alert')!;
    expect(token(root, '--ink-success')).toBe('#1f8a3b');
    expect(token(root, '--ink-warning')).toBe('#e26a1b');
    expect(token(root, '--ink-danger')).toBe('#d11a1a');
    expect(getComputedStyle(alert).borderColor).toBe('rgb(209, 26, 26)');
    expect(getComputedStyle(alert.querySelector('.ink-alert__icon')!).backgroundImage).not.toBe(
      'none',
    );
  });
});

/**
 * Hard rule 13: a state the user must perceive needs a non-colour cue. These
 * four controls mark an anchor of their own — a radiogroup, a box row, a key
 * grid, a canvas — rather than an `.ink-control`, so the shared invalid rule
 * has to name them or the state renders nothing at all on a greyscale panel.
 */
describe('composite invalid states render a cue', () => {
  const mountRequired = (html: string): HTMLElement => {
    const page = document.createElement('div');
    page.dataset['themeTest'] = '';
    page.className = 'ink-page';
    page.innerHTML = html;
    document.body.appendChild(page);
    return page.firstElementChild as HTMLElement;
  };

  it.each([
    ['e-rating', '<e-rating required></e-rating>', '.ink-rating__group'],
    ['e-pin-input', '<e-pin-input required length="4"></e-pin-input>', '.ink-pin__boxes'],
    ['e-keypad', '<e-keypad required></e-keypad>', '.ink-keypad__grid'],
    ['e-signature', '<e-signature required></e-signature>', '.ink-signature__canvas'],
  ])('%s paints the anchor it marks', (_name, html, selector) => {
    const control = mountRequired(html) as HTMLElement & { reportValidity(): boolean };
    const anchor = control.querySelector<HTMLElement>(selector)!;
    // Pristine: the violation is held, so nothing is marked or painted yet.
    expect(anchor.getAttribute('aria-invalid')).toBeNull();
    expect(getComputedStyle(anchor).boxShadow).toBe('none');

    control.reportValidity();
    expect(anchor.getAttribute('aria-invalid')).toBe('true');
    expect(getComputedStyle(anchor).boxShadow).not.toBe('none');
  });
});

/** Mounted without `.ink-page`, so nothing here can lean on base.css. */
const mountBare = (html: string): HTMLElement => {
  const host = document.createElement('div');
  host.dataset['themeTest'] = '';
  host.style.cssText = 'padding:40px;--ink-fg:#000;--ink-bg:#fff;';
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
};

const styleOf = (root: ParentNode, selector: string): CSSStyleDeclaration =>
  getComputedStyle(root.querySelector(selector)!);

const BLACK = 'rgb(0, 0, 0)';
const WHITE = 'rgb(255, 255, 255)';

describe('states stay distinct without colour', () => {
  it.each([
    ['primary button', 'e-button variant="primary"', '.ink-btn'],
    ['selected chip', 'e-chip selected', '.ink-chip'],
    ['switched-on toggle', 'e-toggle checked', '.ink-toggle__track'],
  ])('%s reads as disabled on its inverted ground', (_name, tag, selector) => {
    const close = tag.split(' ')[0];
    const enabled = styleOf(mountBare(`<${tag}>Go</${close}>`), selector);
    const disabled = styleOf(mountBare(`<${tag} disabled>Go</${close}>`), selector);

    expect(enabled.backgroundColor).toBe(BLACK);
    expect(enabled.backgroundImage).toBe('none');
    expect(disabled.backgroundColor).toBe(BLACK);
    // Paper-coloured stripes: ink-coloured ones are invisible on this ground.
    expect(disabled.backgroundImage).toContain(WHITE);
    expect(disabled.backgroundImage).not.toContain(BLACK);
    expect(disabled.borderTopStyle).toBe('dashed');
  });

  it('shows error and focus as separate cues, and both together', async () => {
    const root = mountBare(
      '<e-input id="plain" value="a"></e-input><e-input id="bad" error value="a"></e-input>',
    );
    const plain = root.querySelector<HTMLInputElement>('#plain input')!;
    const bad = root.querySelector<HTMLInputElement>('#bad input')!;

    expect(getComputedStyle(plain).backgroundImage).toBe('none');
    expect(getComputedStyle(bad).backgroundImage).toContain('gradient');
    expect(getComputedStyle(bad).boxShadow).toContain('3px');

    await userEvent.click(plain);
    expect(getComputedStyle(plain).outlineStyle).toBe('solid');
    expect(getComputedStyle(plain).outlineWidth).toBe('3px');
    expect(getComputedStyle(plain).boxShadow).not.toContain('3px');
    expect(getComputedStyle(bad).outlineStyle).toBe('none');

    await userEvent.click(bad);
    expect(getComputedStyle(bad).outlineStyle).toBe('solid');
    expect(getComputedStyle(bad).boxShadow).toContain('3px');
  });

  it('paints a toggle all paper when off and all ink when on', async () => {
    const root = mountBare('<e-toggle label="Sync"></e-toggle>');
    expect(styleOf(root, '.ink-toggle__track').backgroundColor).toBe(WHITE);
    expect(styleOf(root, '.ink-toggle__thumb').backgroundColor).toBe(WHITE);
    expect(styleOf(root, '.ink-toggle__state').backgroundColor).toBe(WHITE);

    await userEvent.click(root.querySelector('.ink-toggle')!);
    expect(styleOf(root, '.ink-toggle__track').backgroundColor).toBe(BLACK);
    expect(styleOf(root, '.ink-toggle__state').backgroundColor).toBe(BLACK);
    expect(styleOf(root, '.ink-toggle__state').color).toBe(WHITE);
  });

  it('hatches the track of a disabled toggle', () => {
    const track = styleOf(mountBare('<e-toggle disabled></e-toggle>'), '.ink-toggle__track');
    expect(track.backgroundImage).toContain('gradient');
    expect(track.borderTopStyle).toBe('dashed');
  });

  it('slants a placeholder and leaves a value upright', () => {
    const root = mountBare('<e-input placeholder="Jane"></e-input>');
    const input = root.querySelector('input')!;
    expect(getComputedStyle(input, '::placeholder').fontStyle).toBe('italic');
    expect(getComputedStyle(input).fontStyle).toBe('normal');
  });

  it('never sets a small label larger than the default one', () => {
    for (const [tag, selector] of [
      ['e-badge', '.ink-badge'],
      ['e-status-pill', '.ink-status-pill'],
    ]) {
      const size = (attrs: string): number =>
        parseFloat(styleOf(mountBare(`<${tag} ${attrs}>A</${tag}>`), selector!).fontSize);
      expect(size('size="sm"')).toBeLessThanOrEqual(size(''));
      expect(size('')).toBeLessThan(size('size="lg"'));
    }
  });

  it('gives a worse alert the heavier border', () => {
    const weight = (variant: string): number =>
      parseFloat(
        styleOf(mountBare(`<e-alert variant="${variant}">x</e-alert>`), '.ink-alert')
          .borderTopWidth,
      );
    expect(weight('info')).toBeLessThan(weight('warning'));
    expect(weight('warning')).toBeLessThan(weight('error'));
  });

  it('colours the status pill in the Kaleido theme only', () => {
    const pill = '<e-status-pill status="critical"></e-status-pill>';
    expect(styleOf(mountBare(pill), '.ink-status-pill').backgroundColor).toBe(BLACK);
    expect(
      styleOf(mountBare(`<div class="ink-theme--kaleido">${pill}</div>`), '.ink-status-pill')
        .backgroundColor,
    ).toBe('rgb(209, 26, 26)');
  });
});

describe('focus ring outside .ink-page', () => {
  it.each([
    ['e-button', '<e-button>Go</e-button>', '.ink-btn'],
    ['e-chip', '<e-chip>Go</e-chip>', '.ink-chip'],
    ['e-pagination', '<e-pagination total="3" current="2"></e-pagination>', 'button'],
  ])('%s draws its own', async (_name, html, selector) => {
    const root = mountBare(`<button id="before">x</button>${html}`);
    root.querySelector<HTMLElement>('#before')!.focus();
    await userEvent.keyboard('{Tab}');
    const target = root.querySelector(
      `${html.slice(1, html.indexOf('>')).split(' ')[0]} ${selector}`,
    );
    expect(document.activeElement).toBe(target);
    expect(getComputedStyle(target!).outlineStyle).toBe('solid');
    expect(getComputedStyle(target!).outlineWidth).toBe('3px');
  });
});

describe('pressed feedback', () => {
  // `:active` follows the real pointer, so the style is read on `pointerdown`,
  // while the button is held.
  const pressed = async (el: Element, read: () => string): Promise<string> => {
    let seen = '';
    el.addEventListener('mousedown', () => (seen = read()), { once: true });
    await userEvent.click(el);
    return seen;
  };

  it.each([
    ['e-chip', '<e-chip>A</e-chip>', '.ink-chip', '.ink-chip', BLACK],
    ['e-chip selected', '<e-chip selected>A</e-chip>', '.ink-chip', '.ink-chip', WHITE],
    ['e-checkbox', '<e-checkbox label="A"></e-checkbox>', 'label', '.ink-checkbox__box', BLACK],
    ['e-toggle', '<e-toggle label="A"></e-toggle>', 'label', '.ink-toggle__track', BLACK],
    [
      'e-pagination',
      '<e-pagination total="3" current="2"></e-pagination>',
      'button',
      'button',
      BLACK,
    ],
    [
      'e-date-picker',
      '<e-date-picker></e-date-picker>',
      '.ink-datepicker__trigger',
      '.ink-datepicker__trigger',
      BLACK,
    ],
  ])('%s inverts while held', async (_name, html, target, painted, expected) => {
    const root = mountBare(html);
    const el = root.querySelector(target)!;
    const read = (): string => styleOf(root, painted).backgroundColor;
    expect(read()).not.toBe(expected);
    expect(await pressed(el, read)).toBe(expected);
  });
});

describe('hit areas reach 44px', () => {
  /** Length of the run of points through the centre that still hits `el`. */
  const extent = (el: Element, axis: 'x' | 'y'): number => {
    const box = el.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const hits = (d: number): boolean => {
      const at = document.elementFromPoint(
        cx + (axis === 'x' ? d : 0),
        cy + (axis === 'y' ? d : 0),
      );
      return at !== null && el.contains(at);
    };
    let length = 1;
    for (const step of [1, -1]) for (let d = step; hits(d); d += step) length++;
    return length;
  };

  const TREE = JSON.stringify([
    { value: 'a', label: 'A', children: [{ value: 'b', label: 'B' }] },
    { value: 'c', label: 'C', children: [{ value: 'd', label: 'D' }] },
  ]);

  it.each([
    ['splitter handle', '<e-splitter><p>a</p><p>b</p></e-splitter>', '.ink-splitter__handle'],
    ['tag close', '<e-tag closable>Tag</e-tag>', '.ink-tag__close'],
    ['alert close', '<e-alert closable heading="H">x</e-alert>', '.ink-alert__close'],
    ['checkbox', '<e-checkbox label="Check"></e-checkbox>', '.ink-checkbox'],
    ['toggle', '<e-toggle></e-toggle>', '.ink-toggle'],
    [
      'stacked radio',
      '<e-radio-group layout="vertical"><e-radio value="a">Aaa</e-radio><e-radio value="b">Bbb</e-radio></e-radio-group>',
      '.ink-radio',
    ],
    ['time step', '<e-time-picker value="10:00"></e-time-picker>', '.ink-timepicker__step'],
    ['tree row', `<e-tree-select data='${TREE}'></e-tree-select>`, '.ink-tree__row'],
    [
      'breadcrumb link',
      '<e-breadcrumb><e-breadcrumb-item href="#a" title="Up"></e-breadcrumb-item><e-breadcrumb-item title="Now"></e-breadcrumb-item></e-breadcrumb>',
      '.ink-breadcrumb a',
    ],
  ])('%s', (_name, html, selector) => {
    const root = mountBare(html);
    const targets = [...root.querySelectorAll(selector)];
    expect(targets.length).toBeGreaterThan(0);
    for (const el of targets) {
      expect(extent(el, 'x')).toBeGreaterThanOrEqual(43);
      expect(extent(el, 'y')).toBeGreaterThanOrEqual(43);
    }
  });
});

describe('long content at 320px', () => {
  const WORD = 'Datenschutzgrundverordnungskonformitätsprüfung';

  it.each([
    [
      'e-tabs',
      `<e-tabs><e-tab key="a" label="${WORD}">a</e-tab><e-tab key="b" label="Zwei">b</e-tab></e-tabs>`,
    ],
    [
      'e-segmented',
      '<e-segmented value="a"><e-segment value="a" label="Tagesansicht"></e-segment><e-segment value="b" label="Wochenansicht"></e-segment><e-segment value="c" label="Monatsansicht"></e-segment></e-segmented>',
    ],
    ['e-pagination', '<e-pagination total="50" current="25"></e-pagination>'],
    [
      'e-steps',
      '<e-steps current="1"><e-step title="Lieferadresse"></e-step><e-step title="Zahlungsmethode"></e-step><e-step title="Bestellbestätigung"></e-step><e-step title="Fertig"></e-step></e-steps>',
    ],
    ['e-alert', `<e-alert closable heading="${WORD}">x</e-alert>`],
    ['e-toggle', `<e-toggle label="${WORD}"></e-toggle>`],
    ['e-badge', `<e-badge>${WORD}</e-badge>`],
  ])('%s stays inside its box', async (_name, html) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(320, 640);
    try {
      const root = mountBare(html);
      root.style.cssText += 'padding:0;width:296px;';
      expect(root.scrollWidth).toBeLessThanOrEqual(296);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  it('keeps an alert heading clear of its close button', () => {
    const root = mountBare(`<e-alert closable heading="${WORD}">x</e-alert>`);
    root.style.cssText += 'padding:0;width:296px;';
    const text = document.createRange();
    text.selectNodeContents(root.querySelector('.ink-alert__heading')!);
    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      root.querySelector('.ink-alert__close')!.getBoundingClientRect().left,
    );
  });
});
