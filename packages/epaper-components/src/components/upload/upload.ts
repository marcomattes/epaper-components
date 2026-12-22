import {
  addCleanup,
  boolAttr,
  define,
  esc,
  patchAttr,
  patchText,
  runCleanups,
} from '../../core/dom';
import { iconSvg } from '../../core/icons';
import { BaseFormControl } from '../../core/base-form-control';
import { t } from '../../core/i18n';

/** The native `accept` match: `.ext`, `type/*` or a full MIME type, case-insensitive. */
function matchesAccept(file: File, accept: string): boolean {
  const tokens = accept
    .toLowerCase()
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return tokens.some((token) => {
    if (token.startsWith('.')) return name.endsWith(token);
    if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1));
    return type === token;
  });
}

/**
 * @summary Drop-zone file picker with live file list and per-file removal.
 * @since v1.0.1
 *
 * Form-associated: holds real `File` objects and submits them through
 * `ElementInternals.setFormValue`. In multi-file mode each file is appended
 * to a `FormData` under `name`; in single-file mode the lone `File` is
 * submitted directly.
 *
 * @attr {string} [accept] - Comma-separated MIME types or extensions forwarded to the underlying file input. A dropped file that does not match is rejected.
 * @attr {boolean} [multiple] - Accept more than one file. When absent, picking a new file replaces the prior one; removing the attribute while several files are held keeps the first and fires `e-change`.
 * @attr {string} [capture] - Forwarded verbatim to the native `capture` attribute, so a kiosk
 *   terminal opens the camera instead of the file browser. Present with no value picks the
 *   implementation-defined facing mode; `user` and `environment` name one explicitly.
 * @attr {string} [name] - Form field name. Required to participate in `FormData`.
 * @attr {boolean} [disabled] - Disables interaction: the drop zone leaves the tab flow and no
 *   click, key or drop adds or removes a file. Presence alone disables, per the HTML spec for
 *   form-associated elements — `disabled="false"` still disables. Also applied by a surrounding
 *   `<fieldset disabled>`.
 * @attr {string} [max-size] - Maximum size per file in bytes. Files exceeding the limit are rejected with a visible message; files already held are kept.
 * @attr {string} [max-files] - Maximum number of files allowed in multi-file mode.
 * @attr {boolean} [required] - Requires at least one selected file.
 * @attr {string} [required-message] - Message reported when no required file is selected.
 *
 * @fires {CustomEvent<{files: File[]}>} e-change - Fired whenever the selected file list changes (add, remove, or truncation by `multiple`). `detail.files` is a snapshot, not the live list.
 *
 * @example
 * <e-upload accept=".pdf,.png" multiple name="docs"></e-upload>
 */
export class EUpload extends BaseFormControl<File[]> {
  static readonly observedAttributes = [
    'accept',
    'capture',
    'aria-label',
    'multiple',
    'max-size',
    'max-files',
    'disabled',
    'required',
    'required-message',
  ];

  private _wired = false;
  private _hint: HTMLElement | null = null;
  private _input: HTMLInputElement | null = null;
  private _list: HTMLElement | null = null;
  private _drop: HTMLElement | null = null;
  private _error: HTMLElement | null = null;
  protected override _value: File[] = [];

  /** "ACCEPTS · PNG, JPG" or the any-type fallback, in the element's locale. */
  private _hintText(accept: string): string {
    return accept
      ? t(this, 'uploadAccepts', { types: accept.toUpperCase() })
      : t(this, 'anyFileType');
  }

  /** Accessible name of the drop zone: the host's `aria-label` or `<label>`, or the default prompt. */
  private _dropLabel(): string {
    return this.hostName() || t(this, 'chooseFiles');
  }

  connectedCallback() {
    if (!this._wired) {
      this._wired = true;
      const accept = this.getAttribute('accept') || '';
      const multiple = boolAttr(this, 'multiple');
      // `capture` is enumerated, not boolean: presence alone means "the default
      // facing mode", so the value is forwarded verbatim rather than filtered.
      const capture = this.getAttribute('capture');
      this.innerHTML = `
      <div>
        <div class="ink-upload" role="button" tabindex="0" aria-label="${esc(this._dropLabel())}">
          ${iconSvg('upload', 28)}
          <div class="ink-upload__title">${esc(t(this, 'uploadPrompt'))}</div>
          <div class="ink-upload__hint">${esc(this._hintText(accept))}</div>
          <input type="file" ${accept ? `accept="${esc(accept)}"` : ''} ${multiple ? 'multiple' : ''} ${capture == null ? '' : `capture="${esc(capture)}"`} style="display:none"/>
        </div>
        <div class="ink-error" role="alert" hidden></div>
        <ul class="ink-upload__list" hidden></ul>
      </div>`;
      this._drop = this.querySelector<HTMLElement>('.ink-upload');
      this._input = this.querySelector<HTMLInputElement>('input[type="file"]');
      this._list = this.querySelector<HTMLElement>('.ink-upload__list');
      this._hint = this.querySelector<HTMLElement>('.ink-upload__hint');
      this._error = this.querySelector<HTMLElement>('.ink-error');
      this._rebuildList();
    }
    this._syncFormValue();
    this._syncValidity();
    this._applyDisabled();
    this._drop?.addEventListener('click', this._onDropClick);
    this._drop?.addEventListener('keydown', this._onDropKeydown);
    this._drop?.addEventListener('dragover', this._onDragOver);
    this._drop?.addEventListener('dragleave', this._onDragLeave);
    this._drop?.addEventListener('drop', this._onDrop);
    this._input?.addEventListener('change', this._onInputChange);
    this._list?.addEventListener('click', this._onListClick);
    addCleanup(this, () => {
      this._drop?.removeEventListener('click', this._onDropClick);
      this._drop?.removeEventListener('keydown', this._onDropKeydown);
      this._drop?.removeEventListener('dragover', this._onDragOver);
      this._drop?.removeEventListener('dragleave', this._onDragLeave);
      this._drop?.removeEventListener('drop', this._onDrop);
      this._input?.removeEventListener('change', this._onInputChange);
      this._list?.removeEventListener('click', this._onListClick);
    });
  }

  disconnectedCallback() {
    runCleanups(this);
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
   * Forward the effective disabled state to the drop zone, the hidden file
   * input and every per-file remove button.
   */
  private _applyDisabled(): void {
    const disabled = this._disabled;
    if (this._drop) {
      // The drop zone is a `div[role=button]`, so the tab stop is its own to
      // give up — there is no native disabled state to set.
      this._drop.tabIndex = disabled ? -1 : 0;
      patchAttr(this._drop, 'aria-disabled', disabled ? 'true' : null);
    }
    if (this._input) this._input.disabled = disabled;
    for (const btn of this.querySelectorAll<HTMLButtonElement>('[data-remove]')) {
      btn.disabled = disabled;
    }
  }

  protected override formDisabledChanged(): void {
    this._applyDisabled();
  }

  attributeChangedCallback(name: string, _old: string | null, v: string | null) {
    if (!this._input || !this._hint) return;
    if (name === 'accept') this._applyAccept(v || '');
    else if (name === 'capture') patchAttr(this._input, 'capture', v);
    else if (name === 'aria-label') patchAttr(this._drop!, 'aria-label', this._dropLabel());
    else if (name === 'multiple') this._applyMultiple();
    else if (name === 'disabled') this._applyDisabled();
    else this._syncValidity();
  }

  private _applyAccept(accept: string): void {
    if (accept) this._input!.setAttribute('accept', accept);
    else this._input!.removeAttribute('accept');
    this._hint!.textContent = this._hintText(accept);
  }

  private _applyMultiple(): void {
    if (boolAttr(this, 'multiple')) {
      this._input!.setAttribute('multiple', '');
      return;
    }
    this._input!.removeAttribute('multiple');
    // Dropping to single-file mode discards the surplus files, which is a
    // value change like any other and is announced as one.
    if (this._value.length <= 1) return;
    this._value = this._value.slice(0, 1);
    this._rebuildList();
    this._syncFormValue();
    this._syncValidity();
    this._emitChange();
  }

  protected override resetValue(): void {
    this._value = [];
    if (this._input) this._input.value = '';
    this._rebuildList();
    this._syncFormValue();
    this._syncValidity();
  }

  /** A copy of the held files: mutating it never reaches the rendered list. */
  override get value(): File[] {
    return [...this._value];
  }
  override set value(v: File[]) {
    const incoming = Array.isArray(v) ? [...v] : [];
    // Single-file mode keeps at most one file, so only that one is validated.
    const next = boolAttr(this, 'multiple') ? incoming : incoming.slice(0, 1);
    const problem = this._violation(next);
    if (problem) {
      this._syncValidity(problem);
      return;
    }
    this._value = next;
    this._rebuildList();
    this._syncFormValue();
    this._syncValidity();
  }

  protected serialize(v: File[]): FormData | File | null {
    const files = v ?? [];
    const name = this.getAttribute('name');
    const multiple = boolAttr(this, 'multiple');
    if (files.length === 0) return null;
    if (!multiple) return files[0] ?? null;
    if (!name) return null;
    const fd = new FormData();
    for (const f of files) fd.append(name, f, f.name);
    return fd;
  }

  /** `parse` is unused for File-valued controls; default-value cannot encode binaries. */
  protected parse(_s: string): File[] {
    return [];
  }

  protected override parseFormData(fd: FormData): File[] {
    const name = this.getAttribute('name');
    const out: File[] = [];
    if (!name) return out;
    for (const v of fd.getAll(name)) {
      if (v instanceof File) out.push(v);
    }
    return out;
  }

  protected override parseFile(file: File): File[] {
    return [file];
  }

  private _handleFiles(incoming: File[]): void {
    const multiple = boolAttr(this, 'multiple');
    const next = multiple ? this._value.concat(incoming) : incoming.slice(0, 1);
    const problem = this._violation(next);
    if (problem) {
      this._syncValidity(problem);
      return;
    }

    if (!multiple) {
      // Single-file mode: replace entire list.
      this._value = next;
      this._rebuildList();
    } else {
      // Multi-file mode: append only the new files.
      const startIdx = this._value.length;
      this._value = next;
      this._list!.hidden = false;
      for (let i = startIdx; i < this._value.length; i++) {
        this._list!.appendChild(this._buildFileEl(this._value[i], i));
      }
    }

    this._syncFormValue();
    this._syncValidity();
    this._emitChange();
  }

  /** Message for the first size or count limit `files` breaks, or `''`. */
  private _violation(files: File[]): string {
    const maxSize = Number(this.getAttribute('max-size'));
    const maxFiles = Number(this.getAttribute('max-files'));
    if (Number.isFinite(maxSize) && maxSize > 0) {
      const tooBig = files.find((f) => f.size > maxSize);
      if (tooBig) return t(this, 'uploadTooLarge', { name: tooBig.name, max: maxSize });
    }
    if (Number.isFinite(maxFiles) && maxFiles > 0 && files.length > maxFiles) {
      return t(this, 'uploadTooMany', { max: maxFiles });
    }
    return '';
  }

  /**
   * Derive validity from the files actually held, and print what went wrong.
   *
   * `rejection` describes files that were refused just now. They never became
   * part of the value, so they must not block the form: there is nothing in the
   * list the user could remove to unblock it. The message below the drop zone
   * and its `aria-invalid` cue last until the next accepted change.
   */
  private _syncValidity(rejection = ''): void {
    const anchor = this._drop ?? undefined;
    const held = this._violation(this._value);
    if (held) {
      // Reached when a limit is tightened below what is already in the list.
      this.internals.setValidity({ customError: true }, held, anchor);
      this._markInvalid(anchor);
    } else {
      this.applyRequiredValidity(this._value.length > 0, anchor, t(this, 'requiredFile'));
    }
    const message = rejection || held;
    if (this._error) {
      patchText(this._error, message);
      this._error.hidden = !message;
    }
    if (rejection && anchor) patchAttr(anchor, 'aria-invalid', 'true');
  }

  /** Full list rebuild — only called on reset or programmatic value assignment. */
  private _rebuildList(): void {
    if (!this._list) return;
    this._list.hidden = this._value.length === 0;
    this._list.replaceChildren();
    for (let i = 0; i < this._value.length; i++) {
      this._list.appendChild(this._buildFileEl(this._value[i], i));
    }
  }

  private _buildFileEl(f: File, idx: number): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'ink-upload__file';

    const docIcon = document.createElement('span');
    docIcon.innerHTML = iconSvg('doc', 16);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'ink-upload__file-name';
    nameSpan.textContent = f.name;

    const sizeSpan = document.createElement('span');
    sizeSpan.textContent = `${Math.ceil((f.size || 0) / 1024)} KB`;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'ink-icon-btn';
    removeBtn.dataset['remove'] = String(idx);
    removeBtn.style.width = '24px';
    removeBtn.style.height = '24px';
    removeBtn.setAttribute('aria-label', t(this, 'remove'));
    removeBtn.disabled = this._disabled;
    removeBtn.innerHTML = iconSvg('close', 12);

    li.appendChild(docIcon);
    li.appendChild(nameSpan);
    li.appendChild(sizeSpan);
    li.appendChild(removeBtn);
    return li;
  }

  /** After a file is removed, update the remaining `data-remove` indices. */
  private _rebuildIndices(): void {
    let i = 0;
    for (const li of this._list!.children) {
      const btn = li.querySelector<HTMLElement>('[data-remove]');
      if (btn) btn.dataset['remove'] = String(i++);
    }
  }

  private _syncFormValue(): void {
    this.internals.setFormValue(this.serialize(this._value));
  }

  /** Emits `e-change` with a snapshot of the held files. */
  private _emitChange(): void {
    this.dispatchEvent(
      new CustomEvent('e-change', { detail: { files: [...this._value] }, bubbles: true }),
    );
  }

  private readonly _onDropClick = (e: Event): void => {
    if (this._disabled) return;
    if (e.target !== this._input) this._input?.click();
  };

  private readonly _onDropKeydown = (e: KeyboardEvent): void => {
    if (this._disabled) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    this._input?.click();
  };

  private readonly _onDragOver = (e: DragEvent): void => {
    if (this._disabled) return;
    e.preventDefault();
    if (this._drop?.dataset['drag'] !== 'true' && this._drop) this._drop.dataset['drag'] = 'true';
  };

  private readonly _onDragLeave = (): void => {
    if (this._drop) this._drop.dataset['drag'] = 'false';
  };

  private readonly _onDrop = (e: DragEvent): void => {
    if (this._disabled) return;
    e.preventDefault();
    if (this._drop) this._drop.dataset['drag'] = 'false';
    // A drag that carries no files (selected text, a link) is not a selection.
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    // The file picker applies `accept` itself; a drop goes around it.
    const accept = this.getAttribute('accept') ?? '';
    const wrongType = files.find((f) => !matchesAccept(f, accept));
    if (wrongType) {
      this._syncValidity(t(this, 'uploadWrongType', { name: wrongType.name, types: accept }));
      return;
    }
    this._handleFiles(files);
  };

  private readonly _onInputChange = (): void => {
    if (this._disabled) return;
    if (this._input?.files) this._handleFiles([...this._input.files]);
  };

  private readonly _onListClick = (e: Event): void => {
    if (this._disabled) return;
    const remove = (e.target as Element).closest<HTMLElement>('[data-remove]');
    if (!remove || !this._list?.contains(remove)) return;
    const index = Number(remove.dataset['remove']);
    this._value.splice(index, 1);
    const hadFocus = remove === document.activeElement;
    remove.closest('li')?.remove();
    this._rebuildIndices();
    if (this._value.length === 0) this._list.hidden = true;
    // Deleting the focused button would drop focus to <body>: hand it to the
    // row that moved up, else the new last row, else the drop zone.
    if (hadFocus) {
      const buttons = this._list.querySelectorAll<HTMLElement>('[data-remove]');
      (buttons[Math.min(index, buttons.length - 1)] ?? this._drop)?.focus();
    }
    this._syncFormValue();
    this._syncValidity();
    this._emitChange();
  };
}

define('e-upload', EUpload);
