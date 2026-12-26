import { useMemo, useState } from 'react';
import { canonicalZone, clockAt, zoneCity } from '@shared/calendar';

let all: string[] | null = null;
function allZones(): string[] {
  if (!all) {
    // Newer than the TypeScript lib we compile against.
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] };
    const list = intl.supportedValuesOf?.('timeZone') ?? ['Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney'];
    all = [...new Set(list.map(canonicalZone).filter((z): z is string => !!z))];
  }
  return all;
}
/** What people type for a zone that has another city's name. */
const ALSO: Record<string, string> = { 'Asia/Shanghai': 'beijing shenzhen guangzhou chengdu china', 'Asia/Calcutta': 'delhi mumbai bangalore india', 'Asia/Kolkata': 'delhi mumbai bangalore india', 'America/New_York': 'boston washington miami', 'America/Los_Angeles': 'san francisco seattle california', 'America/Chicago': 'houston dallas texas', 'Europe/London': 'uk england scotland', 'Asia/Tokyo': 'osaka kyoto japan', 'Europe/Berlin': 'munich hamburg germany', 'Europe/Paris': 'france', 'Europe/Madrid': 'barcelona spain' };

/** Choose a place by typing its city: the chosen one, then what matches. */
export function ZonePicker({ value, onChange, suggestions = [], label }: { value: string | null; onChange: (zone: string) => void; suggestions?: (string | null)[]; label: string }) {
  const [q, setQ] = useState('');
  const now = Date.now();
  const found = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [...new Set([value, ...suggestions].filter((z): z is string => !!z))].slice(0, 5);
    return allZones()
      .filter((z) => words.every((w) => `${z} ${zoneCity(z)} ${ALSO[z] ?? ''}`.toLowerCase().replace(/_/g, ' ').includes(w)))
      .sort((a, b) => Number(!zoneCity(a).toLowerCase().startsWith(words[0])) - Number(!zoneCity(b).toLowerCase().startsWith(words[0])) || zoneCity(a).localeCompare(zoneCity(b)))
      .slice(0, 6);
  }, [q, value, suggestions]);
  return (
    <div className="cal-field">
      <label>
        <span>{label}</span>
        <input type="search" className="form-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a city" autoComplete="off" data-testid="zone-search" />
      </label>
      <div className="cal-zones" role="group" aria-label={label}>
        {found.map((z) => (
          <button key={z} type="button" aria-pressed={z === value} onClick={() => { onChange(z); setQ(''); }} data-testid="zone-option">
            <strong>{zoneCity(z)}</strong>
            <span>{clockAt(now, z)} now</span>
          </button>
        ))}
        {!found.length && <p className="cal-hint">{q ? 'No city by that name. Try the biggest one nearby.' : 'Type a city to find it.'}</p>}
      </div>
    </div>
  );
}
