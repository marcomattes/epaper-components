import { boolAttr, patchAttr, patchText } from './dom';
import { t } from './i18n';

/**
 * Hidden "required" text for a control whose focus target is a button.
 *
 * `aria-required` is not allowed on a button, so assistive technology may drop
 * it there. The pickers speak the state through the trigger's description
 * instead, see {@link describeRequired}.
 */
export function requiredNote(id: string): HTMLElement {
  const note = document.createElement('span');
  note.id = id;
  note.hidden = true;
  return note;
}

/**
 * Append `note` to the trigger's description while `host` is required.
 *
 * `forward` writes the host's own `aria-describedby` to the trigger. It leaves
 * alone a value it did not write itself, so the note's id is taken out before
 * it runs and put back afterwards.
 */
export function describeRequired(
  host: Element,
  trigger: Element,
  note: HTMLElement,
  forward: () => void,
): void {
  const ids = (): string[] =>
    (trigger.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter((id) => id && id !== note.id);
  patchAttr(trigger, 'aria-describedby', ids().join(' ') || null);
  forward();
  if (!boolAttr(host, 'required')) return;
  patchText(note, t(host, 'requiredMarker'));
  patchAttr(trigger, 'aria-describedby', [...ids(), note.id].join(' '));
}
