/**
 * Backs a JS property accessor for a JSON attribute.
 *
 * The attribute stays the single source of truth: an object is serialized onto
 * it, so a property set before connect is kept, the last write wins whichever
 * side it came from, and assigning equal data is a no-op. A string is taken as
 * JSON and written as is; `null` and `undefined` remove the attribute.
 */
export function reflectJson(host: Element, attr: string, value: unknown): void {
  if (value == null) host.removeAttribute(attr);
  else host.setAttribute(attr, typeof value === 'string' ? value : JSON.stringify(value));
}
