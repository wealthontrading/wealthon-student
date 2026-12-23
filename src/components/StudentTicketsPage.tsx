import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  MessageSquareReply,
  Send,
  Sparkles,
} from 'lucide-react';
import type { StudentProfile, SupportTicketItem } from '../shared/types';
import { formatDateTime } from '../lib/api';
import { createSupportTicket, markTicketRepliesRead } from '../lib/serverStore';
import { BullLoader } from './BrandUI';

const QUICK_ISSUE_EXAMPLES: Array<{
  id: string;
  label: string;
  subject: string;
  text: string;
}> = [
  {
    id: 'video-buffering',
    label: 'Video buffering or stuck',
    subject: 'Video not playing / buffering',
    text: 'A recorded lesson video keeps buffering or gets stuck while playing on my device. Please help fix this issue.',
  },
  {
    id: 'course-locked',
    label: 'Course shows locked',
    subject: 'Course access / locked lesson',
    text: 'I have enrolled in the course, but it still appears locked in my Courses section. Please unlock my access.',
  },
  {
    id: 'progress-issue',
    label: 'Progress % not updating',
    subject: 'Wrong watch progress percentage',
    text: 'I finished watching a class video, but my completion percentage did not update properly. Please check my report.',
  },
  {
    id: 'mobile-layout',
    label: 'Mobile view alignment issue',
    subject: 'Mobile screen layout issue',
    text: 'While watching lessons on my mobile phone, the video player or page buttons are not aligned properly.',
  },
  {
    id: 'quality-issue',
    label: 'Low video clarity / audio',
    subject: 'Video quality or audio problem',
    text: 'The video looks blurry or the sound is unclear in one of the lessons even after changing clarity.',
  },
  {
    id: 'quick-link-broken',
    label: 'Quick link not opening',
    subject: 'Quick link not working',
    text: 'One of the links on the Quick Links page is not opening properly when I tap it.',
  },
  {
    id: 'login-help',
    label: 'Login or password help',
    subject: 'Account login or password issue',
    text: 'I am facing an issue signing in to my student account on my second device. Please assist.',
  },
  {
    id: 'other-doubt',
    label: 'Course doubt / other issue',
    subject: 'Course support inquiry',
    text: 'I need assistance regarding a lesson or feature in the student portal: ',
  },
];

interface StudentTicketsPageProps {
  student: StudentProfile;
  tickets: SupportTicketItem[];
  onTicketsChange: (tickets: SupportTicketItem[]) => void;
  loading: boolean;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function StudentTicketsPage({
  student,
  tickets,
  onTicketsChange,
  loading,
  onNotify,
}: StudentTicketsPageProps) {
  const [selectedSubject, setSelectedSubject] = useState('Course Support Request');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Clear unread reply indicators when the student opens this page
  useEffect(() => {
    const unreadIds = tickets.filter((t) => t.studentHasUnreadReply).map((t) => t.id);
    if (unreadIds.length > 0) {
      void markTicketRepliesRead(unreadIds)
        .then((updated) => onTicketsChange(updated))
        .catch(() => {});
    }
  }, [tickets, onTicketsChange]);

  function handleSelectExample(ex: (typeof QUICK_ISSUE_EXAMPLES)[number]) {
    setSelectedSubject(ex.subject);
    setReason(ex.text);
    setFormError(null);
    const el = document.getElementById('ticket-reason-input');
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setFormError('Please type your issue or tap one of the quick examples below.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const updated = await createSupportTicket({
        subject: selectedSubject,
        reason: trimmed,
      });
      onTicketsChange(updated);
      setReason('');
      setSelectedSubject('Course Support Request');
      onNotify('success', 'Your ticket has been raised. Our team will reply here soon.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit ticket. Please try again.';
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">Raise a Support Ticket</h1>
        <p className="text-sm text-[#5B5273] mt-1">
          Facing any issue with videos, course access, or the portal? Report it below and view the
          admin&apos;s reply directly on this page.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Raise Ticket Form + Quick Clickable Examples */}
        <section className="lg:col-span-6 bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center shrink-0">
              <LifeBuoy className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#19122B]">Report an Issue</h2>
              <p className="text-xs text-[#7C7394]">
                Your name and email are filled in automatically.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                  Student Name
                </label>
                <input
                  type="text"
                  value={student.name}
                  readOnly
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm font-medium text-[#19122B] cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                  Email ID
                </label>
                <input
                  type="email"
                  value={student.email}
                  readOnly
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm font-medium text-[#19122B] cursor-not-allowed truncate"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="ticket-reason-input"
                  className="block text-sm font-semibold text-[#19122B]"
                >
                  Reason / Describe Your Issue
                </label>
                {selectedSubject !== 'Course Support Request' && (
                  <span className="text-[11px] font-semibold text-[#4C1D95] truncate max-w-[55%]">
                    {selectedSubject}
                  </span>
                )}
              </div>
              <textarea
                id="ticket-reason-input"
                rows={4}
                required
                minLength={3}
                maxLength={2000}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setFormError(null);
                }}
                placeholder="Type what happened (for example: which course or lesson has an issue)..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
              />
              <div className="flex items-center justify-between text-[11px] text-[#7C7394] mt-1">
                <span>{formError ? <span className="text-[#B91C1C] font-medium">{formError}</span> : 'Only describe the issue — we will handle the rest.'}</span>
                <span className="font-mono tabular-nums">{reason.length}/2000</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || reason.trim().length < 3}
              className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-55 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{submitting ? 'Submitting Ticket…' : 'Submit Ticket'}</span>
            </button>
          </form>

          {/* Easy Clickable Examples */}
          <div className="pt-4 border-t border-[#EFEBF7] space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#4C1D95]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Quick examples — tap to fill your reason</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {QUICK_ISSUE_EXAMPLES.map((ex) => {
                const isActive = selectedSubject === ex.subject;
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => handleSelectExample(ex)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors text-left ${
                      isActive
                        ? 'bg-[#4C1D95] border-[#4C1D95] text-white'
                        : 'bg-[#FAF9FE] border-[#E5E0F2] text-[#3F3752] hover:border-[#7C3AED] hover:bg-[#F3EFFE] hover:text-[#4C1D95]'
                    }`}
                  >
                    {ex.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Submitted Tickets & Admin Replies */}
        <section className="lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#19122B]">My Raised Tickets</h2>
            <span className="text-xs font-mono font-semibold text-[#5B5273] tabular-nums">
              {tickets.length} {tickets.length === 1 ? 'ticket' : 'tickets'}
            </span>
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 flex items-center justify-center">
              <BullLoader size="md" label="Loading your tickets…" />
            </div>
          ) : tickets.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E0F2] p-8 sm:p-10 text-center space-y-2">
              <LifeBuoy className="w-8 h-8 text-[#C4B5FD] mx-auto" />
              <p className="text-sm font-semibold text-[#19122B]">No tickets raised yet</p>
              <p className="text-xs text-[#7C7394] leading-relaxed">
                Whenever you report an issue using the form, your ticket and the admin&apos;s reply
                will appear right here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => {
                const statusBadge =
                  t.status === 'resolved'
                    ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                    : t.status === 'replied'
                      ? 'bg-[#F3EFFE] text-[#4C1D95] border-[#DDD6FE]'
                      : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
                const statusLabel =
                  t.status === 'resolved'
                    ? 'Resolved'
                    : t.status === 'replied'
                      ? 'Replied'
                      : 'Open';
                const StatusIcon = t.status === 'resolved' ? CheckCircle2 : t.status === 'replied' ? MessageSquareReply : Clock;

                return (
                  <article
                    key={t.id}
                    className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#19122B] leading-snug">{t.subject}</p>
                        <p className="text-[11px] text-[#7C7394] mt-0.5">
                          Submitted {formatDateTime(t.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border shrink-0 ${statusBadge}`}
                      >
                        <StatusIcon className="w-3 h-3" />
                        <span>{statusLabel}</span>
                      </span>
                    </div>

                    <p className="text-sm text-[#3F3752] leading-relaxed whitespace-pre-line bg-[#FAF9FE] border border-[#EFEBF7] rounded-xl p-3">
                      {t.reason}
                    </p>

                    {t.adminReply ? (
                      <div className="rounded-xl bg-[#F5F2FF] border border-[#C4B5FD] p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#4C1D95] inline-flex items-center gap-1.5">
                            <MessageSquareReply className="w-3.5 h-3.5" />
                            <span>Admin Reply</span>
                          </span>
                          {t.repliedAt && (
                            <span className="text-[11px] text-[#6D28D9]">
                              {formatDateTime(t.repliedAt)}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-[#19122B] leading-relaxed whitespace-pre-line">
                          {t.adminReply}
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-[#7C7394] italic">
                        Waiting for admin reply…
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
