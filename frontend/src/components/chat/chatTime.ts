/** The times in a chat. The formatters are made once: making one per message costs more than drawing the message. */
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const dayWithYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** 14:32 — as the Chats list writes it (`chatRelativeTime`). */
export function formatChatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : time.format(d);
}

/** The local day of a moment, YYYY-MM-DD. */
export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The day pill: Today, Yesterday, "Monday 28 Sept", and with the year once it is another one. `today` is a `localDayKey`. */
export function formatChatDay(iso: string, today: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const key = localDayKey(d);
  if (key === today) return 'Today';
  const [y, m, dd] = today.split('-').map(Number);
  if (key === localDayKey(new Date(y, m - 1, dd - 1))) return 'Yesterday';
  return (d.getFullYear() === y ? day : dayWithYear).format(d).replace(',', '');
}
