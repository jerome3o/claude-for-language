/**
 * The security log & health report, ADMIN ONLY (docs/ANALYTICS.md "Security log & weekly report").
 * The MCP tools `security_report` / `security_events` call these as the signed-in admin.
 *
 *   GET  /api/admin/security/report?days=7&format=json|text|html   the report for the last `days` days (today included)
 *   POST /api/admin/security/report/send?days=7                    e-mail it to ADMIN_EMAIL now
 *   GET  /api/admin/security/events?kind=&ip=&email=&days=7&limit=100   the raw aggregate rows (newest first)
 */
import { Hono } from 'hono';
import { SECURITY_KINDS, addDays, utcDay } from '@shared/security/log';
import type { Env } from '../types';
import { adminMiddleware } from '../middleware/auth';
import { buildSecurityReport, renderReportHtml, renderReportText, reportSubject } from '../services/security/report';
import { sendEmail } from '../services/email';

const routes = new Hono<{ Bindings: Env }>();
routes.use('/admin/security/*', adminMiddleware);

const intParam = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : def;
};

routes.get('/admin/security/report', async (c) => {
  const days = intParam(c.req.query('days'), 7, 1, 90);
  const report = await buildSecurityReport(c.env, { toDay: utcDay(Date.now()), days });
  const format = c.req.query('format');
  if (format === 'text') return c.text(renderReportText(report));
  if (format === 'html') return c.html(renderReportHtml(report));
  return c.json({ ...report, subject: reportSubject(report), text: renderReportText(report) });
});

routes.post('/admin/security/report/send', async (c) => {
  const days = intParam(c.req.query('days'), 7, 1, 90);
  if (!c.env.ADMIN_EMAIL || !c.env.SENDGRID_API_KEY) return c.json({ error: 'ADMIN_EMAIL / SENDGRID_API_KEY are not set' }, 503);
  if (c.env.E2E_TEST_MODE === 'true') return c.json({ sent: false, reason: 'test_mode' });
  const report = await buildSecurityReport(c.env, { toDay: utcDay(Date.now()), days });
  const subject = reportSubject(report);
  const sent = await sendEmail(c.env.SENDGRID_API_KEY, {
    to: c.env.ADMIN_EMAIL,
    subject,
    textContent: renderReportText(report),
    htmlContent: renderReportHtml(report),
    kind: 'security_report',
  });
  return c.json({ sent, subject }, sent ? 200 : 502);
});

routes.get('/admin/security/events', async (c) => {
  const days = intParam(c.req.query('days'), 7, 1, 90);
  const limit = intParam(c.req.query('limit'), 100, 1, 500);
  const where: string[] = ['day >= ?'];
  const params: unknown[] = [addDays(utcDay(Date.now()), -(days - 1))];
  const kind = c.req.query('kind')?.trim();
  if (kind) {
    // A kind ("signin.refused") or a prefix ("signin." / "email_code.*").
    if (kind.endsWith('.') || kind.endsWith('*')) {
      where.push('kind LIKE ?');
      params.push(`${kind.replace(/\*$/, '').replace(/[%_]/g, '')}%`);
    } else if ((SECURITY_KINDS as readonly string[]).includes(kind)) {
      where.push('kind = ?');
      params.push(kind);
    } else {
      return c.json({ error: `Unknown kind. One of: ${SECURITY_KINDS.join(', ')} (or a prefix like "signin.")` }, 400);
    }
  }
  const ip = c.req.query('ip')?.trim();
  if (ip) {
    where.push('ip = ?');
    params.push(ip);
  }
  const email = c.req.query('email')?.trim().toLowerCase();
  if (email) {
    where.push('email = ?');
    params.push(email);
  }
  const res = await c.env.DB.prepare(
    `SELECT day, kind, ip, path_class, count, occurred_at, last_at, country, asn, as_org, user_agent, method, path, status, user_id, email, app, detail
       FROM security_events WHERE ${where.join(' AND ')} ORDER BY last_at DESC LIMIT ?`,
  )
    .bind(...params, limit)
    .all<Record<string, unknown>>();
  const events = (res.results ?? []).map((r) => {
    let detail: unknown = null;
    try {
      detail = r.detail ? JSON.parse(String(r.detail)) : null;
    } catch {
      detail = null;
    }
    return { ...r, detail };
  });
  return c.json({ days, count: events.length, events });
});

export default routes;
