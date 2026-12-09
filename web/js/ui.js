/**
 * UI helpers
 * ==========
 * Tiny, boring functions for touching the page. Keeping them here means the
 * rest of the code never needs to know how the page is built.
 */

/** Find an element or fail loudly (a typo in an id should not pass silently). */
export function $(selector) {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Missing element on the page: ${selector}`);
  return element;
}

export function show(element) {
  element.hidden = false;
}

export function hide(element) {
  element.hidden = true;
}

export function setText(element, text) {
  element.textContent = text;
}

/** Replace the contents of a <ul> with one <li> per line of text. */
export function setList(list, lines) {
  list.replaceChildren(
    ...lines.map((line) => {
      const item = document.createElement("li");
      item.textContent = line;
      return item;
    }),
  );
}

/**
 * Copy text to the clipboard.
 *
 * The modern clipboard API only works on secure pages (https or localhost).
 * When testing over plain http on a local network, it is unavailable, so we
 * select the text instead and use the older method. That is why a text field
 * is required.
 *
 * @returns {Promise<boolean>} true if the text was copied
 */
export async function copyText(text, fallbackField = null) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied: fall through to the older method below.
    }
  }
  if (!fallbackField) return false;
  fallbackField.select();
  return document.execCommand("copy");
}
