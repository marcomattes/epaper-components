import {
  addCleanup,
  boolAttr,
  define,
  EpaperElement,
  intAttr,
  patchAttr,
  patchBoolAttr,
  patchText,
  runCleanups,
} from '../../core/dom';
import { iconSvg } from '../../core/icons';
import { label, t } from '../../core/i18n';

interface PageCell {
  el: HTMLElement;
  type: 'page' | 'gap';
  /** Identity across a sync: the page number, or which side the gap is on. */
  id: number | 'start' | 'end';
}

/**
 * @summary Page navigator with previous/next buttons and ellipsized page numbers.
 * @since v1.0.1
 *
 * The two control labels resolve per instance first (`prev-label` /
 * `next-label`), then from the locale string table, so a German pager reads
 * "Zurück" / "Weiter" without a wrapper component.
 *
 * @attr {number} [current=1] - Current page (1-indexed). Reflected on user navigation.
 * @attr {number} [total=1] - Total number of pages.
 * @attr {number} [sibling-count=1] - Number of sibling pages shown around the current page.
 * @attr {string} [prev-label] - Accessible name of the previous-page button, overriding the locale table. (since v2.0.0)
 * @attr {string} [next-label] - Accessible name of the next-page button, overriding the locale table. (since v2.0.0)
 * @attr {boolean} [show-summary] - Appends a "Page X of Y" summary after the pager. (since v2.0.0)
 * @attr {string} [locale] - BCP-47 tag for the control labels and the summary. Falls back to the nearest `lang`, then the document language. (since v2.0.0)
 *
 * @fires {CustomEvent<{value: number}>} e-change - Fired when the user navigates to a different page. `value` is the new 1-indexed page.
 *
 * @example
 * <e-pagination current="3" total="42" sibling-count="1"></e-pagination>
 * @example
 * <e-pagination locale="de" current="3" total="42" show-summary></e-pagination>
 */
export class EPagination extends EpaperElement {
  static readonly observedAttributes = [
    'current',
    'total',
    'sibling-count',
    'prev-label',
    'next-label',
    'show-summary',
    'locale',
  ];

  private _wired = false;
  private _nav: HTMLElement | null = null;
  private _prevBtn: HTMLButtonElement | null = null;
  private _nextBtn: HTMLButtonElement | null = null;
  private _summary: HTMLElement | null = null;
  private _cells: PageCell[] = [];

  connectedCallback() {
    if (!this._wired) {
      this._wired = true;
      this._build();
    }
    this.addEventListener('click', this._onClick);
    this.addEventListener('keydown', this._onKeydown);
    addCleanup(this, () => this.removeEventListener('click', this._onClick));
    addCleanup(this, () => this.removeEventListener('keydown', this._onKeydown));
  }

  disconnectedCallback() {
    runCleanups(this);
  }

  attributeChangedCallback() {
    if (this._wired) this._sync();
  }

  private readonly _onClick = (e: Event): void => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('[data-page]');
    if (!btn || btn.disabled || !this.contains(btn)) return;
    const p = Number(btn.dataset['page']);
    const { current, total } = this._state();
    if (p < 1 || p > total || p === current) return;
    this.setAttribute('current', String(p));
    this.dispatchEvent(new CustomEvent('e-change', { detail: { value: p }, bubbles: true }));
  };

  /**
   * Roving arrow-key movement along the pager. Focus only — the page changes
   * on Enter/Space, which the native buttons already handle, so an arrow key
   * never triggers an e-paper repaint of the content behind the pager.
   */
  private readonly _onKeydown = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const from = (e.target as Element).closest<HTMLButtonElement>('button[data-page]');
    if (!from || !this.contains(from)) return;
    const stops = [
      ...this.querySelectorAll<HTMLButtonElement>('button[data-page]:not([disabled])'),
    ];
    const index = stops.indexOf(from);
    if (index < 0) return;
    const next = stops[index + (e.key === 'ArrowRight' ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  private _pageList(): (number | '…')[] {
    const { current, total, sibling: sib } = this._state();
    const arr: (number | '…')[] = [];
    const totalNumbers = sib * 2 + 5;
    if (total <= totalNumbers) {
      for (let i = 1; i <= total; i++) arr.push(i);
      return arr;
    }
    const left = Math.max(current - sib, 2);
    const right = Math.min(current + sib, total - 1);
    arr.push(1);
    if (left > 2) arr.push('…');
    for (let i = left; i <= right; i++) arr.push(i);
    if (right < total - 1) arr.push('…');
    arr.push(total);
    return arr;
  }

  private _svgFromString(svg: string): Element | null {
    const tpl = document.createElement('template');
    tpl.innerHTML = svg;
    return tpl.content.firstElementChild;
  }

  private _build(): void {
    const { current, total } = this._state();

    const nav = document.createElement('nav');
    nav.className = 'ink-pagination';
    nav.setAttribute('aria-label', t(this, 'paginationLabel'));
    this._nav = nav;

    // Prev button
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ink-pagination__cell';
    prev.dataset['page'] = String(current - 1);
    prev.setAttribute('aria-label', label(this, 'prev-label', 'previous'));
    prev.disabled = current <= 1;
    const prevIcon = this._svgFromString(iconSvg('chevL', 16));
    if (prevIcon) prev.appendChild(prevIcon);
    this._prevBtn = prev;
    nav.appendChild(prev);

    // Next button
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ink-pagination__cell';
    next.dataset['page'] = String(current + 1);
    next.setAttribute('aria-label', label(this, 'next-label', 'next'));
    next.disabled = current >= total;
    const nextIcon = this._svgFromString(iconSvg('chevR', 16));
    if (nextIcon) next.appendChild(nextIcon);
    this._nextBtn = next;
    nav.appendChild(next);

    // Page cells sit between the two buttons, as direct children of the nav.
    this._syncCells(current);

    // Deliberately not a `__cell`: the summary is prose, not a control, and
    // must stay out of the cell border rhythm and the arrow-key ring.
    const summary = document.createElement('span');
    summary.className = 'ink-pagination__summary';
    this._summary = summary;
    nav.appendChild(summary);
    this._syncSummary(current, total);

    this.replaceChildren(nav);
  }

  private _syncSummary(current: number, total: number): void {
    if (!this._summary) return;
    const show = boolAttr(this, 'show-summary');
    patchText(this._summary, show ? t(this, 'pageOf', { page: current, total }) : '');
    patchAttr(this._summary, 'hidden', show ? null : '');
  }

  /**
   * Bring the page cells in line with the page list. Cells are matched by page
   * number, so a page still on screen after a step keeps its button — and the
   * focus on it — and only the ones entering or leaving the window repaint.
   */
  private _syncCells(current: number): void {
    const pages = this._pageList();
    const ids = pages.map((p, i) => {
      if (p !== '…') return p;
      return i === 1 ? 'start' : 'end';
    });
    const kept = new Map<PageCell['id'], PageCell>();
    for (const cell of this._cells) {
      if (ids.includes(cell.id)) kept.set(cell.id, cell);
      else cell.el.remove();
    }

    let cursor = this._prevBtn!.nextSibling;
    this._cells = ids.map((id) => {
      const cell = kept.get(id) ?? EPagination._makeCell(id);
      if (cell.el === cursor) cursor = cursor.nextSibling;
      else this._nav!.insertBefore(cell.el, cursor);
      if (cell.type === 'page') patchAttr(cell.el, 'aria-current', id === current ? 'page' : null);
      return cell;
    });
  }

  private static _makeCell(id: PageCell['id']): PageCell {
    if (typeof id !== 'number') {
      const span = document.createElement('span');
      span.className = 'ink-pagination__cell ink-pagination__gap';
      span.textContent = '…';
      return { el: span, type: 'gap', id };
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ink-pagination__cell';
    btn.dataset['page'] = String(id);
    btn.textContent = String(id);
    return { el: btn, type: 'page', id };
  }

  private _sync(): void {
    if (!this._nav || !this._prevBtn || !this._nextBtn) return;
    const { current, total } = this._state();

    // Prev/Next
    this._prevBtn.dataset['page'] = String(current - 1);
    patchAttr(this._prevBtn, 'aria-label', label(this, 'prev-label', 'previous'));
    patchBoolAttr(this._prevBtn, 'disabled', current <= 1);
    this._nextBtn.dataset['page'] = String(current + 1);
    patchAttr(this._nextBtn, 'aria-label', label(this, 'next-label', 'next'));
    patchBoolAttr(this._nextBtn, 'disabled', current >= total);
    this._syncSummary(current, total);

    this._syncCells(current);
  }

  private _state(): { current: number; total: number; sibling: number } {
    const total = Math.max(1, Math.min(1_000_000, intAttr(this, 'total', 1)));
    const current = Math.max(1, Math.min(total, intAttr(this, 'current', 1)));
    const sibling = Math.max(0, Math.min(10, intAttr(this, 'sibling-count', 1)));
    return { current, total, sibling };
  }
}

define('e-pagination', EPagination);
