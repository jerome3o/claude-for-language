/**
 * The weekly health & security report's e-mail bodies (docs/ANALYTICS.md "Security log & weekly report").
 * Pure: a `SecurityReport` in, text / HTML out — no D1, no model.
 *
 * Layout, top to bottom (the HTML and the plain text say the same things):
 * 1. the status line ("All quiet" / "N things need attention") and ONLY the flags that need action
 *    (high + medium), one line each with where to look; the info flags as a short "FYI" list;
 * 2. "Key numbers": this week, last week, a ▲ / ▼ change (red = worse, green = better, grey = neither) and a bar
 *    per day — last week's days in grey, then this week's in blue, on one scale;
 * 3. the details (health, accounts & access, probing): top 5 of each list with "+N more", a quiet item one
 *    "all quiet" row.
 *
 * The HTML is built for Gmail (web + Android): tables and inline styles only, no SVG, no script, no external
 * images (bars are sized table cells); one 600px column; a `prefers-color-scheme` block for clients that honour it.
 * What counts as a finding is decided in report.ts (`computeFlags`); this file only lays it out.
 */
import { addDays } from '@shared/security/log';
import type { KnownTrafficLine, ReportFlag, SecurityReport, TrendBetter, TrendMetric } from './report';

// ── Pure helpers (tested) ───────────────────────────────────────────────

export type Tone = 'bad' | 'good' | 'neutral';

/** Text colours for a change; status colours, always beside a ▲ / ▼ so the colour is never the only cue. */
export const TONE_COLOR: Record<Tone, string> = { bad: '#c4320a', good: '#067647', neutral: '#667085' };
/** The daily bars: this week (blue), last week (grey), a day with nothing (a 1px baseline). */
export const BAR_COLOR = { now: '#257de0', prev: '#b9c0cb', zero: '#dfe3e8' } as const;
const SEVERITY_COLOR = { high: '#c4320a', medium: '#b54708', info: '#667085' } as const;

const finite = (n: number): number => (Number.isFinite(n) ? n : 0);
const oneDecimal = (n: number): string => String(Math.round(n * 10) / 10);

/** 1,298 · 12.3k · 4.5M — short enough for a phone column. */
export function formatCount(n: number): string {
  const v = finite(n);
  const a = Math.abs(v);
  if (a >= 1e9) return `${oneDecimal(v / 1e9)}B`;
  if (a >= 1e6) return `${oneDecimal(v / 1e6)}M`;
  if (a >= 1e4) return `${oneDecimal(v / 1e3)}k`;
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatValue(n: number, unit: 'count' | 'usd'): string {
  if (unit === 'count') return formatCount(n);
  const v = finite(n);
  return Math.abs(v) >= 1e4 ? `$${formatCount(v)}` : `$${v.toFixed(2)}`;
}

export interface TrendDelta {
  arrow: '▲' | '▼' | '';
  /** "44%", "new" (from zero), "same", "–" (zero both weeks), or "no data last week" (nothing to compare with). */
  text: string;
  tone: Tone;
}

export const NO_BASELINE_TEXT = 'no data last week';

/**
 * This window against the one before: arrow, a short percentage, and whether that is good news. `noBaseline`: the
 * window before has no data at all (the security log did not exist yet) — never "new" / "up from 0". Pure.
 */
export function trendDelta(now: number, prev: number, better: TrendBetter, noBaseline = false): TrendDelta {
  const n = finite(now);
  const p = finite(prev);
  const diff = n - p;
  if (noBaseline) return { arrow: '', text: n === 0 ? '–' : NO_BASELINE_TEXT, tone: 'neutral' };
  if (Math.abs(diff) < 1e-9) return { arrow: '', text: n === 0 ? '–' : 'same', tone: 'neutral' };
  const up = diff > 0;
  let text: string;
  if (p <= 0) text = 'new';
  else {
    const pct = (Math.abs(diff) / p) * 100;
    text = pct >= 1000 ? '>999%' : pct < 1 ? '<1%' : `${Math.round(pct)}%`;
  }
  const tone: Tone = better === 'neutral' ? 'neutral' : up === (better === 'higher') ? 'good' : 'bad';
  return { arrow: up ? '▲' : '▼', text, tone };
}

/**
 * Bar heights in px on one shared scale: the largest value gets `maxPx`, nothing gets 0, and any value above zero
 * at least `minPx` so a small day stays visible next to a huge one. Negative / non-numbers count as 0. Pure.
 */
export function barHeights(values: number[], maxPx: number, minPx = 2): number[] {
  const clean = values.map((v) => Math.max(0, finite(v)));
  const max = Math.max(0, ...clean);
  if (max <= 0) return clean.map(() => 0);
  return clean.map((v) => (v <= 0 ? 0 : Math.max(minPx, Math.min(maxPx, Math.round((v / max) * maxPx)))));
}

const BLOCKS = '▁▂▃▄▅▆▇█';
/** The same bars for the plain text: one block character per day ("·" for nothing), on one scale. Pure. */
export function sparkText(values: number[]): string {
  const h = barHeights(values, BLOCKS.length, 1);
  return h.map((x) => (x === 0 ? '·' : BLOCKS[x - 1])).join('');
}

/** What a known source did, in a few words ("e-mail sign-in tries, 401s"). Pure. */
export function knownTrafficWhat(k: Pick<KnownTrafficLine, 'kinds'>): string {
  const word = (kind: string) =>
    kind.startsWith('email_code.') ? 'e-mail sign-in tries'
      : kind.startsWith('auth.') ? '401s'
        : kind === 'probe.not_found' ? 'unknown routes'
          : kind === 'rate.limited' ? 'rate limits'
            : kind;
  return [...new Set(k.kinds.map((x) => word(x.kind)))].join(', ');
}

/** A flag's message is "what — why": the headline and the reason, for a one-line list. */
export function splitFlag(message: string): { head: string; why: string } {
  const i = message.indexOf(' — ');
  const [head, why] = i < 0 ? [message, ''] : [message.slice(0, i), message.slice(i + 3)];
  return { head: head.replace(/\.$/, ''), why };
}

/**
 * Where to look for each rule: an app page (linked), a public file (linked) or the MCP tool to ask Claude for.
 * A new rule in `computeFlags` without a line here falls back to `security_report`.
 */
export const FLAG_WHERE: Record<string, { label: string; path?: string; url?: string; mcp?: string }> = {
  email_code_failures: { label: 'e-mail code events', mcp: 'security_events { kind: "email_code." }' },
  ip_many_accounts: { label: 'that IP\'s events', mcp: 'security_events { ip: "…" }' },
  admin_attempts: { label: 'admin-route refusals', mcp: 'security_events { kind: "admin.denied" }' },
  invite_guessing: { label: 'invite failures', mcp: 'security_events { kind: "invite.invalid" }' },
  auth_401_spike: { label: '401 events', mcp: 'security_events { kind: "auth.invalid_session" }' },
  error_rate: { label: 'recent errors', mcp: 'recent_errors' },
  tts_paused: { label: 'Audio settings', path: '/admin/audio' },
  cost_guard: { label: 'cost-guard refusals', mcp: 'security_events { kind: "cost_guard.trip" }' },
  ai_near_cap: { label: 'AI usage', mcp: 'ai_usage' },
  mcp_oauth_failures: { label: 'MCP sign-in failures', mcp: 'security_events { kind: "mcp_oauth.failed" }' },
  csp_new_origin: { label: 'frontend/public/_headers', url: 'https://github.com/jerome3o/claude-for-language/blob/main/frontend/public/_headers' },
  scanner_spike: { label: 'scanner hits', mcp: 'security_events { kind: "probe.not_found" }' },
  log_overflow: { label: 'the overflow rows', mcp: 'security_events { kind: "log.overflow" }' },
  access_requests: { label: 'Admin → access requests', path: '/admin' },
  known_traffic: { label: 'docs/ANALYTICS.md "Known traffic"', url: 'https://github.com/jerome3o/claude-for-language/blob/main/docs/ANALYTICS.md#security-log--weekly-report' },
  crashes: { label: 'crash reports', mcp: 'list_crash_reports' },
  system_kills: { label: 'crash reports', mcp: 'list_crash_reports' },
  user_closes: { label: 'crash reports', mcp: 'list_crash_reports' },
  csp_one_browser: { label: 'CSP events', mcp: 'security_events { kind: "csp.violation" }' },
  job_failures: { label: 'recent errors', mcp: 'recent_errors' },
};

function whereFor(rule: string, appUrl: string): { label: string; href: string | null; mcp: string | null } {
  const w = FLAG_WHERE[rule] ?? { label: 'the full report', mcp: 'security_report' };
  const href = w.path ? `${appUrl}${w.path}` : w.url ?? null;
  return { label: w.label, href, mcp: w.mcp ?? null };
}

export interface ReportStatus {
  level: 'high' | 'medium' | 'quiet';
  title: string;
  detail: string;
}

/** The headline: is anything wrong? */
export function reportStatus(r: SecurityReport): ReportStatus {
  const high = r.flags.filter((f) => f.severity === 'high').length;
  const medium = r.flags.filter((f) => f.severity === 'medium').length;
  const info = r.flags.length - high - medium;
  const fyi = info ? `${info} FYI` : '';
  if (high + medium === 0) return { level: 'quiet', title: 'All quiet', detail: ['Nothing needs action this week', fyi].filter(Boolean).join(' · ') };
  const n = high + medium;
  const parts = [high ? `${high} high` : '', medium ? `${medium} medium` : '', fyi].filter(Boolean);
  return { level: high ? 'high' : 'medium', title: `${n} thing${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} attention`, detail: parts.join(' · ') };
}

// ── The detail model (text and HTML render the same rows) ──────────────

interface DetailItem {
  name: string;
  /** Drawn as a bar (HTML) and shown as a number; `display` overrides the number's text. */
  count: number;
  display?: string;
  note?: string;
  isNew?: boolean;
}
interface DetailRow {
  label: string;
  value: string;
  /** Nothing to see: one muted "all quiet" style row. */
  quiet?: boolean;
  items?: DetailItem[];
  more?: number;
}
export interface DetailSection {
  title: string;
  rows: DetailRow[];
}

const TOP = 5;
const usd = (n: number) => `$${finite(n).toFixed(2)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;
const top = <T>(xs: T[], map: (x: T) => DetailItem): Pick<DetailRow, 'items' | 'more'> => ({ items: xs.slice(0, TOP).map(map), more: Math.max(0, xs.length - TOP) });

/** The report's details as rows: top 5 of each list (+N more), quiet items collapsed. Pure. */
export function detailSections(r: SecurityReport): DetailSection[] {
  const h = r.health;
  const a = r.accounts;
  const p = r.probing;
  const req = h.requests;

  const health: DetailRow[] = [];
  health.push(req.errors_5xx
    ? { label: 'Server errors', value: `${formatCount(req.errors_5xx)} of ${formatCount(req.total)} requests (${req.error_rate_pct}%) · 4xx ${formatCount(req.by_class['4xx'] ?? 0)}`, ...top(h.top_5xx_routes, (x) => ({ name: x.route, count: x.count, ...(x.error ? { note: x.error } : {}) })) }
    : { label: 'Server errors', value: `none in ${formatCount(req.total)} requests`, quiet: true });
  health.push(h.job_failures.length
    ? { label: 'Background jobs', value: `${plural(h.job_failures.reduce((n, j) => n + j.failed, 0), 'failure')}`, ...top([...h.job_failures].sort((x, y) => y.failed - x.failed), (j) => ({ name: j.job, count: j.failed })) }
    : { label: 'Background jobs', value: 'none failed', quiet: true });
  if (h.sentence_job_errors.length) {
    health.push({ label: 'Sentence errors', value: 'why sentence-set jobs gave up (3 tries)', ...top(h.sentence_job_errors, (e) => ({ name: e.error, count: e.count })) });
  }
  const tts = h.tts.providers;
  const waiting = h.tts.clip_failures_waiting ? ` · ${plural(h.tts.clip_failures_waiting, 'clip')} waiting to retry` : '';
  if (tts === null) health.push({ label: 'Text-to-speech', value: `status unavailable${waiting}` });
  else if (!tts.length) health.push({ label: 'Text-to-speech', value: `no provider configured${waiting}` });
  else if (tts.every((t) => !t.problem && t.available) && !waiting) health.push({ label: 'Text-to-speech', value: `all ok (${tts.map((t) => t.name).join(', ')})`, quiet: true });
  else {
    health.push({
      label: 'Text-to-speech',
      value: tts.map((t) => `${t.name} ${t.problem ? `PAUSED (${t.problem}${t.paused_until ? `, until ${t.paused_until.slice(0, 16).replace('T', ' ')} UTC` : ''})` : t.available ? 'ok' : 'unavailable'}`).join(' · ') + waiting,
    });
  }
  const ai = h.ai;
  health.push({
    label: 'AI',
    value: `${usd(ai.spend_usd)} over ${plural(ai.calls, 'call')} (last week ${usd(ai.prev_spend_usd)}) · cap ${ai.daily_cap_usd === null ? 'off' : `${usd(ai.daily_cap_usd)} a person a day`}${ai.max_user_day ? ` · highest day ${usd(ai.max_user_day.usd)} (${ai.max_user_day.who}, ${ai.max_user_day.day})` : ''}`,
    ...top(ai.top_users, (u) => ({ name: u.who, count: u.usd, display: usd(u.usd) })),
  });
  const trips = h.cost_guard_trips.reduce((n, t) => n + t.count, 0);
  health.push(trips
    ? { label: 'Cost guard', value: `${plural(trips, 'refusal')}`, ...top(h.cost_guard_trips, (t) => ({ name: `${t.who} · ${t.reason}`, count: t.count })) }
    : { label: 'Cost guard', value: 'no refusals', quiet: true });
  const crashTotal = h.crashes.reduce((n, c) => n + c.count, 0);
  const killTotal = h.system_kills.reduce((n, k) => n + k.count, 0);
  const kills = killTotal ? ` · ${plural(killTotal, 'system kill')} (not crashes: ${h.system_kills.map((k) => `${k.reason} ${k.count}`).join(', ')})` : '';
  const closeTotal = (h.user_closes ?? []).reduce((n, k) => n + k.count, 0);
  const closes = closeTotal ? ` · closed by the person ${closeTotal}× while frozen / right after leaving (not crashes: ${h.user_closes.map((k) => `${k.reason} ${k.count}`).join(', ')})` : '';
  health.push(crashTotal || h.errors_shown || killTotal || closeTotal
    ? { label: 'Crashes & errors', value: `${crashTotal ? h.crashes.map((c) => `${c.client} ${c.count}`).join(' · ') : 'no crashes'} · ${plural(h.errors_shown, 'error')} shown to people${kills}${closes}` }
    : { label: 'Crashes & errors', value: 'no crash reports, no errors shown', quiet: true });
  if (h.log_overflow.length) health.push({ label: 'Log over its cap', value: h.log_overflow.map((o) => `${o.kind} ${formatCount(o.count)}`).join(' · ') });

  const accounts: DetailRow[] = [];
  accounts.push(a.new_accounts.length
    ? { label: 'New accounts', value: `${a.new_accounts.slice(0, TOP).map((u) => u.email ?? u.name ?? '?').join(', ')}${a.new_accounts.length > TOP ? ` +${a.new_accounts.length - TOP} more` : ''}` }
    : { label: 'New accounts', value: 'none', quiet: true });
  accounts.push(a.sign_ins.length
    ? { label: 'Sign-ins', value: plural(a.sign_ins.reduce((n, s) => n + s.count, 0), 'sign-in'), ...top(a.sign_ins, (s) => ({ name: s.method, count: s.count, note: `${s.users} ${s.users === 1 ? 'person' : 'people'}` })) }
    : { label: 'Sign-ins', value: 'none recorded', quiet: true });
  accounts.push(a.refused_sign_ins.length
    ? { label: 'Refused sign-ins', value: plural(a.refused_sign_ins.reduce((n, x) => n + x.count, 0), 'refusal'), ...top(a.refused_sign_ins, (x) => ({ name: x.reason, count: x.count })) }
    : { label: 'Refused sign-ins', value: 'none', quiet: true });
  accounts.push(a.access_requests.length
    ? { label: 'Access requests', value: `${a.access_requests.filter((x) => x.status === 'pending').length} pending`, ...top(a.access_requests, (x) => ({ name: x.email, count: x.attempts, display: `${x.attempts}×`, note: `${x.country ?? '??'} · ${x.status}` })) }
    : { label: 'Access requests', value: 'none', quiet: true });
  if (a.access_requests_likely_bots || a.access_requests_robot_typed) {
    accounts.push({
      label: 'Likely bots',
      value: [
        a.access_requests_likely_bots ? `${formatCount(a.access_requests_likely_bots)} generated name.12345@gmail.com sign-up${a.access_requests_likely_bots === 1 ? '' : 's'} (not pinged, listed apart on the admin page)` : '',
        a.access_requests_robot_typed ? `${formatCount(a.access_requests_robot_typed)} unverified address${a.access_requests_robot_typed === 1 ? '' : 'es'} typed only by known traffic (Play's pre-launch robot)` : '',
      ].filter(Boolean).join(' · '),
    });
  }
  accounts.push({ label: 'Invites', value: `${a.invites_created} created · ${a.invites_used} used`, quiet: !a.invites_created && !a.invites_used });
  if (a.email_code.length) accounts.push({ label: 'E-mail codes', value: a.email_code.map((e) => `${e.kind} ${formatCount(e.count)}`).join(' · ') });

  const probing: DetailRow[] = [];
  const baseline = r.baseline.prev_has_security_log;
  const lastWeek = (n: number) => (baseline ? `last week ${formatCount(n)}` : NO_BASELINE_TEXT);
  if (!p.totals.length) probing.push({ label: 'Probing', value: `nothing refused or probed${r.known_traffic.length ? ' (known traffic aside)' : ''}`, quiet: true });
  else {
    probing.push({ label: 'By kind', value: `${formatCount(p.distinct_ips)} anonymous IPs (${lastWeek(p.prev_distinct_ips)})${r.known_traffic.length ? ' · known traffic aside' : ''}`, ...top(p.totals, (t) => ({ name: t.kind, count: t.count, note: lastWeek(t.prev) })) });
    if (p.top_ips.length) {
      probing.push({
        label: 'Top IPs',
        value: 'anonymous only · "new" = not seen last week',
        ...top(p.top_ips, (ip) => ({ name: ip.ip, count: ip.count, isNew: ip.is_new, note: [[ip.country, ip.as_org].filter(Boolean).join(', ') || 'unknown network', ip.kinds.join(', '), ip.paths.join(' ')].filter(Boolean).join(' · ') })),
      });
    }
    if (p.top_networks.length) probing.push({ label: 'Networks', value: '', ...top(p.top_networks, (n) => ({ name: n.network, count: n.count, isNew: n.is_new, note: `${n.ips} IP${n.ips === 1 ? '' : 's'}` })) });
    if (p.top_countries.length) probing.push({ label: 'Countries', value: p.top_countries.map((c) => `${c.country} ${formatCount(c.count)}`).join(' · ') });
    if (p.scanner_hits.length) probing.push({ label: 'Scanner paths', value: '', ...top(p.scanner_hits, (s) => ({ name: s.family, count: s.count, note: `${s.ips} IP${s.ips === 1 ? '' : 's'}` })) });
  }
  if (r.known_traffic.length) {
    probing.push({
      label: 'Known traffic',
      value: 'not counted above (network + user agent, shared/security/knownTraffic.ts)',
      ...top(r.known_traffic, (k) => ({
        name: k.label,
        count: k.count,
        note: [k.count ? `${k.ips} IP${k.ips === 1 ? '' : 's'}, ${k.networks.join(', ')}` : '', k.count ? knownTrafficWhat(k) : '', lastWeek(k.prev)].filter(Boolean).join(' · '),
      })),
    });
  }

  return [
    { title: 'Health', rows: health },
    { title: 'Accounts & access', rows: accounts },
    { title: 'Probing', rows: probing },
  ];
}

// ── Subject, text ───────────────────────────────────────────────────────

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtWeekday = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function reportSubject(r: SecurityReport): string {
  const serious = r.flags.filter((f) => f.severity !== 'info').length;
  const head = serious ? `${serious} thing${serious === 1 ? '' : 's'} to look at` : 'all quiet';
  return `Health & security: ${head} (${fmtDay(r.window.from_day)} – ${fmtDay(r.window.to_day)})`;
}

const windowLine = (r: SecurityReport) =>
  `${fmtDay(r.window.from_day)} – ${fmtDay(r.window.to_day)} ${r.window.to_day.slice(0, 4)} (${r.window.days} day${r.window.days === 1 ? '' : 's'}, UTC) · vs ${fmtDay(r.window.prev_from_day)} – ${fmtDay(r.window.prev_to_day)}`;
const weekWord = (r: SecurityReport) => (r.window.days === 7 ? 'week' : `${r.window.days} days`);
const actionFlags = (r: SecurityReport) => r.flags.filter((f) => f.severity !== 'info');
const fyiFlags = (r: SecurityReport) => r.flags.filter((f) => f.severity === 'info');

function itemText(i: DetailItem): string {
  return `${i.isNew ? '[new] ' : ''}${i.name} ${i.display ?? formatCount(i.count)}${i.note ? ` (${i.note})` : ''}`;
}

export function renderReportText(r: SecurityReport): string {
  const status = reportStatus(r);
  const out: string[] = [
    'HEALTH & SECURITY REPORT',
    windowLine(r),
    '',
    `STATUS: ${status.title}${status.detail ? ` (${status.detail})` : ''}`,
  ];
  const action = actionFlags(r);
  if (action.length) {
    out.push('', 'NEEDS ACTION');
    action.forEach((f, i) => {
      const { head, why } = splitFlag(f.message);
      const where = whereFor(f.rule, r.app_url);
      out.push(`${i + 1}. [${f.severity}] ${head}`);
      if (why) out.push(`   Why: ${why}`);
      out.push(`   Look: ${where.href ? `${where.label} ${where.href}` : `MCP ${where.mcp}`}`);
    });
  }
  const fyi = fyiFlags(r);
  if (fyi.length) {
    out.push('', 'FYI');
    for (const f of fyi) {
      const where = whereFor(f.rule, r.app_url);
      out.push(`- ${splitFlag(f.message).head} → ${where.href ?? `MCP ${where.mcp}`}`);
    }
  }

  out.push('', `KEY NUMBERS — this ${weekWord(r)} vs last; bars = one per day, last ${weekWord(r)} | this ${weekWord(r)}`);
  const since = noBaselineNote(r);
  if (since) out.push(`  (${since})`);
  let group = '';
  for (const m of r.trends) {
    if (m.group !== group) out.push(`  ${(group = m.group)}`);
    const d = trendDelta(m.now, m.prev, m.better, m.no_baseline);
    const change = d.arrow ? `${d.arrow} ${d.text}${d.tone === 'neutral' ? '' : d.tone === 'bad' ? ' (worse)' : ' (better)'}` : d.text;
    const spark = sparkPair(m);
    const before = m.no_baseline ? NO_BASELINE_TEXT : `last ${weekWord(r)} ${formatValue(m.prev, m.unit)}`;
    out.push(`- ${m.label}: ${formatValue(m.now, m.unit)} (${before})${m.no_baseline ? '' : ` ${change}`}${spark ? `   ${spark}` : ''}`);
  }

  for (const s of detailSections(r)) {
    out.push('', s.title.toUpperCase());
    for (const row of s.rows) {
      const value = row.quiet ? `✓ ${row.value}` : row.value;
      out.push(`- ${row.label}: ${value}`.replace(/: $/, ':'));
      for (const i of row.items ?? []) out.push(`    ${itemText(i)}`);
      if (row.more) out.push(`    +${row.more} more`);
    }
  }
  out.push(
    '',
    'Counts from the security log are approximate (hits are batched per server instance; a few can be lost).',
    'More: MCP security_report { days } · security_events { kind, ip, email, days } · admin_list_access_requests · recent_errors · list_crash_reports · ai_usage',
    'API: GET /api/admin/security/report?days=7 · GET /api/admin/security/events?ip=…',
  );
  return out.join('\n');
}

/** The line under the key numbers when some of them have nothing to compare with (the log is new). */
function noBaselineNote(r: SecurityReport): string {
  if (!r.trends.some((m) => m.no_baseline)) return '';
  const since = r.baseline.security_log_since;
  return `"${NO_BASELINE_TEXT}": the security log ${since ? `started on ${fmtDay(since)}` : 'has no data yet'}, so its numbers have nothing to compare with`;
}

/** Last window's days then this window's, one shared scale ("·▁▃ | ▅█▂"); only this window's past 14 days. */
function sparkPair(m: TrendMetric): string {
  if (!m.daily.length) return '';
  if (m.daily.length > 14) return sparkText(m.daily);
  const s = sparkText([...m.prev_daily, ...m.daily]);
  return `${s.slice(0, m.prev_daily.length)} | ${s.slice(m.prev_daily.length)}`;
}

// ── HTML ────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const C = {
  page: '#eef1f5',
  card: '#ffffff',
  text: '#1d2939',
  muted: '#667085',
  line: '#e4e7ec',
  soft: '#f6f7f9',
  link: '#1d63c1',
  quiet: '#067647',
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** The daily bars of one key number: last window's days in grey, a gap, this window's in blue (one scale). */
function barsHtml(m: TrendMetric, r: SecurityReport): string {
  const both = m.daily.length <= 14;
  const values = both ? [...m.prev_daily, ...m.daily] : m.daily;
  const days = both
    ? [...m.prev_daily.map((_, i) => addDays(r.window.prev_from_day, i)), ...m.daily.map((_, i) => addDays(r.window.from_day, i))]
    : m.daily.map((_, i) => addDays(r.window.from_day, i));
  const MAX = 22;
  const hs = barHeights(values, MAX);
  const width = both ? 4 : Math.max(1, Math.floor(84 / values.length) - 1);
  const cells = hs.map((hpx, i) => {
    const isPrev = both && i < m.prev_daily.length;
    const color = hpx === 0 ? BAR_COLOR.zero : isPrev ? BAR_COLOR.prev : BAR_COLOR.now;
    const gap = both && i === m.prev_daily.length ? '<td style="width:3px"></td>' : '';
    const title = `${fmtWeekday(days[i])}: ${formatValue(values[i], m.unit)}`;
    // Kept short: twelve rows of fourteen bars must stay far below Gmail's ~100 KB clipping point.
    return `${gap}<td title="${esc(title)}"><div style="width:${width}px;height:${Math.max(1, hpx)}px;background:${color}"></div></td>`;
  });
  return `<table role="presentation" cellpadding="0" cellspacing="1" border="0" align="right" height="${MAX}"><tr valign="bottom">${cells.join('')}</tr></table>`;
}

function linkOrTool(rule: string, r: SecurityReport): string {
  const w = whereFor(rule, r.app_url);
  if (w.href) return `<a href="${esc(w.href)}" class="lk" style="color:${C.link};text-decoration:underline">${esc(w.label)}</a>`;
  return `<span style="font-family:Menlo,Consolas,monospace;font-size:12px;color:${C.muted}">${esc(w.mcp ?? '')}</span>`;
}

function statusHtml(r: SecurityReport): string {
  const s = reportStatus(r);
  const color = s.level === 'high' ? SEVERITY_COLOR.high : s.level === 'medium' ? SEVERITY_COLOR.medium : TONE_COLOR.good;
  const bg = s.level === 'high' ? '#fef3f2' : s.level === 'medium' ? '#fffaeb' : '#ecfdf3';
  const icon = s.level === 'quiet' ? '&#10003;' : '!';
  return `<tr><td style="padding:0 20px 4px"><table ${TABLE} width="100%" class="status" style="background-color:${bg};border-left:4px solid ${color};border-radius:8px" bgcolor="${bg}"><tr>
<td width="36" valign="middle" style="padding:12px 0 12px 14px;width:36px"><div style="width:28px;height:28px;border-radius:14px;background-color:${color};color:#ffffff;font-size:16px;font-weight:700;line-height:28px;text-align:center">${icon}</div></td>
<td valign="middle" style="padding:12px 14px"><div style="font-size:19px;font-weight:700;color:${color};line-height:1.25">${esc(s.title)}</div>${s.detail ? `<div class="mu" style="font-size:13px;color:${C.muted};margin-top:2px">${esc(s.detail)}</div>` : ''}</td>
</tr></table></td></tr>`;
}

function flagRowsHtml(flags: ReportFlag[], r: SecurityReport, compact: boolean): string {
  return flags.map((f) => {
    const { head, why } = splitFlag(f.message);
    const dot = SEVERITY_COLOR[f.severity];
    const label = f.severity === 'info' ? '' : `<span style="font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${dot}">${f.severity}</span> `;
    return `<tr><td width="14" valign="top" style="padding:${compact ? 5 : 9}px 0 0;width:14px"><div style="width:8px;height:8px;border-radius:4px;background-color:${dot};font-size:0;line-height:0">&nbsp;</div></td>
<td valign="top"${compact ? ' style="padding:2px 0 4px"' : ` class="ln" style="padding:6px 0 8px;border-bottom:1px solid ${C.line}"`}><div class="tx" style="font-size:${compact ? 14 : 15}px;line-height:1.4;color:${C.text}">${label}${compact ? esc(head) : `<strong>${esc(head)}</strong>`}</div>
<div class="mu" style="font-size:13px;line-height:1.4;color:${C.muted}">${!compact && why ? `${esc(why)} · ` : ''}Look: ${linkOrTool(f.rule, r)}</div></td></tr>`;
  }).join('\n');
}

function sectionTitle(text: string, sub = ''): string {
  return `<tr><td style="padding:22px 20px 6px"><div class="tx" style="font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${C.text}">${esc(text)}</div>${sub ? `<div class="mu" style="font-size:12px;color:${C.muted};margin-top:2px">${sub}</div>` : ''}</td></tr>`;
}

function keyNumbersHtml(r: SecurityReport): string {
  const head = (t: string, align = 'right', w = '') => `<td${w ? ` width="${w}"` : ''} class="mu ln" style="padding:4px 4px 6px;font-size:11px;font-weight:600;color:${C.muted};text-align:${align};border-bottom:1px solid ${C.line}">${t}</td>`;
  const rows: string[] = [`<tr>${head('', 'left')}${head(r.window.days === 7 ? 'This wk' : 'Now', 'right', '50')}${head(r.window.days === 7 ? 'Last wk' : 'Before', 'right', '50')}${head('Change', 'right', '60')}${head('Per day', 'right', '92')}</tr>`];
  let group = '';
  for (const m of r.trends) {
    if (m.group !== group) {
      group = m.group;
      rows.push(`<tr><td colspan="5" class="mu" style="padding:10px 4px 2px;font-size:11px;font-weight:600;color:${C.muted}">${esc(group)}</td></tr>`);
    }
    const d = trendDelta(m.now, m.prev, m.better, m.no_baseline);
    const change = d.arrow
      ? `<span style="color:${TONE_COLOR[d.tone]};font-weight:600;white-space:nowrap">${d.arrow}&nbsp;${esc(d.text)}</span>`
      : d.text === NO_BASELINE_TEXT
        ? `<span style="color:${C.muted};font-size:11px;white-space:normal;line-height:1.2;display:inline-block">no data<br>last week</span>`
        : `<span style="color:${C.muted}">${esc(d.text)}</span>`;
    const td = (cls: string, style: string, html: string) => `<td class="${cls}" style="padding:5px 4px;border-bottom:1px solid ${C.line};${style}">${html}</td>`;
    rows.push(`<tr>${[
      td('tx ln', `color:${C.text};white-space:normal`, esc(m.label)),
      td('tx ln', `text-align:right;font-weight:700;color:${C.text}`, esc(formatValue(m.now, m.unit))),
      td('mu ln', `text-align:right;color:${C.muted}`, m.no_baseline ? '–' : esc(formatValue(m.prev, m.unit))),
      td('ln', 'text-align:right;font-size:13px', change),
      td('ln', 'padding-left:6px', barsHtml(m, r)),
    ].join('')}</tr>`);
  }
  const sw = (c: string) => `<span style="display:inline-block;width:9px;height:9px;background-color:${c};vertical-align:middle"></span>`;
  const legend = `<div class="mu" style="font-size:12px;color:${C.muted};padding:8px 4px 0;line-height:1.5">Bars: one per day, ${sw(BAR_COLOR.prev)} last ${weekWord(r)} then ${sw(BAR_COLOR.now)} this ${weekWord(r)}, one scale per row. <span style="color:${TONE_COLOR.bad}">▲▼ red</span> = worse, <span style="color:${TONE_COLOR.good}">green</span> = better, grey = neither. CSP excludes known harmless hosts${r.known_traffic.length ? '; known traffic is left out' : ''}.${noBaselineNote(r) ? ` ${esc(noBaselineNote(r))}.` : ''}</div>`;
  return `<tr><td style="padding:0 16px"><table ${TABLE} width="100%" style="border-collapse:collapse;font-size:14px;white-space:nowrap">${rows.join('\n')}</table>${legend}</td></tr>`;
}

function itemsHtml(items: DetailItem[], more: number): string {
  const max = Math.max(0, ...items.map((i) => finite(i.count)));
  const rows = items.map((i) => {
    const w = max > 0 ? Math.max(2, Math.round((finite(i.count) / max) * 40)) : 0;
    const badge = i.isNew ? `<b style="font-size:10px;color:#fff;background:${SEVERITY_COLOR.medium};border-radius:3px;padding:0 4px">NEW</b> ` : '';
    const note = i.note ? `<br><span class="mu" style="color:${C.muted};font-size:12px">${esc(i.note)}</span>` : '';
    return `<tr><td class="tx" style="padding:3px 6px 3px 0;color:${C.text};word-break:break-word">${badge}${esc(i.name)}${note}</td>`
      + `<td width="44" valign="top" style="padding-top:8px"><div style="width:${w}px;height:6px;background:${BAR_COLOR.now}"></div></td>`
      + `<td width="44" valign="top" class="tx" style="padding:3px 0;text-align:right;font-weight:600;color:${C.text}">${esc(i.display ?? formatCount(i.count))}</td></tr>`;
  });
  if (more) rows.push(`<tr><td colspan="3" class="mu" style="padding:2px 0;font-size:12px;color:${C.muted}">+${more} more</td></tr>`);
  return `<table ${TABLE} width="100%" style="margin-top:4px;font-size:13px;line-height:1.35">${rows.join('\n')}</table>`;
}

function detailHtml(s: DetailSection): string {
  const rows = s.rows.map((row) => {
    const value = row.quiet
      ? `<span style="color:${C.quiet}">&#10003;</span> <span class="mu" style="color:${C.muted}">${esc(row.value)}</span>`
      : row.value ? `<span class="tx" style="color:${C.text}">${esc(row.value)}</span>` : '';
    return `<tr><td width="96" valign="top" class="mu ln" style="padding:8px 8px 8px 0;border-top:1px solid ${C.line};font-size:12px;font-weight:600;line-height:1.5;color:${C.muted}">${esc(row.label)}</td>`
      + `<td valign="top" class="ln" style="padding:6px 0;border-top:1px solid ${C.line};font-size:14px;line-height:1.4">${value}${row.items?.length ? itemsHtml(row.items, row.more ?? 0) : ''}</td></tr>`;
  });
  return `${sectionTitle(s.title)}<tr><td style="padding:0 20px"><table ${TABLE} width="100%">${rows.join('\n')}</table></td></tr>`;
}

export function renderReportHtml(r: SecurityReport): string {
  const action = actionFlags(r);
  const fyi = fyiFlags(r);
  const parts: string[] = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">',
    `<title>${esc(reportSubject(r))}</title>`,
    '<style>@media (prefers-color-scheme: dark){.bg{background-color:#0c111d !important}.card{background-color:#161b26 !important}.tx{color:#f0f2f5 !important}.mu{color:#98a2b3 !important}.ln{border-color:#2b3445 !important}.status{background-color:#1f2633 !important}.lk{color:#84adff !important}}</style>',
    `</head><body class="bg" style="margin:0;padding:0;background-color:${C.page}">`,
    `<table ${TABLE} width="100%" class="bg" bgcolor="${C.page}" style="background-color:${C.page}"><tr><td align="center" style="padding:16px 8px">`,
    `<table ${TABLE} width="100%" class="card" bgcolor="${C.card}" style="max-width:600px;width:100%;background-color:${C.card};border-radius:12px;font-family:${FONT};color:${C.text}">`,
    `<tr><td style="padding:20px 20px 12px"><div class="tx" style="font-size:20px;font-weight:700;color:${C.text}">Health &amp; security</div><div class="mu" style="font-size:13px;color:${C.muted};margin-top:2px">${esc(windowLine(r))}</div></td></tr>`,
    statusHtml(r),
  ];
  if (action.length) {
    parts.push(sectionTitle('Needs action'), `<tr><td style="padding:0 20px"><table ${TABLE} width="100%">${flagRowsHtml(action, r, false)}</table></td></tr>`);
  }
  if (fyi.length) {
    parts.push(sectionTitle('FYI'), `<tr><td style="padding:0 20px"><table ${TABLE} width="100%">${flagRowsHtml(fyi, r, true)}</table></td></tr>`);
  }
  parts.push(sectionTitle('Key numbers', `This ${weekWord(r)} against the ${weekWord(r)} before`), keyNumbersHtml(r));
  for (const s of detailSections(r)) parts.push(detailHtml(s));
  parts.push(
    `<tr><td class="mu" style="padding:20px;font-size:12px;line-height:1.5;color:${C.muted}">Counts from the security log are approximate. Admin only — IPs and e-mails from the security log (kept 90 days). More: ask Claude for <span style="font-family:Menlo,Consolas,monospace">security_report</span> / <span style="font-family:Menlo,Consolas,monospace">security_events</span>. docs/ANALYTICS.md "Security log &amp; weekly report".</td></tr>`,
    '</table></td></tr></table></body></html>',
  );
  return parts.join('\n');
}
