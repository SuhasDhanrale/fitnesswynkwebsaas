/**
 * Instagram handles, stored bare: no '@', no URL, lower case.
 *
 * Staff paste whatever is on their clipboard — a profile URL from the browser,
 * a copied "@handle" from a DM, or the handle itself. Normalising on the way in
 * means the tagging tools can just prefix '@' and be right every time.
 */

const HANDLE_RE = /^[a-z0-9._]{1,30}$/;

/** 'https://instagram.com/Rahul_Fit/' → 'rahul_fit'. Blank input → null. */
export const normalizeInstagram = (raw: string): string | null => {
  let value = raw.trim();
  if (!value) return null;

  value = value.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  value = value.replace(/^(?:m\.)?instagram\.com\//i, '');
  value = value.split(/[/?#]/)[0];        // drop trailing path, query, hash
  value = value.replace(/^@+/, '');

  return value.toLowerCase() || null;
};

/** Instagram's own rule. Warn on a miss — never block a save over it. */
export const isValidInstagram = (handle: string): boolean => HANDLE_RE.test(handle);

export const instagramProfileUrl = (handle: string): string =>
  `https://instagram.com/${handle}`;

/** '@rahul_fit @priya.x' — ready to paste into a caption or story. */
export const buildTagString = (handles: (string | null | undefined)[]): string =>
  handles.filter((h): h is string => !!h).map(h => `@${h}`).join(' ');
