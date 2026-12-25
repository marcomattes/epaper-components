// Compiled twice by `npm run types-check`, under `Bundler` and under `NodeNext`
// module resolution, with the project's own strict compiler options and against
// the *built* dist/ output — this is what a real consumer's editor and build
// actually see, not the library's internal src/ types.
//
// It exists to keep the TypeScript claims in README.md and OVERVIEW.md honest:
// the tag-map augmentation, the typed-listener pattern and the custom form
// control shown there must compile as written, not just look plausible.

import type { EButton, EInput, EChangeDetail } from '@marcomattes/epaper-components';
import { BaseFormControl } from '@marcomattes/epaper-components/core/base-form-control';
import { define, patchText } from '@marcomattes/epaper-components/core/dom';

// An unresolvable import inside a declaration file does not fail the build of a
// consumer who sets `skipLibCheck`; the type just becomes `any` and accepts
// everything. An expected error that does not occur is what makes that visible.
declare const typedInput: EInput;
// @ts-expect-error -- `value` is a string
typedInput.value = 42;
// @ts-expect-error -- not a member of the element
typedInput.notAMember();

// `HTMLElementTagNameMap` augmentation: querySelector('e-button') must be
// typed as EButton without a cast.
const button: EButton | null = document.querySelector('e-button');
const input: EInput | null = document.querySelector('e-input');

button?.addEventListener('e-click', (e) => {
  // e-click's detail is { originalEvent: MouseEvent }, not the EChangeDetail
  // default; this line only compiles if the JSDoc-derived type is honored.
  const { originalEvent } = (e as CustomEvent<{ originalEvent: MouseEvent }>).detail;
  originalEvent satisfies MouseEvent;
});

// The README's documented pattern for a custom event listener under
// `strict: true`. `'e-change'` is not a key of HTMLElementEventMap, so
// addEventListener falls back to its untyped overload — the listener must be
// typed `Event` and narrowed inside the body, or this file fails to compile.
input?.addEventListener('e-change', (e: Event) => {
  const { value } = (e as CustomEvent<EChangeDetail<string>>).detail;
  value.toUpperCase() satisfies string;
});

// OVERVIEW.md § 4, "Building your own components".
export class MyCounter extends BaseFormControl<number> {
  static observedAttributes = ['value'];
  protected override _value = 0;
  private _output: HTMLOutputElement | null = null;

  protected serialize(v: number) {
    return String(v);
  }
  protected parse(s: string) {
    return Number(s) || 0;
  }

  connectedCallback() {
    if (this._output) return;
    this._output = document.createElement('output');
    this.append(this._output);
    this.value = this.parse(this.getAttribute('value') ?? '');
  }

  attributeChangedCallback(_name: string, _old: string | null, next: string | null) {
    if (this._output) this.value = this.parse(next ?? '');
  }

  override get value() {
    return super.value;
  }
  override set value(v: number) {
    super.value = v;
    if (this._output) patchText(this._output, String(v));
  }
}
define('my-counter', MyCounter);
