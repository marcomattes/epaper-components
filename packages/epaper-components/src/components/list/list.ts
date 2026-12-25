import {
  adoptContent,
  boolAttr,
  define,
  dropNode,
  EpaperElement,
  isContent,
  patchBoolAttr,
  patchText,
} from '../../core/dom';

/**
 * @summary Structured list with header / footer slots and `<e-list-item>` rows.
 * @since v1.0.1
 *
 * Different from a native `<ul>` because items are slot-driven (title,
 * description, leading, trailing) and the container owns the framing.
 *
 * @attr {boolean} [bordered] - Renders an outer 2 px border.
 * @attr {boolean} [split=true] - Draws a 2 px divider between rows. Set `split="false"` to disable.
 * @attr {boolean} [ordered] - Renders the row container as an `<ol>` and numbers the rows, for a
 *   list whose sequence carries meaning (numbered Bekanntmachungspunkte, procedure steps). Rows keep
 *   their `<e-list-item>` identity, so the numbering comes from a CSS counter rather than from
 *   native `<li>` markers. Toggling it after mount swaps the container and moves the existing rows
 *   across untouched. @since v2.0.0
 * @attr {string} [header-title] - Optional header text rendered above the rows.
 *
 * @slot - Default slot for `<e-list-item>` children.
 * @slot header - Custom header content (replaces `header-title`).
 * @slot footer - Footer area.
 *
 * @example
 * <e-list bordered>
 *   <e-list-item title="Annual report" description="Finance · 2026"></e-list-item>
 *   <e-list-item title="Sustainability"></e-list-item>
 * </e-list>
 *
 * @example
 * <e-list ordered header-title="Tagesordnung">
 *   <e-list-item title="Eröffnung"></e-list-item>
 *   <e-list-item title="Haushaltssatzung 2026"></e-list-item>
 * </e-list>
 */
export class EList extends EpaperElement {
  static readonly observedAttributes = ['bordered', 'split', 'ordered', 'header-title'];

  private _wired = false;
  private _root: HTMLElement | null = null;
  private _body: HTMLElement | null = null;
  private _headerTitle: HTMLElement | null = null;
  private _header: HTMLElement | null = null;
  private _footer: HTMLElement | null = null;
  private _customHeader = false;
  private _ordered = false;
  private _adopt: (() => void) | null = null;

  connectedCallback() {
    if (this._wired) {
      // Rows appended while the host was detached belong to this paint.
      this._adopt!();
      return;
    }
    this._wired = true;

    const root = document.createElement('div');
    root.className = 'ink-list';
    root.setAttribute('role', 'list');
    this._ordered = boolAttr(this, 'ordered');
    const body = document.createElement(this._ordered ? 'ol' : 'div');
    body.className = 'ink-list__body';
    root.appendChild(body);
    this._body = body;
    this._root = root;
    this._adopt = adoptContent(this, () => root, {
      root: '.ink-list',
      slots: ['.ink-list__header', '.ink-list__body', '.ink-list__footer'],
      own: (el) => el.matches('.ink-list__header > .ink-list__header-title:not([slot])'),
      place: this._place,
      settle: this._syncRegions,
    });
    this._syncRegions();
    this._sync();
  }

  /** Header and footer slots have regions of their own; anything else is a row. */
  private readonly _place = (node: Node): Element | null => {
    const slot = (node as Element).slot;
    if (slot === 'footer') return (this._footer ??= this._region('footer', null));
    if (slot === 'header') {
      this._header ??= this._region('header', this._body);
      this._headerTitle?.remove();
      this._headerTitle = null;
      this._customHeader = true;
      return this._header;
    }
    return isContent(node) ? this._body : dropNode(node);
  };

  private _region(name: string, before: Node | null): HTMLElement {
    const region = document.createElement('div');
    region.className = `ink-list__${name}`;
    this._root!.insertBefore(region, before);
    return region;
  }

  /** Drop the regions whose content is gone, and fall back to `header-title`. */
  private readonly _syncRegions = (): void => {
    if (this._footer && !this._footer.hasChildNodes()) {
      this._footer.remove();
      this._footer = null;
    }
    if (this._customHeader && !this._header!.hasChildNodes()) {
      this._header!.remove();
      this._header = null;
      this._customHeader = false;
    }
    this._syncHeaderTitle();
  };

  attributeChangedCallback(name: string) {
    if (!this._wired || !this._root) return;
    if (name === 'header-title') this._syncHeaderTitle();
    else this._sync();
  }

  private _sync(): void {
    if (!this._root) return;
    const bordered = boolAttr(this, 'bordered');
    const split = this.getAttribute('split') !== 'false';
    patchBoolAttr(this._root, 'data-bordered', bordered);
    patchBoolAttr(this._root, 'data-split', split);
    this._syncOrdered();
  }

  /**
   * `ordered` decides the container element, so a change has to swap it. The
   * rows themselves are moved over, never recreated: their DOM identity — and
   * with it any state living inside a row — survives the toggle.
   */
  private _syncOrdered(): void {
    const ordered = boolAttr(this, 'ordered');
    patchBoolAttr(this._root!, 'data-ordered', ordered);
    if (ordered === this._ordered || !this._body) return;
    this._ordered = ordered;
    const next = document.createElement(ordered ? 'ol' : 'div');
    next.className = this._body.className;
    while (this._body.firstChild) next.appendChild(this._body.firstChild);
    this._body.replaceWith(next);
    this._body = next;
  }

  private _syncHeaderTitle(): void {
    if (!this._root || this._customHeader) return;
    const value = this.getAttribute('header-title') || '';
    if (value && !this._header) {
      const header = this._region('header', this._body);
      const title = document.createElement('div');
      title.className = 'ink-list__header-title';
      title.textContent = value;
      header.appendChild(title);
      this._header = header;
      this._headerTitle = title;
    } else if (!value && this._header) {
      this._header.remove();
      this._header = null;
      this._headerTitle = null;
    } else if (this._headerTitle) {
      patchText(this._headerTitle, value);
    }
  }
}

define('e-list', EList);

/**
 * @summary Single row inside an `<e-list>`.
 * @since v1.0.1
 *
 * @attr {string} [title] - Primary text.
 * @attr {string} [description] - Secondary text shown below the title.
 *
 * @slot - Default slot for custom row content (replaces `title`/`description`).
 * @slot leading - Element rendered before the text (icon, avatar).
 * @slot trailing - Element rendered after the text (action, badge).
 *
 * @example
 * <e-list-item title="Eröffnung"></e-list-item>
 */
export class EListItem extends EpaperElement {
  static readonly observedAttributes = ['title', 'description'];

  private _wired = false;
  private _row: HTMLElement | null = null;
  private _titleEl: HTMLElement | null = null;
  private _descEl: HTMLElement | null = null;
  private _customContent = false;
  private _main: HTMLElement | null = null;

  connectedCallback() {
    if (this._wired) return;
    this._wired = true;
    this.setAttribute('role', 'listitem');
    const row = document.createElement('div');
    row.className = 'ink-list__item';
    const main = document.createElement('div');
    main.className = 'ink-list__main';
    row.appendChild(main);
    this._row = row;
    this._main = main;
    adoptContent(this, () => row, {
      root: '.ink-list__item',
      slots: ['.ink-list__leading', '.ink-list__main', '.ink-list__trailing'],
      own: (el) => this._isGenerated(el),
      place: (node) => this._place(node),
      settle: this._syncMain,
    });
    this._syncMain();
  }

  /**
   * Whether `el` is a title or description rendered from the attributes, by
   * this row or by the instance it was cloned from. An author may use the same
   * classes for custom content, so a previous row only counts as generated
   * when it holds nothing else.
   */
  private _isGenerated(el: Element): boolean {
    if (el === this._titleEl || el === this._descEl) return true;
    const box = el.parentElement!;
    return (
      box !== this._main &&
      box.classList.contains('ink-list__main') &&
      (this.hasAttribute('title') || this.hasAttribute('description')) &&
      [...box.children].every((c) => c.matches('.ink-list__title, .ink-list__desc'))
    );
  }

  /** The first `leading` and `trailing` node get their own cell; the rest is content. */
  private _place(node: Node): Element | null {
    const slot = (node as Element).slot;
    if (slot !== 'leading' && slot !== 'trailing') return this._main;
    const row = this._row!;
    const cls = `ink-list__${slot}`;
    let cell = row.querySelector(`:scope > .${cls}`);
    if (cell) return cell.hasChildNodes() ? this._main : cell;
    cell = document.createElement('div');
    cell.className = cls;
    row.insertBefore(cell, slot === 'leading' ? this._main : null);
    return cell;
  }

  /** Render `title` and `description` as long as there is no custom content. */
  private readonly _syncMain = (): void => {
    for (const cell of this._row!.querySelectorAll(':scope > div')) {
      if (cell !== this._main && !cell.hasChildNodes()) cell.remove();
    }
    this._customContent = [...this._main!.childNodes].some(
      (n) => n !== this._titleEl && n !== this._descEl && isContent(n),
    );
    if (this._customContent) {
      this._titleEl?.remove();
      this._descEl?.remove();
      this._titleEl = this._descEl = null;
    } else {
      this.attributeChangedCallback('title');
      this.attributeChangedCallback('description');
    }
  };

  attributeChangedCallback(name: string) {
    if (!this._wired || !this._row || this._customContent) return;
    if (name === 'title') {
      this._titleEl = this._syncOptionalText(
        'title',
        this._titleEl,
        'ink-list__title',
        (main, el) => main.insertBefore(el, main.firstChild),
      );
    } else if (name === 'description') {
      this._descEl = this._syncOptionalText(
        'description',
        this._descEl,
        'ink-list__desc',
        (main, el) => main.appendChild(el),
      );
    }
  }

  /** Creates, updates or removes an optional title/description child, keeping both attributes' handling identical. */
  private _syncOptionalText(
    attr: string,
    existing: HTMLElement | null,
    className: string,
    insert: (main: HTMLElement, el: HTMLElement) => void,
  ): HTMLElement | null {
    const v = this.getAttribute(attr) || '';
    if (v && !existing) {
      const el = document.createElement('div');
      el.className = className;
      el.textContent = v;
      insert(this._main!, el);
      return el;
    }
    if (v && existing) {
      patchText(existing, v);
      return existing;
    }
    if (!v && existing) {
      existing.remove();
      return null;
    }
    return existing;
  }
}

define('e-list-item', EListItem);
