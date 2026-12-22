// Form-associated base for EPaper input components.
//
// Generic over the in-memory value type `T`. Subclasses must provide
// `serialize(v: T)` (the wire form passed to `ElementInternals.setFormValue`)
// and `parse(s: string)` (used by `formResetCallback` and
// `formStateRestoreCallback` to turn a string back into `T`).

import { boolAttr, EpaperElement, patchAttr, randId } from './dom';

/** Public properties a page or framework may assign before the element upgrades. */
const UPGRADABLE = ['name', 'value', 'checked', 'disabled', 'required', 'readOnly'] as const;

/** Host attributes that name or describe the control and belong on its inner element. */
const HOST_ARIA = ['aria-label', 'aria-labelledby', 'aria-describedby'];

/**
 * Where `focus()` lands, most specific first: the trigger of a popup control,
 * the chosen radio, a text field ahead of the buttons beside it, the roving tab
 * stop of a composite, and finally any button.
 */
const FOCUS_TARGETS = [
  '[aria-haspopup]:not(:disabled)',
  'input[type="radio"]:checked:not(:disabled)',
  'input:not([type="file"]):not(:disabled), textarea:not(:disabled)',
  '[tabindex="0"]:not(:disabled)',
  'button:not(:disabled):not([tabindex="-1"])',
];

/**
 * The element that carries the control's role, most specific first. A bare
 * button is deliberately absent: "Clear" or "Remove" names itself, and giving
 * it the field's name would hide what it does.
 */
const ARIA_TARGETS = [
  '[aria-haspopup]',
  '[role="radiogroup"], [role="group"], [role="tree"]',
  'input:not([type="file"]), textarea',
  '[role="button"], [role="spinbutton"], canvas',
];

const firstMatch = (host: Element, selectors: string[]): HTMLElement | null => {
  for (const selector of selectors) {
    const match = host.querySelector<HTMLElement>(selector);
    if (match) return match;
  }
  return null;
};

export abstract class BaseFormControl<T = string> extends EpaperElement {
  static readonly formAssociated = true;

  protected internals: ElementInternals;
  protected _value: T = '' as unknown as T;
  protected _formDisabled = false;

  // Constraint violations are reported to the form immediately but are not
  // *shown* until the user has had a chance to satisfy them. Without this an
  // untouched `<e-input required>` renders `aria-invalid="true"` on first
  // paint: screen readers announce an error before any interaction, and
  // `.ink-control:focus-visible:not([aria-invalid='true'])` stops matching, so
  // the focus ring disappears from exactly the fields that need it. Explicit
  // author errors (`error` / `error-message`) are unaffected — those are a
  // deliberate statement by the page, not a guess about user intent.
  private _validationSurfaced = false;
  private _pendingAnchor: HTMLElement | null = null;

  /**
   * A `value` assigned before the control rendered. It outranks the attribute,
   * and is kept raw so that a `length` or `max` set after it still applies.
   */
  protected _presetValue: T | null = null;

  private _ariaEl: HTMLElement | null = null;
  /** What {@link syncHostAria} wrote, so it never touches a name the control owns. */
  private readonly _ariaWritten = new Map<string, string>();

  constructor() {
    super();
    // attachInternals is supported in all evergreen browsers since 2022.
    this.internals = this.attachInternals();
    // `change`, `focusout` and `invalid` all reach the host: the first two
    // bubble out of whatever native control the subclass renders, and the
    // third is dispatched on this element by ElementInternals during
    // `checkValidity()` and form submission. One listener per host therefore
    // covers every subclass. These are listeners on `this`, not on `document`,
    // so they are collected with the element and need no `onGlobal` teardown.
    const surface = (): void => this._surfaceValidation();
    this.addEventListener('change', surface);
    this.addEventListener('focusout', surface);
    this.addEventListener('invalid', surface);

    this.addEventListener('click', (e) => this._onHostClick(e));
    // A page can rename a `<label>` without touching this element, so the name
    // is re-read whenever the user arrives here.
    this.addEventListener('focusin', () => this.syncHostAria());
    // Observing from the constructor needs no cooperation from subclasses: the
    // first record is the subclass rendering its content on connect, later ones
    // are the host's ARIA attributes changing. The observer watches only `this`
    // and is collected with it, so there is nothing to tear down.
    new MutationObserver(() => {
      this.upgradeProperties();
      this.syncHostAria();
    }).observe(this, { childList: true, attributes: true, attributeFilter: HOST_ARIA });
  }

  /**
   * Re-assign properties that were set before the element was defined. Such a
   * value is an own property that shadows the accessor for good, so neither the
   * form nor the rendered control ever saw it. The base class runs this once
   * the subclass has rendered; a subclass that needs the value for its first
   * render calls it at the top of `connectedCallback`.
   */
  protected upgradeProperties(): void {
    const own = this as unknown as Record<string, unknown>;
    for (const name of UPGRADABLE) {
      if (!Object.hasOwn(this, name)) continue;
      const value = own[name];
      delete own[name];
      own[name] = value;
    }
  }

  /** The `<label>` elements associated with this control. (since v2.1.0) */
  get labels(): NodeList {
    return this.internals.labels;
  }

  /** Focus the inner control; the host itself takes no focus. (since v2.1.0) */
  override focus(options?: FocusOptions): void {
    this.focusTarget()?.focus(options);
  }

  /** The element `focus()` moves to. Override when the default order is wrong. */
  protected focusTarget(): HTMLElement | null {
    return firstMatch(this, FOCUS_TARGETS);
  }

  /** The element that receives the host's name and description. */
  protected ariaTarget(): HTMLElement | null {
    return firstMatch(this, ARIA_TARGETS);
  }

  /** What a click on an associated `<label>` does. A checkbox also toggles. */
  protected activateFromLabel(): void {
    this.focus();
  }

  /**
   * The browser answers a click on `<label for="host">` with a second click
   * whose target is the host. A pointer click on the host's own background has
   * the same target but lies inside its box, and must do nothing.
   */
  private _onHostClick(e: MouseEvent): void {
    if (e.target !== this) return;
    const box = this.getBoundingClientRect();
    const inside =
      e.clientX >= box.left &&
      e.clientX <= box.right &&
      e.clientY >= box.top &&
      e.clientY <= box.bottom;
    if (e.detail > 0 && inside) return;
    this.activateFromLabel();
  }

  /**
   * The name given from outside: the host's `aria-label`, or else the text of
   * its `<label>`s. Labels are skipped when the control renders a `label` of
   * its own, which already names it.
   */
  protected hostName(): string {
    const explicit = this.getAttribute('aria-label');
    if (explicit || this.getAttribute('label')) return explicit ?? '';
    return [...this.labels].map((label) => this._labelText(label)).join(' ');
  }

  /** Text of `label`, minus this control's own content when the label wraps it. */
  private _labelText(label: Node): string {
    const walker = document.createTreeWalker(
      label,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (node) => (node === this ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    );
    let text = '';
    while (walker.nextNode()) {
      if (walker.currentNode.nodeType === Node.TEXT_NODE) text += walker.currentNode.nodeValue;
    }
    return text.replaceAll(/\s+/g, ' ').trim();
  }

  /**
   * Carry the host's name and description to the element that has the role.
   * Runs after the first render, when a host ARIA attribute changes, and on
   * focus. An attribute the control set itself is left alone.
   */
  protected syncHostAria(): void {
    const target = this._ariaEl && this.contains(this._ariaEl) ? this._ariaEl : this.ariaTarget();
    if (target !== this._ariaEl) {
      this._ariaEl = target;
      this._ariaWritten.clear();
    }
    if (!target) return;

    this._forwardAria(target, 'aria-label', this.hostName() || null);
    let labelledby = this.getAttribute('aria-labelledby');
    // A popup trigger is a button whose text is the current value. Naming it
    // outright would silence that value, so the text stays part of the name.
    const current = target.matches('[aria-haspopup]') ? target.querySelector('span') : null;
    if (current && (labelledby || this._ariaWritten.has('aria-label'))) {
      target.id ||= randId('e-trigger');
      current.id ||= randId('e-current');
      labelledby = `${labelledby || target.id} ${current.id}`;
    }
    this._forwardAria(target, 'aria-labelledby', labelledby);
    this._forwardAria(target, 'aria-describedby', this.getAttribute('aria-describedby'));
  }

  private _forwardAria(target: HTMLElement, name: string, value: string | null): void {
    const current = target.getAttribute(name);
    if (current !== null && current !== this._ariaWritten.get(name)) {
      this._ariaWritten.delete(name);
      return;
    }
    patchAttr(target, name, value);
    if (value === null) this._ariaWritten.delete(name);
    else this._ariaWritten.set(name, value);
  }

  /** Allow constraint violations to be shown, and paint any pending one. */
  private _surfaceValidation(): void {
    if (this._validationSurfaced) return;
    this._validationSurfaced = true;
    this._paintInvalid(this._pendingAnchor);
  }

  private _paintInvalid(anchor: HTMLElement | null): void {
    if (anchor && anchor.getAttribute('aria-invalid') !== 'true') {
      anchor.setAttribute('aria-invalid', 'true');
    }
  }

  private _clearInvalid(anchor: HTMLElement | null): void {
    if (anchor?.getAttribute('aria-invalid') === 'true') anchor.removeAttribute('aria-invalid');
  }

  /**
   * Record a constraint violation on `anchor`, showing it only once validation
   * has been surfaced. Held state lets a later blur or submit paint it.
   *
   * Subclasses that call `internals.setValidity()` themselves — to substitute
   * their own message for a native one — record the violation through here, so
   * the message they choose never changes *when* it is surfaced.
   */
  protected _markInvalid(anchor: HTMLElement | null | undefined): void {
    this._pendingAnchor = anchor ?? null;
    if (!anchor) return;
    if (this._validationSurfaced) this._paintInvalid(anchor);
    else this._clearInvalid(anchor);
  }

  private _markValid(anchor: HTMLElement | null | undefined): void {
    this._pendingAnchor = null;
    this._clearInvalid(anchor ?? null);
  }

  /** Convert the in-memory value to the form-submission representation. */
  protected abstract serialize(v: T): string | FormData | File | null;
  /** Inverse of `serialize` for the string case (reset / state restore). */
  protected abstract parse(s: string): T;

  /** Form-control name. Mirrors the `name` attribute. */
  get name(): string {
    return this.getAttribute('name') ?? '';
  }
  set name(v: string) {
    this.setAttribute('name', v);
  }

  /**
   * Mirrors the `disabled` attribute. Presence alone disables a form-associated
   * element, so `disabled="false"` reads as `true`. (since v2.1.0)
   */
  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }
  set disabled(v: boolean) {
    this._reflectBool('disabled', this.disabled, v);
  }

  /** Mirrors the `required` attribute. (since v2.1.0) */
  get required(): boolean {
    return boolAttr(this, 'required');
  }
  set required(v: boolean) {
    this._reflectBool('required', this.required, v);
  }

  /** Mirrors the `readonly` attribute. (since v2.1.0) */
  get readOnly(): boolean {
    return boolAttr(this, 'readonly');
  }
  set readOnly(v: boolean) {
    this._reflectBool('readonly', this.readOnly, v);
  }

  private _reflectBool(name: string, current: boolean, next: boolean): void {
    if (current === !!next) return;
    if (next) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }

  /** Form-control value. Persisted to ElementInternals via `serialize`. */
  get value(): T {
    return this._value;
  }
  set value(v: T) {
    this._value = v;
    this.internals.setFormValue(this.serialize(v));
  }

  /** The form this control is associated with, if any. */
  get form(): HTMLFormElement | null {
    return this.internals.form;
  }

  get validity(): ValidityState {
    return this.internals.validity;
  }
  get validationMessage(): string {
    return this.internals.validationMessage;
  }
  get willValidate(): boolean {
    return this.internals.willValidate;
  }
  checkValidity(): boolean {
    return this.internals.checkValidity();
  }
  reportValidity(): boolean {
    // Asking for the violation to be reported is itself a request to show it.
    this._surfaceValidation();
    return this.internals.reportValidity();
  }

  /**
   * Mirror a native inner control's constraint state onto the custom element.
   * The inner control remains the validation anchor, so the browser can place
   * its native validation UI next to the actual focus target.
   */
  protected mirrorNativeValidity(
    control: HTMLInputElement | HTMLTextAreaElement,
    customErrorMessage?: string,
  ): boolean {
    if (customErrorMessage) {
      // An author-set error is always shown: the page has already decided.
      this.internals.setValidity({ customError: true }, customErrorMessage, control);
      this._pendingAnchor = null;
      this._paintInvalid(control);
      return false;
    }

    const validity = control.validity;
    if (validity.valid) {
      this.internals.setValidity({});
      this._markValid(control);
      return true;
    }

    const flags: ValidityStateFlags = {};
    if (validity.badInput) flags.badInput = true;
    if (validity.customError) flags.customError = true;
    if (validity.patternMismatch) flags.patternMismatch = true;
    if (validity.rangeOverflow) flags.rangeOverflow = true;
    if (validity.rangeUnderflow) flags.rangeUnderflow = true;
    if (validity.stepMismatch) flags.stepMismatch = true;
    if (validity.tooLong) flags.tooLong = true;
    if (validity.tooShort) flags.tooShort = true;
    if (validity.typeMismatch) flags.typeMismatch = true;
    if (validity.valueMissing) flags.valueMissing = true;
    this.internals.setValidity(flags, control.validationMessage, control);
    this._markInvalid(control);
    return false;
  }

  /**
   * Apply the shared `required` contract for non-native composite controls.
   * `required` follows the library's boolean-attribute convention, so
   * `required="false"` leaves the control unconstrained.
   *
   * `message` is what the browser reads out on submit, so every caller passes
   * `t(this, key)` rather than a literal: English text here was how
   * `<e-select required>` came to report "Please select an option." on a page
   * whose every other word was German. It is resolved by the caller and not
   * here on purpose — this module is in the dependency graph of every
   * component, and reaching the string table from it pulled all of it into
   * `<e-button>`. `required-message` still overrides it per instance.
   */
  protected applyRequiredValidity(
    hasValue: boolean,
    anchor?: HTMLElement,
    message = 'Please fill out this field.',
  ): boolean {
    const missing = boolAttr(this, 'required') && !hasValue;
    if (missing) {
      const reported = this.getAttribute('required-message') || message;
      this.internals.setValidity({ valueMissing: true }, reported, anchor);
      this._markInvalid(anchor);
      return false;
    }
    this.internals.setValidity({});
    this._markValid(anchor);
    return true;
  }

  /** Keep subclass UI in sync when a containing fieldset disables the control. */
  formDisabledCallback(disabled: boolean): void {
    this._formDisabled = disabled;
    this.formDisabledChanged(disabled);
  }

  protected formDisabledChanged(_disabled: boolean): void {
    // Optional subclass hook for forwarding the state to its focusable control.
  }

  /**
   * Form-reset entry point. Not overridden by subclasses — it clears the
   * surfaced-validation flag first so a reset returns the control to
   * "untouched" (matching first-paint behaviour) before `resetValue()` runs
   * and re-derives validity from the restored value. Subclasses implement
   * `resetValue()` instead.
   */
  formResetCallback(): void {
    this._validationSurfaced = false;
    this._pendingAnchor = null;
    this.resetValue();
  }

  /** Default reset behaviour: parse `default-value` and assign. */
  protected resetValue(): void {
    const dflt = this.getAttribute('default-value') ?? '';
    this.value = this.parse(dflt);
  }

  /**
   * Optional hook for subclasses whose `serialize()` returns `FormData`
   * (multi-value controls such as `<e-checkbox-group>` or `<e-upload>`).
   * The default keeps the current value: the browser calls this during a
   * restore, where a throw reaches nobody but the page's error handler.
   */
  protected parseFormData(_fd: FormData): T {
    return this._value;
  }

  /**
   * Optional hook for subclasses whose `serialize()` returns `File`
   * (e.g. single-file `<e-upload>`). The default keeps the current value.
   */
  protected parseFile(_file: File): T {
    return this._value;
  }

  /** Restore from autofill / back-forward cache. */
  formStateRestoreCallback(state: string | File | FormData | null): void {
    if (state == null) return;
    if (typeof state === 'string') {
      this.value = this.parse(state);
      return;
    }
    const restored = state instanceof FormData ? this.parseFormData(state) : this.parseFile(state);
    if (restored !== this._value) this.value = restored;
  }
}
