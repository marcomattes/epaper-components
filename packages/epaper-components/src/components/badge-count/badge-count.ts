import {
  boolAttr,
  define,
  EpaperElement,
  numAttr,
  patchAttr,
  patchText,
  wrapContent,
} from '../../core/dom';

/**
 * @summary Numeric or dot indicator overlaid on a child element.
 * @since v1.0.1
 *
 * Wraps its children and decorates them with a count chip in the corner.
 *
 * @attr {number} [count=0] - Numeric value to display. `0` hides the indicator unless `dot` is set.
 * @attr {number} [max=99] - Upper bound; values above render as `<max>+`.
 * @attr {boolean} [dot] - Show a small dot instead of the numeric chip.
 *
 * @example
 * <e-badge-count count="12"><e-button>Inbox</e-button></e-badge-count>
 */
export class EBadgeCount extends EpaperElement {
  static readonly observedAttributes = ['count', 'max', 'dot'];

  private _wrap: HTMLElement | null = null;
  private _badge: HTMLElement | null = null;

  connectedCallback() {
    if (!this._wrap) {
      this._wrap = wrapContent(this, 'span', 'ink-badge-count', {
        own: (el) => el.matches('.ink-badge-count__num, .ink-badge-count__dot'),
      });
    }
    this._render();
  }

  attributeChangedCallback() {
    if (this._wrap) this._render();
  }

  private _render(): void {
    if (!this._wrap) return;
    // Rounded, not rejected: `intAttr` falls back to the default for a
    // fraction, so `count="12.5"` used to read as 0 and hide the badge
    // entirely rather than showing the 13 the author meant. `max` needs at
    // least 1, or every count renders as the nonsense "0+".
    const count = Math.max(0, Math.round(numAttr(this, 'count', 0)));
    const max = Math.max(1, Math.round(numAttr(this, 'max', 99)));
    const dot = boolAttr(this, 'dot');
    const display = count > max ? `${max}+` : String(count);
    const wantClass = dot ? 'ink-badge-count__dot' : 'ink-badge-count__num';
    const visible = dot || count > 0;

    if (!visible) {
      if (this._badge) {
        this._badge.remove();
        this._badge = null;
      }
      return;
    }

    if (this._badge?.className !== wantClass) {
      if (this._badge) this._badge.remove();
      this._badge = document.createElement('span');
      this._badge.className = wantClass;
      this._wrap.appendChild(this._badge);
    }
    if (dot) {
      patchAttr(this._badge, 'role', 'status');
      patchAttr(this._badge, 'aria-label', count > 0 ? String(count) : 'Notification');
      patchText(this._badge, '');
    } else {
      patchAttr(this._badge, 'role', null);
      patchAttr(this._badge, 'aria-label', null);
      patchText(this._badge, display);
    }
  }
}

define('e-badge-count', EBadgeCount);
