import type { PlanTier } from '../shared/types';

export const ADMIN_SENDER_EMAIL = 'help.wealthon@gmail.com';
export const ACADEMY_PORTAL_URL = 'https://course.wealthonjournal.in/';
export const TRADING_JOURNAL_PORTAL_URL = 'https://wealthonjournal.in/';
export const ACADEMY_LOGO_PATH = '/assets/aistudio/wealthon_bull_hd.png';

export type StudentEmailTemplate =
  | 'activation'
  | 'password-reset'
  | 'journal-approved'
  | 'general';

export interface StudentEmailContext {
  studentName: string;
  studentEmail: string;
  studentMobile?: string;
  planTier?: PlanTier;
  password?: string;
  assignedCourseCount?: number;
  journalId?: string;
  journalPassword?: string;
  journalLink?: string;
  journalMonths?: number;
  initialTemplate?: StudentEmailTemplate;
  contextLabel?: string;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildStudentEmailContent(
  template: StudentEmailTemplate,
  ctx: StudentEmailContext
): { subject: string; body: string } {
  const safeName = (ctx.studentName || 'Student').trim();
  const safeEmail = (ctx.studentEmail || '').trim();
  const planLabel = ctx.planTier === 'premium' ? 'Premium Plan' : 'Basic Plan';
  const rawPassword = ctx.password || '';
  const hasPassword = rawPassword.trim().length > 0;
  const trimmedPassword = hasPassword ? rawPassword : '';
  const passwordLine = trimmedPassword
    ? trimmedPassword
    : 'Use the password you created during registration';

  if (template === 'journal-approved') {
    const months = ctx.journalMonths && ctx.journalMonths > 0 ? ctx.journalMonths : 2;
    const jId = (ctx.journalId || '').trim() || safeEmail;
    const jPass = (ctx.journalPassword || '').trim() || 'Will be shared shortly';
    const jLink = (ctx.journalLink || TRADING_JOURNAL_PORTAL_URL).trim();

    return {
      subject: `Your ${months}-Month Free WealthOn Trading Journal is Ready`,
      body: [
        `Hello ${safeName},`,
        '',
        `Congratulations! Your ${months}-month FREE Trading Journal access under the WealthOn Trading Academy Premium Plan is now active.`,
        '',
        `TRADING JOURNAL DETAILS`,
        `Journal Link : ${jLink}`,
        `Journal ID : ${jId}`,
        `Journal Password : ${jPass}`,
        '',
        `ACADEMY COURSE PORTAL`,
        `Website Link : ${ACADEMY_PORTAL_URL}`,
        `Student Email ID : ${safeEmail}`,
        '',
        `Open your Trading Journal with the ID and password above, and continue your classes anytime from the academy portal.`,
        `If you need any assistance, simply reply to this email.`,
        '',
        `Happy Trading,`,
        `WealthOn Trading Academy`,
      ].join('\n'),
    };
  }

  if (template === 'password-reset') {
    return {
      subject: 'WealthOn Trading Academy — Your Password Has Been Updated',
      body: [
        `Hello ${safeName},`,
        '',
        `Your WealthOn Trading Academy student portal password has been updated.`,
        '',
        `YOUR LOGIN DETAILS`,
        `Website Link : ${ACADEMY_PORTAL_URL}`,
        `Student Email ID : ${safeEmail}`,
        `Password : ${passwordLine}`,
        '',
        `Please sign in and update your password from your Profile tab anytime for extra security.`,
        `If you did not request this change, simply reply to this email.`,
        '',
        `Happy Trading,`,
        `WealthOn Trading Academy`,
      ].join('\n'),
    };
  }

  if (template === 'general') {
    return {
      subject: 'Message from WealthOn Trading Academy',
      body: [
        `Hello ${safeName},`,
        '',
        `We are writing to you from WealthOn Trading Academy regarding your ${planLabel} account.`,
        '',
        `YOUR ACCOUNT DETAILS`,
        `Website Link : ${ACADEMY_PORTAL_URL}`,
        `Student Email ID : ${safeEmail}`,
        ...(trimmedPassword ? [`Password : ${trimmedPassword}`] : []),
        '',
        `You can access your classes, e-books, notices, and Chat Support anytime through the portal link above.`,
        `If you need any assistance, simply reply to this email.`,
        '',
        `Happy Trading,`,
        `WealthOn Trading Academy`,
      ].join('\n'),
    };
  }

  // Default: activation / welcome email
  const courseLine =
    typeof ctx.assignedCourseCount === 'number' && ctx.assignedCourseCount > 0
      ? `Unlocked Courses : ${ctx.assignedCourseCount} ${ctx.assignedCourseCount === 1 ? 'course' : 'courses'}`
      : null;

  return {
    subject: 'Welcome to WealthOn Trading Academy — Your Account is Active',
    body: [
      `Hello ${safeName},`,
      '',
      `Great news! Your WealthOn Trading Academy account has been approved and activated.`,
      '',
      `YOUR LOGIN DETAILS`,
      `Website Link : ${ACADEMY_PORTAL_URL}`,
      `Student Email ID : ${safeEmail}`,
      `Password : ${passwordLine}`,
      `Plan : ${planLabel}`,
      ...(courseLine ? [courseLine] : []),
      '',
      `HOW TO GET STARTED`,
      `1. Open ${ACADEMY_PORTAL_URL}`,
      `2. Select "Student Login"`,
      `3. Sign in with your Email ID and Password above`,
      '',
      `You now have access to your assigned video classes, study e-books, notices, and direct Chat Support.`,
      `If you need any assistance, simply reply to this email.`,
      '',
      `Happy Trading,`,
      `WealthOn Trading Academy`,
    ].join('\n'),
  };
}

export function buildStudentEmailHtml(params: {
  body: string;
  logoAbsoluteUrl: string;
}): string {
  const paragraphs = params.body
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trimEnd())
    .filter((block) => block.trim().length > 0);

  const renderedBlocks = paragraphs
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) return '';

      const firstIsHeading = /^[A-Z0-9\s]{4,}$/.test(lines[0]);
      const headingHtml = firstIsHeading
        ? `<p style="margin:12px 0 4px;font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:#5B21B6;text-transform:uppercase;">${escapeHtml(
            lines[0]
          )}</p>`
        : '';
      const restLines = firstIsHeading ? lines.slice(1) : lines;
      if (restLines.length === 0) return headingHtml;

      const isKeyValueBlock = restLines.every((l) => l.includes(' : '));
      if (isKeyValueBlock) {
        const rows = restLines
          .map((l) => {
            const idx = l.indexOf(' : ');
            const label = l.slice(0, idx).trim();
            const val = l.slice(idx + 3).trim();
            const isUrl = /^https?:\/\//i.test(val);
            const valueHtml = isUrl
              ? `<a href="${escapeHtml(val)}" style="color:#4C1D95;text-decoration:none;font-weight:600;">${escapeHtml(val)}</a>`
              : escapeHtml(val);
            return `<tr><td style="padding:2px 12px 2px 0;color:#6B6280;font-size:12.5px;white-space:nowrap;vertical-align:top;">${escapeHtml(
              label
            )}</td><td style="padding:2px 0;color:#19122B;font-size:13px;font-weight:600;vertical-align:top;">${valueHtml}</td></tr>`;
          })
          .join('');
        return `${headingHtml}<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#F7F5FC;border:1px solid #E5E0F2;border-radius:10px;padding:8px 12px;margin:2px 0 12px;">${rows}</table>`;
      }
      const safeHtml = restLines.map((line) => escapeHtml(line)).join('<br />');
      return `${headingHtml}<p style="margin:0 0 10px;font-size:13.5px;line-height:1.5;color:#27203A;">${safeHtml}</p>`;
    })
    .join('');

  return `
<div style="font-family:'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;max-width:540px;margin:0 auto;padding:18px 16px;color:#27203A;background:#ffffff;">
  ${renderedBlocks}
  <div style="margin-top:8px;">
    <img src="${escapeHtml(params.logoAbsoluteUrl)}" alt="WealthOn Trading Academy" width="32" height="32" style="width:32px;height:32px;object-fit:contain;border-radius:6px;display:block;" />
  </div>
</div>`.trim();
}

export function buildGmailComposeUrl(params: {
  to: string;
  subject: string;
  body: string;
  authUser?: string;
}): string {
  const qs = new URLSearchParams({
    view: 'cm',
    fs: '1',
    authuser: params.authUser || ADMIN_SENDER_EMAIL,
    to: params.to.trim(),
    su: params.subject,
    body: params.body,
  });
  return `https://mail.google.com/mail/?${qs.toString()}`;
}

export function buildMailtoUrl(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const toEncoded = encodeURIComponent(params.to.trim());
  const su = encodeURIComponent(params.subject);
  const body = encodeURIComponent(params.body);
  return `mailto:${toEncoded}?subject=${su}&body=${body}`;
}
