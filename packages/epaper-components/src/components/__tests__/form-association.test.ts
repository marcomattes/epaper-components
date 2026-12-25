// Smoke tests for the form-association migration. Each interactive form
// component must round-trip through `new FormData(form)` when given a `name`.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';

beforeAll(async () => {
  await import('../input/input');
  await import('../textarea/textarea');
  await import('../checkbox/checkbox');
  await import('../toggle/toggle');
  await import('../select/select');
  await import('../radio-group/radio-group');
  await import('../checkbox-group/checkbox-group');
  await import('../date-picker/date-picker');
  await import('../time-picker/time-picker');
  await import('../cascader/cascader');
  await import('../tree-select/tree-select');
  await import('../button/button');
  await import('../upload/upload');
  await import('../input-number/input-number');
  await import('../form/form');
  await import('../rating/rating');
  await import('../slider/slider');
  await import('../pin-input/pin-input');
  await import('../signature/signature');
  await import('../keypad/keypad');
});

const mount = (html: string): HTMLFormElement => {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  return wrap.querySelector('form')!;
};

describe('form association', () => {
  it('e-input value round-trips through FormData', () => {
    const form = mount(`<form><e-input name="a" value="hello"></e-input></form>`);
    const fd = new FormData(form);
    expect(fd.get('a')).toBe('hello');
  });

  it('e-textarea value round-trips through FormData', () => {
    const form = mount(`<form><e-textarea name="t" value="line"></e-textarea></form>`);
    expect(new FormData(form).get('t')).toBe('line');
  });

  it('e-checkbox submits its value when checked, omits when not', () => {
    const form = mount(
      `<form>
        <e-checkbox name="c1" checked></e-checkbox>
        <e-checkbox name="c2"></e-checkbox>
       </form>`,
    );
    const fd = new FormData(form);
    expect(fd.get('c1')).toBe('on');
    expect(fd.get('c2')).toBeNull();
  });

  it('e-toggle submits its value when checked', () => {
    const form = mount(`<form><e-toggle name="t" checked></e-toggle></form>`);
    expect(new FormData(form).get('t')).toBe('on');
  });

  it('e-select submits its current value', () => {
    const form = mount(
      `<form>
        <e-select name="s" value="b">
          <e-option value="a" label="A"></e-option>
          <e-option value="b" label="B"></e-option>
        </e-select>
       </form>`,
    );
    expect(new FormData(form).get('s')).toBe('b');
  });

  it('e-radio-group submits its current value', () => {
    const form = mount(
      `<form>
        <e-radio-group name="r" value="x">
          <e-radio value="x" label="X"></e-radio>
          <e-radio value="y" label="Y"></e-radio>
        </e-radio-group>
       </form>`,
    );
    expect(new FormData(form).get('r')).toBe('x');
  });

  it('e-checkbox-group submits one entry per selected option', () => {
    const form = mount(
      `<form>
        <e-checkbox-group name="g" value="a,b">
          <e-cbox-option value="a" label="A"></e-cbox-option>
          <e-cbox-option value="b" label="B"></e-cbox-option>
          <e-cbox-option value="c" label="C"></e-cbox-option>
        </e-checkbox-group>
       </form>`,
    );
    const fd = new FormData(form);
    expect(fd.getAll('g')).toEqual(['a', 'b']);
  });

  it('e-date-picker submits its YYYY-MM-DD value', () => {
    const form = mount(`<form><e-date-picker name="d" value="2026-04-26"></e-date-picker></form>`);
    expect(new FormData(form).get('d')).toBe('2026-04-26');
  });

  it('e-time-picker submits its HH:MM value', () => {
    const form = mount(`<form><e-time-picker name="t" value="09:30"></e-time-picker></form>`);
    expect(new FormData(form).get('t')).toBe('09:30');
  });

  it('e-cascader submits the path joined by ","', () => {
    const opts = JSON.stringify([
      { value: 'eu', label: 'Europe', children: [{ value: 'de', label: 'DE' }] },
    ]);
    const form = mount(
      `<form><e-cascader name="loc" options='${opts}' value="eu,de"></e-cascader></form>`,
    );
    expect(new FormData(form).get('loc')).toBe('eu,de');
  });

  it('e-tree-select submits its selected node value', () => {
    const data = JSON.stringify([{ value: 'a', label: 'A' }]);
    const form = mount(
      `<form><e-tree-select name="n" data='${data}' value="a"></e-tree-select></form>`,
    );
    expect(new FormData(form).get('n')).toBe('a');
  });

  it('form reset restores the default value', () => {
    const form = mount(`<form><e-input name="i" default-value="abc" value="xyz"></e-input></form>`);
    const input = form.querySelector('e-input') as HTMLElement & { value: string };
    expect(new FormData(form).get('i')).toBe('xyz');
    form.reset();
    expect(input.value).toBe('abc');
  });

  it('e-checkbox-group resets to default-value', () => {
    const form = mount(
      `<form>
        <e-checkbox-group name="g" default-value="a" value="a,b,c">
          <e-cbox-option value="a" label="A"></e-cbox-option>
          <e-cbox-option value="b" label="B"></e-cbox-option>
          <e-cbox-option value="c" label="C"></e-cbox-option>
        </e-checkbox-group>
       </form>`,
    );
    const group = form.querySelector('e-checkbox-group') as HTMLElement & {
      value: string;
    };
    expect(group.value).toBe('a,b,c');
    form.reset();
    expect(group.value).toBe('a');
    const inputs = [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(inputs[0].checked).toBe(true);
    expect(inputs[1].checked).toBe(false);
    expect(inputs[2].checked).toBe(false);
  });

  it('e-button type="submit" triggers a submit event on the surrounding form', () => {
    const form = mount(`<form><e-button type="submit">Go</e-button></form>`);
    let submitted = 0;
    form.addEventListener('submit', (e) => {
      submitted++;
      e.preventDefault();
    });
    const btn = form.querySelector('e-button')!.firstElementChild as HTMLButtonElement;
    btn.click();
    expect(submitted).toBe(1);
  });

  it('e-button type="reset" triggers formResetCallback on form controls', async () => {
    const form = mount(
      `<form>
        <e-input name="x" default-value="abc" value="xyz"></e-input>
        <e-button type="reset">Reset</e-button>
       </form>`,
    );
    const input = form.querySelector('e-input') as HTMLElement & { value: string };
    expect(input.value).toBe('xyz');
    const btn = form.querySelector('e-button')!.firstElementChild as HTMLButtonElement;
    btn.click();
    // A native reset queues `formResetCallback` as a custom element reaction.
    await settle();
    expect(input.value).toBe('abc');
  });

  it('form reset clears a previously-surfaced validation error', async () => {
    const form = mount(
      `<form>
        <e-input name="x" required default-value="ok"></e-input>
        <e-button type="reset">Reset</e-button>
       </form>`,
    );
    const host = form.querySelector('e-input') as HTMLElement;
    const inner = host.querySelector('input')!;
    // Empty the value and blur to surface the required violation.
    inner.value = '';
    inner.dispatchEvent(new Event('input', { bubbles: true }));
    host.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(inner.getAttribute('aria-invalid')).toBe('true');

    const btn = form.querySelector('e-button')!.firstElementChild as HTMLButtonElement;
    btn.click();
    await settle();

    expect((host as unknown as { value: string }).value).toBe('ok');
    expect(inner.getAttribute('aria-invalid')).not.toBe('true');
  });

  it('e-button default type does not submit the form', () => {
    const form = mount(`<form><e-button>Plain</e-button></form>`);
    let submitted = 0;
    form.addEventListener('submit', (e) => {
      submitted++;
      e.preventDefault();
    });
    const btn = form.querySelector('e-button')!.firstElementChild as HTMLButtonElement;
    btn.click();
    expect(submitted).toBe(0);
  });

  it('e-button disabled suppresses submit', () => {
    const form = mount(`<form><e-button type="submit" disabled>Go</e-button></form>`);
    let submitted = 0;
    form.addEventListener('submit', (e) => {
      submitted++;
      e.preventDefault();
    });
    const btn = form.querySelector('e-button')!.firstElementChild as HTMLButtonElement;
    btn.click();
    expect(submitted).toBe(0);
  });

  it('e-upload submits a single File when not multiple', () => {
    const form = mount(`<form><e-upload name="f"></e-upload></form>`);
    const upload = form.querySelector('e-upload') as HTMLElement & { value: File[] };
    const file = new File(['hello'], 'a.txt', { type: 'text/plain' });
    upload.value = [file];
    const got = new FormData(form).get('f');
    expect(got).toBeInstanceOf(File);
    expect((got as File).name).toBe('a.txt');
  });

  it('e-upload submits multiple Files in multi-mode', () => {
    const form = mount(`<form><e-upload name="f" multiple></e-upload></form>`);
    const upload = form.querySelector('e-upload') as HTMLElement & { value: File[] };
    upload.value = [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')];
    const got = new FormData(form).getAll('f');
    expect(got).toHaveLength(2);
    expect((got[0] as File).name).toBe('a.txt');
    expect((got[1] as File).name).toBe('b.txt');
  });

  it('e-upload form reset clears the file list', () => {
    const form = mount(`<form><e-upload name="f" multiple></e-upload></form>`);
    const upload = form.querySelector('e-upload') as HTMLElement & { value: File[] };
    upload.value = [new File(['a'], 'a.txt')];
    expect(upload.value).toHaveLength(1);
    form.reset();
    expect(upload.value).toHaveLength(0);
    expect(new FormData(form).get('f')).toBeNull();
    const list = upload.querySelector('.ink-upload__list') as HTMLElement;
    expect(list.hidden).toBe(true);
  });

  it('e-upload max-files refuses the surplus without blocking the form', () => {
    const form = mount(`<form><e-upload name="f" multiple max-files="1"></e-upload></form>`);
    const upload = form.querySelector('e-upload') as HTMLElement & {
      value: File[];
      checkValidity(): boolean;
    };
    // Programmatic value-set bypasses validation by design (mirrors the way
    // <input> handles it). Use the internal handler to simulate a drop.
    const drop = upload.querySelector('.ink-upload') as HTMLElement;
    const dt = new DataTransfer();
    dt.items.add(new File(['a'], 'a.txt'));
    dt.items.add(new File(['b'], 'b.txt'));
    drop.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    // Nothing was taken over, so nothing the form holds is invalid.
    expect(upload.value).toEqual([]);
    expect(upload.checkValidity()).toBe(true);
    expect(upload.querySelector('.ink-error')!.checkVisibility()).toBe(true);
  });

  it('e-input-number value round-trips through FormData', () => {
    const form = mount(`<form><e-input-number name="n" value="7"></e-input-number></form>`);
    expect(new FormData(form).get('n')).toBe('7');
  });

  it('e-input-number reflects step-button changes into FormData', () => {
    const form = mount(
      `<form><e-input-number name="n" value="3" step="1"></e-input-number></form>`,
    );
    const num = form.querySelector('e-input-number')!;
    const inc = num.querySelector<HTMLButtonElement>('[data-step="1"]')!;
    inc.click();
    expect(new FormData(form).get('n')).toBe('4');
  });

  it('e-input-number resets to default-value', () => {
    const form = mount(
      `<form><e-input-number name="n" default-value="2" value="9"></e-input-number></form>`,
    );
    const num = form.querySelector('e-input-number') as HTMLElement & { value: string };
    expect(new FormData(form).get('n')).toBe('9');
    form.reset();
    expect(num.value).toBe('2');
    expect(new FormData(form).get('n')).toBe('2');
  });

  it('e-input error attribute marks the control invalid via ElementInternals', () => {
    const form = mount(`<form><e-input name="i" error error-message="Required"></e-input></form>`);
    const inp = form.querySelector('e-input') as HTMLElement & {
      checkValidity(): boolean;
      validationMessage: string;
    };
    expect(inp.checkValidity()).toBe(false);
    expect(form.checkValidity()).toBe(false);
    expect(inp.validationMessage).toBe('Required');
    inp.removeAttribute('error');
    expect(inp.checkValidity()).toBe(true);
    expect(form.checkValidity()).toBe(true);
  });

  it('e-textarea error attribute marks the control invalid via ElementInternals', () => {
    const form = mount(`<form><e-textarea name="t" error></e-textarea></form>`);
    const ta = form.querySelector('e-textarea') as HTMLElement & {
      checkValidity(): boolean;
    };
    expect(ta.checkValidity()).toBe(false);
    expect(form.checkValidity()).toBe(false);
    ta.removeAttribute('error');
    expect(ta.checkValidity()).toBe(true);
  });

  it('e-textarea resets to default-value and dispatches e-change', () => {
    const form = mount(
      `<form><e-textarea name="t" default-value="orig" value="changed"></e-textarea></form>`,
    );
    const ta = form.querySelector('e-textarea') as HTMLElement & { value: string };
    let changes = 0;
    ta.addEventListener('e-change', () => changes++);
    const native = ta.querySelector('textarea')!;
    native.value = 'edited';
    native.dispatchEvent(new Event('change', { bubbles: true }));
    expect(changes).toBe(1);
    expect(ta.value).toBe('edited');
    form.reset();
    expect(ta.value).toBe('orig');
    expect(new FormData(form).get('t')).toBe('orig');
  });

  it('e-cascader resets to default-value', () => {
    const opts = JSON.stringify([
      {
        value: 'eu',
        label: 'Europe',
        children: [
          { value: 'de', label: 'DE' },
          { value: 'fr', label: 'FR' },
        ],
      },
    ]);
    const form = mount(
      `<form><e-cascader name="loc" options='${opts}' default-value="eu,de" value="eu,fr"></e-cascader></form>`,
    );
    const casc = form.querySelector('e-cascader') as HTMLElement & { value: string };
    expect(casc.value).toBe('eu,fr');
    form.reset();
    expect(casc.value).toBe('eu,de');
    expect(new FormData(form).get('loc')).toBe('eu,de');
  });

  it('e-tree-select resets to default-value', () => {
    const data = JSON.stringify([
      { value: 'a', label: 'A', children: [{ value: 'a1', label: 'A1' }] },
    ]);
    const form = mount(
      `<form><e-tree-select name="n" data='${data}' default-value="a" value="a1"></e-tree-select></form>`,
    );
    const tree = form.querySelector('e-tree-select') as HTMLElement & { value: string };
    expect(tree.value).toBe('a1');
    form.reset();
    expect(tree.value).toBe('a');
    expect(new FormData(form).get('n')).toBe('a');
  });

  it('e-date-picker resets to default-value and patches the trigger', () => {
    const form = mount(
      `<form><e-date-picker name="d" default-value="2026-01-15" value="2026-04-26"></e-date-picker></form>`,
    );
    const dp = form.querySelector('e-date-picker') as HTMLElement & { value: string };
    expect(dp.value).toBe('2026-04-26');
    form.reset();
    expect(dp.value).toBe('2026-01-15');
    expect(new FormData(form).get('d')).toBe('2026-01-15');
    const trigger = dp.querySelector('.ink-datepicker__trigger span')!;
    expect(trigger.textContent).toBe('2026-01-15');
  });

  it('e-time-picker resets to default-value and patches the cells', () => {
    const form = mount(
      `<form><e-time-picker name="t" default-value="06:15" value="22:45"></e-time-picker></form>`,
    );
    const tp = form.querySelector('e-time-picker') as HTMLElement & { value: string };
    expect(tp.value).toBe('22:45');
    form.reset();
    expect(tp.value).toBe('06:15');
    expect(new FormData(form).get('t')).toBe('06:15');
    const cells = tp.querySelectorAll('.ink-timepicker__cell');
    expect(cells[0].textContent).toBe('06');
    expect(cells[1].textContent).toBe('15');
  });

  it('formStateRestoreCallback rehydrates a string control', () => {
    const form = mount(`<form><e-input name="i"></e-input></form>`);
    const inp = form.querySelector('e-input') as HTMLElement & {
      value: string;
      formStateRestoreCallback(s: unknown): void;
    };
    inp.formStateRestoreCallback('restored');
    expect(inp.value).toBe('restored');
    expect(new FormData(form).get('i')).toBe('restored');
  });

  it('formStateRestoreCallback rehydrates a checkbox-group from FormData', () => {
    const form = mount(
      `<form>
        <e-checkbox-group name="g">
          <e-cbox-option value="a" label="A"></e-cbox-option>
          <e-cbox-option value="b" label="B"></e-cbox-option>
          <e-cbox-option value="c" label="C"></e-cbox-option>
        </e-checkbox-group>
       </form>`,
    );
    const grp = form.querySelector('e-checkbox-group') as HTMLElement & {
      value: string;
      formStateRestoreCallback(s: unknown): void;
    };
    const fd = new FormData();
    fd.append('g', 'a');
    fd.append('g', 'c');
    grp.formStateRestoreCallback(fd);
    expect(grp.value).toBe('a,c');
    expect(new FormData(form).getAll('g')).toEqual(['a', 'c']);
  });

  it('formStateRestoreCallback rehydrates an upload from FormData', () => {
    const form = mount(`<form><e-upload name="f" multiple></e-upload></form>`);
    const up = form.querySelector('e-upload') as HTMLElement & {
      value: File[];
      formStateRestoreCallback(s: unknown): void;
    };
    const fd = new FormData();
    fd.append('f', new File(['a'], 'a.txt'));
    fd.append('f', new File(['b'], 'b.txt'));
    up.formStateRestoreCallback(fd);
    expect(up.value).toHaveLength(2);
    expect(up.value[0].name).toBe('a.txt');
  });

  it('formStateRestoreCallback rehydrates a single-file upload from File', () => {
    const form = mount(`<form><e-upload name="f"></e-upload></form>`);
    const up = form.querySelector('e-upload') as HTMLElement & {
      value: File[];
      formStateRestoreCallback(s: unknown): void;
    };
    up.formStateRestoreCallback(new File(['x'], 'x.txt'));
    expect(up.value).toHaveLength(1);
    expect(up.value[0].name).toBe('x.txt');
  });

  const requiredCases: Array<{
    name: string;
    html: string;
    satisfy: (control: HTMLElement) => void;
  }> = [
    {
      name: 'e-input',
      html: '<e-input name="v" required></e-input>',
      satisfy: (el) => el.setAttribute('value', 'Ada'),
    },
    {
      name: 'e-textarea',
      html: '<e-textarea name="v" required></e-textarea>',
      satisfy: (el) => el.setAttribute('value', 'Notes'),
    },
    {
      name: 'e-checkbox',
      html: '<e-checkbox name="v" required></e-checkbox>',
      satisfy: (el) => el.setAttribute('checked', ''),
    },
    {
      name: 'e-toggle',
      html: '<e-toggle name="v" required></e-toggle>',
      satisfy: (el) => el.setAttribute('checked', ''),
    },
    {
      name: 'e-select',
      html: '<e-select name="v" required><e-option value="a" label="A"></e-option></e-select>',
      satisfy: (el) => el.setAttribute('value', 'a'),
    },
    {
      name: 'e-radio-group',
      html: '<e-radio-group name="v" required><e-radio value="a" label="A"></e-radio></e-radio-group>',
      satisfy: (el) => el.setAttribute('value', 'a'),
    },
    {
      name: 'e-checkbox-group',
      html: '<e-checkbox-group name="v" required><e-cbox-option value="a" label="A"></e-cbox-option></e-checkbox-group>',
      satisfy: (el) => el.setAttribute('value', 'a'),
    },
    {
      name: 'e-input-number',
      html: '<e-input-number name="v" required></e-input-number>',
      satisfy: (el) => el.setAttribute('value', '1'),
    },
    {
      name: 'e-date-picker',
      html: '<e-date-picker name="v" required></e-date-picker>',
      satisfy: (el) => el.setAttribute('value', '2026-08-17'),
    },
    {
      name: 'e-cascader',
      html: '<e-cascader name="v" required data=\'[{"value":"a","label":"A"}]\'></e-cascader>',
      satisfy: (el) => el.setAttribute('value', 'a'),
    },
    {
      name: 'e-tree-select',
      html: '<e-tree-select name="v" required data=\'[{"value":"a","label":"A"}]\'></e-tree-select>',
      satisfy: (el) => el.setAttribute('value', 'a'),
    },
    {
      name: 'e-upload',
      html: '<e-upload name="v" required></e-upload>',
      satisfy: (el) => {
        (el as HTMLElement & { value: File[] }).value = [new File(['a'], 'a.txt')];
      },
    },
  ];

  for (const testCase of requiredCases) {
    it(`${testCase.name} mirrors required through ElementInternals`, () => {
      const form = mount(`<form>${testCase.html}</form>`);
      const control = form.firstElementChild as HTMLElement & { checkValidity(): boolean };
      expect(control.checkValidity()).toBe(false);
      expect(form.checkValidity()).toBe(false);
      testCase.satisfy(control);
      expect(control.checkValidity()).toBe(true);
      expect(form.checkValidity()).toBe(true);
    });
  }

  it('e-time-picker has a valid required default of 00:00', () => {
    const form = mount('<form><e-time-picker name="v" required></e-time-picker></form>');
    const control = form.firstElementChild as HTMLElement & {
      value: string;
      checkValidity(): boolean;
    };
    expect(control.value).toBe('00:00');
    expect(control.checkValidity()).toBe(true);
  });

  it('e-input-number mirrors native range constraints', () => {
    const form = mount('<form><e-input-number name="v" value="2" min="3"></e-input-number></form>');
    const control = form.firstElementChild as HTMLElement & { checkValidity(): boolean };
    expect(control.checkValidity()).toBe(false);
    control.setAttribute('value', '3');
    expect(control.checkValidity()).toBe(true);
  });

  it('e-input-number treats empty min/max attributes as unbounded, not zero', () => {
    // Regression: Storybook (and any templating that always renders min/max
    // attributes) sets min="" and max="" when no bound is configured.
    // Number('') is 0, which used to be mistaken for a real bound of 0.
    const form = mount(
      '<form><e-input-number name="v" value="5" min="" max="" step="1"></e-input-number></form>',
    );
    const control = form.firstElementChild as HTMLElement;
    const input = control.querySelector('input')!;
    expect(input.hasAttribute('min')).toBe(false);
    expect(input.hasAttribute('max')).toBe(false);

    const inc = control.querySelector<HTMLButtonElement>('[data-step="1"]')!;
    inc.click();
    expect(input.value).toBe('6');

    const dec = control.querySelector<HTMLButtonElement>('[data-step="-1"]')!;
    dec.click();
    dec.click();
    expect(input.value).toBe('4');
  });

  it('e-input-number updates host validity while the user edits', () => {
    const form = mount(
      '<form><e-input-number name="v" value="1" required></e-input-number></form>',
    );
    const control = form.firstElementChild as HTMLElement & { checkValidity(): boolean };
    const input = control.querySelector('input')!;
    expect(control.checkValidity()).toBe(true);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(control.checkValidity()).toBe(false);
  });

  it('e-input sanitizes native typed values before form submission', () => {
    const form = mount(
      '<form><e-input name="v" type="number" value="not-a-number" required></e-input></form>',
    );
    const control = form.firstElementChild as HTMLElement & {
      value: string;
      checkValidity(): boolean;
    };
    expect(control.value).toBe('');
    expect(new FormData(form as HTMLFormElement).get('v')).toBe('');
    expect(control.checkValidity()).toBe(false);
  });

  it('a pristine required control is invalid but not marked aria-invalid', () => {
    const form = mount('<form><e-input name="v" required></e-input></form>');
    const control = form.firstElementChild as HTMLElement & { checkValidity(): boolean };
    const input = control.querySelector('input')!;
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(form.checkValidity()).toBe(false);
  });

  it('a required control marks aria-invalid once the user leaves it empty', () => {
    const form = mount('<form><e-input name="v" required></e-input></form>');
    const control = form.firstElementChild as HTMLElement;
    const input = control.querySelector('input')!;
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    control.setAttribute('value', 'Ada');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('reportValidity surfaces a pending required violation', () => {
    const form = mount('<form><e-textarea name="v" required></e-textarea></form>');
    const control = form.firstElementChild as HTMLElement & { reportValidity(): boolean };
    const ta = control.querySelector('textarea')!;
    expect(ta.hasAttribute('aria-invalid')).toBe(false);
    expect(control.reportValidity()).toBe(false);
    expect(ta.getAttribute('aria-invalid')).toBe('true');
  });

  it('an author-set error is marked aria-invalid without any interaction', () => {
    const form = mount('<form><e-input name="v" error error-message="Nope"></e-input></form>');
    const control = form.firstElementChild as HTMLElement & { validationMessage: string };
    expect(control.querySelector('input')!.getAttribute('aria-invalid')).toBe('true');
    expect(control.validationMessage).toBe('Nope');
  });

  it('required-message overrides the default component message', () => {
    const form = mount(
      '<form><e-checkbox required required-message="Accept the terms"></e-checkbox></form>',
    );
    const control = form.firstElementChild as HTMLElement & {
      validationMessage: string;
    };
    expect(control.validationMessage).toBe('Accept the terms');
  });

  it('a pristine required e-input-number is not marked aria-invalid', () => {
    // Regression: `_syncValidity()` used to paint `aria-invalid` on the inner
    // input directly when a `required-message` was set, bypassing the base
    // class's deferred-validation gate — so an untouched field announced an
    // error on first paint. Both the plain and the custom-message path must
    // stay silent until the user has had a chance to fill the field in.
    const form = mount(
      `<form>
        <e-input-number name="a" required></e-input-number>
        <e-input-number name="b" required required-message="Enter a number"></e-input-number>
       </form>`,
    );
    const [plain, custom] = [...form.querySelectorAll('e-input-number')] as HTMLElement[];
    expect(plain!.querySelector('input')!.hasAttribute('aria-invalid')).toBe(false);
    expect(custom!.querySelector('input')!.hasAttribute('aria-invalid')).toBe(false);
    // The violation is still reported to the form — only its display is held.
    expect(form.checkValidity()).toBe(false);
    expect((custom as unknown as { validationMessage: string }).validationMessage).toBe(
      'Enter a number',
    );
  });

  it('e-input-number surfaces its custom required violation once touched', () => {
    const form = mount(
      '<form><e-input-number name="v" required required-message="Enter a number"></e-input-number></form>',
    );
    const control = form.firstElementChild as HTMLElement;
    const input = control.querySelector('input')!;
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    control.setAttribute('value', '4');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('e-upload forwards capture to the native file input', () => {
    const form = mount(`<form><e-upload name="f" capture="environment"></e-upload></form>`);
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.getAttribute('capture')).toBe('environment');
  });

  it('e-upload omits capture when the attribute is absent', () => {
    const form = mount(`<form><e-upload name="f"></e-upload></form>`);
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.hasAttribute('capture')).toBe(false);
  });
});

/* ===================================================================== *
 * disabled — one shared contract across every form control.
 *
 * Two paths reach a control: its own `disabled` attribute and a surrounding
 * `<fieldset disabled>` (or `form.disabled`), which the browser reports
 * through `formDisabledCallback`. Both must produce the same state, and
 * dropping the attribute must hand interactivity back.
 * ===================================================================== */

const disabledRoots: HTMLElement[] = [];

/** Mount markup and keep the wrapper for teardown — a stray `<fieldset disabled>`
 *  left in `<body>` would be visible to every later document-wide query. */
const mountFragment = (html: string): HTMLElement => {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  disabledRoots.push(wrap);
  return wrap;
};

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Whether `el` can still be reached by Tab. */
const inTabFlow = (el: HTMLElement): boolean =>
  !(el as HTMLElement & { disabled?: boolean }).disabled && el.tabIndex >= 0;

const q = <T extends HTMLElement>(host: HTMLElement, selector: string): T =>
  host.querySelector<T>(selector)!;

const all = (host: HTMLElement, selector: string): HTMLElement[] => [
  ...host.querySelectorAll<HTMLElement>(selector),
];

const valueOf = (host: HTMLElement): string =>
  String((host as unknown as { value: unknown }).value);

const checkedOf = (host: HTMLElement): string =>
  String((host as unknown as { checked: boolean }).checked);

interface DisabledCase {
  name: string;
  /** The control's markup, without the surrounding `<form>`. */
  html: string;
  /** Inner elements that carry the control's tab stops. */
  focusables: (host: HTMLElement) => HTMLElement[];
  /** Element expected to carry `aria-disabled="true"`, where one applies. */
  ariaAnchor?: (host: HTMLElement) => HTMLElement | null;
  /** A user gesture — a click or a key press on the rendered control. */
  act: (host: HTMLElement) => void;
  /** The control's value, normalised to a string. */
  read: (host: HTMLElement) => string;
  /** What `read` returns after `act` runs on an *enabled* control. Omitted for
   *  the two text controls: a disabled `<input>`/`<textarea>` cannot receive a
   *  keystroke at all, so there is no synthetic gesture that would change their
   *  value — the native `disabled` property is the whole guarantee there. */
  enabledValue?: string;
}

const CASCADER_DATA =
  '[{"value":"eu","label":"Europe","children":[{"value":"de","label":"DE"},{"value":"fr","label":"FR"}]}]';
const TREE_DATA = '[{"value":"a","label":"A"},{"value":"b","label":"B"}]';

const dropFile = (host: HTMLElement): void => {
  const dt = new DataTransfer();
  dt.items.add(new File(['x'], 'x.txt'));
  q(host, '.ink-upload').dispatchEvent(
    new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }),
  );
};

const disabledCases: DisabledCase[] = [
  {
    name: 'e-input',
    html: '<e-input name="v" value="a"></e-input>',
    focusables: (h) => [q(h, 'input')],
    act: (h) => q(h, 'input').click(),
    read: valueOf,
  },
  {
    name: 'e-textarea',
    html: '<e-textarea name="v" value="a"></e-textarea>',
    focusables: (h) => [q(h, 'textarea')],
    act: (h) => q(h, 'textarea').click(),
    read: valueOf,
  },
  {
    name: 'e-checkbox',
    html: '<e-checkbox name="v"></e-checkbox>',
    focusables: (h) => [q(h, 'input')],
    act: (h) => q(h, 'input').click(),
    read: checkedOf,
    enabledValue: 'true',
  },
  {
    name: 'e-toggle',
    html: '<e-toggle name="v"></e-toggle>',
    focusables: (h) => [q(h, 'input')],
    act: (h) => q(h, 'input').click(),
    read: checkedOf,
    enabledValue: 'true',
  },
  {
    name: 'e-select',
    html: `<e-select name="v" value="a">
             <e-option value="a" label="Apples"></e-option>
             <e-option value="b" label="Bananas"></e-option>
           </e-select>`,
    focusables: (h) => [q(h, '.ink-select__trigger')],
    ariaAnchor: (h) => q(h, '.ink-select__trigger'),
    act: (h) => {
      q(h, '.ink-select__trigger').click();
      q(h, '.ink-select__option[data-value="b"]').click();
    },
    read: valueOf,
    enabledValue: 'b',
  },
  {
    name: 'e-radio-group',
    html: `<e-radio-group name="v" value="a">
             <e-radio value="a" label="A"></e-radio>
             <e-radio value="b" label="B"></e-radio>
           </e-radio-group>`,
    focusables: (h) => all(h, 'input[type="radio"]'),
    ariaAnchor: (h) => q(h, '[role="radiogroup"]'),
    act: (h) => q(h, 'input[value="b"]').click(),
    read: valueOf,
    enabledValue: 'b',
  },
  {
    name: 'e-checkbox-group',
    html: `<e-checkbox-group name="v" value="a">
             <e-cbox-option value="a" label="A"></e-cbox-option>
             <e-cbox-option value="b" label="B"></e-cbox-option>
           </e-checkbox-group>`,
    focusables: (h) => all(h, 'input[type="checkbox"]'),
    ariaAnchor: (h) => q(h, '[role="group"]'),
    act: (h) => q(h, 'input[value="b"]').click(),
    read: valueOf,
    enabledValue: 'a,b',
  },
  {
    name: 'e-input-number',
    html: '<e-input-number name="v" value="3" step="1"></e-input-number>',
    focusables: (h) => [q(h, 'input'), ...all(h, '.ink-number__btn')],
    ariaAnchor: (h) => q(h, 'input'),
    act: (h) => q(h, '[data-step="1"]').click(),
    read: valueOf,
    enabledValue: '4',
  },
  {
    name: 'e-date-picker',
    html: '<e-date-picker name="v" value="2026-04-26"></e-date-picker>',
    focusables: (h) => [q(h, '.ink-datepicker__trigger')],
    ariaAnchor: (h) => q(h, '.ink-datepicker__trigger'),
    act: (h) => {
      q(h, '.ink-datepicker__trigger').click();
      q(h, '.ink-datepicker__cell[data-day="10"]').click();
    },
    read: valueOf,
    enabledValue: '2026-04-10',
  },
  {
    name: 'e-time-picker',
    html: '<e-time-picker name="v" value="09:30"></e-time-picker>',
    focusables: (h) => [...all(h, '.ink-timepicker__cell'), ...all(h, '.ink-timepicker__step')],
    ariaAnchor: (h) => q(h, '[data-cell="h"]'),
    act: (h) => q(h, '[data-axis="h"][data-dir="1"]').click(),
    read: valueOf,
    enabledValue: '10:30',
  },
  {
    name: 'e-cascader',
    html: `<e-cascader name="v" data='${CASCADER_DATA}' value="eu,de"></e-cascader>`,
    focusables: (h) => [q(h, '.ink-select__trigger')],
    ariaAnchor: (h) => q(h, '.ink-select__trigger'),
    act: (h) => {
      q(h, '.ink-select__trigger').click();
      q(h, '.ink-cascader__item[data-value="fr"]').click();
    },
    read: valueOf,
    enabledValue: 'eu,fr',
  },
  {
    name: 'e-tree-select',
    html: `<e-tree-select name="v" data='${TREE_DATA}' value="a"></e-tree-select>`,
    focusables: (h) => all(h, '.ink-tree__row'),
    ariaAnchor: (h) => q(h, '[role="tree"]'),
    act: (h) => q(h, '.ink-tree__row[data-value="b"]').click(),
    read: valueOf,
    enabledValue: 'b',
  },
  {
    name: 'e-upload',
    html: '<e-upload name="v"></e-upload>',
    focusables: (h) => [q(h, '.ink-upload'), q(h, 'input[type="file"]')],
    ariaAnchor: (h) => q(h, '.ink-upload'),
    act: dropFile,
    read: (h) => String((h as unknown as { value: File[] }).value.length),
    enabledValue: '1',
  },
];

describe('disabled form controls', () => {
  afterEach(() => {
    for (const root of disabledRoots.splice(0)) root.remove();
  });

  for (const testCase of disabledCases) {
    const host = (wrap: HTMLElement): HTMLElement =>
      wrap.querySelector<HTMLElement>(testCase.name)!;

    it(`${testCase.name} bars interaction while the disabled attribute is set`, () => {
      const el = host(mountFragment(`<form>${testCase.html}</form>`));
      el.setAttribute('disabled', '');

      expect(testCase.focusables(el).some(inTabFlow)).toBe(false);
      if (testCase.ariaAnchor) {
        expect(testCase.ariaAnchor(el)!.getAttribute('aria-disabled')).toBe('true');
      }

      const before = testCase.read(el);
      testCase.act(el);
      expect(testCase.read(el)).toBe(before);
    });

    it(`${testCase.name} renders disabled when the attribute is present on mount`, () => {
      // The attribute is in the authored markup, so the state has to survive
      // the initial render rather than arriving later as a patch.
      const el = host(
        mountFragment(`<form>${testCase.html.replace(/^(<[\w-]+)/, '$1 disabled')}</form>`),
      );
      expect(el.hasAttribute('disabled')).toBe(true);
      expect(testCase.focusables(el).some(inTabFlow)).toBe(false);
    });

    it(`${testCase.name} follows a surrounding <fieldset disabled>`, async () => {
      const wrap = mountFragment(`<form><fieldset>${testCase.html}</fieldset></form>`);
      const fieldset = q<HTMLFieldSetElement>(wrap, 'fieldset');
      const el = host(wrap);
      expect(testCase.focusables(el).some(inTabFlow)).toBe(true);

      fieldset.disabled = true;
      await settle();

      expect(testCase.focusables(el).some(inTabFlow)).toBe(false);
      if (testCase.ariaAnchor) {
        expect(testCase.ariaAnchor(el)!.getAttribute('aria-disabled')).toBe('true');
      }

      const before = testCase.read(el);
      testCase.act(el);
      expect(testCase.read(el)).toBe(before);

      fieldset.disabled = false;
      await settle();
      expect(testCase.focusables(el).some(inTabFlow)).toBe(true);
    });

    it(`${testCase.name} regains interactivity when disabled is removed`, () => {
      const el = host(mountFragment(`<form>${testCase.html}</form>`));
      el.setAttribute('disabled', '');
      expect(testCase.focusables(el).some(inTabFlow)).toBe(false);

      el.removeAttribute('disabled');
      expect(testCase.focusables(el).some(inTabFlow)).toBe(true);
      if (testCase.ariaAnchor) {
        expect(testCase.ariaAnchor(el)!.hasAttribute('aria-disabled')).toBe(false);
      }

      if (testCase.enabledValue == null) return;
      testCase.act(el);
      expect(testCase.read(el)).toBe(testCase.enabledValue);
    });
  }

  it('a control keeps its own disabled attribute when the fieldset re-enables', async () => {
    const wrap = mountFragment(
      `<form><fieldset><e-select name="v" disabled><e-option value="a" label="A"></e-option></e-select></fieldset></form>`,
    );
    const fieldset = q<HTMLFieldSetElement>(wrap, 'fieldset');
    const trigger = q<HTMLButtonElement>(wrap, '.ink-select__trigger');
    expect(trigger.disabled).toBe(true);

    fieldset.disabled = true;
    await settle();
    expect(trigger.disabled).toBe(true);

    fieldset.disabled = false;
    await settle();
    // The fieldset let go, but the control's own attribute still holds.
    expect(trigger.disabled).toBe(true);
  });

  it('e-select cannot open its menu while disabled', () => {
    const wrap = mountFragment(
      `<form><e-select name="v" disabled>
         <e-option value="a" label="Apples"></e-option>
       </e-select></form>`,
    );
    const menu = q(wrap, '.ink-select__menu') as HTMLElement & { hidden: boolean };
    q(wrap, '.ink-select__trigger').click();
    expect(menu.hidden).toBe(true);
    expect(q(wrap, '.ink-select__trigger').getAttribute('aria-expanded')).toBe('false');
  });

  it('e-date-picker closes an open calendar when it is disabled', () => {
    const wrap = mountFragment(`<form><e-date-picker name="v"></e-date-picker></form>`);
    const el = q(wrap, 'e-date-picker');
    const pop = q(wrap, '.ink-datepicker__pop') as HTMLElement & { hidden: boolean };
    q(wrap, '.ink-datepicker__trigger').click();
    expect(pop.hidden).toBe(false);

    el.setAttribute('disabled', '');
    expect(pop.hidden).toBe(true);
  });

  it('e-cascader closes its open columns when it is disabled', () => {
    const wrap = mountFragment(
      `<form><e-cascader name="v" data='${CASCADER_DATA}'></e-cascader></form>`,
    );
    const el = q(wrap, 'e-cascader');
    const menu = q(wrap, '.ink-cascader__menu') as HTMLElement & { hidden: boolean };
    q(wrap, '.ink-select__trigger').click();
    expect(menu.hidden).toBe(false);

    el.setAttribute('disabled', '');
    expect(menu.hidden).toBe(true);
  });

  it('e-select marks a single disabled option and refuses to select it', () => {
    const wrap = mountFragment(
      `<form><e-select name="v" value="a">
         <e-option value="a" label="Apples"></e-option>
         <e-option value="b" label="Bananas" disabled></e-option>
         <e-option value="c" label="Cherries"></e-option>
       </e-select></form>`,
    );
    const el = q(wrap, 'e-select');
    const options = all(wrap, '.ink-select__option');
    expect(options[1]!.getAttribute('aria-disabled')).toBe('true');
    expect(options[0]!.hasAttribute('aria-disabled')).toBe(false);
    expect(options[1]!.tabIndex).toBe(-1);

    q(wrap, '.ink-select__trigger').click();
    options[1]!.click();
    expect(valueOf(el)).toBe('a');

    options[2]!.click();
    expect(valueOf(el)).toBe('c');
  });

  it('e-select type-ahead skips a disabled option', () => {
    const wrap = mountFragment(
      `<form><e-select name="v">
         <e-option value="b1" label="Banana" disabled></e-option>
         <e-option value="b2" label="Blueberry"></e-option>
       </e-select></form>`,
    );
    const el = q(wrap, 'e-select');
    q(wrap, '.ink-select__trigger').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'b', bubbles: true }),
    );
    expect(valueOf(el)).toBe('b2');
  });

  it('e-select arrow navigation skips a disabled option', () => {
    const wrap = mountFragment(
      `<form><e-select name="v">
         <e-option value="a" label="A"></e-option>
         <e-option value="b" label="B" disabled></e-option>
         <e-option value="c" label="C"></e-option>
       </e-select></form>`,
    );
    const trigger = q(wrap, '.ink-select__trigger');
    const options = all(wrap, '.ink-select__option');
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(options[0]);

    options[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(options[2]);
  });

  it('e-radio-group disables a single option without disabling the group', () => {
    const wrap = mountFragment(
      `<form><e-radio-group name="v" value="a">
         <e-radio value="a" label="A"></e-radio>
         <e-radio value="b" label="B" disabled></e-radio>
         <e-radio value="c" label="C"></e-radio>
       </e-radio-group></form>`,
    );
    const el = q(wrap, 'e-radio-group');
    const radios = [...wrap.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.disabled)).toEqual([false, true, false]);
    expect(all(wrap, 'label.ink-radio')[1]!.getAttribute('aria-disabled')).toBe('true');

    radios[1]!.click();
    expect(valueOf(el)).toBe('a');
    radios[2]!.click();
    expect(valueOf(el)).toBe('c');
  });

  it('e-radio-group keeps an option disabled after the group is re-enabled', () => {
    const wrap = mountFragment(
      `<form><e-radio-group name="v" disabled>
         <e-radio value="a" label="A"></e-radio>
         <e-radio value="b" label="B" disabled></e-radio>
       </e-radio-group></form>`,
    );
    const el = q(wrap, 'e-radio-group');
    const radios = [...wrap.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.disabled)).toEqual([true, true]);

    el.removeAttribute('disabled');
    expect(radios.map((r) => r.disabled)).toEqual([false, true]);
  });

  it('e-checkbox-group disables a single option without disabling the group', () => {
    const wrap = mountFragment(
      `<form><e-checkbox-group name="v" value="a">
         <e-cbox-option value="a" label="A"></e-cbox-option>
         <e-cbox-option value="b" label="B" disabled></e-cbox-option>
         <e-cbox-option value="c" label="C"></e-cbox-option>
       </e-checkbox-group></form>`,
    );
    const el = q(wrap, 'e-checkbox-group');
    const boxes = [...wrap.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.disabled)).toEqual([false, true, false]);
    expect(all(wrap, 'label.ink-checkbox')[1]!.getAttribute('aria-disabled')).toBe('true');

    boxes[1]!.click();
    expect(valueOf(el)).toBe('a');
    boxes[2]!.click();
    expect(valueOf(el)).toBe('a,c');
  });

  it('e-checkbox-group keeps an option disabled after the group is re-enabled', () => {
    const wrap = mountFragment(
      `<form><e-checkbox-group name="v" disabled>
         <e-cbox-option value="a" label="A"></e-cbox-option>
         <e-cbox-option value="b" label="B" disabled></e-cbox-option>
       </e-checkbox-group></form>`,
    );
    const el = q(wrap, 'e-checkbox-group');
    const boxes = [...wrap.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.disabled)).toEqual([true, true]);

    el.removeAttribute('disabled');
    expect(boxes.map((b) => b.disabled)).toEqual([false, true]);
  });

  it('an option-level disabled="false" leaves the option selectable', () => {
    // `<e-option>` is a plain data carrier, so it follows the library's
    // boolean-attribute convention rather than the HTML form-control rule.
    const wrap = mountFragment(
      `<form><e-select name="v">
         <e-option value="a" label="A" disabled="false"></e-option>
       </e-select></form>`,
    );
    const el = q(wrap, 'e-select');
    const option = q(wrap, '.ink-select__option');
    expect(option.hasAttribute('aria-disabled')).toBe(false);
    q(wrap, '.ink-select__trigger').click();
    option.click();
    expect(valueOf(el)).toBe('a');
  });
});

/* ===================================================================== *
 * e-form / e-form-item — reporting a blocked submission
 * ===================================================================== */

describe('e-form validation reporting', () => {
  const submitButton = (root: HTMLElement): HTMLElement =>
    root.querySelector<HTMLElement>('e-button[type="submit"] button')!;

  it('links hint and error to the control with aria-describedby', () => {
    const wrap = mountFragment(
      `<e-form><e-form-item label="Name" hint="As on your badge"><e-input></e-input></e-form-item></e-form>`,
    );
    const control = wrap.querySelector('e-input')!;
    const hint = wrap.querySelector('.ink-hint')!;
    expect(hint.id).not.toBe('');
    expect(control.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('describes the control by both hint and error is impossible — the error replaces the hint', () => {
    const wrap = mountFragment(
      `<e-form><e-form-item label="Name" hint="h" error="Required"><e-input></e-input></e-form-item></e-form>`,
    );
    const control = wrap.querySelector('e-input')!;
    const error = wrap.querySelector('.ink-error')!;
    expect(wrap.querySelector('.ink-hint')).toBeNull();
    expect(control.getAttribute('aria-describedby')).toBe(error.id);
  });

  it('never claims an author-set aria-describedby', () => {
    const wrap = mountFragment(
      `<e-form><e-form-item hint="h"><e-input aria-describedby="mine"></e-input></e-form-item></e-form>`,
    );
    expect(wrap.querySelector('e-input')!.getAttribute('aria-describedby')).toBe('mine');
  });

  it('drops the description again when hint and error both go away', () => {
    const wrap = mountFragment(
      `<e-form><e-form-item hint="h"><e-input></e-input></e-form-item></e-form>`,
    );
    const item = wrap.querySelector('e-form-item')!;
    const control = wrap.querySelector('e-input')!;
    expect(control.hasAttribute('aria-describedby')).toBe(true);
    item.removeAttribute('hint');
    expect(control.hasAttribute('aria-describedby')).toBe(false);
  });

  it('fires e-invalid once per blocked submission, listing the failing controls', async () => {
    const wrap = mountFragment(
      `<e-form>
         <e-form-item label="A"><e-input name="a" required></e-input></e-form-item>
         <e-form-item label="B"><e-input name="b" required></e-input></e-form-item>
         <e-button type="submit">Go</e-button>
       </e-form>`,
    );
    const form = wrap.querySelector('e-form')!;
    const seen: Array<CustomEvent<{ controls: HTMLElement[] }>> = [];
    form.addEventListener('e-invalid', (e) =>
      seen.push(e as CustomEvent<{ controls: HTMLElement[] }>),
    );
    submitButton(wrap).click();
    await settle();
    expect(seen).toHaveLength(1);
    expect(seen[0]!.detail.controls.map((c) => c.getAttribute('name'))).toEqual(['a', 'b']);
  });

  it('moves focus to the first failing control', async () => {
    const wrap = mountFragment(
      `<e-form>
         <e-form-item label="A"><e-input name="a" required></e-input></e-form-item>
         <e-button type="submit">Go</e-button>
       </e-form>`,
    );
    submitButton(wrap).click();
    await settle();
    expect(document.activeElement?.closest('e-input')).toBe(wrap.querySelector('e-input'));
  });

  it('ends a blocked submission with focus inside the form', async () => {
    const wrap = mountFragment(
      `<e-form>
         <e-form-item label="A"><e-input name="a" required></e-input></e-form-item>
         <e-button type="submit">Go</e-button>
       </e-form>`,
    );
    submitButton(wrap).click();
    await settle();
    // Who moved focus is the platform's business — the guarantee is that the
    // user lands on the field that blocked them, not somewhere off-screen.
    expect(wrap.querySelector('form')!.contains(document.activeElement)).toBe(true);
  });

  it('surfaces the control validation message as the item error, then clears it', async () => {
    const wrap = mountFragment(
      `<e-form>
         <e-form-item label="A"><e-input name="a" required></e-input></e-form-item>
         <e-button type="submit">Go</e-button>
       </e-form>`,
    );
    submitButton(wrap).click();
    await settle();
    const error = wrap.querySelector('.ink-error');
    expect(error).not.toBeNull();
    expect(error!.textContent!.length).toBeGreaterThan(1);

    const input = wrap.querySelector('e-input')!.querySelector('input')!;
    input.value = 'filled';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(wrap.querySelector('.ink-error')).toBeNull();
  });

  it('lets an author-set error outrank the validation message', async () => {
    const wrap = mountFragment(
      `<e-form>
         <e-form-item label="A" error="Pick a shorter name"><e-input name="a" required></e-input></e-form-item>
         <e-button type="submit">Go</e-button>
       </e-form>`,
    );
    submitButton(wrap).click();
    await settle();
    expect(wrap.querySelector('.ink-error')!.textContent).toBe('! Pick a shorter name');
  });

  it('novalidate skips constraint validation entirely', async () => {
    const wrap = mountFragment(
      `<e-form novalidate>
         <e-form-item label="A"><e-input name="a" required></e-input></e-form-item>
         <e-button type="submit">Go</e-button>
       </e-form>`,
    );
    const form = wrap.querySelector('e-form')!;
    const invalid: Event[] = [];
    const submits: Event[] = [];
    form.addEventListener('e-invalid', (e) => invalid.push(e));
    form.addEventListener('e-submit', (e) => submits.push(e));
    submitButton(wrap).click();
    await settle();
    expect(invalid).toHaveLength(0);
    expect(submits).toHaveLength(1);
  });
});

describe('form association · agenda, retail and kiosk controls', () => {
  it('e-rating submits its rating and omits an unrated control', () => {
    const form = mount(
      `<form>
        <e-rating name="r1" value="4"></e-rating>
        <e-rating name="r2"></e-rating>
       </form>`,
    );
    const fd = new FormData(form);
    expect(fd.get('r1')).toBe('4');
    expect(fd.get('r2')).toBe('');
  });

  it('e-slider submits its current value', () => {
    const form = mount(`<form><e-slider name="s" min="0" max="10" value="7"></e-slider></form>`);
    expect(new FormData(form).get('s')).toBe('7');
  });

  it('e-pin-input submits the assembled code', () => {
    const form = mount(
      `<form><e-pin-input name="pin" length="4" value="1234"></e-pin-input></form>`,
    );
    expect(new FormData(form).get('pin')).toBe('1234');
  });

  it('e-keypad submits its entry', () => {
    const form = mount(`<form><e-keypad name="k" value="42"></e-keypad></form>`);
    expect(new FormData(form).get('k')).toBe('42');
  });

  it('e-signature submits a PNG File once something is drawn', () => {
    const form = mount(`<form><e-signature name="sig"></e-signature></form>`);
    const control = form.firstElementChild as HTMLElement & { value: string };
    expect(new FormData(form).get('sig')).toBeNull();
    // A 1×1 transparent PNG stands in for a drawn stroke.
    control.value =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const file = new FormData(form).get('sig');
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('sig.png');
    expect((file as File).type).toBe('image/png');
  });

  it('the new controls round-trip through a form reset', () => {
    const form = mount(
      `<form>
        <e-rating name="r" default-value="2" value="5"></e-rating>
        <e-slider name="s" min="0" max="10" default-value="3" value="9"></e-slider>
        <e-pin-input name="p" default-value="11" value="9999"></e-pin-input>
        <e-keypad name="k" default-value="7" value="123"></e-keypad>
       </form>`,
    );
    form.reset();
    const fd = new FormData(form);
    expect(fd.get('r')).toBe('2');
    expect(fd.get('s')).toBe('3');
    expect(fd.get('p')).toBe('11');
    expect(fd.get('k')).toBe('7');
  });

  it('the new controls report a required violation while empty', () => {
    const form = mount(
      `<form>
        <e-rating name="r" required required-message="Rate it"></e-rating>
        <e-pin-input name="p" length="4" required></e-pin-input>
        <e-keypad name="k" required></e-keypad>
        <e-signature name="sig" required></e-signature>
       </form>`,
    );
    expect(form.checkValidity()).toBe(false);
    const rating = form.firstElementChild as HTMLElement & {
      validationMessage: string;
      value: number;
      checkValidity(): boolean;
    };
    expect(rating.validationMessage).toBe('Rate it');
    rating.value = 3;
    expect(rating.checkValidity()).toBe(true);
  });

  it('a fieldset disables the new controls through formDisabledCallback', () => {
    const form = mount(
      `<form><fieldset disabled>
        <e-rating name="r" value="2"></e-rating>
        <e-slider name="s"></e-slider>
        <e-pin-input name="p"></e-pin-input>
        <e-keypad name="k"></e-keypad>
        <e-signature name="sig"></e-signature>
      </fieldset></form>`,
    );
    expect(form.querySelector<HTMLButtonElement>('.ink-rating__symbol')!.disabled).toBe(true);
    expect(form.querySelector<HTMLInputElement>('.ink-slider__input')!.disabled).toBe(true);
    expect(form.querySelector<HTMLInputElement>('.ink-pin__box')!.disabled).toBe(true);
    expect(form.querySelector<HTMLButtonElement>('.ink-keypad__key')!.disabled).toBe(true);
    expect(form.querySelector<HTMLButtonElement>('.ink-signature .ink-btn')!.disabled).toBe(true);
  });
});

/* ===================================================================== *
 * v1.3.x — observeItems migration: the option-driven controls keep their
 * own `value` and required-validity, unaffected by an unrelated option
 * being added or edited after mount.
 * ===================================================================== */

interface StringControl extends HTMLElement {
  value: string;
  checkValidity(): boolean;
}

describe('option-driven controls keep value and validity across an unrelated option change', () => {
  it('e-select keeps its selection and required validity', async () => {
    const form = mount(
      `<form>
        <e-select name="s" value="a" required>
          <e-option value="a" label="A"></e-option>
        </e-select>
       </form>`,
    );
    const el = form.querySelector<StringControl>('e-select')!;
    expect(el.value).toBe('a');
    expect(el.checkValidity()).toBe(true);

    const extra = document.createElement('e-option');
    extra.setAttribute('value', 'b');
    extra.setAttribute('label', 'B');
    el.appendChild(extra);
    await settle();
    expect(el.value).toBe('a');
    expect(new FormData(form).get('s')).toBe('a');
    expect(el.checkValidity()).toBe(true);

    extra.setAttribute('label', 'B2');
    await settle();
    expect(el.value).toBe('a');
    expect(el.checkValidity()).toBe(true);
  });

  it('e-checkbox-group keeps its selection and required validity', async () => {
    const form = mount(
      `<form>
        <e-checkbox-group name="g" value="a" required>
          <e-cbox-option value="a" label="A"></e-cbox-option>
        </e-checkbox-group>
       </form>`,
    );
    const el = form.querySelector<StringControl>('e-checkbox-group')!;
    expect(el.value).toBe('a');
    expect(el.checkValidity()).toBe(true);

    const extra = document.createElement('e-cbox-option');
    extra.setAttribute('value', 'b');
    extra.setAttribute('label', 'B');
    el.appendChild(extra);
    await settle();
    expect(el.value).toBe('a');
    expect(new FormData(form).getAll('g')).toEqual(['a']);
    expect(el.checkValidity()).toBe(true);

    extra.setAttribute('label', 'B2');
    await settle();
    expect(el.value).toBe('a');
    expect(el.checkValidity()).toBe(true);
  });

  it('e-radio-group keeps its selection and required validity', async () => {
    const form = mount(
      `<form>
        <e-radio-group name="r" value="a" required>
          <e-radio value="a" label="A"></e-radio>
        </e-radio-group>
       </form>`,
    );
    const el = form.querySelector<StringControl>('e-radio-group')!;
    expect(el.value).toBe('a');
    expect(el.checkValidity()).toBe(true);

    const extra = document.createElement('e-radio');
    extra.setAttribute('value', 'b');
    extra.setAttribute('label', 'B');
    el.appendChild(extra);
    await settle();
    expect(el.value).toBe('a');
    expect(new FormData(form).get('r')).toBe('a');
    expect(el.checkValidity()).toBe(true);

    extra.setAttribute('label', 'B2');
    await settle();
    expect(el.value).toBe('a');
    expect(el.checkValidity()).toBe(true);
  });
});

/* ===================================================================== *
 * v2.1.0 — the controls as a user, a <label> and a framework see them
 * ===================================================================== */

const TREE = '[{"value":"a","label":"A"},{"value":"b","label":"B"}]';

/** Every control, with the role that has to carry its name. */
const allControls: Array<{ tag: string; html: string; role: string }> = [
  { tag: 'e-input', html: '<e-input id="c"></e-input>', role: 'textbox' },
  { tag: 'e-textarea', html: '<e-textarea id="c"></e-textarea>', role: 'textbox' },
  { tag: 'e-checkbox', html: '<e-checkbox id="c"></e-checkbox>', role: 'checkbox' },
  { tag: 'e-toggle', html: '<e-toggle id="c"></e-toggle>', role: 'switch' },
  { tag: 'e-rating', html: '<e-rating id="c"></e-rating>', role: 'radiogroup' },
  { tag: 'e-pin-input', html: '<e-pin-input id="c"></e-pin-input>', role: 'group' },
  { tag: 'e-keypad', html: '<e-keypad id="c"></e-keypad>', role: 'group' },
  { tag: 'e-input-number', html: '<e-input-number id="c"></e-input-number>', role: 'spinbutton' },
  {
    tag: 'e-checkbox-group',
    html: '<e-checkbox-group id="c"><e-cbox-option value="a" label="A"></e-cbox-option></e-checkbox-group>',
    role: 'group',
  },
  {
    tag: 'e-radio-group',
    html: '<e-radio-group id="c"><e-radio value="a" label="A"></e-radio></e-radio-group>',
    role: 'radiogroup',
  },
  {
    tag: 'e-select',
    html: '<e-select id="c"><e-option value="a" label="A"></e-option></e-select>',
    role: 'button',
  },
  { tag: 'e-date-picker', html: '<e-date-picker id="c"></e-date-picker>', role: 'button' },
  { tag: 'e-cascader', html: `<e-cascader id="c" data='${TREE}'></e-cascader>`, role: 'button' },
  {
    tag: 'e-tree-select',
    html: `<e-tree-select id="c" data='${TREE}'></e-tree-select>`,
    role: 'tree',
  },
];

describe('labels, focus and names', () => {
  afterEach(() => {
    for (const root of disabledRoots.splice(0)) root.remove();
  });

  for (const { tag, html, role } of allControls) {
    it(`${tag}: a <label for> click focuses it, and focus() reaches the inner control`, async () => {
      const wrap = mountFragment(`<label for="c">Press me</label><div>${html}</div>`);
      const host = q<HTMLElement & { labels: NodeList }>(wrap, tag);
      expect([...host.labels]).toEqual([wrap.querySelector('label')]);

      await userEvent.click(q(wrap, 'label'));
      expect(host.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(host);

      (document.activeElement as HTMLElement).blur();
      host.focus();
      expect(host.contains(document.activeElement)).toBe(true);
    });

    it(`${tag}: takes its name from <label for> and from e-form-item`, async () => {
      const plain = mountFragment(`<label for="c">Outer name</label>${html}`);
      await settle();
      await expect
        .element(page.elementLocator(q(plain, tag)).getByRole(role, { name: /Outer name/ }))
        .toBeInTheDocument();
      plain.remove();

      const item = mountFragment(`<e-form-item label="Row name" hint="Help">${html}</e-form-item>`);
      await settle();
      const named = page.elementLocator(q(item, tag)).getByRole(role, { name: /Row name/ });
      await expect.element(named).toBeInTheDocument();
      expect(named.element().getAttribute('aria-describedby')).toBe(
        q(item, '.ink-form-item > .ink-hint').id,
      );
    });
  }

  it('a label click toggles e-checkbox and e-toggle, once', async () => {
    for (const tag of ['e-checkbox', 'e-toggle']) {
      const wrap = mountFragment(`<label for="c">Press me</label><${tag} id="c"></${tag}>`);
      const host = q<HTMLElement & { checked: boolean }>(wrap, tag);
      const seen: unknown[] = [];
      host.addEventListener('e-change', (e) => seen.push((e as CustomEvent).detail));
      await userEvent.click(q(wrap, 'label'));
      expect(host.checked).toBe(true);
      expect(seen).toEqual([{ checked: true }]);
      wrap.remove();
    }
  });

  it('a click on the host background beside the box does not toggle it', async () => {
    const wrap = mountFragment(
      '<e-checkbox label="A" style="display:block;width:400px"></e-checkbox>',
    );
    const host = q<HTMLElement & { checked: boolean }>(wrap, 'e-checkbox');
    await userEvent.click(host, { position: { x: 390, y: 5 } });
    expect(host.checked).toBe(false);
  });

  it('a wrapping label names the control without its own content', async () => {
    const wrap = mountFragment(
      '<label>  Your\n note <e-textarea default-value="body"></e-textarea></label>',
    );
    await settle();
    expect(q(wrap, 'textarea').getAttribute('aria-label')).toBe('Your note');
  });

  it('picks up a label renamed after mount when the control is focused', async () => {
    const wrap = mountFragment('<label for="c">Old</label><e-input id="c"></e-input>');
    await settle();
    q(wrap, 'label').textContent = 'New';
    await userEvent.click(q(wrap, 'input'));
    expect(q(wrap, 'input').getAttribute('aria-label')).toBe('New');
  });

  it('rating, pin and keypad follow an aria-label set after mount', async () => {
    for (const tag of ['e-rating', 'e-pin-input', 'e-keypad']) {
      const wrap = mountFragment(`<${tag}></${tag}>`);
      const host = q(wrap, tag);
      const group = q(wrap, '[role="radiogroup"], [role="group"]');
      const fallback = group.getAttribute('aria-label');
      host.setAttribute('aria-label', 'Later');
      await settle();
      expect(group.getAttribute('aria-label')).toBe('Later');
      host.removeAttribute('aria-label');
      await settle();
      expect(group.getAttribute('aria-label')).toBe(fallback);
      wrap.remove();
    }
  });

  it('e-form-item does not rename a control that shows its own label', async () => {
    const wrap = mountFragment(
      '<e-form-item label="Terms"><e-checkbox label="I accept"></e-checkbox></e-form-item>',
    );
    await settle();
    await expect
      .element(page.elementLocator(wrap).getByRole('checkbox', { name: 'I accept', exact: true }))
      .toBeInTheDocument();
  });

  it('focus() on e-pin-input lands on the next empty box', () => {
    const wrap = mountFragment('<e-pin-input value="12"></e-pin-input>');
    const pin = q<HTMLElement & { focusNext(): void }>(wrap, 'e-pin-input');
    pin.focus();
    expect(document.activeElement).toBe(wrap.querySelectorAll('input')[2]);
    pin.focusNext();
    expect(document.activeElement).toBe(wrap.querySelectorAll('input')[2]);
  });
});

describe('state set before the control renders', () => {
  type Field = HTMLElement & { value: unknown; checked: boolean };
  const submit = (el: HTMLElement): FormDataEntryValue | null => {
    const form = document.createElement('form');
    el.setAttribute('name', 'x');
    form.append(el);
    document.body.append(form);
    const sent = new FormData(form).get('x');
    form.remove();
    return sent;
  };

  it.each([
    ['e-input', '12', '12'],
    ['e-textarea', '12', '12'],
    ['e-rating', 3, '3'],
    ['e-pin-input', '12', '12'],
    ['e-keypad', '12', '12'],
  ])('%s submits a value assigned before connect, over the attribute', (tag, value, sent) => {
    const el = document.createElement(tag) as Field;
    el.value = value;
    el.setAttribute('value', '1');
    expect(submit(el)).toBe(sent);
  });

  it.each(['e-input', 'e-textarea', 'e-pin-input', 'e-keypad'])(
    '%s treats a nullish value assigned before connect as empty',
    (tag) => {
      const el = document.createElement(tag) as Field;
      el.value = null;
      el.setAttribute('value', '1');
      expect(submit(el)).toBe('');
    },
  );

  it('applies length and max set after the value', () => {
    const pin = document.createElement('e-pin-input') as Field;
    pin.value = '123456';
    pin.setAttribute('length', '6');
    expect(submit(pin)).toBe('123456');
    const rating = document.createElement('e-rating') as Field;
    rating.value = 8;
    rating.setAttribute('max', '10');
    expect(submit(rating)).toBe('8');
  });

  it.each(['e-checkbox', 'e-toggle'])('%s honours checked and default-checked at mount', (tag) => {
    const make = (): Field => document.createElement(tag) as Field;
    const on = make();
    on.checked = true;
    expect(on.checked).toBe(true);
    expect(submit(on)).toBe('on');

    const dflt = make();
    dflt.setAttribute('default-checked', '');
    expect(submit(dflt)).toBe('on');

    const off = make();
    off.setAttribute('default-checked', '');
    off.checked = false;
    expect(submit(off)).toBeNull();

    const no = make();
    no.setAttribute('default-checked', 'false');
    expect(submit(no)).toBeNull();
  });
});

describe('e-toggle state hook', () => {
  it('marks the state pill with data-on while the switch is on', async () => {
    const wrap = mountFragment('<e-toggle></e-toggle>');
    const host = q<HTMLElement & { checked: boolean }>(wrap, 'e-toggle');
    const pill = q(wrap, '.ink-toggle__state');
    expect(pill.hasAttribute('data-on')).toBe(false);
    await userEvent.click(q(wrap, '.ink-toggle'));
    expect(pill.hasAttribute('data-on')).toBe(true);
    host.checked = false;
    expect(pill.hasAttribute('data-on')).toBe(false);
    wrap.remove();
    const on = mountFragment('<e-toggle checked></e-toggle>');
    expect(q(on, '.ink-toggle__state').hasAttribute('data-on')).toBe(true);
  });
});

describe('e-button as a native submit button', () => {
  afterEach(() => {
    for (const root of disabledRoots.splice(0)) root.remove();
  });

  const track = (form: HTMLElement): SubmitEvent[] => {
    const seen: SubmitEvent[] = [];
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      seen.push(e);
    });
    return seen;
  };

  it('submits on Enter in a form with two fields and arrives as the submitter', async () => {
    const wrap = mountFragment(
      `<form><e-input name="a"></e-input><e-input name="b"></e-input>
        <e-button type="submit" name="do" value="save">Go</e-button></form>`,
    );
    const form = q<HTMLFormElement>(wrap, 'form');
    const seen = track(form);
    await userEvent.click(q(wrap, 'input'));
    await userEvent.keyboard('x{Enter}');
    expect(seen).toHaveLength(1);
    const { submitter } = seen[0]!;
    expect(submitter).toBe(q(wrap, 'e-button button'));
    expect(new FormData(form, submitter).get('do')).toBe('save');
    expect(new FormData(form).has('do')).toBe(false);
  });

  it('lets preventDefault() on the click cancel the submission', () => {
    const wrap = mountFragment('<form><e-button type="submit">Go</e-button></form>');
    const seen = track(q(wrap, 'form'));
    const button = q(wrap, 'e-button');
    button.addEventListener('e-click', (e) =>
      (e as CustomEvent<{ originalEvent: MouseEvent }>).detail.originalEvent.preventDefault(),
    );
    q(wrap, 'e-button button').click();
    expect(seen).toHaveLength(0);
  });

  it('host.click(), host.focus() and host.disabled reach the inner button', () => {
    const wrap = mountFragment('<form><e-button type="submit">Go</e-button></form>');
    const seen = track(q(wrap, 'form'));
    const button = q<HTMLElement & { disabled: boolean }>(wrap, 'e-button');
    button.click();
    expect(seen).toHaveLength(1);
    button.focus();
    expect(document.activeElement).toBe(q(wrap, 'button'));
    button.disabled = true;
    expect(button.disabled).toBe(true);
    button.click();
    expect(seen).toHaveLength(1);
    button.disabled = false;
    button.click();
    expect(seen).toHaveLength(2);
  });

  it('forwards the form* attributes, and drops a script formaction', () => {
    const wrap = mountFragment(
      `<form id="far"><input required></form>
       <e-button type="submit" form="far" formnovalidate formaction="/x" formmethod="post">Go</e-button>`,
    );
    const seen = track(q(wrap, 'form'));
    const button = q(wrap, 'e-button');
    const inner = q<HTMLButtonElement>(wrap, 'e-button button');
    expect(inner.getAttribute('formaction')).toBe('/x');
    expect(inner.formMethod).toBe('post');
    button.click();
    expect(seen).toHaveLength(1);

    button.setAttribute('formaction', 'javascript:alert(1)');
    expect(inner.hasAttribute('formaction')).toBe(false);
    button.removeAttribute('formnovalidate');
    button.click();
    expect(seen).toHaveLength(1);
  });
});

describe('e-form: a blocked submission leads to the first failing control', () => {
  afterEach(() => {
    for (const root of disabledRoots.splice(0)) root.remove();
  });

  it('reports once and focuses a composite ahead of a later native field', async () => {
    const wrap = mountFragment(
      `<e-form><e-form-item label="Score" required><e-rating name="r"></e-rating></e-form-item>
        <e-form-item label="Name" required><e-input name="n"></e-input></e-form-item>
        <e-button type="submit">Go</e-button></e-form>`,
    );
    const seen: HTMLElement[][] = [];
    q(wrap, 'e-form').addEventListener('e-invalid', (e) =>
      seen.push((e as CustomEvent<{ controls: HTMLElement[] }>).detail.controls),
    );
    await userEvent.click(q(wrap, 'e-button button'));
    await settle();
    expect(seen.map((controls) => controls.map((c) => c.localName))).toEqual([
      ['e-rating', 'e-input'],
    ]);
    expect(q(wrap, 'e-rating').contains(document.activeElement)).toBe(true);
    expect(wrap.querySelectorAll('.ink-error')).toHaveLength(2);

    // Rating fires only `e-change`; the error has to go with it all the same.
    await userEvent.click(q(wrap, '.ink-rating__symbol'));
    expect(wrap.querySelectorAll('.ink-error')).toHaveLength(1);
  });

  it('keeps the message while the control is still invalid', async () => {
    const wrap = mountFragment(
      `<e-form><e-form-item label="Name"><e-input name="n" required></e-input></e-form-item>
        <e-button type="submit">Go</e-button></e-form>`,
    );
    await userEvent.click(q(wrap, 'e-button button'));
    await settle();
    q(wrap, 'e-input').dispatchEvent(new CustomEvent('e-change', { bubbles: true }));
    expect(wrap.querySelector('.ink-error')).not.toBeNull();
  });

  it('does not pull focus for a scripted checkValidity() while the user is in the form', async () => {
    const wrap = mountFragment(
      `<e-form><e-rating name="r" required></e-rating><e-input name="n"></e-input></e-form>`,
    );
    await userEvent.click(q(wrap, 'e-input input'));
    q<HTMLElement & { checkValidity(): boolean }>(wrap, 'e-rating').checkValidity();
    await settle();
    expect(document.activeElement).toBe(q(wrap, 'e-input input'));
  });
});
