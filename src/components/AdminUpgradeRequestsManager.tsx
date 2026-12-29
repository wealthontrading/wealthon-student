import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Mail,
  Search,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { UpgradeRequestItem, UpgradeRequestStatus } from '../shared/types';
import type { StudentEmailContext } from '../lib/adminEmail';
import { formatDateTime } from '../lib/api';
import { deleteUpgradeRequest, updateUpgradeRequestStatus } from '../lib/serverStore';
import { ConfirmModal } from './BrandUI';

interface AdminUpgradeRequestsManagerProps {
  requests: UpgradeRequestItem[];
  onRequestsChange: (requests: UpgradeRequestItem[]) => void;
  onStudentUpgraded: () => void;
  onSendEmail?: (ctx: StudentEmailContext) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type UpgradeFilter = 'all' | 'yes' | 'no' | UpgradeRequestStatus;

export function AdminUpgradeRequestsManager({
  requests,
  onRequestsChange,
  onStudentUpgraded,
  onSendEmail,
  onNotify,
}: AdminUpgradeRequestsManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<UpgradeFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UpgradeRequestItem | null>(null);

  const counts = useMemo(() => {
    return {
      total: requests.length,
      pendingYes: requests.filter((r) => r.status === 'pending' && r.wantsUpgrade).length,
      yes: requests.filter((r) => r.wantsUpgrade).length,
      no: requests.filter((r) => !r.wantsUpgrade).length,
      approved: requests.filter((r) => r.status === 'approved').length,
      declined: requests.filter((r) => r.status === 'declined').length,
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (filter === 'yes' && !r.wantsUpgrade) return false;
      if (filter === 'no' && r.wantsUpgrade) return false;
      if (
        (filter === 'pending' || filter === 'approved' || filter === 'declined') &&
        r.status !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.studentEmail.toLowerCase().includes(q) ||
        r.studentMobile.toLowerCase().includes(q) ||
        r.note.toLowerCase().includes(q)
      );
    });
  }, [requests, searchQuery, filter]);

  async function handleAction(
    req: UpgradeRequestItem,
    status: UpgradeRequestStatus,
    upgradeStudent = false
  ) {
    setBusyId(req.id);
    try {
      const res = await updateUpgradeRequestStatus(req.id, { status, upgradeStudent });
      onRequestsChange(res.requests);
      if (upgradeStudent) {
        onStudentUpgraded();
      }
      onNotify(
        'success',
        upgradeStudent
          ? `${req.studentName} has been upgraded to Premium.`
          : res.message || `Request status updated to ${status}.`
      );
      if (upgradeStudent && onSendEmail) {
        onSendEmail({
          studentName: req.studentName,
          studentEmail: req.studentEmail,
          studentMobile: req.studentMobile,
          planTier: 'premium',
          initialTemplate: 'activation',
          contextLabel: 'Premium Upgrade Complete — Send Email',
        });
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update request.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const updated = await deleteUpgradeRequest(deleteTarget.id);
      onRequestsChange(updated);
      onNotify('success', 'Upgrade request deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete request.');
    } finally {
      setDeleteTarget(null);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">Upgrade Requests</h1>
        <p className="text-sm text-[#5B5273] mt-1">
          View Yes / No responses submitted by Basic plan students on the ₹1,000 Premium upgrade
          page and approve upgrades in one click.
        </p>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#7C7394]">Total Submissions</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B] mt-1">
            {counts.total}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#FDE68A] p-4">
          <p className="text-xs text-[#B45309] font-medium">Pending Yes</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {counts.pendingYes}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#BBF7D0] p-4">
          <p className="text-xs text-[#15803D] font-medium">Approved</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#15803D] mt-1">
            {counts.approved}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#FECACA] p-4">
          <p className="text-xs text-[#B91C1C] font-medium">Declined</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B91C1C] mt-1">
            {counts.declined}
          </p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student, email, mobile, or note..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#DCD5EC] bg-[#F8F7FC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F2EFFA] rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'yes', label: `Yes (${counts.yes})` },
              { id: 'no', label: `No (${counts.no})` },
              { id: 'pending', label: 'Pending' },
              { id: 'approved', label: `Approved (${counts.approved})` },
              { id: 'declined', label: `Declined (${counts.declined})` },
            ] as Array<{ id: UpgradeFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                filter === f.id
                  ? 'bg-white text-[#4C1D95] shadow-sm'
                  : 'text-[#5B5273] hover:text-[#19122B]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Requests list */}
      {filteredRequests.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-2">
          <Crown className="w-8 h-8 text-[#C4B5FD] mx-auto" />
          <p className="text-sm font-semibold text-[#19122B]">No upgrade requests found</p>
          <p className="text-xs text-[#7C7394]">
            Basic plan student submissions from the ₹1,000 Upgrade page will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const isBusy = busyId === req.id;
            const statusClass =
              req.status === 'approved'
                ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                : req.status === 'declined'
                  ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                  : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
            const StatusIcon =
              req.status === 'approved'
                ? CheckCircle2
                : req.status === 'declined'
                  ? XCircle
                  : Clock;
            const statusLabel =
              req.status === 'approved'
                ? 'Approved'
                : req.status === 'declined'
                  ? 'Declined'
                  : 'Pending';

            return (
              <article
                key={req.id}
                className={`bg-white rounded-2xl border p-5 space-y-4 ${
                  req.status === 'pending' && req.wantsUpgrade
                    ? 'border-[#FCD34D]'
                    : 'border-[#E5E0F2]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-[#19122B]">{req.studentName}</h2>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold rounded-md border ${
                          req.wantsUpgrade
                            ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                            : 'bg-[#F3EFFE] text-[#4C1D95] border-[#DDD6FE]'
                        }`}
                      >
                        {req.wantsUpgrade ? (
                          <ThumbsUp className="w-3 h-3" />
                        ) : (
                          <ThumbsDown className="w-3 h-3" />
                        )}
                        <span>
                          {req.wantsUpgrade
                            ? `Yes — Upgrade (₹${req.amountInr.toLocaleString('en-IN')})`
                            : 'No'}
                        </span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${statusClass}`}
                      >
                        <StatusIcon className="w-3 h-3" />
                        <span>{statusLabel}</span>
                      </span>
                    </div>

                    <p className="text-xs text-[#5B5273]">
                      {req.studentEmail}
                      {req.studentMobile ? ` · ${req.studentMobile}` : ''} · Plan:{' '}
                      <strong className="uppercase text-[#19122B]">{req.currentPlan}</strong> ·{' '}
                      {formatDateTime(req.createdAt)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(req)}
                    className="self-start p-1.5 text-[#5B5273] hover:text-[#B91C1C] border border-[#E5E0F2] rounded-lg"
                    title="Delete request"
                    aria-label="Delete request"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {req.note && (
                  <div className="rounded-xl bg-[#FAF9FE] border border-[#EFEBF7] p-3.5 text-sm text-[#19122B] leading-relaxed whitespace-pre-line">
                    {req.note}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {onSendEmail && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendEmail({
                          studentName: req.studentName,
                          studentEmail: req.studentEmail,
                          studentMobile: req.studentMobile,
                          planTier: req.status === 'approved' ? 'premium' : req.currentPlan,
                          initialTemplate: req.status === 'approved' ? 'activation' : 'general',
                          contextLabel: 'Send Email to Student',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#4C1D95] bg-white hover:bg-[#F5F2FF] border border-[#DDD6FE] rounded-lg transition-colors"
                      title={`Send email to ${req.studentEmail} from help.wealthon@gmail.com`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Send Mail</span>
                    </button>
                  )}
                  {req.status !== 'pending' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(req, 'pending', false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B5273] bg-white hover:bg-[#F8F7FC] border border-[#E5E0F2] rounded-lg disabled:opacity-55 transition-colors"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Mark Pending</span>
                    </button>
                  )}

                  {req.status !== 'declined' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(req, 'declined', false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg disabled:opacity-55 transition-colors"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Decline</span>
                    </button>
                  )}

                  {req.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(req, 'approved', true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg disabled:opacity-55 transition-colors"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crown className="w-3.5 h-3.5" />
                      )}
                      <span>Approve &amp; Upgrade to Premium</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Upgrade Request?"
        message={`Remove the upgrade response submitted by ${deleteTarget?.studentName}?`}
        confirmLabel="Delete Request"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
