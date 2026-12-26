/** The shared calendar's last copies on this device (localStorage, keys per account), for reading offline. */
const PREFIX = 'calendar:';

export function readCalendarCopy<T>(key: string): T | undefined {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}
export function writeCalendarCopy(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the calendar then needs the network */
  }
}
/** Someone else signs in: nothing of the last person's calendar stays. */
export function clearCalendarCopies(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch {
    /* blocked */
  }
}
