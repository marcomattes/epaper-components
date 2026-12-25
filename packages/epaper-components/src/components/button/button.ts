import {
  adoptContent,
  boolAttr,
  define,
  EpaperElement,
  patchAttr,
  patchBoolAttr,
  patchClassModifier,
  safeUrl,
} from '../../core/dom';

/** Glyph of the destructive variant; also how a previous render of it is recognised. */
const TRASH_PATH = 'M2 4h10M5 4V2.5h4V4M3.5 4l.7 8.5h5.6l.7-8.5M6 6.5v4M8 6.5v4';

/** Submission attributes the inner native button carries verbatim. */
const FORWARDED = ['name', 'value', 'form', 'formenctype', 'formmethod', 'formtarget'];

/**
 * @summary Primary button with three visual variants.
 * @since v1.0.1
 *
 * Children are used as the button label.
 *
 * Renders a native `<button>` that carries `type`, `name`, `value` and the
 * `form*` attributes, so `type="submit"` is the form's default button (Enter in
 * a field submits), arrives as `event.submitter`, and contributes its
 * `name`/`value`. `preventDefault()` on the click cancels the submission.
 *
 * @attr {'primary'|'secondary'|'destructive'} [variant='secondary'] - Visual style.
 * @attr {'button'|'submit'|'reset'} [type='button'] - Submit behaviour inside a form.
 * @attr {boolean} [disabled] - Disables interaction and dims the control.
 * @attr {boolean} [autofocus] - Focuses the inner button on connect.
 * @attr {string} [name] - Submitted together with `value` when this button submits the form. (since v2.1.0)
 * @attr {string} [value] - Submitted under `name` when this button submits the form. (since v2.1.0)
 * @attr {string} [form] - Id of the form to act on, when it is not an ancestor. (since v2.1.0)
 * @attr {string} [formaction] - Overrides the form's `action`. Only http(s) and relative URLs apply. (since v2.1.0)
 * @attr {string} [formmethod] - Overrides the form's `method`. (since v2.1.0)
 * @attr {string} [formenctype] - Overrides the form's `enctype`. (since v2.1.0)
 * @attr {string} [formtarget] - Overrides the form's `target`. (since v2.1.0)
 * @attr {boolean} [formnovalidate] - Submits without constraint validation. (since v2.1.0)
 *
 * @fires {CustomEvent<{originalEvent: MouseEvent}>} e-click - Fired when the button is activated and not disabled.
 *
 * @example
 * <e-button variant="primary">Save</e-button>
 */
export class EButton extends EpaperElement {
  static readonly formAssociated = true;
  // `autofocus` is not observed — it only applies at mount time.
  static readonly observedAttributes = [
    'variant',
    'disabled',
    'type',
    'formaction',
    'formnovalidate',
    ...FORWARDED,
  ];

  private readonly internals: ElementInternals;
  private _wired = false;
  private _btn: HTMLButtonElement | null = null;
  private _glyph: HTMLElement | null = null;
  private _formDisabled = false;

  constructor() {
    super();
    this.internals = this.attachInternals();
  }

  /** The form this button is associated with, if any. */
  get form(): HTMLFormElement | null {
    return this.internals.form;
  }

  /** Submit behaviour: 'button' (default), 'submit' or 'reset'. */
  get type(): 'button' | 'submit' | 'reset' {
    const t = this.getAttribute('type');
    return t === 'submit' || t === 'reset' ? t : 'button';
  }
  set type(v: 'button' | 'submit' | 'reset') {
    this.setAttribute('type', v);
  }

  /** Mirrors the `disabled` attribute. (since v2.1.0) */
  get disabled(): boolean {
    return boolAttr(this, 'disabled');
  }
  set disabled(v: boolean) {
    if (v) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  }

  /** Activate the inner button, as a user press would. */
  override click(): void {
    this._btn?.click();
  }

  /** Focus the inner button; the host itself takes no focus. */
  override focus(options?: FocusOptions): void {
    this._btn?.focus(options);
  }

  connectedCallback() {
    if (this._wired) return;
    this._wired = true;
    const variant = this._variant();
    const disabled = boolAttr(this, 'disabled');
    const autofocus = boolAttr(this, 'autofocus');
    const button = document.createElement('button');
    button.className = `ink-btn ink-btn--${variant}`;
    button.disabled = disabled;
    button.autofocus = autofocus;
    this._btn = button;
    adoptContent(this, () => button, {
      root: '.ink-btn',
      own: (el) => el.querySelector(`:scope > svg > path[d="${TRASH_PATH}"]`) !== null,
      // Content that found the button empty was put in front of the glyph.
      settle: () => {
        if (this._glyph && button.firstChild !== this._glyph) button.prepend(this._glyph);
      },
    });
    this._syncGlyph(variant);
    this._syncSubmission();
    button.addEventListener('click', (e) => {
      if (boolAttr(this, 'disabled') || this._formDisabled) {
        e.stopImmediatePropagation();
        return;
      }
      this.dispatchEvent(
        new CustomEvent('e-click', { detail: { originalEvent: e }, bubbles: true }),
      );
    });
  }

  attributeChangedCallback(name: string, _old: string | null, _v: string | null) {
    if (!this._btn) return;
    if (name === 'variant') {
      const variant = this._variant();
      patchClassModifier(this._btn, 'ink-btn--', variant);
      this._syncGlyph(variant);
    } else if (name === 'disabled') {
      patchBoolAttr(this._btn, 'disabled', boolAttr(this, 'disabled') || this._formDisabled);
    } else {
      this._syncSubmission();
    }
  }

  formDisabledCallback(disabled: boolean): void {
    this._formDisabled = disabled;
    if (this._btn) this._btn.disabled = disabled || boolAttr(this, 'disabled');
  }

  /** Mirror everything the platform reads off a submitter onto the native button. */
  private _syncSubmission(): void {
    const button = this._btn!;
    patchAttr(button, 'type', this.type);
    for (const name of FORWARDED) patchAttr(button, name, this.getAttribute(name));
    patchAttr(button, 'formaction', safeUrl(this.getAttribute('formaction')));
    patchBoolAttr(button, 'formnovalidate', boolAttr(this, 'formnovalidate'));
  }

  private _syncGlyph(variant: string): void {
    if (!this._btn) return;
    if (variant === 'destructive' && !this._glyph) {
      const glyph = document.createElement('span');
      glyph.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="${TRASH_PATH}" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="square"/></svg>`;
      this._btn.insertBefore(glyph, this._btn.firstChild);
      this._glyph = glyph;
    } else if (variant !== 'destructive' && this._glyph) {
      this._glyph.remove();
      this._glyph = null;
    }
  }

  private _variant(): 'primary' | 'secondary' | 'destructive' {
    const value = this.getAttribute('variant');
    return value === 'primary' || value === 'destructive' ? value : 'secondary';
  }
}

define('e-button', EButton);
