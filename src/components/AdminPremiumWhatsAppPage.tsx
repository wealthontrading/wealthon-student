import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  MessageCircle,
  Search,
  Phone,
  Users,
  Sparkles,
} from 'lucide-react';
import type { AdminStudentRow } from '../shared/types';

interface AdminPremiumWhatsAppPageProps {
  students: AdminStudentRow[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type MessageTemplateId = 'blank' | 'welcome' | 'update' | 'progress' | 'video' | 'certificate';

const MESSAGE_TEMPLATES: Array<{
  id: MessageTemplateId;
  label: string;
  build: (name: string, progress: number) => string;
}> = [
  {
    id: 'blank',
    label: 'Direct Chat (Blank)',
    build: () => '',
  },
  {
    id: 'welcome',
    label: 'Premium Greeting',
    build: (name) =>
      `Hello ${name}, welcome to WealthOn Trading Academy Premium! Let us know anytime if you need help with your algo trading setup or classes.`,
  },
  {
    id: 'update',
    label: 'Class Update',
    build: (name) =>
      `Hello ${name}, we have a new update in your WealthOn Trading Academy portal. Please check your dashboard when you have a moment.`,
  },
  {
    id: 'progress',
    label: 'Progress Check-In',
    build: (name, progress) =>
      `Hi ${name}, checking in from WealthOn Trading Academy! You have completed ${Math.round(progress)}% of your course videos. Let us know if you have any doubts to clear.`,
  },
  {
    id: 'video',
    label: '1-on-1 Call Reminder',
    build: (name) =>
      `Hi ${name}, reminder that new 1-on-1 doubt clearing video slots are available in your WealthOn Premium portal. You can book a convenient time directly from the Video Conference page.`,
  },
  {
    id: 'certificate',
    label: 'Certificate Ready',
    build: (name) =>
      `Congratulations ${name}! Your WealthOn Trading Academy certificate is ready. Please check your Profile → Certificate section inside the student portal.`,
  },
];

function normalizeWhatsAppDigits(rawMobile: string): string {
  const digits = (rawMobile || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function AdminPremiumWhatsAppPage({
  students,
  onNotify,
}: AdminPremiumWhatsAppPageProps) {
  const [search, setSearch] = useState('');
  const [templateId, setTemplateId] = useState<MessageTemplateId>('blank');
  const [customMessage, setCustomMessage] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const premiumStudents = useMemo(() => {
    return students
      .filter((s) => s.planTier === 'premium')
      .sort((a, b) => {
        if (a.isOnlineNow && !b.isOnlineNow) return -1;
        if (!a.isOnlineNow && b.isOnlineNow) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [students]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return premiumStudents;
    return premiumStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.mobile.toLowerCase().includes(q)
    );
  }, [premiumStudents, search]);

  const activeCount = useMemo(
    () => premiumStudents.filter((s) => s.isActive && s.approvalStatus === 'approved').length,
    [premiumStudents]
  );
  const liveCount = useMemo(
    () => premiumStudents.filter((s) => s.isOnlineNow).length,
    [premiumStudents]
  );

  const activeTemplate =
    MESSAGE_TEMPLATES.find((t) => t.id === templateId) || MESSAGE_TEMPLATES[0];

  function buildWhatsAppUrl(student: AdminStudentRow): string {
    const digits = normalizeWhatsAppDigits(student.mobile);
    if (!digits) return '';
    const text = customMessage.trim()
      ? customMessage.replace(/\{name\}/gi, student.name.trim())
      : activeTemplate.build(student.name.trim(), student.overallProgressPercentage);
    return text
      ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/${digits}`;
  }

  async function handleCopyPhone(student: AdminStudentRow) {
    const clean = (student.mobile || '').trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedId(student.id);
      onNotify('success', `Copied ${student.name}'s phone number.`);
      setTimeout(() => setCopiedId((prev) => (prev === student.id ? null : prev)), 1800);
    } catch {
      onNotify('error', 'Could not copy phone number.');
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#9A6F1C]">
            <Crown className="w-3.5 h-3.5" />
            <span>Direct WhatsApp Outreach</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#19122B] mt-0.5">
            Premium Students
          </h1>
          <p className="text-sm text-[#5B5273] mt-0.5">
            Tap <strong>WhatsApp</strong> next to any premium student to jump straight to their
            chat.
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6B6280]">
            <Crown className="w-4 h-4 text-[#B45309]" />
            <span>Total Premium</span>
          </div>
          <p className="text-2xl font-bold text-[#19122B] mt-1 tabular-nums">
            {premiumStudents.length}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6B6280]">
            <Users className="w-4 h-4 text-[#4C1D95]" />
            <span>Active</span>
          </div>
          <p className="text-2xl font-bold text-[#19122B] mt-1 tabular-nums">{activeCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[#6B6280]">
            <Sparkles className="w-4 h-4 text-[#059669]" />
            <span>Live Now</span>
          </div>
          <p className="text-2xl font-bold text-[#059669] mt-1 tabular-nums">{liveCount}</p>
        </div>
      </div>

      {/* Search + Pre-filled WhatsApp Message Controls */}
      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#7C7196] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search premium student name, email, or phone…"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
            />
          </div>

          <div>
            <select
              aria-label="WhatsApp message template"
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value as MessageTemplateId);
                setCustomMessage('');
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
            >
              {MESSAGE_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  Message: {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="wa-custom-msg"
            className="block text-xs font-semibold text-[#5B5273] mb-1"
          >
            Optional Custom Message{' '}
            <span className="font-normal text-[#877CA0]">
              (use {'{name}'} to insert student name automatically)
            </span>
          </label>
          <input
            id="wa-custom-msg"
            type="text"
            value={customMessage}
            onChange={(e) => setCustomMessage(e.target.value)}
            placeholder="Leave empty to use selected template, or type a message for WhatsApp…"
            className="w-full px-3.5 py-2 rounded-xl border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
          />
        </div>
      </div>

      {/* Premium Students List */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center text-sm text-[#5B5273]">
          {premiumStudents.length === 0
            ? 'No premium students found yet.'
            : 'No premium students match your search.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((student) => {
            const waUrl = buildWhatsAppUrl(student);
            const hasPhone = Boolean(waUrl);
            const progress = Math.min(100, Math.max(0, Math.round(student.overallProgressPercentage)));
            return (
              <div
                key={student.id}
                className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[#C4B5FD] transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {student.isOnlineNow && (
                      <span
                        className="w-2.5 h-2.5 rounded-full bg-[#10B981] shrink-0"
                        title="Online now"
                      />
                    )}
                    <p className="font-bold text-[#19122B] text-base truncate">{student.name}</p>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] text-[11px] font-bold">
                      <Crown className="w-3 h-3" />
                      Premium
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        student.approvalStatus === 'approved' && student.isActive
                          ? 'bg-[#DCFCE7] text-[#166534]'
                          : 'bg-[#F3F4F6] text-[#4B5563]'
                      }`}
                    >
                      {student.approvalStatus === 'approved'
                        ? student.isActive
                          ? 'Active'
                          : 'Disabled'
                        : student.approvalStatus}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5B5273]">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#250B52] font-semibold">
                      <Phone className="w-3.5 h-3.5 text-[#7C7196]" />
                      {student.mobile || 'No phone'}
                    </span>
                    <span className="truncate">{student.email}</span>
                    <span>
                      Progress: <strong className="text-[#4C1D95]">{progress}%</strong>
                    </span>
                    <span>Joined {formatDisplayDate(student.createdAt)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={!student.mobile}
                    onClick={() => void handleCopyPhone(student)}
                    title="Copy phone number"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#DCD5EC] text-[#4C1D95] hover:bg-[#F5F2FF] disabled:opacity-40 text-xs font-semibold transition-colors"
                  >
                    {copiedId === student.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#059669]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Copy</span>
                      </>
                    )}
                  </button>

                  {hasPhone ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>WhatsApp</span>
                    </a>
                  ) : (
                    <span className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F3F4F6] text-[#6B7280] text-xs font-semibold">
                      No Number
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
