/**
 * Email service using SendGrid
 */
import { trackServer } from './analytics/server-events';
import { LEGACY_WEB_ORIGIN } from './hosts';

const SENDGRID_API_URL = 'https://api.sendgrid.com/v3/mail/send';

// Use the admin email or a verified sender email
const FROM_EMAIL = 'claude@claude.towerhouse.london';
const FROM_NAME = 'Chinese Learning App';

// Base URL for the app in e-mails, podcast feeds and the unsubscribe page. Deliberately the
// ORIGINAL web address (services/hosts.ts): recipients are existing users whose installed PWA and
// offline data live on that origin. Moving these links is a later, separate step.
export const APP_BASE_URL = LEGACY_WEB_ORIGIN;

interface SendEmailParams {
  to: string;
  toName?: string;
  subject: string;
  textContent: string;
  htmlContent?: string;
  /** Extra headers, e.g. List-Unsubscribe (SendGrid passes them through). */
  headers?: Record<string, string>;
  /** What kind of e-mail, for usage analytics (`server.email_sent`). */
  kind?: string;
}

/**
 * Send an email via SendGrid
 */
export async function sendEmail(
  apiKey: string,
  params: SendEmailParams
): Promise<boolean> {
  const { to, toName, subject, textContent, htmlContent, headers } = params;

  const payload = {
    ...(headers && Object.keys(headers).length ? { headers } : {}),
    personalizations: [
      {
        to: [{ email: to, name: toName }],
      },
    ],
    from: {
      email: FROM_EMAIL,
      name: FROM_NAME,
    },
    subject,
    // No click tracking: SendGrid would rewrite every link (app links, invites — whose tokens are bearer
    // secrets — and the plain URLs in the weekly health report's text) into its own redirect domain. Dec 2026's
    // report showed CSP hosts such as "font-src https://…" as SendGrid tracking links.
    tracking_settings: {
      click_tracking: { enable: false, enable_text: false },
    },
    content: [
      {
        type: 'text/plain',
        value: textContent,
      },
      ...(htmlContent
        ? [
            {
              type: 'text/html',
              value: htmlContent,
            },
          ]
        : []),
    ],
  };

  try {
    const response = await fetch(SENDGRID_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      // Never verbatim: SendGrid's message can echo the recipient's address.
      console.error('SendGrid error:', response.status, errorText.replace(/[^\s"'<>@]+@[^\s"'<>@]+/g, '<address>').slice(0, 300));
      void trackServer('server.email_sent', { kind: params.kind ?? 'other', ok: false });
      return false;
    }

    void trackServer('server.email_sent', { kind: params.kind ?? 'other', ok: true });
    return true;
  } catch (error) {
    console.error('Failed to send email:', error);
    void trackServer('server.email_sent', { kind: params.kind ?? 'other', ok: false });
    return false;
  }
}

/**
 * Send a new message notification to a tutor
 */
export async function sendNewMessageNotification(
  apiKey: string,
  params: {
    recipientEmail: string;
    recipientName: string | null;
    senderName: string | null;
    messagePreview: string;
    conversationId: string;
    relationshipId: string;
    /** "Turn off chat emails" link (no sign-in needed); also sent as List-Unsubscribe. */
    unsubscribeUrl?: string;
    /** List-Unsubscribe + List-Unsubscribe-Post headers. */
    headers?: Record<string, string>;
  }
): Promise<boolean> {
  const {
    recipientEmail,
    recipientName,
    senderName,
    messagePreview,
    conversationId,
    relationshipId,
    unsubscribeUrl,
    headers,
  } = params;

  const conversationUrl = `${APP_BASE_URL}/connections/${relationshipId}/chat/${conversationId}`;
  const displayName = senderName || 'Your student';
  const truncatedPreview =
    messagePreview.length > 100
      ? messagePreview.substring(0, 100) + '...'
      : messagePreview;

  const subject = `New message from ${displayName}`;

  const textContent = `Hi ${recipientName || 'there'},

You have a new message from ${displayName}.

View the conversation: ${conversationUrl}

"${truncatedPreview}"

---
Chinese Learning App${unsubscribeUrl ? `
Turn off chat emails: ${unsubscribeUrl}` : ''}`;

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { color: #2563eb; margin-bottom: 20px; }
    .message-box { background: #f3f4f6; padding: 16px; border-radius: 8px; margin: 20px 0; }
    .message-text { font-style: italic; color: #4b5563; }
    .button { display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <h2 class="header">New Message</h2>
    <p>Hi ${escapeHtml(recipientName || 'there')},</p>
    <p>You have a new message from <strong>${escapeHtml(displayName)}</strong>.</p>
    <a href="${conversationUrl}" class="button">View Conversation</a>
    <div class="message-box">
      <p class="message-text">"${escapeHtml(truncatedPreview)}"</p>
    </div>
    <div class="footer">
      <p>Chinese Learning App</p>
      ${unsubscribeUrl ? `<p><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b7280">Turn off chat emails</a> · app notifications stay on</p>` : ''}
    </div>
  </div>
</body>
</html>`;

  return sendEmail(apiKey, {
    kind: 'chat_message',
    to: recipientEmail,
    toName: recipientName || undefined,
    subject,
    textContent,
    htmlContent,
    headers,
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

/**
 * Send an invitation email to someone who isn't on the app yet
 */
export async function sendInvitationEmail(
  apiKey: string,
  params: {
    recipientEmail: string;
    inviterName: string | null;
    inviterEmail: string | null;
    inviterRole: 'tutor' | 'student';
  }
): Promise<boolean> {
  const { recipientEmail, inviterName, inviterEmail, inviterRole } = params;

  const displayName = inviterName || inviterEmail || 'Someone';
  const roleDescription = inviterRole === 'tutor'
    ? 'wants to be your Chinese tutor'
    : 'wants you to be their Chinese tutor';

  const subject = `${displayName} invited you to learn Chinese together`;

  const textContent = `Hi there,

${displayName} ${roleDescription} on Chinese Learning App!

Chinese Learning App is a spaced repetition flashcard app designed to help you learn Chinese effectively. Features include:
- AI-generated vocabulary decks
- Spaced repetition for optimal memory retention
- Tutor-student connections for guided learning

Sign up to connect with ${displayName}:
${APP_BASE_URL}

---
Chinese Learning App`;

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { color: #2563eb; margin-bottom: 20px; }
    .invite-box { background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center; }
    .invite-text { font-size: 18px; color: #1f2937; margin-bottom: 8px; }
    .role-text { color: #4b5563; }
    .features { margin: 20px 0; padding-left: 20px; }
    .features li { margin: 8px 0; }
    .button { display: inline-block; background: #2563eb; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; margin: 20px 0; font-weight: 500; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <h2 class="header">You're Invited!</h2>
    <div class="invite-box">
      <p class="invite-text"><strong>${displayName}</strong></p>
      <p class="role-text">${roleDescription}</p>
    </div>
    <p>Chinese Learning App is a spaced repetition flashcard app designed to help you learn Chinese effectively.</p>
    <ul class="features">
      <li>AI-generated vocabulary decks</li>
      <li>Spaced repetition for optimal memory retention</li>
      <li>Tutor-student connections for guided learning</li>
    </ul>
    <div style="text-align: center;">
      <a href="${APP_BASE_URL}" class="button">Sign Up Now</a>
    </div>
    <div class="footer">
      <p>Chinese Learning App</p>
    </div>
  </div>
</body>
</html>`;

  return sendEmail(apiKey, {
    kind: 'invitation',
    to: recipientEmail,
    subject,
    textContent,
    htmlContent,
  });
}

/**
 * Send a notification email when an existing user receives a connection request
 */
export async function sendConnectionRequestEmail(
  apiKey: string,
  params: {
    recipientEmail: string;
    recipientName: string | null;
    requesterName: string | null;
    requesterRole: 'tutor' | 'student';
  }
): Promise<boolean> {
  const { recipientEmail, recipientName, requesterName, requesterRole } = params;

  const displayName = requesterName || 'Someone';
  const roleDescription = requesterRole === 'tutor'
    ? 'wants to be your Chinese tutor'
    : 'wants you to be their Chinese tutor';

  const connectionsUrl = `${APP_BASE_URL}/connections`;

  const subject = `${displayName} wants to connect with you`;

  const textContent = `Hi ${recipientName || 'there'},

${displayName} ${roleDescription} on Chinese Learning App!

View and accept the request: ${connectionsUrl}

---
Chinese Learning App`;

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { color: #2563eb; margin-bottom: 20px; }
    .invite-box { background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center; }
    .invite-text { font-size: 18px; color: #1f2937; margin-bottom: 8px; }
    .role-text { color: #4b5563; }
    .button { display: inline-block; background: #2563eb; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; margin: 20px 0; font-weight: 500; }
    .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <h2 class="header">New Connection Request</h2>
    <p>Hi ${recipientName || 'there'},</p>
    <div class="invite-box">
      <p class="invite-text"><strong>${displayName}</strong></p>
      <p class="role-text">${roleDescription}</p>
    </div>
    <p>Open the app to accept or decline this request.</p>
    <div style="text-align: center;">
      <a href="${connectionsUrl}" class="button">View Connection Requests</a>
    </div>
    <div class="footer">
      <p>Chinese Learning App</p>
    </div>
  </div>
</body>
</html>`;

  return sendEmail(apiKey, {
    kind: 'connection_request',
    to: recipientEmail,
    toName: recipientName || undefined,
    subject,
    textContent,
    htmlContent,
  });
}
