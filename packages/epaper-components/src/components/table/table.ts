import {
  addCleanup,
  boolAttr,
  define,
  EpaperElement,
  patchAttr,
  patchBoolAttr,
  patchText,
  runCleanups,
  upgradeProps,
} from '../../core/dom';
import { formatDate, formatNumber, type NumberFormatOptions } from '../../core/format';
import { reflectJson } from '../../core/json-prop';
import { iconSvg } from '../../core/icons';
import { label as labelOf, t } from '../../core/i18n';

type CellFormat = 'number' | 'currency' | 'date';

/** Column definition of an `<e-table>`. */
export interface ColumnDef {
  key: string;
  title: string;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  width?: string;
  /** Renders the cell value through `core/format`; omit for the raw string. */
  format?: CellFormat;
  /** ISO 4217 code, required for `format: 'currency'`. */
  currency?: string;
  /** Fixed fraction digits for `format: 'number' | 'currency'`. */
  precision?: number;
  /** `'status'` mirrors the cell value onto `data-status` for a CSS-only cue. */
  type?: 'status';
}

type Row = Record<string, unknown>;

/** One rendered row, kept across `data` updates and addressed by its row key. */
interface RowEntry {
  tr: HTMLTableRowElement;
  cb: HTMLInputElement | null;
  cells: HTMLTableCellElement[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Status vocabulary, deliberately identical to `e-status-board` so a table
 * cell and a KPI cell carry the same token — and the same CSS cue.
 */
type CellStatus = 'ok' | 'warning' | 'critical' | 'offline' | 'neutral';

const statusToken = (v: unknown): CellStatus => {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (t === 'ok' || t === 'warning' || t === 'critical' || t === 'offline') return t;
  return 'neutral';
};

/**
 * Copy the optional presentation fields across, each only when it is actually
 * well-formed. Split out of `sanitizeColumn` so neither half carries the whole
 * validation chain on its own.
 */
const applyColumnOptions = (def: ColumnDef, c: Record<string, unknown>): void => {
  if (typeof c['width'] === 'string') def.width = c['width'];
  const format = c['format'];
  if (format === 'number' || format === 'currency' || format === 'date') def.format = format;
  if (typeof c['currency'] === 'string' && c['currency'] !== '') def.currency = c['currency'];
  const precision = c['precision'];
  if (typeof precision === 'number' && Number.isInteger(precision) && precision >= 0) {
    def.precision = Math.min(20, precision);
  }
  if (c['type'] === 'status') def.type = 'status';
};

/** One column definition, or `null` when the entry is unusable. */
const sanitizeColumn = (c: unknown): ColumnDef | null => {
  if (!isObject(c)) return null;
  const key = typeof c['key'] === 'string' ? c['key'] : '';
  if (!key) return null;
  const align =
    c['align'] === 'right' || c['align'] === 'center' ? (c['align'] as 'right' | 'center') : 'left';
  const def: ColumnDef = {
    key,
    title: typeof c['title'] === 'string' ? c['title'] : key,
    sortable: c['sortable'] === true,
    align,
  };
  applyColumnOptions(def, c);
  return def;
};

const sanitizeColumns = (raw: unknown): ColumnDef[] =>
  Array.isArray(raw)
    ? raw.map((c) => sanitizeColumn(c)).filter((c): c is ColumnDef => c !== null)
    : [];

const sanitizeRows = (raw: unknown): Row[] => {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject) as Row[];
};

/** Whether two column lists span the same cell grid, so one can be patched into the other. */
const sameGrid = (a: ColumnDef[], b: ColumnDef[]): boolean =>
  a.length === b.length &&
  a.every((col, i) => col.key === b[i].key && col.sortable === b[i].sortable);

const patchAlign = (cell: HTMLTableCellElement, col: ColumnDef): void => {
  const align = col.align ?? 'left';
  if (cell.style.textAlign !== align) cell.style.textAlign = align;
};

type SortDir = 'asc' | 'desc' | 'none';

const SORT_ARIA: Record<SortDir, 'ascending' | 'descending' | 'none'> = {
  asc: 'ascending',
  desc: 'descending',
  none: 'none',
};

const SORT_ICON: Record<SortDir, string> = { asc: 'chevU', desc: 'chevD', none: 'sort' };

/** Cell text for an arbitrary JSON value — objects/arrays get JSON.stringify instead of "[object Object]". */
function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    // JSON.stringify only throws for a circular reference or a BigInt — never
    // for a primitive, which the checks above already ruled out.
    return Array.isArray(v) ? '[array]' : '[object]';
  }
}

/** Coerce a JSON cell value to a finite number, or NaN when it is not one. */
function cellNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return Number.NaN;
}

/**
 * @summary Data grid with header, optional sort, row-selection and keyed row diffing.
 * @since v1.0.1
 *
 * Sort is **static**: clicking the header toggles `none → asc → desc → none`
 * and emits `e-sort`. The component never re-orders rows itself — owners
 * decide whether to re-fetch or sort client-side. This keeps e-paper
 * refreshes deterministic.
 *
 * ### Row diffing
 *
 * A `data` change never rebuilds the table. Rows are matched by key —
 * `row-key` names the column that carries a stable identity, and without it
 * the row index is the key. Matched rows keep their `<tr>`, their cells are
 * patched with `patchText`/`patchAttr`, new rows are inserted, dropped rows
 * removed, and re-ordered rows moved with `insertBefore` rather than
 * recreated. A `columns` change that keeps the same keys in the same order — a
 * new title, width, alignment or format — patches the cells in place too. Only
 * a change to the set of columns, `selectable` or `row-key` — structural and
 * rare — rebuilds the table, because those alter the cell grid itself.
 * The point is the polling case: a panel re-reading `data` every few seconds
 * repaints the cells that actually changed instead of flashing a full GC16.
 *
 * ### Selection
 *
 * `selected` and `e-select` speak row indices. With `row-key` set the selection
 * itself belongs to the records: when `data` is re-sorted, filtered or extended,
 * `selected` is rewritten to the indices the same records now have, without
 * firing `e-select`. Without `row-key` the indices stay where they are.
 *
 * ### Cell status
 *
 * A column may declare `type: 'status'`. Its value is written to the `<td>`
 * as a `data-status` token (`ok | warning | critical | offline | neutral`)
 * while the cell text stays the author's own wording. This was chosen over a
 * row-level `_status` field because the reported gap is per-cell — an
 * industrial dashboard flags one metric in a row, not the whole row — and
 * over any markup-bearing option because rendering HTML from `data` would be
 * an XSS vector. The visual cue is supplied entirely by `components.css`
 * keyed on `[data-status]`; nothing is interpolated into the DOM as markup.
 *
 * @attr {string} columns - JSON array of column definitions: `[{key, title, sortable?, align?, width?, format?, currency?, precision?, type?}]`. The `columns` property takes the array itself (since v2.1.0).
 * @attr {string} data - JSON array of row objects keyed by `column.key`. The `data` property takes the array itself (since v2.1.0).
 * @attr {string} [row-key] - Column key whose value identifies a row across `data` updates, for its DOM node and its selection. Defaults to the row index.
 * @attr {boolean} [selectable] - Renders a leading column of row checkboxes.
 * @attr {string} [selected] - Comma-separated row indices (0-based) that appear selected. Reflects user selection, and follows the records when `row-key` is set.
 * @attr {string} [sort] - Current sort indicator as `key:asc` or `key:desc`. Reflects on header click.
 * @attr {string} [empty-text] - Caption for the empty state. Defaults to the string table's `noData` ("No data").
 * @attr {string} [caption] - Renders a semantic `<caption>` as the table's accessible name.
 * @attr {boolean} [sticky-header] - Pins the header row while the body scrolls. Needs `max-height`. CSS-only.
 * @attr {string} [max-height] - Any CSS length; makes the host scroll vertically at that height.
 *
 * @fires {CustomEvent<{key: string, direction: 'asc'|'desc'|'none'}>} e-sort - Header sort button clicked.
 * @fires {CustomEvent<{value: number[]}>} e-select - Row selection changed. `value` is the new list of selected indices.
 * @fires {CustomEvent<{error: Error, source: 'columns' | 'data'}>} e-error - Fired when `columns` or `data` is not a JSON array. The table falls back to `[]` for it. (since v2.1.0)
 *
 * @example
 * <e-table
 *   columns='[{"key":"name","title":"Name","sortable":true},{"key":"role","title":"Role"}]'
 *   data='[{"name":"Anna","role":"Editor"},{"name":"Ben","role":"Admin"}]'
 *   selectable></e-table>
 *
 * @example
 * <e-table
 *   caption="Line throughput"
 *   row-key="id"
 *   sticky-header
 *   max-height="320px"
 *   columns='[{"key":"id","title":"ID"},{"key":"state","title":"State","type":"status"},{"key":"cost","title":"Cost","format":"currency","currency":"EUR","align":"right"}]'
 *   data='[{"id":"L1","state":"warning","cost":1299.5}]'></e-table>
 */
export class ETable extends EpaperElement {
  static readonly observedAttributes = [
    'columns',
    'data',
    'row-key',
    'selectable',
    'selected',
    'sort',
    'empty-text',
    'caption',
    'max-height',
  ];

  private _wired = false;
  private _columns: ColumnDef[] = [];
  private _rows: Row[] = [];
  private _selected = new Set<number>();
  /** Row keys behind the selection. Only maintained while `row-key` is set. */
  private _selectedKeys = new Set<string>();
  /** Declared indices no row exists for yet, e.g. `selected` authored before `data`. */
  private _pendingSelected: number[] = [];
  /** True while this component rewrites `selected` itself. */
  private _reindexing = false;

  /* Cached DOM refs — null when table has not been built yet. */
  private _table: HTMLTableElement | null = null;
  private _tbody: HTMLTableSectionElement | null = null;
  private _caption: HTMLTableCaptionElement | null = null;
  private _emptyRow: HTMLTableRowElement | null = null;
  private _headerCb: HTMLInputElement | null = null;
  /** Per column: its `<th>` and the element inside it that carries the title. */
  private _headCells: Array<{ th: HTMLTableCellElement; title: HTMLElement }> = [];
  private _sortBtns = new Map<string, HTMLButtonElement>();
  private _sortIcons = new Map<string, HTMLElement>();
  /** Live rows by row key — the identity map that makes updates surgical. */
  private _rowEntries = new Map<string, RowEntry>();
  private _keys: string[] = [];
  private _rowEls: HTMLTableRowElement[] = [];
  private _rowCbs: HTMLInputElement[] = [];

  connectedCallback() {
    if (!this._wired) {
      upgradeProps(this, ['columns', 'data']);
      this._wired = true;
      this._readColumns();
      this._readRows();
      this._readSelected();
      this._build();
    }
    this.addEventListener('click', this._onClick);
    this.addEventListener('change', this._onChange);
    addCleanup(this, () => {
      this.removeEventListener('click', this._onClick);
      this.removeEventListener('change', this._onChange);
    });
  }

  disconnectedCallback() {
    runCleanups(this);
  }

  attributeChangedCallback(name: string) {
    if (!this._wired || this._reindexing) return;
    if (name === 'sort') {
      this._patchSort();
      return;
    }
    if (name === 'selected') {
      this._readSelected();
      this._patchSelected();
      return;
    }
    if (name === 'caption') {
      this._patchCaption();
      return;
    }
    if (name === 'max-height') {
      this._patchLayout();
      return;
    }
    if (name === 'data') {
      // The hot path: diff rows in place, never replace the subtree.
      this._readRows();
      if (this.hasAttribute('row-key')) this._reindexSelected();
      else this._readSelected();
      this._syncRows();
      this._patchSelected();
      return;
    }
    if (name === 'empty-text') {
      if (this._emptyRow) this._syncEmptyRow(boolAttr(this, 'selectable'));
      return;
    }
    if (name === 'columns') {
      this._applyColumns();
      return;
    }
    if (name === 'row-key') {
      this._keys = this._rowKeys();
      this._readSelected();
    }
    // selectable / row-key change the cell grid or the row identity → rebuild.
    this._build();
  }

  /** Patch a presentation-only column change in place; rebuild for another set of columns. */
  private _applyColumns(): void {
    const before = this._columns;
    this._readColumns();
    if (sameGrid(before, this._columns)) {
      this._patchColumns();
      this._syncRows();
    } else {
      this._build();
    }
  }

  /**
   * Rows as objects (since v2.1.0). Assign an array or a JSON string; it is
   * reflected to the `data` attribute. Mutating the returned array does not
   * re-render — assign it again.
   */
  get data(): Row[] {
    return this._wired ? this._rows : sanitizeRows(this._parse('data').value);
  }
  set data(v: Row[] | string | null | undefined) {
    reflectJson(this, 'data', v);
  }

  /** Column definitions as objects (since v2.1.0), reflected to the `columns` attribute like {@link data}. */
  get columns(): ColumnDef[] {
    return this._wired ? this._columns : sanitizeColumns(this._parse('columns').value);
  }
  set columns(v: ColumnDef[] | string | null | undefined) {
    reflectJson(this, 'columns', v);
  }

  /** Parse a JSON-array attribute. An absent or empty one is an empty array, not an error. */
  private _parse(source: 'columns' | 'data'): { value: unknown; error: Error | null } {
    try {
      const value: unknown = JSON.parse(this.getAttribute(source) || '[]');
      if (!Array.isArray(value)) throw new TypeError(`Expected a JSON array in "${source}".`);
      return { value, error: null };
    } catch (err) {
      return { value: [], error: err as Error };
    }
  }

  /** Report a malformed attribute, which would otherwise look like an empty table. */
  private _load(source: 'columns' | 'data'): unknown {
    const { value, error } = this._parse(source);
    if (error) {
      this.dispatchEvent(new CustomEvent('e-error', { detail: { error, source }, bubbles: true }));
    }
    return value;
  }

  private _readColumns(): void {
    this._columns = sanitizeColumns(this._load('columns'));
  }

  private _readRows(): void {
    this._rows = sanitizeRows(this._load('data'));
    this._keys = this._rowKeys();
  }

  private _readSelected(): void {
    const raw = this.getAttribute('selected') || '';
    const set = new Set<number>();
    const pending: number[] = [];
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed === '') continue;
      const n = Number(trimmed);
      if (!Number.isInteger(n) || n < 0) continue;
      if (n < this._rows.length) set.add(n);
      else pending.push(n);
    }
    this._selected = set;
    this._pendingSelected = pending;
    this._rememberKeys();
  }

  private _rememberKeys(): void {
    this._selectedKeys = new Set([...this._selected].map((i) => this._keys[i]));
  }

  /**
   * Move the selection to wherever its records are after a `data` change.
   *
   * A selected record missing from the new rows keeps its key, so clearing the
   * table while it reloads does not lose the selection.
   */
  private _reindexSelected(): void {
    const next = new Set<number>();
    this._keys.forEach((key, i) => {
      if (this._selectedKeys.has(key)) next.add(i);
    });
    for (const n of this._pendingSelected) {
      if (n >= this._rows.length) continue;
      next.add(n);
      this._selectedKeys.add(this._keys[n]);
    }
    this._pendingSelected = this._pendingSelected.filter((n) => n >= this._rows.length);
    this._selected = next;
    this._reindexing = true;
    this._writeSelected([...next, ...this._pendingSelected]);
    this._reindexing = false;
  }

  private _writeSelected(indices: Iterable<number>): void {
    const list = [...indices].sort((a, b) => a - b);
    if (list.length === 0) patchAttr(this, 'selected', null);
    else patchAttr(this, 'selected', list.join(','));
  }

  private _currentSort(): { key: string; dir: 'asc' | 'desc' } | null {
    const raw = this.getAttribute('sort');
    if (!raw) return null;
    const idx = raw.indexOf(':');
    if (idx < 0) return null;
    const key = raw.slice(0, idx);
    const dir = raw.slice(idx + 1);
    if (dir !== 'asc' && dir !== 'desc') return null;
    return { key, dir };
  }

  private readonly _onClick = (e: Event): void => {
    const sortBtn = (e.target as Element).closest<HTMLButtonElement>('[data-sort-key]');
    if (sortBtn && this.contains(sortBtn)) {
      const key = sortBtn.dataset['sortKey'] || '';
      const cur = this._currentSort();
      let next: SortDir;
      if (cur?.key !== key) next = 'asc';
      else if (cur.dir === 'asc') next = 'desc';
      else next = 'none';
      if (next === 'none') patchAttr(this, 'sort', null);
      else patchAttr(this, 'sort', `${key}:${next}`);
      this.dispatchEvent(
        new CustomEvent('e-sort', { detail: { key, direction: next }, bubbles: true }),
      );
    }
  };

  private readonly _onChange = (e: Event): void => {
    const target = e.target as HTMLInputElement;
    if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') return;
    if (!this.contains(target)) return;
    const idxRaw = target.dataset['rowIndex'];
    if (idxRaw == null) {
      if (target.checked) {
        for (let i = 0; i < this._rows.length; i++) this._selected.add(i);
      } else {
        this._selected.clear();
      }
    } else {
      const idx = Number(idxRaw);
      if (target.checked) this._selected.add(idx);
      else this._selected.delete(idx);
    }
    // Update selected attribute (triggers attributeChangedCallback → _patchSelected).
    // Do NOT call _build/_render directly to avoid double-rebuild.
    this._writeSelected(this._selected);
    this.dispatchEvent(
      new CustomEvent('e-select', {
        detail: { value: [...this._selected].sort((a, b) => a - b) },
        bubbles: true,
      }),
    );
  };

  /** Surgical: only touches the two affected sort buttons' aria-sort + icon. */
  private _patchSort(): void {
    if (!this._table) return;
    const sort = this._currentSort();
    for (const [key, btn] of this._sortBtns) {
      const dir: SortDir = sort?.key === key ? sort.dir : 'none';
      this._patchSortButton(key, btn, dir);
    }
  }

  private _patchSortButton(key: string, btn: HTMLButtonElement, dir: SortDir): void {
    btn.closest('th')?.setAttribute('aria-sort', SORT_ARIA[dir]);
    const icon = this._sortIcons.get(key);
    if (!icon) return;
    icon.innerHTML = iconSvg(SORT_ICON[dir], 12);
  }

  /** Surgical: only toggles data-selected + checkbox state on affected rows. */
  private _patchSelected(): void {
    if (!this._table) return;
    const allSelected = this._rows.length > 0 && this._selected.size === this._rows.length;
    const someSelected = this._selected.size > 0 && !allSelected;
    if (this._headerCb) {
      this._headerCb.checked = allSelected;
      this._headerCb.indeterminate = someSelected;
    }
    for (let i = 0; i < this._rowEls.length; i++) {
      const sel = this._selected.has(i);
      patchBoolAttr(this._rowEls[i], 'data-selected', sel);
      const cb = this._rowCbs[i];
      if (cb && cb.checked !== sel) cb.checked = sel;
    }
  }

  /** Renders/updates/removes the semantic `<caption>` in place. */
  private _patchCaption(): void {
    if (!this._table) return;
    const text = this.getAttribute('caption');
    if (text != null && text !== '') {
      if (!this._caption) {
        const cap = document.createElement('caption');
        cap.className = 'ink-table__caption';
        this._table.insertBefore(cap, this._table.firstChild);
        this._caption = cap;
      }
      patchText(this._caption, text);
    } else if (this._caption) {
      this._caption.remove();
      this._caption = null;
    }
  }

  /**
   * `max-height` is handed to CSS as a custom property; the scroll box and the
   * sticky header itself live entirely in `components.css`.
   */
  private _patchLayout(): void {
    const raw = (this.getAttribute('max-height') || '').trim();
    const cur = this.style.getPropertyValue('--ink-table-max-height');
    if (raw !== '') {
      if (cur !== raw) this.style.setProperty('--ink-table-max-height', raw);
    } else if (cur !== '') {
      this.style.removeProperty('--ink-table-max-height');
    }
  }

  private _buildHeaderCheckboxCell(): HTMLTableCellElement {
    const th = document.createElement('th');
    th.className = 'ink-table__check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'ink-table__cb';
    cb.setAttribute('aria-label', t(this, 'selectAllRows'));
    th.appendChild(cb);
    this._headerCb = cb;
    return th;
  }

  private _buildHeaderCell(
    col: ColumnDef,
    sort: { key: string; dir: 'asc' | 'desc' } | null,
  ): HTMLTableCellElement {
    const th = document.createElement('th');
    th.dataset['key'] = col.key;
    if (!col.sortable) {
      this._headCells.push({ th, title: th });
      return th;
    }

    const dir: SortDir = sort?.key === col.key ? sort.dir : 'none';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ink-table__sort';
    btn.dataset['sortKey'] = col.key;
    th.setAttribute('aria-sort', SORT_ARIA[dir]);
    const label = document.createElement('span');
    this._headCells.push({ th, title: label });
    btn.appendChild(label);
    const icon = document.createElement('span');
    icon.className = 'ink-table__sort-icon';
    icon.innerHTML = iconSvg(SORT_ICON[dir], 12);
    btn.appendChild(icon);
    th.appendChild(btn);
    this._sortBtns.set(col.key, btn);
    this._sortIcons.set(col.key, icon);
    return th;
  }

  /** Stable identity per row: the `row-key` column value, else the index. */
  private _rowKeys(): string[] {
    const keyCol = this.getAttribute('row-key');
    const seen = new Set<string>();
    const keys: string[] = [];
    for (let i = 0; i < this._rows.length; i++) {
      let key = `i:${i}`;
      if (keyCol) {
        const v = this._rows[i][keyCol];
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          key = `k:${String(v)}`;
        }
      }
      // A duplicate key would collapse two rows onto one `<tr>`; disambiguate,
      // re-checking the disambiguated form itself — an authored value can
      // collide with it (e.g. keys "a" and "a#2" both present), so keep
      // bumping the suffix until it lands on something nothing else has used.
      if (seen.has(key)) {
        let suffix = i;
        let candidate = `${key}#${suffix}`;
        while (seen.has(candidate)) {
          suffix++;
          candidate = `${key}#${suffix}`;
        }
        key = candidate;
      }
      seen.add(key);
      keys.push(key);
    }
    return keys;
  }

  /** Formats one cell. Without `format` the raw string is returned unchanged. */
  private _cellValue(col: ColumnDef, raw: unknown): string {
    const text = cellText(raw);
    if (!col.format || text === '') return text;
    if (col.format === 'date') {
      if (typeof raw !== 'string' && typeof raw !== 'number') return text;
      return formatDate(this, raw) || text;
    }
    const num = cellNumber(raw);
    if (!Number.isFinite(num)) return text;
    const opts: NumberFormatOptions = {};
    if (col.format === 'currency' && col.currency) opts.currency = col.currency;
    if (col.precision != null) opts.precision = col.precision;
    return formatNumber(this, num, opts) || text;
  }

  /** Creates the DOM for one row. Cell *content* is filled by `_patchRow`. */
  private _makeRow(selectable: boolean): RowEntry {
    const tr = document.createElement('tr');
    let cb: HTMLInputElement | null = null;
    if (selectable) {
      const td = document.createElement('td');
      td.className = 'ink-table__check';
      cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'ink-table__cb';
      td.appendChild(cb);
      tr.appendChild(td);
    }
    const cells: HTMLTableCellElement[] = [];
    for (const col of this._columns) {
      const td = document.createElement('td');
      ETable._patchCell(td, col);
      tr.appendChild(td);
      cells.push(td);
    }
    return { tr, cb, cells };
  }

  /** The parts of a body cell that follow its column rather than its value. */
  private static _patchCell(td: HTMLTableCellElement, col: ColumnDef): void {
    patchAlign(td, col);
    const status = col.type === 'status';
    if (td.classList.contains('ink-table__status') !== status) {
      td.classList.toggle('ink-table__status', status);
      if (!status) patchAttr(td, 'data-status', null);
    }
  }

  /** Carry a column change that keeps the grid into the cells already on screen. */
  private _patchColumns(): void {
    this._columns.forEach((col, i) => {
      const { th, title } = this._headCells[i];
      patchAlign(th, col);
      const width = col.width ?? '';
      if (th.style.width !== width) th.style.width = width;
      patchText(title, col.title);
      for (const entry of this._rowEntries.values()) ETable._patchCell(entry.cells[i], col);
    });
  }

  /** Surgical: patches only the cells whose rendered value actually changed. */
  private _patchRow(entry: RowEntry, row: Row, index: number): void {
    if (entry.cb) {
      patchAttr(entry.cb, 'data-row-index', String(index));
      patchAttr(entry.cb, 'aria-label', t(this, 'selectRow', { index: index + 1 }));
    }
    for (let c = 0; c < this._columns.length; c++) {
      const col = this._columns[c];
      const td = entry.cells[c];
      const raw = row[col.key];
      if (col.type === 'status') patchAttr(td, 'data-status', statusToken(raw));
      patchText(td, this._cellValue(col, raw));
    }
  }

  /** Creates the empty-state row once, then only patches its text/colspan. */
  private _syncEmptyRow(selectable: boolean): void {
    const tbody = this._tbody;
    if (!tbody) return;
    if (!this._emptyRow) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.className = 'ink-table__empty';
      tr.appendChild(td);
      tbody.appendChild(tr);
      this._emptyRow = tr;
    }
    const td = this._emptyRow.firstElementChild as HTMLTableCellElement;
    // colSpan is clamped to >= 1 by the IDL, so a column-less table shows 1.
    const span = Math.max(1, this._columns.length + (selectable ? 1 : 0));
    if (td.colSpan !== span) td.colSpan = span;
    patchText(td, labelOf(this, 'empty-text', 'noData'));
  }

  /**
   * Keyed diff of `_rows` against the live `<tr>` set. Matched rows keep their
   * nodes, missing rows are removed, new rows created, and order is repaired
   * with `insertBefore` — no `replaceChildren` on the update path.
   */
  private _syncRows(): void {
    const tbody = this._tbody;
    if (!tbody) return;
    const selectable = boolAttr(this, 'selectable');
    const keys = this._keys;
    const live = new Set(keys);

    for (const [key, entry] of this._rowEntries) {
      if (!live.has(key)) {
        entry.tr.remove();
        this._rowEntries.delete(key);
      }
    }

    this._rowEls = [];
    this._rowCbs = [];

    if (this._rows.length === 0) {
      this._syncEmptyRow(selectable);
      return;
    }
    if (this._emptyRow) {
      this._emptyRow.remove();
      this._emptyRow = null;
    }

    for (let i = 0; i < this._rows.length; i++) {
      const key = keys[i];
      let entry = this._rowEntries.get(key);
      if (!entry) {
        entry = this._makeRow(selectable);
        this._rowEntries.set(key, entry);
      }
      this._patchRow(entry, this._rows[i], i);
      const current = tbody.children[i] ?? null;
      if (current !== entry.tr) tbody.insertBefore(entry.tr, current);
      this._rowEls.push(entry.tr);
      if (entry.cb) this._rowCbs.push(entry.cb);
    }
  }

  /** Full rebuild — only for a new set of columns, selectable, row-key and first render. */
  private _build(): void {
    const selectable = boolAttr(this, 'selectable');
    const sort = this._currentSort();

    this._sortBtns = new Map();
    this._sortIcons = new Map();
    this._rowEntries = new Map();
    this._rowEls = [];
    this._rowCbs = [];
    this._headerCb = null;
    this._headCells = [];
    this._caption = null;
    this._emptyRow = null;

    const table = document.createElement('table');
    table.className = 'ink-table';

    // Header
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    if (selectable) headRow.appendChild(this._buildHeaderCheckboxCell());
    for (const col of this._columns) {
      headRow.appendChild(this._buildHeaderCell(col, sort));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    // Body — populated through the same keyed path the update path uses.
    const tbody = document.createElement('tbody');
    table.appendChild(tbody);

    this._table = table;
    this._tbody = tbody;
    this._patchColumns();
    this._patchCaption();
    this._syncRows();
    this._patchSelected();
    this._patchLayout();
    this.replaceChildren(table);
  }
}

define('e-table', ETable);
