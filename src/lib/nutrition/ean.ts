/** EAN-8 / EAN-13. A 12-digit UPC-A is an EAN-13 with a leading zero. */
import { T } from "../i18n";

export function eanCheckDigit(body: string): number {
  let s = 0;
  for (let i = 0; i < body.length; i++) s += +body[body.length - 1 - i] * (i % 2 === 0 ? 3 : 1);
  return (10 - (s % 10)) % 10;
}
export function normalizeEan(raw: string): string | null {
  let c = raw.replace(/[\s-]/g, "");
  if (/^\d{12}$/.test(c)) c = `0${c}`;
  if (!/^(\d{8}|\d{13})$/.test(c)) return null;
  return eanCheckDigit(c.slice(0, -1)) === +c.slice(-1) ? c : null;
}
/** Why a typed code isn't right, in words; null when it is fine. */
export function eanProblem(raw: string): string | null {
  const c = raw.replace(/[\s-]/g, "");
  if (!c) return T("Type the numbers under the barcode.");
  if (/^\d+([.,]\d+)?e\+?\d+$/i.test(c)) return T("The sheet shortened this code. Set the barcode column to plain text there and fill in the code again.");
  if (!/^\d+$/.test(c)) return T("A barcode only has numbers.");
  if (![8, 12, 13].includes(c.length)) return T`A barcode has 8 or 13 numbers, this has ${c.length}.`;
  return normalizeEan(c) ? null : T("One of the numbers is off. Check them against the pack.");
}
