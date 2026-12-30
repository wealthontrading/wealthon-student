import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Mail,
  Send,
  X,
} from 'lucide-react';
import {
  ACADEMY_LOGO_PATH,
  ACADEMY_PORTAL_URL,
  ADMIN_SENDER_EMAIL,
  buildGmailComposeUrl,
  buildMailtoUrl,
  buildStudentEmailContent,
  buildStudentEmailHtml,
  type StudentEmailContext,
  type StudentEmailTemplate,
} from '../lib/adminEmail';

interface SendStudentEmailModalProps {
  context: StudentEmailContext | null;
  onClose: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

const TEMPLATE_OPTIONS: Array<{ id: StudentEmailTemplate; label: string }> = [
  { id: 'activation', label: 'Account Activated' },
  { id: 'password-reset', label: 'Password Reset' },
  { id: 'journal-approved', label: 'Journal Login' },
  { id: 'general', label: 'General' },
];

export function SendStudentEmailModal({
  context,
  onClose,
  onNotify,
}: SendStudentEmailModalProps) {
  const [template, setTemplate] = useState<StudentEmailTemplate>('activation');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!context) return;
    const nextTemplate: StudentEmailTemplate = context.initialTemplate || 'activation';
    const initialPassword = context.password || '';
    const built = buildStudentEmailContent(nextTemplate, {
      ...context,
      password: initialPassword,
    });
    setTemplate(nextTemplate);
    setRecipientEmail(context.studentEmail || '');
    setPasswordInput(initialPassword);
    setShowPassword(Boolean(initialPassword));
    setSubject(built.subject);
    setBody(built.body);
    setCopied(false);
  }, [context]);

  function applyTemplate(nextTemplate: StudentEmailTemplate, nextPassword: string) {
    if (!context) return;
    setTemplate(nextTemplate);
    const built = buildStudentEmailContent(nextTemplate, {
      ...context,
      password: nextPassword,
    });
    setSubject(built.subject);
    setBody(built.body);
  }

  function handlePasswordChange(nextPassword: string) {
    setPasswordInput(nextPassword);
    if (!context) return;
    const built = buildStudentEmailContent(template, {
      ...context,
      password: nextPassword,
    });
    setSubject(built.subject);
    setBody(built.body);
  }

  const gmailUrl = useMemo(
    () =>
      buildGmailComposeUrl({
        to: recipientEmail,
        subject,
        body,
        authUser: ADMIN_SENDER_EMAIL,
      }),
    [recipientEmail, subject, body]
  );

  const mailtoUrl = useMemo(
    () =>
      buildMailtoUrl({
        to: recipientEmail,
        subject,
        body,
      }),
    [recipientEmail, subject, body]
  );

  async function handleCopyAll() {
    const logoAbsoluteUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${ACADEMY_LOGO_PATH}`
        : `${ACADEMY_PORTAL_URL.replace(/\/$/, '')}${ACADEMY_LOGO_PATH}`;
    const htmlContent = buildStudentEmailHtml({ body, logoAbsoluteUrl });

    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const item = new ClipboardItem({
          'text/html': new Blob([htmlContent], { type: 'text/html' }),
          'text/plain': new Blob([body], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([item]);
      } else {
        await navigator.clipboard.writeText(body);
      }
      setCopied(true);
      onNotify?.('success', 'Styled email copied with spacing and logo signature.');
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      try {
        await navigator.clipboard.writeText(body);
        setCopied(true);
        onNotify?.('success', 'Email message copied to clipboard.');
        window.setTimeout(() => setCopied(false), 2400);
      } catch {
        onNotify?.('error', 'Could not copy automatically. Please select and copy the text.');
      }
    }
  }

  if (!context) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start sm:items-center justify-center p-2.5 sm:p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Send Email to ${context.studentName}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] flex flex-col bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden my-auto animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#4C1D95] text-white flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#5B21B6]">
                {context.contextLabel || 'Send Student Email'}
              </p>
              <h2 className="text-base sm:text-lg font-bold text-[#19122B] truncate">
                {context.studentName}
              </h2>
              <p className="text-xs text-[#5B5273] mt-0.5 truncate">
                To: <span className="font-medium text-[#19122B]">{recipientEmail || context.studentEmail}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center text-[#5B5273] hover:text-[#19122B] bg-white border border-[#E5E0F2] rounded-xl hover:bg-[#EFEBF7] shrink-0"
            aria-label="Close email dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 p-4 sm:p-6 space-y-5 overflow-y-auto overscroll-contain">
          {/* Template Switcher */}
          <div className="flex flex-wrap gap-1.5 p-1 bg-[#F2EFFA] rounded-xl">
            {TEMPLATE_OPTIONS.map((opt) => {
              const active = template === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => applyTemplate(opt.id, passwordInput)}
                  className={`flex-1 min-w-[100px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273] hover:text-[#19122B]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#19122B] mb-1.5">
                Student Email (To)
              </label>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="student@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
            </div>

            {template !== 'journal-approved' && (
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1.5">
                  Password to Include (optional)
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => handlePasswordChange(e.target.value)}
                    placeholder={
                      context.password ? 'Auto-filled password' : 'Paste temporary password…'
                    }
                    className="w-full pl-3.5 pr-9 py-2.5 rounded-xl border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1.5 text-[#7C7394] hover:text-[#4C1D95] absolute right-1.5 top-1/2 -translate-y-1/2"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#F5F2FF] border border-[#DDD6FE] px-4 py-2.5 text-xs text-[#4C1D95] flex flex-wrap items-center justify-between gap-2">
            <span>
              Portal link included:{' '}
              <strong className="font-semibold">{ACADEMY_PORTAL_URL}</strong>
            </span>
            {passwordInput ? (
              <span className="font-semibold text-[#15803D]">Password ready ✓</span>
            ) : template !== 'journal-approved' ? (
              <span className="text-[#5B5273]">
                Existing password is encrypted — paste above if resetting
              </span>
            ) : null}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#19122B] mb-1.5">Subject</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] bg-white text-sm font-medium text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
            />
          </div>

          {/* Styled Message Editor + Branded Signature Footer (small logo + WealthOn Trading Academy, no email ID) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#19122B]">
              Email Message (Editable)
            </label>
            <div className="rounded-2xl border border-[#DCD5EC] bg-[#FCFBFD] overflow-hidden focus-within:ring-2 focus-within:ring-[#6D28D9]/25 focus-within:border-[#5B21B6]">
              <textarea
                rows={12}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full px-4 py-3 bg-transparent text-[13.5px] leading-[1.55] tracking-normal text-[#27203A] font-sans focus:outline-none resize-y"
              />

              {/* Small logo only at bottom (academy name already appears in the sign-off) */}
              <div className="px-4 py-2.5 border-t border-[#EAE5F5] bg-white flex items-center">
                <img
                  src={ACADEMY_LOGO_PATH}
                  alt="WealthOn Trading Academy"
                  className="w-8 h-8 object-contain rounded-md shrink-0"
                />
              </div>
            </div>
            <p className="text-[11px] text-[#7C7394] pt-0.5">
              Tip: Click <strong>Copy Text</strong> and paste inside Gmail to keep the clean spacing, font style, and small logo signature.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-[#E5E0F2] bg-[#FAF9FE] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyAll()}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#4C1D95] bg-white hover:bg-[#F5F2FF] border border-[#DDD6FE] rounded-xl transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-[#15803D]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied!' : 'Copy Text'}</span>
          </button>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
            <a
              href={mailtoUrl}
              onClick={() => onNotify?.('info', `Opening Mail app for ${recipientEmail}…`)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#19122B] bg-white hover:bg-[#F2EFFA] border border-[#DCD5EC] rounded-xl transition-colors whitespace-nowrap"
            >
              <Mail className="w-4 h-4 text-[#5B21B6]" />
              <span>Mail App</span>
            </a>
            <a
              href={gmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                onNotify?.(
                  'success',
                  `Opening Gmail with ${recipientEmail} pre-filled.`
                )
              }
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] rounded-xl shadow-sm transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>Open Gmail</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
