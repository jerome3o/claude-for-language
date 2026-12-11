/**
 * The HTML pages of the MCP server's sign-in flow: the approval page shown
 * before anyone is sent to Google, and the plain message pages (invite-only,
 * expired link, sign-in failed). Pure functions so they are unit-tested.
 *
 * Everything that came from the OAuth client (its name, its redirect URI) is
 * attacker-chosen under dynamic client registration: it is always escaped.
 */
import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';
import type { McpApp } from '../types.js';

/** The line above every page: which app's account this sign-in is for. */
const BRANDS: Record<McpApp, string> = {
  zh: '汉语学习 · Chinese Learning',
  es: '西语口语 · Spanish app',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"'`]/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/**
 * Response headers every page of the flow carries (no framing, no caching, no scripts).
 * No `form-action`: browsers apply it to the redirect after the form posts
 * (to Google, or back to the client on Cancel), which it would block.
 */
export const PAGE_SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const STYLE = `
:root { color-scheme: light dark; --bg: #f6f5f2; --card: #ffffff; --text: #1d1d1f; --muted: #5f6368; --line: #e3e1dc; --accent: #c0392b; --accent-text: #ffffff; --warn-bg: #fff4e5; --warn-text: #7a4b00; }
@media (prefers-color-scheme: dark) { :root { --bg: #151515; --card: #202020; --text: #f2f2f2; --muted: #a8a8a8; --line: #333333; --accent: #e0574a; --accent-text: #ffffff; --warn-bg: #3a2a10; --warn-text: #ffd08a; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 1rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Noto Sans SC", sans-serif; }
main { max-width: 30rem; margin: 0 auto; padding: 2rem 1rem; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 1rem; padding: 1.5rem 1.25rem; }
.brand { font-size: 0.875rem; color: var(--muted); margin: 0 0 0.75rem; }
h1 { font-size: 1.375rem; line-height: 1.3; margin: 0 0 1rem; overflow-wrap: anywhere; }
p { margin: 0 0 0.875rem; overflow-wrap: anywhere; }
.muted { color: var(--muted); font-size: 0.9375rem; }
.host { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; }
.warn { background: var(--warn-bg); color: var(--warn-text); border-radius: 0.75rem; padding: 0.75rem 0.875rem; font-size: 0.9375rem; }
ul { margin: 0 0 1rem; padding-left: 1.25rem; }
li { margin: 0.25rem 0; }
.actions { display: flex; gap: 0.75rem; margin-top: 1.25rem; flex-wrap: wrap; }
button { flex: 1 1 8rem; min-height: 48px; border-radius: 0.75rem; font: inherit; font-weight: 600; cursor: pointer; border: 1px solid var(--line); background: transparent; color: var(--text); }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
`;

function shell(title: string, body: string, app: McpApp = 'zh'): string {
  return `<!doctype html>
<html lang="${app === 'es' ? 'zh' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main><div class="card">
<p class="brand">${BRANDS[app]}</p>
${body}
</div></main></body>
</html>`;
}

/**
 * "<client> wants to access your Chinese Learning account" — Approve / Cancel.
 * `handle` is the library's browser-bound consent handle (its cookie is set
 * by the headers `beginConsent()` returned); the form carries nothing else
 * that is trusted.
 */
export function renderConsentPage(details: ConsentDescription, handle: string, action = '/authorize', app: McpApp = 'zh'): string {
  if (app === 'es') return renderEsConsentPage(details, handle, action);
  const name = escapeHtml(details.clientName || 'An app');
  const host = escapeHtml(details.redirectHost);
  const origin = details.clientDomain
    ? `<p class="muted">Published by <span class="host">${escapeHtml(details.clientDomain)}</span>.</p>`
    : `<p class="muted">The app named itself — the name is not verified. Check where access goes below.</p>`;
  const loopback = details.redirectIsLoopback
    ? `<p class="warn"><strong>This sends access to an app on your own computer.</strong> Continue only if you just started connecting from it (for example Claude Code or Claude Desktop with mcp-remote).</p>`
    : '';
  return shell(`Allow ${details.clientName || 'this app'}?`, `
<h1>${name} wants to access your Chinese Learning account</h1>
${origin}
<p>Access will be sent to <span class="host">${host}</span>.</p>
${loopback}
<p class="muted">If you allow it, it can act as you: read and change your decks, cards, lessons and readers, and — if you teach — your students' homework and chats.</p>
<form method="post" action="${escapeHtml(action)}">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">
<div class="actions">
<button type="submit" name="decision" value="deny">Cancel</button>
<button type="submit" name="decision" value="approve" class="primary">Approve</button>
</div>
</form>
<p class="muted" style="margin-top:1rem">Next you'll sign in with Google. If you didn't ask to connect anything, press Cancel.</p>`);
}

/**
 * The Spanish connector's approval page (`/es/mcp`, docs/MCP.md "Two connectors"): in Chinese, the
 * learner's language, and it names the account plainly — the Spanish app's, not the Chinese one.
 */
function renderEsConsentPage(details: ConsentDescription, handle: string, action: string): string {
  const name = escapeHtml(details.clientName || '一个应用');
  const host = escapeHtml(details.redirectHost);
  const origin = details.clientDomain
    ? `<p class="muted">发布者：<span class="host">${escapeHtml(details.clientDomain)}</span>。</p>`
    : `<p class="muted">这个名字是应用自己填的，没有经过验证。请看下面权限会发到哪里。</p>`;
  const loopback = details.redirectIsLoopback
    ? `<p class="warn"><strong>权限会发给你自己电脑上的一个应用。</strong>只有当你刚刚从那里发起连接时才继续。</p>`
    : '';
  return shell(`允许 ${details.clientName || '这个应用'}？`, `
<h1>${name} 想连接你的「西语口语」账号</h1>
${origin}
<p>权限会发到 <span class="host">${host}</span>。</p>
${loopback}
<p class="muted">这是你的<strong>西语</strong>账号（西语口语 App），不是中文学习账号。允许后，它可以代表你：查看和添加西语卡片、建卡组、把卡片排到今天最先复习。</p>
<form method="post" action="${escapeHtml(action)}">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">
<div class="actions">
<button type="submit" name="decision" value="deny">取消</button>
<button type="submit" name="decision" value="approve" class="primary">允许</button>
</div>
</form>
<p class="muted" style="margin-top:1rem">接下来用 Google 登录（和西语口语 App 用同一个 Google 账号）。如果你没有要连接任何东西，请按「取消」。</p>`, 'es');
}

/** A plain page with a heading and a paragraph (both escaped); `app` = which connector's look ('es' = 西语口语). */
export function renderMessagePage(title: string, message: string, app: McpApp = 'zh'): string {
  return shell(title, `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(message)}</p>`, app);
}

/** The Google account has no account in the app: sign-up is invite-only and happens there. */
export function renderInviteOnlyPage(email: string | null | undefined, app: McpApp = 'zh'): string {
  if (app === 'es') {
    const who = email ? `${email} 还没有「西语口语」账号。` : '这个 Google 账号还没有「西语口语」账号。';
    return shell('请先在 App 里登录', `
<h1>请先在 App 里登录</h1>
<p>${escapeHtml(who)}</p>
<p>请先用这个 Google 账号登录西语口语 App（需要邀请），账号建好后再从 Claude 连接。</p>
<p class="muted">Sign up in the app first — we've let the admin know you tried.</p>`, 'es');
  }
  const who = email ? `${email} doesn't have a Chinese Learning account yet.` : `This Google account doesn't have a Chinese Learning account yet.`;
  return shell('Sign up in the app first', `
<h1>Sign up in the app first</h1>
<p>${escapeHtml(who)}</p>
<p>Chinese Learning is invite-only: open the invite link your tutor sent you and sign in there. Once your account exists, connect again from Claude.</p>
<p class="muted">We've let the admin know you tried.</p>`);
}
