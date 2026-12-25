import {
  addCleanup,
  adoptContent,
  boolAttr,
  define,
  EpaperElement,
  esc,
  patchAttr,
  patchText,
  randId,
  runCleanups,
} from '../../core/dom';
import { iconSvg } from '../../core/icons';
import { t } from '../../core/i18n';

type Size = 'small' | 'medium' | 'large' | 'full';

const isSize = (s: string | null): s is Size =>
  s === 'small' || s === 'medium' || s === 'large' || s === 'full';

/*
 * Page scroll is a single resource, so the lock is shared rather than tracked
 * per dialog. With one counter per instance, closing the first of two open
 * dialogs would restore scrolling underneath the second, and the second would
 * then restore the value it captured while already locked — leaving the page
 * frozen for good. Only the last dialog out puts the original value back.
 */
let scrollLockCount = 0;
let scrollLockPrev = '';

function lockPageScroll(): void {
  if (scrollLockCount === 0) scrollLockPrev = document.documentElement.style.overflow;
  scrollLockCount += 1;
  document.documentElement.style.overflow = 'hidden';
}

function unlockPageScroll(): void {
  if (scrollLockCount === 0) return;
  scrollLockCount -= 1;
  if (scrollLockCount === 0) document.documentElement.style.overflow = scrollLockPrev;
}

/** Why the dialog closed. Carried on `e-close` so hosts can tell apart intents. */
export type DialogCloseReason = 'close-button' | 'escape' | 'backdrop' | 'api';

/**
 * @summary Modal dialog built on the native `<dialog>` element.
 * @since v1.1.0
 *
 * Opens through `showModal()`, so focus trapping, `Escape` handling, the top
 * layer and inertness of the page behind it come from the browser rather than
 * from library code. A modal is a deliberate context switch, which is the one
 * place where a full-panel refresh is appropriate on e-paper: the backdrop is
 * a flat hatch fill (`--ink-hatch-cover`), never a translucent wash, because
 * partial tones dither unpredictably between refreshes.
 *
 * @attr {boolean} [open] - Reflects and controls visibility. Setting it opens the dialog, removing it closes.
 * @attr {string} [heading] - Title rendered in the dialog header and wired up as its accessible name.
 * @attr {'small'|'medium'|'large'|'full'} [size='medium'] - Width preset. `full` fills the viewport, which suits small panels.
 * @attr {boolean} [no-close] - Hides the header close button.
 * @attr {boolean} [static] - Prevents dismissal via `Escape` or a backdrop click. Use for a decision the user must make.
 * @attr {string} [aria-label] - Accessible name for a dialog with no `heading`. Observed, so it can be set after mount.
 *
 * @slot - Dialog body.
 * @slot footer - Trailing action area (typically one or two `<e-button>`s).
 *
 * @fires {CustomEvent<{value: boolean}>} e-open - Fired after the dialog opened. `value` is always `true`.
 * @fires {CustomEvent<{value: boolean, reason: DialogCloseReason}>} e-close - Fired after the dialog closed. `value` is always `false`; `reason` says what dismissed it.
 *
 * @example
 * <e-dialog heading="Delete file?" size="small">
 *   <e-text>This cannot be undone.</e-text>
 *   <e-button slot="footer" data-close>Cancel</e-button>
 *   <e-button slot="footer" variant="primary">Delete</e-button>
 * </e-dialog>
 */
export class EDialog extends EpaperElement {
  static readonly observedAttributes = ['open', 'heading', 'size', 'no-close', 'aria-label'];

  private _wired = false;
  private _dialog: HTMLDialogElement | null = null;
  private _titleEl: HTMLElement | null = null;
  private _closeBtn: HTMLButtonElement | null = null;
  private _headerEl: HTMLElement | null = null;
  private _titleId = '';
  private _reason: DialogCloseReason = 'api';
  /** Whether this instance currently holds a share of the shared scroll lock. */
  private _holdsScrollLock = false;
  /** Whether the native element is in the top layer, as opposed to merely open. */
  private _modal = false;

  connectedCallback() {
    if (!this._wired) {
      this._wired = true;
      this._build();
    }
    this._bind();
    this._restoreOpenState();
  }

  disconnectedCallback() {
    // Removing a modal `<dialog>` runs the browser's cleanup steps: it leaves
    // the top layer and loses its modal state, but keeps its `open` attribute.
    // Record that so a later reinsert knows the difference between "still
    // modal" and "open but inert-less".
    this._modal = false;
    this._unlockScroll();
    runCleanups(this);
  }

  /**
   * Bring the native element back in line with the `open` attribute on
   * connect.
   *
   * Four cases: never opened (normal path, emits `e-open`); still modal from
   * before (nothing to do); closed by the host while detached, where the native
   * element is still open and has to follow; or open-but-no-longer-modal, where
   * the equality check in `_syncOpen` would skip `showModal()` and hand back a
   * dialog with no focus trapping and no inertness behind it. That last case
   * re-enters the top layer without emitting a close/open pair, because from
   * the outside the dialog never closed.
   */
  private _restoreOpenState(): void {
    const dialog = this._dialog;
    if (!dialog || this._modal) return;
    if (!boolAttr(this, 'open')) {
      if (dialog.open) this._syncOpen(false);
      return;
    }

    if (dialog.open) {
      dialog.close();
      dialog.showModal();
      this._modal = true;
      this._lockScroll();
      return;
    }

    this._syncOpen(true);
  }

  attributeChangedCallback(name: string, old: string | null, val: string | null) {
    if (!this._wired || old === val) return;
    if (name === 'open') {
      // Only a change of state counts: rewriting `open=""` to `open="true"`
      // is still open and must not report a second opening.
      const open = val !== null && val !== 'false';
      if (open !== (old !== null && old !== 'false')) this._syncOpen(open);
    } else if (name === 'heading') {
      if (this._titleEl) patchText(this._titleEl, val ?? '');
      this._syncHeaderVisibility();
      this._syncLabel();
    } else if (name === 'size') {
      if (this._dialog) this._dialog.dataset.size = this._size();
    } else if (name === 'no-close') {
      this._syncHeaderVisibility();
    } else if (name === 'aria-label') {
      this._syncLabel();
    }
  }

  /** Open the dialog. Equivalent to setting the `open` attribute. */
  show(): void {
    this.setAttribute('open', '');
  }

  /** Close the dialog. Equivalent to removing the `open` attribute. */
  close(reason: DialogCloseReason = 'api'): void {
    this._reason = reason;
    this.removeAttribute('open');
  }

  private _size(): Size {
    const s = this.getAttribute('size');
    return isSize(s) ? s : 'medium';
  }

  private _build(): void {
    const heading = this.getAttribute('heading') ?? '';
    const titleId = randId('ink-dialog-title');

    const dialog = document.createElement('dialog');
    dialog.className = 'ink-dialog';
    dialog.dataset.size = this._size();
    dialog.innerHTML = `<header class="ink-dialog__header">
        <h2 class="ink-dialog__title" id="${esc(titleId)}">${esc(heading)}</h2>
        <button type="button" class="ink-dialog__close" aria-label="${esc(t(this, 'close'))}">${iconSvg('close', 18)}</button>
      </header>
      <div class="ink-dialog__body"></div>
      <footer class="ink-dialog__footer"></footer>`;
    this._titleId = titleId;

    const bodyEl = dialog.querySelector<HTMLElement>('.ink-dialog__body')!;
    const footerEl = dialog.querySelector<HTMLElement>('.ink-dialog__footer')!;
    const syncFooter = (): void => {
      footerEl.hidden = !footerEl.hasChildNodes();
    };
    adoptContent(this, () => dialog, {
      root: '.ink-dialog',
      slots: ['.ink-dialog__body', '.ink-dialog__footer'],
      place: (node) => ((node as Element).slot === 'footer' ? footerEl : bodyEl),
      settle: (reseated) => {
        syncFooter();
        // Taking the `<dialog>` out of the document ended its modal state.
        if (!reseated || !this.isConnected) return;
        this._modal = false;
        this._restoreOpenState();
      },
    });
    syncFooter();
    this._dialog = dialog;
    this._headerEl = dialog.querySelector('.ink-dialog__header');
    this._titleEl = dialog.querySelector('.ink-dialog__title');
    this._closeBtn = dialog.querySelector('.ink-dialog__close');
    this._syncHeaderVisibility();
    this._syncLabel();
  }

  /**
   * Give the native `<dialog>` an accessible name.
   *
   * `aria-labelledby` may only point at the title while there *is* one —
   * aiming it at an empty `<h2>` produces an unnamed modal. `aria-label` on
   * this custom element does not reach the nested `<dialog>`, so a
   * host-authored one is forwarded explicitly.
   */
  private _syncLabel(): void {
    const dialog = this._dialog;
    if (!dialog || !this._titleId) return;
    const heading = this.getAttribute('heading') ?? '';
    const hostLabel = (this.getAttribute('aria-label') ?? '').trim();
    patchAttr(dialog, 'aria-labelledby', heading ? this._titleId : null);
    patchAttr(dialog, 'aria-label', heading ? null : hostLabel || null);
  }

  private _bind(): void {
    const dialog = this._dialog;
    if (!dialog) return;

    dialog.addEventListener('cancel', this._onCancel);
    dialog.addEventListener('close', this._onNativeClose);
    dialog.addEventListener('click', this._onClick);
    addCleanup(this, () => {
      dialog.removeEventListener('cancel', this._onCancel);
      dialog.removeEventListener('close', this._onNativeClose);
      dialog.removeEventListener('click', this._onClick);
    });
  }

  /** `Escape` reaches the native element as `cancel`; veto it when static. */
  private readonly _onCancel = (e: Event): void => {
    // A file input's own `cancel` bubbles; it says nothing about the dialog.
    if (e.target !== this._dialog) return;
    if (boolAttr(this, 'static')) {
      e.preventDefault();
      return;
    }
    this._reason = 'escape';
  };

  private readonly _onClick = (e: MouseEvent): void => {
    const dialog = this._dialog;
    if (!dialog) return;
    const target = e.target as Element;
    if (this._closeBtn?.contains(target)) {
      this.close('close-button');
      return;
    }
    // Any descendant marked `data-close` dismisses — lets consumers wire a
    // Cancel button without writing a listener. One inside a nested dialog
    // dismisses that dialog, not this one.
    if (target.closest('[data-close]')?.closest('dialog') === dialog) {
      this.close('close-button');
      return;
    }
    // A backdrop click reports the dialog itself as the target, but so does a
    // click on the dialog's own padding — compare against the border box so
    // only genuine outside clicks dismiss.
    if (e.target === dialog && !boolAttr(this, 'static')) {
      const r = dialog.getBoundingClientRect();
      const outside =
        e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      // A synthetic click() carries 0/0 coordinates; treat that as a no-op
      // rather than as a dismissal at the viewport origin.
      if (outside && (e.clientX !== 0 || e.clientY !== 0)) this.close('backdrop');
    }
  };

  /**
   * Mirror a close the browser performed (Escape, `<form method="dialog">`)
   * onto the attribute. `close` is dispatched asynchronously, so this also
   * runs after a close we initiated ourselves. Usually the attribute is already
   * gone by then and removing it again fires nothing — but when the dialog was
   * re-opened in the same task, the event is about a state that no longer holds
   * and acting on it would close the new one.
   */
  private readonly _onNativeClose = (): void => {
    if (this._dialog?.open) return;
    this._modal = false;
    this.removeAttribute('open');
  };

  private _syncOpen(open: boolean): void {
    const dialog = this._dialog;
    if (!dialog || !this.isConnected) return;

    // The native element may already be in the target state — `Escape` closes
    // it before we mirror the change onto the attribute. Skip the call but
    // still run the side effects, so `e-close` fires exactly once either way.
    if (open !== dialog.open) {
      if (open) {
        dialog.showModal();
        this._modal = true;
      } else {
        dialog.close();
        this._modal = false;
      }
    }

    if (open) this._lockScroll();
    else this._unlockScroll();

    if (open) {
      this._reason = 'api';
      this.dispatchEvent(new CustomEvent('e-open', { detail: { value: true }, bubbles: true }));
    } else {
      const reason = this._reason;
      this._reason = 'api';
      this.dispatchEvent(
        new CustomEvent('e-close', { detail: { value: false, reason }, bubbles: true }),
      );
    }
  }

  /**
   * Freeze the page behind the modal. Scrolling underneath would repaint a
   * region the user cannot see, which on e-paper costs a refresh for nothing.
   */
  private _lockScroll(): void {
    if (this._holdsScrollLock) return;
    this._holdsScrollLock = true;
    lockPageScroll();
  }

  private _unlockScroll(): void {
    if (!this._holdsScrollLock) return;
    this._holdsScrollLock = false;
    unlockPageScroll();
  }

  /** Hide the header entirely when it would carry neither title nor button. */
  private _syncHeaderVisibility(): void {
    const showClose = !boolAttr(this, 'no-close');
    if (this._closeBtn) this._closeBtn.hidden = !showClose;
    if (this._headerEl) {
      this._headerEl.hidden = !showClose && !(this.getAttribute('heading') ?? '');
    }
  }
}

define('e-dialog', EDialog);
