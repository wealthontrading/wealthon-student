import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  Mail,
  MessageSquareReply,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type { SupportTicketItem, TicketStatus } from '../shared/types';
import type { StudentEmailContext } from '../lib/adminEmail';
import { formatDateTime } from '../lib/api';
import { deleteSupportTicket, replyToSupportTicket } from '../lib/serverStore';
import { ConfirmModal } from './BrandUI';

interface AdminTicketsManagerProps {
  tickets: SupportTicketItem[];
  onTicketsChange: (tickets: SupportTicketItem[]) => void;
  onSendEmail?: (ctx: StudentEmailContext) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AdminTicketsManager({
  tickets,
  onTicketsChange,
  onSendEmail,
  onNotify,
}: AdminTicketsManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [draftStatuses, setDraftStatuses] = useState<Record<string, TicketStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupportTicketItem | null>(null);

  const counts = useMemo(() => {
    return {
      total: tickets.length,
      open: tickets.filter((t) => t.status === 'open').length,
      replied: tickets.filter((t) => t.status === 'replied').length,
      resolved: tickets.filter((t) => t.status === 'resolved').length,
    };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.studentName.toLowerCase().includes(q) ||
        t.studentEmail.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.reason.toLowerCase().includes(q)
      );
    });
  }, [tickets, searchQuery, statusFilter]);

  function getReplyDraft(t: SupportTicketItem): string {
    return draftReplies[t.id] !== undefined ? draftReplies[t.id] : t.adminReply;
  }

  function getStatusDraft(t: SupportTicketItem): TicketStatus {
    return draftStatuses[t.id] !== undefined
      ? draftStatuses[t.id]
      : t.status === 'open'
        ? 'replied'
        : t.status;
  }

  async function handleSendReply(t: SupportTicketItem, explicitStatus?: TicketStatus) {
    const replyText = getReplyDraft(t).trim();
    const targetStatus = explicitStatus ?? getStatusDraft(t);
    if (!replyText && targetStatus === 'replied') {
      onNotify('error', 'Please type a reply message before sending.');
      return;
    }
    setSavingId(t.id);
    try {
      const updated = await replyToSupportTicket(t.id, {
        adminReply: replyText,
        status: targetStatus,
      });
      onTicketsChange(updated);
      onNotify(
        'success',
        explicitStatus === 'resolved'
          ? `Ticket from ${t.studentName} marked as resolved.`
          : `Reply sent to ${t.studentName}.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const updated = await deleteSupportTicket(deleteTarget.id);
      onTicketsChange(updated);
      onNotify('success', 'Support ticket deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete ticket.');
    } finally {
      setDeleteTarget(null);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">Support Tickets</h1>
        <p className="text-sm text-[#5B5273] mt-1">
          Review issues reported by students, send replies directly to their portal, and mark
          resolved tickets complete.
        </p>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#7C7394]">Total Tickets</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B] mt-1">
            {counts.total}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#FDE68A] p-4">
          <p className="text-xs text-[#B45309] font-medium">Open</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {counts.open}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#DDD6FE] p-4">
          <p className="text-xs text-[#4C1D95] font-medium">Replied</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#4C1D95] mt-1">
            {counts.replied}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#BBF7D0] p-4">
          <p className="text-xs text-[#15803D] font-medium">Resolved</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#15803D] mt-1">
            {counts.resolved}
          </p>
        </div>
      </div>

      {/* Search & Status filter */}
      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student, email, or issue..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#DCD5EC] bg-[#F8F7FC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F2EFFA] rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'open', label: `Open (${counts.open})` },
              { id: 'replied', label: `Replied (${counts.replied})` },
              { id: 'resolved', label: `Resolved (${counts.resolved})` },
            ] as Array<{ id: 'all' | TicketStatus; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === f.id
                  ? 'bg-white text-[#4C1D95] shadow-sm'
                  : 'text-[#5B5273] hover:text-[#19122B]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tickets list */}
      {filteredTickets.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-2">
          <LifeBuoy className="w-8 h-8 text-[#C4B5FD] mx-auto" />
          <p className="text-sm font-semibold text-[#19122B]">No support tickets found</p>
          <p className="text-xs text-[#7C7394]">
            Tickets raised by students in their portal will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredTickets.map((t) => {
            const isSaving = savingId === t.id;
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
            const StatusIcon =
              t.status === 'resolved'
                ? CheckCircle2
                : t.status === 'replied'
                  ? MessageSquareReply
                  : Clock;

            return (
              <article
                key={t.id}
                className={`bg-white rounded-2xl border p-5 space-y-4 ${
                  t.status === 'open' ? 'border-[#FCD34D]' : 'border-[#E5E0F2]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-[#19122B]">{t.subject}</h2>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${statusBadge}`}
                      >
                        <StatusIcon className="w-3 h-3" />
                        <span>{statusLabel}</span>
                      </span>
                    </div>
                    <p className="text-xs text-[#5B5273]">
                      <strong className="text-[#19122B]">{t.studentName}</strong> · {t.studentEmail}
                      {t.studentMobile ? ` · ${t.studentMobile}` : ''} ·{' '}
                      {formatDateTime(t.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 self-start shrink-0">
                    {onSendEmail && (
                      <button
                        type="button"
                        onClick={() =>
                          onSendEmail({
                            studentName: t.studentName,
                            studentEmail: t.studentEmail,
                            studentMobile: t.studentMobile,
                            initialTemplate: 'general',
                            contextLabel: 'Reply via Email (help.wealthon@gmail.com)',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] rounded-lg"
                        title={`Send email to ${t.studentEmail} from help.wealthon@gmail.com`}
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Mail</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(t)}
                      className="p-1.5 text-[#5B5273] hover:text-[#B91C1C] border border-[#E5E0F2] rounded-lg"
                      title="Delete ticket"
                      aria-label="Delete ticket"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FAF9FE] border border-[#EFEBF7] p-3.5 text-sm text-[#19122B] leading-relaxed whitespace-pre-line">
                  {t.reason}
                </div>

                {/* Reply box */}
                <div className="space-y-2.5 pt-1">
                  <label className="block text-xs font-semibold text-[#4C1D95]">
                    Admin Reply {t.repliedAt ? `· Last replied ${formatDateTime(t.repliedAt)}` : ''}
                  </label>
                  <textarea
                    rows={3}
                    maxLength={2500}
                    value={getReplyDraft(t)}
                    onChange={(e) =>
                      setDraftReplies((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                    placeholder="Write your reply for this student..."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                  />

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-medium text-[#5B5273]">Status:</label>
                      <select
                        value={getStatusDraft(t)}
                        onChange={(e) =>
                          setDraftStatuses((prev) => ({
                            ...prev,
                            [t.id]: e.target.value as TicketStatus,
                          }))
                        }
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[#DCD5EC] bg-white text-[#19122B]"
                      >
                        <option value="open">Open</option>
                        <option value="replied">Replied</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {t.status !== 'resolved' && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleSendReply(t, 'resolved')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg disabled:opacity-55 transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark Resolved</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleSendReply(t)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] rounded-lg disabled:opacity-55 transition-colors"
                      >
                        {isSaving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{t.adminReply ? 'Update Reply' : 'Send Reply'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Support Ticket?"
        message={`Remove the ticket "${deleteTarget?.subject}" submitted by ${deleteTarget?.studentName}?`}
        confirmLabel="Delete Ticket"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
