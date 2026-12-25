import {
  addCleanup,
  define,
  EpaperElement,
  keepOutput,
  observeItems,
  patchAttr,
  patchBoolAttr,
  patchText,
  randId,
  runCleanups,
  upgradeProps,
} from '../../core/dom';
import { iconSvg } from '../../core/icons';
import '../badge/badge';

/** Rendered tab button + its persistent panel, plus the cached parts patched from `<e-tab>` attributes. */
interface TabRow {
  btn: HTMLButtonElement;
  panel: HTMLElement;
  labelSpan: HTMLElement;
  iconWrap: HTMLElement | null;
  iconName: string | null;
  badge: HTMLElement | null;
  /**
   * The badge's own text node, kept so a count change patches the text inside
   * `<e-badge>`'s wrapper span rather than replacing the wrapper itself.
   */
  badgeText: Text | null;
}

/** A tab's identifier: `key`, or its alias `value` for hosts that cannot set `key`. */
const keyOf = (item: Element): string =>
  item.getAttribute('key') || item.getAttribute('value') || '';

/**
 * @summary Tab strip with persistent panels rendered from `<e-tab>` children.
 * @since v1.0.1
 *
 * Reads its entries from child `<e-tab>` elements and keeps the strip live:
 * the authored items stay in the light DOM as the source of truth, and a
 * `MutationObserver` re-syncs the tab buttons whenever one is added, removed,
 * reordered, relabelled, re-iconed or re-counted. Rows are keyed by the
 * `<e-tab>` element itself, so editing one in place keeps its button and
 * panel identity — including which tab is active, tracked by key.
 *
 * A tab's default-slot *content* is moved into its panel, never cloned or
 * re-derived. That is what lets a nested Custom Element (a form control, say)
 * keep its live state indefinitely: the panel node holding it is never rebuilt.
 * Content that reaches an `<e-tab>` after its panel exists — streamed HTML, a
 * later append — is moved to the end of that panel, beside what is already
 * there; to replace or remove panel content, address the nodes themselves. All
 * panels are built once per tab and toggled with `hidden` on tab switch.
 *
 * Because the items stay put they would otherwise render twice, so each one is
 * hidden with an inline `display:none` when it is first wired. `components.css` carries the
 * `e-tab { display: none; }` rule that states it; the inline style is what
 * holds even where that stylesheet is not loaded.
 *
 * @attr {string} [default-value] - Key of the tab active on first render. Defaults to the first tab when absent, empty or matching no tab.
 * @attr {string} [value] - Key of the active tab. Reactive: setting it after mount switches tabs without emitting `e-change`, which is what a wizard or a multi-section form host needs. Wins over `default-value` at mount. A key matching no tab is ignored. Not reflected — read the `value` property for the live key. @since v2.0.0
 *
 * @fires {CustomEvent<{value: string}>} e-change - Fired when the user activates a different tab. `value` is the activated tab's `key` (or its `value` alias). Programmatic switches via the `value` attribute or property stay silent.
 *
 * @slot - Default slot for `<e-tab>` children.
 *
 * @example
 * <e-tabs default-value="a">
 *   <e-tab key="a" label="Apples">Apple panel</e-tab>
 *   <e-tab key="b" label="Bananas" count="3">Banana panel</e-tab>
 * </e-tabs>
 *
 * @example
 * // Wizard host driving the strip programmatically.
 * document.querySelector('e-tabs').value = 'step-2';
 */
export class ETabs extends EpaperElement {
  static readonly observedAttributes = ['value'];

  private _wired = false;
  private _wrap: HTMLElement | null = null;
  private _strip: HTMLElement | null = null;
  private _active = '';
  private readonly _rows = new WeakMap<Element, TabRow>();
  private _keys: HTMLElement[] = [];
  private _byKey = new Map<string, TabRow>();

  /** Key of the active tab. Assigning switches tabs without emitting `e-change`. @since v2.0.0 */
  get value(): string {
    return this._active;
  }
  set value(v: string) {
    // A setter takes no default parameter, and callers reach this from plain
    // JS where the declared type is not enforced.
    const key = typeof v === 'string' ? v : '';
    if (this._wired) this._activate(key, false);
    else this.setAttribute('value', key);
  }

  attributeChangedCallback(_name: string, _old: string | null, v: string | null) {
    // Panels stay mounted, so switching is a pure `hidden` flip: nested form
    // controls keep their state across a programmatic tab change.
    if (this._wired) this._activate(v ?? '', false);
  }

  connectedCallback() {
    if (!this._wired) {
      upgradeProps(this, ['value']);
      this._wired = true;
      const wrap = document.createElement('div');
      wrap.className = 'ink-tabs';
      const strip = document.createElement('div');
      strip.className = 'ink-tabs__list';
      strip.setAttribute('role', 'tablist');
      wrap.appendChild(strip);
      this._wrap = wrap;
      this._strip = strip;

      // An authored `value` is the stronger statement of intent — it is the
      // attribute a host keeps in sync — so it outranks `default-value`.
      this._active = this.getAttribute('value') || this.getAttribute('default-value') || '';
    }
    this._sync();

    this.addEventListener('click', this._onClick);
    this.addEventListener('keydown', this._onKeydown);
    addCleanup(this, () => this.removeEventListener('click', this._onClick));
    addCleanup(this, () => this.removeEventListener('keydown', this._onKeydown));
    observeItems(this, this._sync, {
      attributeFilter: ['key', 'value', 'label', 'icon', 'count'],
      isOutput: (n) => this._wrap?.contains(n) ?? false,
    });
  }

  disconnectedCallback() {
    runCleanups(this);
  }

  /**
   * Authored tabs, excluding anything inside the rendered strip/panels and any
   * tab that belongs to an `<e-tabs>` nested in one of ours.
   */
  private _items(): HTMLElement[] {
    return [...this.querySelectorAll<HTMLElement>('e-tab')].filter(
      (t) => t.closest('e-tabs') === this && !this._wrap?.contains(t),
    );
  }

  /**
   * Hand the panels of a previous instance back to their tabs. They hold the
   * authored content: `_patchRow` moves it there, out of the carrier.
   */
  private readonly _salvage = (stale: Element): void => {
    const panels = [...stale.querySelectorAll<HTMLElement>(':scope > .ink-tabs__panel')];
    for (const item of this._items()) {
      const at = panels.findIndex((p) => p.dataset['panel'] === keyOf(item));
      if (at >= 0) item.append(...panels.splice(at, 1)[0]!.childNodes);
    }
  };

  private readonly _sync = (): void => {
    const wrap = this._wrap;
    const strip = this._strip;
    if (!wrap || !strip) return;
    keepOutput(this, wrap, '.ink-tabs', { take: this._salvage, sync: this._sync });
    const items = this._items();

    for (const stale of this._keys) {
      if (items.includes(stale)) continue;
      const row = this._rows.get(stale);
      if (row) {
        row.btn.remove();
        row.panel.remove();
      }
      this._rows.delete(stale);
    }
    this._keys = items;

    this._byKey = new Map();
    items.forEach((item, i) => {
      if (item.style.display !== 'none') item.style.display = 'none';
      let row = this._rows.get(item);
      if (!row) {
        row = ETabs._makeRow();
        this._rows.set(item, row);
        strip.appendChild(row.btn);
        wrap.appendChild(row.panel);
      }
      ETabs._patchRow(row, item);
      if (strip.children[i] !== row.btn) strip.insertBefore(row.btn, strip.children[i] ?? null);
      this._byKey.set(keyOf(item), row);
    });

    // A `default-value`/`value` matching no tab falls back to the first tab
    // (and an active tab whose own `key` just changed under it does too), so
    // exactly one tab is always selected and reachable by keyboard.
    if (!this._byKey.has(this._active)) {
      this._active = items[0] ? keyOf(items[0]) : '';
    }
    this._applyActiveUI();
  };

  private static _makeRow(): TabRow {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ink-tabs__tab';
    btn.setAttribute('role', 'tab');
    btn.id = randId('ink-tab');
    btn.setAttribute('aria-selected', 'false');
    btn.tabIndex = -1;
    const labelSpan = document.createElement('span');
    btn.appendChild(labelSpan);

    const panel = document.createElement('div');
    panel.className = 'ink-tabs__panel';
    panel.setAttribute('role', 'tabpanel');
    panel.id = randId('ink-tabpanel');
    panel.setAttribute('aria-labelledby', btn.id);
    panel.tabIndex = 0;
    panel.hidden = true;
    btn.setAttribute('aria-controls', panel.id);

    return {
      btn,
      panel,
      labelSpan,
      iconWrap: null,
      iconName: null,
      badge: null,
      badgeText: null,
    };
  }

  private static _patchRow(row: TabRow, item: Element): void {
    const key = keyOf(item);
    row.btn.dataset['key'] = key;
    row.panel.dataset['panel'] = key;
    patchText(row.labelSpan, item.getAttribute('label') || '');

    const icon = item.getAttribute('icon');
    if (icon) {
      if (!row.iconWrap) {
        row.iconWrap = document.createElement('span');
        row.btn.insertBefore(row.iconWrap, row.labelSpan);
      }
      if (row.iconName !== icon) {
        row.iconWrap.innerHTML = iconSvg(icon, 16);
        row.iconName = icon;
      }
    } else if (row.iconWrap) {
      row.iconWrap.remove();
      row.iconWrap = null;
      row.iconName = null;
    }

    const count = item.getAttribute('count');
    if (count != null) {
      if (!row.badge) {
        row.badge = document.createElement('e-badge');
        row.badgeText = document.createTextNode('');
        row.badge.appendChild(row.badgeText);
        row.btn.appendChild(row.badge);
      }
      // The text node, not the host: `<e-badge>` moves its children into a
      // wrapper span on connect, and writing to the host replaces that wrapper
      // with plain text — the badge loses its styling and never gets it back.
      patchText(row.badgeText!, count);
    } else if (row.badge) {
      row.badge.remove();
      row.badge = null;
      row.badgeText = null;
    }

    // Whatever sits in the carrier has not been rendered yet: a panel only ever
    // gains nodes here, so the ones already in it keep their state.
    if (item.firstChild) row.panel.append(...item.childNodes);
  }

  /** Re-derive aria-selected/tabIndex/panel visibility/badge inversion for every row from `_active`. */
  private _applyActiveUI(): void {
    for (const [key, row] of this._byKey) {
      const isActive = key === this._active;
      patchAttr(row.btn, 'aria-selected', isActive ? 'true' : 'false');
      row.btn.tabIndex = isActive ? 0 : -1;
      row.panel.hidden = !isActive;
      if (row.badge) patchBoolAttr(row.badge, 'inverted', isActive);
    }
  }

  private _activate(key: string, emit: boolean): void {
    if (key === this._active || !this._byKey.has(key)) return;
    this._active = key;
    this._applyActiveUI();
    if (emit) {
      this.dispatchEvent(new CustomEvent('e-change', { detail: { value: key }, bubbles: true }));
    }
  }

  /** The tab button an event came from, unless it belongs to a nested `<e-tabs>`. */
  private _buttonOf(e: Event): HTMLButtonElement | null {
    const button = (e.target as Element).closest<HTMLButtonElement>('.ink-tabs__tab');
    return button?.parentElement === this._strip ? button : null;
  }

  private readonly _onClick = (e: Event): void => {
    const button = this._buttonOf(e);
    if (button) this._activate(button.dataset['key'] ?? '', true);
  };

  private readonly _onKeydown = (e: KeyboardEvent): void => {
    const button = this._buttonOf(e);
    if (!button) return;
    const buttons = this._keys
      .map((item) => this._rows.get(item)?.btn)
      .filter((b): b is HTMLButtonElement => b != null);
    const index = buttons.indexOf(button);
    let next: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (index - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else return;
    e.preventDefault();
    const target = buttons[next];
    if (!target) return;
    this._activate(target.dataset['key'] ?? '', true);
    target.focus();
  };
}
define('e-tabs', ETabs);

/**
 * @summary Single tab entry inside an `<e-tabs>`. Children are used as the panel content.
 * @since v1.0.1
 *
 * Acts as a data carrier; the parent renders the actual tab button and panel
 * and hides this element. Changing `key`, `label`, `icon` or `count` after
 * mount updates the rendered tab. The default-slot content is moved into the
 * panel, including nodes appended later — see the parent's class documentation.
 *
 * @attr {string} [key] - Identifier emitted by the parent's `e-change` event.
 * @attr {string} [value] - Alias for `key`, for frameworks that reserve that name: React never forwards `key` to the DOM. `key` wins when both are set. (since v2.1.0)
 * @attr {string} [label] - Visible tab label.
 * @attr {string} [icon] - Icon name displayed before the label.
 * @attr {string} [count] - Trailing badge value (rendered as an `<e-badge>`).
 *
 * @example
 * <e-tab key="a" label="Apples">Apple panel content</e-tab>
 */
export class ETab extends EpaperElement {}
define('e-tab', ETab);
