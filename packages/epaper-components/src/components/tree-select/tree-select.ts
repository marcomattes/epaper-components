import { define, addCleanup, patchAttr, runCleanups } from '../../core/dom';
import { t } from '../../core/i18n';
import { reflectJson } from '../../core/json-prop';
import { BaseFormControl } from '../../core/base-form-control';
import { TreeView, parseTreeAttr } from '../../core/tree';
import type { TreeNode } from '../../core/types';

/** Values of the branches leading to `value`, or `null` when no node carries it. */
function ancestorsOf(nodes: TreeNode[], value: string): string[] | null {
  for (const node of nodes) {
    if (node.value === value) return [];
    const below = ancestorsOf(node.children ?? [], value);
    if (below) return [node.value, ...below];
  }
  return null;
}

/**
 * @summary Single-select hierarchical tree with expand/collapse controls.
 * @since v1.0.1
 *
 * Form-associated: submits the selected node's value.
 *
 * @attr {string} [data='[]'] - JSON-encoded array of `{value, label, children?}` nodes. Canonical attribute, shared with `<e-cascader>`.
 * @attr {string} [options='[]'] - Alias for `data` for symmetry with `<e-cascader>`. When both are set, `data` wins.
 * @attr {string} [value] - Currently selected node value. The branches leading to it are expanded, so the selection is always on screen.
 * @attr {string} [default-value] - Node value selected initially. Applied at mount when `value` is absent
 *   (since v2.1.0), and restored by a form reset.
 * @attr {string} [name] - Form field name. Required to participate in `FormData`.
 * @attr {string} [default-expanded] - Comma-separated list of node values that are expanded on first render.
 * @attr {boolean} [disabled] - Disables interaction: every row leaves the tab flow and no click or
 *   key selects, expands or collapses a node. Presence alone disables, per the HTML spec for
 *   form-associated elements — `disabled="false"` still disables. Also applied by a surrounding
 *   `<fieldset disabled>`.
 * @attr {boolean} [required] - Requires a selected tree node.
 * @attr {string} [required-message] - Message reported when no required node is selected.
 * @attr {string} [aria-label] - Accessible name, forwarded to the tree. (since v2.1.0)
 * @attr {string} [aria-labelledby] - Ids naming the control, forwarded like `aria-label`. (since v2.1.0)
 * @attr {string} [aria-describedby] - Ids describing the control, forwarded to the tree. (since v2.1.0)
 *
 * @fires {CustomEvent<{value: string}>} e-change - Fired when the user selects a node. `value` is the node's value.
 * @fires {CustomEvent<{error: Error, source: 'data' | 'options'}>} e-error - Fired when the `data` or `options` attribute fails to parse as JSON. The internal tree falls back to `[]`.
 *
 * @example
 * <e-tree-select data='[{"value":"a","label":"A","children":[{"value":"a1","label":"A1"}]}]' default-expanded="a"></e-tree-select>
 */
export class ETreeSelect extends BaseFormControl {
  static readonly observedAttributes = [
    'value',
    'data',
    'options',
    'disabled',
    'required',
    'required-message',
  ];

  private _built = false;
  private readonly _view = new TreeView(this, {
    renderRowExtra: (row, node) => {
      // The row's content includes the expander, whose own label leaked into
      // the name: "Expand Fruit Fruit" instead of "Fruit".
      row.setAttribute('aria-label', node.label);
    },
    onActivate: (value) => this._selectValue(value),
  });

  connectedCallback() {
    if (!this._built) {
      const dflt = this.getAttribute('default-value');
      if (dflt !== null && !this.hasAttribute('value')) this.setAttribute('value', dflt);
      this._loadData();
      this._value = this.getAttribute('value') ?? '';
      this._view.setExpanded([
        ...(this.getAttribute('default-expanded') || '').split(',').filter(Boolean),
        ...this._ancestors(),
      ]);
      this._view.setSelectedValue(this._value);
      this.internals.setFormValue(this._value);
      this._view.render();
      this._built = true;
      this._syncValidity();
    }
    this.addEventListener('click', this._onClick);
    this.addEventListener('keydown', this._onKeydown);
    addCleanup(this, () => this.removeEventListener('click', this._onClick));
    addCleanup(this, () => this.removeEventListener('keydown', this._onKeydown));
    this._applyDisabled();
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
   * Forward the effective disabled state to the tree. The rows carry a roving
   * tabindex owned by `TreeView`, so disabling strips every tab stop and
   * re-enabling hands the job back to `normalizeTabStop()`.
   */
  private _applyDisabled(): void {
    if (!this._built) return;
    const disabled = this._disabled;
    const tree = this.querySelector<HTMLElement>('[role="tree"]');
    if (tree) patchAttr(tree, 'aria-disabled', disabled ? 'true' : null);
    const rows = [...this._view.rows()];
    if (disabled) {
      for (const row of rows) row.tabIndex = -1;
    } else if (!rows.some((row) => row.tabIndex === 0)) {
      this._view.normalizeTabStop();
    }
  }

  protected override formDisabledChanged(): void {
    this._applyDisabled();
  }

  attributeChangedCallback(name: string, old: string | null, val: string | null) {
    if (!this._built || old === val) return;
    if (name === 'data' || name === 'options') {
      this._loadData();
      this._view.setExpanded([...this._view.expandedValues(), ...this._ancestors()]);
      this._view.render();
      // The render replaced the element this is written to.
      this._syncValidity();
      // A fresh render re-derives the tab stop; re-assert the disabled state.
      this._applyDisabled();
    } else if (name === 'value') {
      const oldVal = old ?? '';
      this._value = val ?? '';
      this.internals.setFormValue(this._value);
      this._reveal();
      this._view.patchSelection(oldVal, this._value);
      this._syncValidity();
      this._applyDisabled();
    } else if (name === 'disabled') {
      this._applyDisabled();
    } else if (name === 'required' || name === 'required-message') {
      this._syncValidity();
    }
  }

  /** Branches above the selected node. */
  private _ancestors(): string[] {
    return (this._value && ancestorsOf(this._view.data, this._value)) || [];
  }

  /** Expand whatever hides the selected node. */
  private _reveal(): void {
    const open = this._view.expandedValues();
    for (const branch of this._ancestors()) {
      if (!open.includes(branch)) this._view.toggleExpand(branch);
    }
  }

  /**
   * Nodes as objects (since v2.1.0). Assign an array of
   * `{value, label, children?}` nodes or a JSON string; it is reflected to the
   * `data` attribute. Mutating the returned array does not re-render — assign
   * it again.
   */
  get data(): TreeNode[] {
    return this._built ? this._view.data : parseTreeAttr(this, ['data', 'options']).data;
  }
  set data(v: TreeNode[] | string | null | undefined) {
    reflectJson(this, 'data', v);
  }

  /** Alias of `data`, reflected to the `options` attribute (since v2.1.0). `data` wins when both are set. */
  get options(): TreeNode[] {
    return this.data;
  }
  set options(v: TreeNode[] | string | null | undefined) {
    reflectJson(this, 'options', v);
  }

  /** Read `data` (preferred) or `options`, reporting parse failures. */
  private _loadData(): void {
    const { data, source, error } = parseTreeAttr(this, ['data', 'options']);
    this._view.setData(data);
    if (error) {
      this.dispatchEvent(new CustomEvent('e-error', { detail: { error, source }, bubbles: true }));
    }
  }

  private readonly _onClick = (e: Event): void => {
    if (this._disabled) return;
    this._view.handleClick(e);
  };

  private readonly _onKeydown = (e: Event): void => {
    if (this._disabled) return;
    this._view.handleKeydown(e as KeyboardEvent);
  };

  private _selectValue(v: string): void {
    if (this._disabled) return;
    this._value = v;
    this.internals.setFormValue(v);
    this.setAttribute('value', v);
    this._syncValidity();
    this.dispatchEvent(new CustomEvent('e-change', { detail: { value: v }, bubbles: true }));
  }

  override get value(): string {
    return this._value;
  }
  override set value(v: string) {
    this.setAttribute('value', v ?? '');
  }

  protected serialize(v: string): string {
    return v ?? '';
  }
  protected parse(s: string): string {
    return s;
  }

  private _syncValidity(): void {
    const tree = this.querySelector<HTMLElement>('[role="tree"]') ?? undefined;
    tree?.setAttribute('aria-required', String(this.hasAttribute('required')));
    this.applyRequiredValidity(!!this._value, tree, t(this, 'requiredSelect'));
  }
}

define('e-tree-select', ETreeSelect);
