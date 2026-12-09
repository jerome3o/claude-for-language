/**
 * The per-IP key for the public sign-in limits (services/email-login, the cost guard's `email` group):
 * an IPv4 address as it is; an IPv6 address by its /64 — one household / one host usually has a whole
 * /64, so keying on the full address would let it rotate through 2^64 keys.
 */
export function ipRateKey(ip: string): string {
  const raw = ip.trim().toLowerCase();
  if (!raw.includes(':')) return raw;
  const prefix = ipv6Prefix64(raw);
  return prefix ? `${prefix}::/64` : raw;
}

/** The first four 16-bit groups of an IPv6 address (`::` expanded, zone / embedded IPv4 handled), or null. */
function ipv6Prefix64(addr: string): string | null {
  let a = addr.replace(/^\[|\]$/g, '');
  const zone = a.indexOf('%');
  if (zone !== -1) a = a.slice(0, zone);
  // An embedded IPv4 tail (::ffff:1.2.3.4) counts as two groups.
  const v4 = a.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const parts = v4[1].split('.').map(Number);
    if (parts.some((n) => n > 255)) return null;
    a = a.slice(0, -v4[1].length) + `${((parts[0] << 8) | parts[1]).toString(16)}:${((parts[2] << 8) | parts[3]).toString(16)}`;
  }
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}
