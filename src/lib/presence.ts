/**
 * Banks cap at about 4 a day the reads made without the user (PSD2). Enable Banking
 * tells the bank that the user is there, and the cap does not apply, when a request
 * carries "PSU headers" with details of who asks. A bank may require some of them
 * (`required_psu_headers` in its list of banks): all of those or none can be sent.
 * https://enablebanking.com/docs/faq/ and /docs/api/reference/ (ASPSPData).
 */

type Browser = Pick<Navigator, 'userAgent' | 'language'>;

export interface Presence {
  /** Headers to send, or undefined when the add-on lacks one the bank requires. */
  headers?: Record<string, string>;
  /** Required headers the add-on does not have, like the user's public IP address. */
  missing: string[];
}

/**
 * What the add-on can say of the user who pressed the button: only true details it
 * already has. Use it only for reads the user asks for, never for automatic ones.
 */
export function userPresence(
  required: readonly string[] = [],
  browser: Browser | undefined = globalThis.navigator,
): Presence {
  const known = Object.entries({
    'Psu-User-Agent': browser?.userAgent,
    'Psu-Accept-Language': browser?.language,
  }).filter((entry): entry is [string, string] => Boolean(entry[1]));
  const names = new Set(known.map(([name]) => name.toLowerCase()));
  const missing = required.filter((name) => !names.has(name.toLowerCase()));
  if (missing.length > 0 || known.length === 0) return { missing };
  return { headers: Object.fromEntries(known), missing };
}
