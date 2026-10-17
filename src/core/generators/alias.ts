/**
 * "Plus addressing": me+shop42@gmail.com is delivered to me@gmail.com, so a real inbox can receive the mail a
 * test sign-up sends. Gmail, Outlook, iCloud, Fastmail and Proton all support it; some websites reject a "+".
 */
const EMAIL =
  /^([A-Za-z0-9._%-]+)(?:\+[A-Za-z0-9._%+-]*)?@([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+)$/;

export const MAX_ALIAS_ADDRESS = 254;

/** The mailbox and domain of the user's own address, without any +tag it already had; null if it is not an address. */
export function parseAliasBase(address: string): { local: string; domain: string } | null {
  const t = address.trim();
  if (t.length === 0 || t.length > MAX_ALIAS_ADDRESS) return null;
  const m = EMAIL.exec(t);
  return m ? { local: m[1] as string, domain: (m[2] as string).toLowerCase() } : null;
}

/** me@gmail.com + "aarav482" -> me+aarav482@gmail.com. Null when the base is not an address. */
export function aliasAddress(base: string, tag: string): string | null {
  const parsed = parseAliasBase(base);
  return parsed ? `${parsed.local}+${tag}@${parsed.domain}` : null;
}
