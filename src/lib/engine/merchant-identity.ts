import { MERCHANTS } from "./lexicon";
import { recognizedMerchants } from './merchant-recognition';

const GENERIC_PAYEE_WORDS = new Set([
  'commerce', 'india', 'internet', 'limited', 'ltd', 'market', 'online', 'payment',
  'payments', 'private', 'pvt', 'retail', 'seller', 'service', 'services', 'store',
]);

export function isGenericPayeeWord(word: string): boolean {
  return GENERIC_PAYEE_WORDS.has(word);
}

/** A statement's recipient bank is routing evidence, not the merchant.
 * Require the full labelled layout so a real merchant name is never truncated. */
export function merchantPayee(text:string):string {
  const upi=/^UPI\/([^/]+)\/[^/\s]+@[^/\s]+\/UPI\/[^/]+(?:\/|$)/i.exec(text.trim());
  return upi?.[1]?.trim()||text;
}

/** Preserve payee names; remove payment machinery, never arbitrary substrings. */
export function merchantKey(text: string): string {
  const cleaned = merchantPayee(text).toLowerCase().replace(/^upi[-/]\d+[-/]/, "")
    .replace(/\b(?:reference|rrn|utr)[:\s]+[a-z0-9]+/g, " ")
    .replace(/\([^)]*vpa[^)]*\)/g, " ")
    .replace(/\S+@\S+/g, " ").replace(/\b(?:upi|vpa|payment|private|pvt|limited|ltd)\b/g, " ")
    .replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const words = cleaned.split(" ");
  const known = MERCHANTS.filter(m => m.aliases.some(a => words.includes(a)));
  // Instamart must not collapse into Swiggy food delivery.
  if (known.length === 1) return known[0]!.name.toLowerCase();
  return cleaned;
}

/** Classification scope only. Never change financial matching identities when
 * enriching a brand vocabulary. Parent and sub-brand corrections stay separate. */
export function classificationMerchantKey(text: string): string {
  const known = recognizedMerchants(merchantPayee(text));
  return known.length === 1 ? known[0]!.name.toLowerCase() : merchantKey(text);
}
