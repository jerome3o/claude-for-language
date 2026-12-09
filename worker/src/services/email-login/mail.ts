/**
 * The sign-in code e-mail: short, plain, English + Chinese, the code big, "expires in 10 minutes",
 * "didn't ask? ignore it", and "we never ask for this code" (phishing). No links at all: a sign-in
 * e-mail with a link is what phishing copies, and the code is typed into the app that asked for it.
 */
import { escapeHtml } from '../email';
import { EMAIL_CODE_TTL_MS } from '@shared/auth/emailSignIn';

const MINUTES = Math.round(EMAIL_CODE_TTL_MS / 60_000);

export function loginCodeEmail(code: string): { subject: string; textContent: string; htmlContent: string } {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const subject = 'Your sign-in code · 登录验证码';
  const textContent = `Your sign-in code for 汉语学习 Chinese Learning:

    ${spaced}

It expires in ${MINUTES} minutes. Type it into the app where you asked for it.
Didn't ask for a code? Ignore this e-mail — nobody can sign in without it.
We will never ask you for this code. Don't share it with anyone.

你的登录验证码：${code}
${MINUTES} 分钟内有效。请在申请验证码的应用里输入。
如果不是你本人操作，请忽略这封邮件。我们不会向你索要验证码，请勿告诉任何人。
`;
  const htmlContent = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;color:#1f2937;line-height:1.5">
  <div style="max-width:480px;margin:0 auto">
    <p style="margin:0 0 8px">Your sign-in code for 汉语学习 Chinese Learning<br>你的登录验证码</p>
    <p style="font-size:36px;font-weight:700;letter-spacing:8px;margin:16px 0;font-family:ui-monospace,Menlo,Consolas,monospace">${escapeHtml(code)}</p>
    <p style="margin:0 0 12px">It expires in ${MINUTES} minutes. Type it into the app where you asked for it.<br>${MINUTES} 分钟内有效。请在申请验证码的应用里输入。</p>
    <p style="margin:0 0 12px;color:#4b5563">Didn't ask for a code? Ignore this e-mail — nobody can sign in without it.<br>如果不是你本人操作，请忽略这封邮件。</p>
    <p style="margin:0;color:#4b5563">We will never ask you for this code. Don't share it with anyone.<br>我们不会向你索要验证码，请勿告诉任何人。</p>
  </div>
</body></html>`;
  return { subject, textContent, htmlContent };
}
