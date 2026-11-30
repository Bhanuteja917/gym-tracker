import 'server-only';

/**
 * Email through Resend's HTTP API. Off until RESEND_API_KEY is set: then
 * sign-up needs a confirmed email, "Forgot password?" works, and people let in
 * from the waitlist are told. EMAIL_FROM is the sender, e.g.
 * "SetStack <hello@setstack.example.com>" on a domain verified in Resend.
 */
const apiKey = process.env.RESEND_API_KEY;
const from = process.env.EMAIL_FROM || 'SetStack <onboarding@resend.dev>';
const appURL = process.env.BETTER_AUTH_URL ?? '';

export const emailEnabled = Boolean(apiKey);

type Email = { to: string; subject: string; text: string; html: string };

/** Sends one email. Failures are logged, never thrown: a missing email must not break sign-up. */
export async function sendEmail(email: Email): Promise<void> {
  if (!apiKey) return;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, ...email }),
    });
    if (!response.ok) console.error('Resend refused an email', response.status, await response.text());
  } catch (error) {
    console.error('Sending email failed', error);
  }
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A short message in the app's Forest colours with one button. */
function message(to: string, subject: string, lines: string[], action: { label: string; url: string }): Email {
  const text = [...lines, '', `${action.label}: ${action.url}`, '', '— SetStack'].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#0b1a13;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e8f3ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#13281d;border:1px solid #1f3a2b;border-radius:20px">
<tr><td style="padding:28px 24px">
<p style="margin:0 0 20px;font-size:17px;font-weight:700;letter-spacing:-0.2px">SetStack</p>
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.2">${escape(subject)}</h1>
${lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#c7d6cd">${escape(l)}</p>`).join('')}
<p style="margin:24px 0 8px"><a href="${escape(action.url)}" style="display:inline-block;background:#7fe3b5;color:#08140e;text-decoration:none;font-weight:700;font-size:16px;padding:14px 22px;border-radius:14px">${escape(action.label)}</a></p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#93ae9f">Or open this link: ${escape(action.url)}</p>
</td></tr></table></td></tr></table></body></html>`;
  return { to, subject, text, html };
}

export function verifyEmail(to: string, url: string): Email {
  return message(
    to,
    'Confirm your email',
    [
      'Tap the button to confirm this is your email and finish creating your SetStack account.',
      'The link works for 24 hours. If you didn’t sign up, ignore this email.',
    ],
    { label: 'Confirm email', url },
  );
}

export function resetPasswordEmail(to: string, url: string): Email {
  return message(
    to,
    'Reset your password',
    [
      'Someone asked to reset the password for your SetStack account. Tap the button to choose a new one.',
      'The link works for 1 hour. If it wasn’t you, ignore this email; your password stays the same.',
    ],
    { label: 'Choose a new password', url },
  );
}

export function admittedEmail(to: string): Email {
  return message(
    to,
    'You’re in',
    ['Your spot on the SetStack waitlist came up. Sign in to plan your week and start logging workouts.'],
    { label: 'Open SetStack', url: `${appURL}/sign-in` },
  );
}
