/**
 * Browsers keep `crypto.randomUUID` and the clipboard for https and localhost. A console opened by its address on the
 * network, such as http://192.168.1.20:3000, has neither.
 */
export function newKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** Copies what is written in an element. False when the browser won't, with the words left selected to copy by hand. */
export async function copyFrom(from: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(from.innerText);
    return true;
  } catch {
    getSelection()?.selectAllChildren(from);
    return document.execCommand('copy');
  }
}
