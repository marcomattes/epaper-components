import {
  addCleanup,
  boolAttr,
  define,
  EpaperElement,
  keepOutput,
  observeItems,
  patchAttr,
  patchText,
  randId,
  runCleanups,
} from '../../core/dom';
import { t } from '../../core/i18n';
import { BaseFormControl } from '../../core/base-form-control';
import { describeRequired, requiredNote } from '../../core/required-note';

/** Rendered `<label>`/`<input>` pair for a single `<e-cbox-option>`. */
interface CboxRow {
  label: HTMLLabelElement;
  input: HTMLInputElement;
  text: HTMLElement;
}

/**
 * @summary Group of checkbox options sharing a single comma-separated value.
 * @since v1.0.1
 *
 * Reads options from `<e-cbox-option>` children and keeps them live: the
 * authored items stay in the light DOM as the source of truth, and a
 * `MutationObserver` re-syncs the rendered checkboxes whenever one is added,
 * removed, reordered, relabelled or re-valued. Rows keep their DOM identity by
 * position, and `checked` is always re-derived from the group's own `value` —
 * the same source of truth an attribute-driven update already used — so an
 * unrelated option changing never moves the current selection.
 *
 * Because the items stay put they would otherwise render twice, so each one is
 * hidden with an inline `display:none` when it is first wired.
 * `components.css` carries the `e-cbox-option { display: none; }` rule that
 * states it; the inline style is what holds even where that stylesheet is not
 * loaded.
 *
 * Form-associated: each selected option is appended to FormData under `name`.
 *
 * @attr {string} [value] - Comma-separated list of selected option values. Reactive. An option whose
 *   own value contains a comma is recognised as a whole, so `value="Doe, J,b"` selects `Doe, J` and `b`.
 * @attr {string} [default-value] - Same format as `value`. Selected at mount when `value` is absent,
 *   and restored by a form reset.
 * @attr {string} [name] - Form field name. Required to participate in `FormData`. Reactive.
 * @attr {'horizontal'|'vertical'} [layout='vertical'] - Stacking direction. Reactive.
 * @attr {boolean} [disabled] - Disables every option: none can be focused or toggled. Presence
 *   alone disables, per the HTML spec for form-associated elements — `disabled="false"` still
 *   disables. Also applied by a surrounding `<fieldset disabled>`.
 * @attr {boolean} [required] - Requires at least one selected option.
 * @attr {string} [required-message] - Message reported when no required option is selected.
 *
 * @fires {CustomEvent<{value: string[]}>} e-change - Fired when the selection changes. `value` is the array of selected option values.
 *
 * @slot - Default slot for `<e-cbox-option>` children.
 *
 * @example
 * <e-checkbox-group value="a,b" layout="horizontal">
 *   <e-cbox-option value="a" label="Apples"></e-cbox-option>
 *   <e-cbox-option value="b" label="Bananas"></e-cbox-option>
 * </e-checkbox-group>
 */
export class ECheckboxGroup extends BaseFormControl {
  static readonly observedAttributes = [
    'value',
    'name',
    'layout',
    'disabled',
    'required',
    'required-message',
  ];

  private _wired = false;
  private _container: HTMLDivElement | null = null;
  private _note: HTMLElement | null = null;
  private readonly _rows: CboxRow[] = [];
  /**
   * The user's own selection, or `null` while `_value` is authoritative. The
   * comma-separated string cannot tell `["Doe, J"]` from `["Doe", " J"]`, so a
   * selection made in the UI is kept as the array it was.
   */
  private _picked: string[] | null = null;

  private _syncFormValue(values: string[]): void {
    const name = this.getAttribute('name');
    this.internals.setFormValue(name ? ECheckboxGroup._entries(name, values) : values.join(','));
    this._syncValidity(values);
  }

  private static _entries(name: string, values: string[]): FormData {
    const fd = new FormData();
    for (const v of values) fd.append(name, v);
    return fd;
  }

  /** Currently selected option values. */
  private _selection(): string[] {
    return this._picked ?? this._split(this._value);
  }

  /**
   * Split a comma-separated list, preferring the longest run of segments that
   * matches an authored option's value. Segments matching no option are kept.
   */
  private _split(list: string): string[] {
    const known = new Set(this._items().map((item) => item.getAttribute('value') ?? ''));
    const parts = list.split(',');
    const out: string[] = [];
    let start = 0;
    while (start < parts.length) {
      let end = parts.length;
      while (end > start + 1 && !known.has(parts.slice(start, end).join(','))) end--;
      const value = parts.slice(start, end).join(',');
      if (value) out.push(value);
      start = end;
    }
    return out;
  }

  connectedCallback() {
    if (!this._wired) {
      this._wired = true;
      const layout = this.getAttribute('layout') === 'horizontal' ? 'row' : 'column';
      const container = document.createElement('div');
      container.setAttribute('role', 'group');
      container.style.display = 'flex';
      container.style.flexDirection = layout;
      container.style.gap = '10px';
      container.style.flexWrap = 'wrap';
      this._container = container;
      this._note = requiredNote(randId('ink-cbox-required'));

      const initial = this.getAttribute('value') ?? this.getAttribute('default-value') ?? '';
      this._value = this._split(initial).join(',');
    }
    this._sync();
    this._applyDisabled();
    this.addEventListener('change', this._onChange);
    addCleanup(this, () => this.removeEventListener('change', this._onChange));
    observeItems(this, this._sync, {
      attributeFilter: ['value', 'label', 'disabled'],
      isOutput: (n) => !!this._container?.contains(n) || !!this._note?.contains(n),
    });
  }

  /**
   * Effective disabled state. Presence alone disables — the HTML spec, not the
   * library's `x="false"` convention, governs `disabled` on a form-associated
   * element, and that is what the browser reports through `formDisabledCallback`.
   */
  private get _disabled(): boolean {
    return this.hasAttribute('disabled') || this._formDisabled;
  }

  /**
   * Forward the effective disabled state to every box. An option disabled in
   * its own right (`<e-cbox-option disabled>`, marked with `aria-disabled` on
   * its label) stays disabled when the group as a whole is enabled again.
   */
  private _applyDisabled(): void {
    const disabled = this._disabled;
    if (this._container) patchAttr(this._container, 'aria-disabled', disabled ? 'true' : null);
    for (const row of this._rows) {
      row.input.disabled = disabled || row.label.getAttribute('aria-disabled') === 'true';
    }
  }

  protected override formDisabledChanged(): void {
    this._applyDisabled();
  }

  disconnectedCallback() {
    runCleanups(this);
  }

  private readonly _onChange = (): void => {
    if (this._disabled) return;
    const v = [...this.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value);
    this._picked = v;
    this._value = v.join(',');
    this.setAttribute('value', this._value);
    this._syncFormValue(v);
    this.dispatchEvent(new CustomEvent('e-change', { detail: { value: v }, bubbles: true }));
  };

  attributeChangedCallback(name: string, _o: string | null, v: string | null) {
    if (!this._wired) return;
    if (name === 'value') {
      const next = v ?? '';
      if (next === this._value) return;
      this._value = next;
      this._picked = null;
      const set = new Set(this._selection());
      for (const row of this._rows) row.input.checked = set.has(row.input.value);
      this._syncFormValue([...set]);
    } else if (name === 'name') {
      this._syncFormValue(this._selection());
    } else if (name === 'layout') {
      if (this._container) {
        this._container.style.flexDirection =
          this.getAttribute('layout') === 'horizontal' ? 'row' : 'column';
      }
    } else if (name === 'disabled') {
      this._applyDisabled();
    } else if (name === 'required' || name === 'required-message') {
      this._syncValidity(this._selection());
    }
  }

  /** Authored options, excluding anything inside the rendered group. */
  private _items(): HTMLElement[] {
    return [...this.querySelectorAll<HTMLElement>('e-cbox-option')].filter(
      (o) => !this._container?.contains(o),
    );
  }

  private readonly _sync = (): void => {
    const container = this._container;
    if (!container) return;
    keepOutput(this, container, 'div[role="group"]');
    keepOutput(this, this._note!, 'span[id^="ink-cbox-required"]');
    const items = this._items();
    const selected = new Set(this._selection());
    const disabledAll = this._disabled;

    while (this._rows.length > items.length) this._rows.pop()!.label.remove();

    items.forEach((item, i) => {
      if (item.style.display !== 'none') item.style.display = 'none';
      const value = item.getAttribute('value') ?? '';
      const label = item.getAttribute('label') || item.textContent || value;
      const itemDisabled = boolAttr(item, 'disabled');

      let row = this._rows[i];
      if (!row) {
        row = ECheckboxGroup._makeRow();
        container.appendChild(row.label);
        this._rows.push(row);
      }
      if (row.input.value !== value) row.input.value = value;
      patchText(row.text, label);
      patchAttr(row.label, 'aria-disabled', itemDisabled ? 'true' : null);
      row.input.checked = selected.has(value);
      const rowDisabled = disabledAll || itemDisabled;
      if (row.input.disabled !== rowDisabled) row.input.disabled = rowDisabled;
    });

    const checked = [...container.querySelectorAll<HTMLInputElement>('input:checked')].map(
      (i) => i.value,
    );
    this._syncFormValue(checked);
  };

  private static _makeRow(): CboxRow {
    const label = document.createElement('label');
    label.className = 'ink-checkbox';

    const wrapper = document.createElement('span');
    wrapper.style.position = 'relative';
    wrapper.style.display = 'inline-flex';

    const input = document.createElement('input');
    input.type = 'checkbox';

    const box = document.createElement('span');
    box.className = 'ink-checkbox__box';
    box.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">' +
      '<path d="M2 8.5l4 4 8-9" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="square"/>' +
      '</svg>';

    wrapper.appendChild(input);
    wrapper.appendChild(box);

    const text = document.createElement('span');

    label.appendChild(wrapper);
    label.appendChild(text);
    return { label, input, text };
  }

  override get value(): string {
    return this._value;
  }
  override set value(v: string) {
    this.setAttribute('value', v ?? '');
  }

  protected serialize(v: string): FormData | string {
    const name = this.getAttribute('name');
    const values = this._split(v ?? '');
    return name ? ECheckboxGroup._entries(name, values) : values.join(',');
  }
  protected parse(s: string): string {
    return s;
  }

  /**
   * The base implementation assigns `value`, which is a no-op when the reset
   * target is the value the attribute already carries — and by then the browser
   * has cleared every rendered box, because none of them holds a `checked`
   * content attribute. Re-deriving the rows from `_value` here restores the
   * selection whether or not the attribute moved.
   */
  protected override resetValue(): void {
    const dflt = this._split(this.getAttribute('default-value') ?? '').join(',');
    this._picked = null;
    this._value = dflt;
    this.setAttribute('value', dflt);
    this._sync();
  }

  protected override parseFormData(fd: FormData): string {
    const name = this.getAttribute('name');
    if (!name) return '';
    return fd
      .getAll(name)
      .filter((v): v is string => typeof v === 'string')
      .join(',');
  }

  /** ARIA allows no `aria-required` on `role="group"`, so the description says it. */
  protected override syncHostAria(): void {
    if (!this._container || !this._note) return;
    describeRequired(this, this._container, this._note, () => super.syncHostAria());
  }

  private _syncValidity(values: string[]): void {
    this.syncHostAria();
    this.applyRequiredValidity(
      values.length > 0,
      this._container ?? undefined,
      t(this, 'requiredOneOption'),
    );
  }
}
define('e-checkbox-group', ECheckboxGroup);

/**
 * @summary Single option entry inside an `<e-checkbox-group>`.
 * @since v1.0.1
 *
 * Acts as a data carrier; the parent renders the actual checkbox and hides
 * this element. Changing its attributes after mount updates the rendered row.
 *
 * @attr {string} value - Value contributed when this option is checked.
 * @attr {string} [label] - Visible label. Falls back to text content, then to `value`.
 * @attr {boolean} [disabled] - Makes this single option untoggleable and unfocusable while the
 *   rest of the group stays usable. Follows the library's boolean-attribute convention, so
 *   `disabled="false"` leaves it toggleable.
 *
 * @example
 * <e-cbox-option value="a" label="Option A"></e-cbox-option>
 */
export class ECboxOption extends EpaperElement {}
define('e-cbox-option', ECboxOption);
