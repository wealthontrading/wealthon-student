import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import type { JournalClaimItem } from '../shared/types';
import { formatDateTime } from '../lib/api';
import { deleteJournalClaim, updateJournalClaimConfirmed } from '../lib/serverStore';
import { ConfirmModal } from './BrandUI';

interface AdminJournalClaimsManagerProps {
  claims: JournalClaimItem[];
  onClaimsChange: (claims: JournalClaimItem[]) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ClaimFilter = 'all' | 'pending' | 'confirmed';

export function AdminJournalClaimsManager({
  claims,
  onClaimsChange,
  onNotify,
}: AdminJournalClaimsManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ClaimFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JournalClaimItem | null>(null);

  const counts = useMemo(() => {
    const confirmed = claims.filter((c) => c.isConfirmed).length;
    return {
      total: claims.length,
      pending: claims.length - confirmed,
      confirmed,
    };
  }, [claims]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((c) => {
      if (filter === 'pending' && c.isConfirmed) return false;
      if (filter === 'confirmed' && !c.isConfirmed) return false;
      if (!q) return true;
      return (
        c.studentName.toLowerCase().includes(q) ||
        c.studentEmail.toLowerCase().includes(q) ||
        c.studentMobile.toLowerCase().includes(q) ||
        c.note.toLowerCase().includes(q)
      );
    });
  }, [claims, searchQuery, filter]);

  async function handleToggleConfirmed(claim: JournalClaimItem) {
    const nextConfirmed = !claim.isConfirmed;
    setBusyId(claim.id);
    try {
      const res = await updateJournalClaimConfirmed(claim.id, nextConfirmed);
      onClaimsChange(res.claims);
      onNotify(
        'success',
        nextConfirmed
          ? `Confirmed ${claim.studentName}'s 2-month Trading Journal claim.`
          : `Unmarked confirmation for ${claim.studentName}.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update claim status.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const updated = await deleteJournalClaim(deleteTarget.id);
      onClaimsChange(updated);
      onNotify('success', 'Journal claim deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete journal claim.');
    } finally {
      setDeleteTarget(null);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">Journal Claims</h1>
        <p className="text-sm text-[#5B5273] mt-1">
          Premium students can claim their free 2-month Trading Journal here. Tick the confirmation
          checkbox once you have activated their journal.
        </p>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4">
          <p className="text-xs text-[#7C7394]">Total Claims</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B] mt-1">
            {counts.total}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#FDE68A] p-4">
          <p className="text-xs text-[#B45309] font-medium flex items-center gap-1.5">
            {counts.pending > 0 && (
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F59E0B] opacity-80" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#D97706]" />
              </span>
            )}
            <span>Pending Tick</span>
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {counts.pending}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#BBF7D0] p-4">
          <p className="text-xs text-[#15803D] font-medium">Confirmed</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#15803D] mt-1">
            {counts.confirmed}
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
              { id: 'all', label: `All (${counts.total})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'confirmed', label: `Confirmed (${counts.confirmed})` },
            ] as Array<{ id: ClaimFilter; label: string }>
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

      {/* Claims List */}
      {filteredClaims.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-2">
          <Gift className="w-8 h-8 text-[#C4B5FD] mx-auto" />
          <p className="text-sm font-semibold text-[#19122B]">No journal claims found</p>
          <p className="text-xs text-[#7C7394]">
            Submissions from Premium students claiming their 2-month Trading Journal will appear
            here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredClaims.map((claim) => {
            const isBusy = busyId === claim.id;
            return (
              <article
                key={claim.id}
                className={`bg-white rounded-2xl border p-5 space-y-4 transition-colors ${
                  claim.isConfirmed ? 'border-[#BBF7D0]' : 'border-[#FCD34D]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {/* Interactive Tick Checkbox Button */}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleConfirmed(claim)}
                      aria-label={
                        claim.isConfirmed
                          ? `Unmark confirmation for ${claim.studentName}`
                          : `Tick to confirm ${claim.studentName}'s journal claim`
                      }
                      aria-pressed={claim.isConfirmed}
                      className={`mt-0.5 w-7 h-7 rounded-lg border-2 flex items-center justify-center shrink-0 transition-all disabled:opacity-55 ${
                        claim.isConfirmed
                          ? 'bg-[#15803D] border-[#15803D] text-white shadow-sm'
                          : 'bg-white border-[#C4B5FD] hover:border-[#4C1D95] text-transparent hover:bg-[#F5F2FF]'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#4C1D95]" />
                      ) : (
                        <Check className="w-4 h-4 stroke-[3]" />
                      )}
                    </button>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-[#19122B]">
                          {claim.studentName}
                        </h2>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-[#F3EFFE] text-[#4C1D95] border border-[#DDD6FE]">
                          <Gift className="w-3 h-3" />
                          <span>{claim.months} Months Free</span>
                        </span>
                        {claim.isConfirmed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Confirmed</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
                            <span className="relative flex h-1.5 w-1.5 shrink-0">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F59E0B] opacity-80" />
                              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#D97706]" />
                            </span>
                            <span>Pending</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#5B5273]">
                        {claim.studentEmail}
                        {claim.studentMobile ? ` · ${claim.studentMobile}` : ''} · Submitted{' '}
                        {formatDateTime(claim.createdAt)}
                        {claim.isConfirmed && claim.confirmedAt
                          ? ` · Confirmed ${formatDateTime(claim.confirmedAt)}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-start shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleConfirmed(claim)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors disabled:opacity-55 ${
                        claim.isConfirmed
                          ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0] hover:bg-[#DCFCE7]'
                          : 'bg-[#4C1D95] text-white border-[#4C1D95] hover:bg-[#3B0764]'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : claim.isConfirmed ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      <span>{claim.isConfirmed ? 'Confirmed ✓' : 'Tick to Confirm'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(claim)}
                      className="p-2 text-[#5B5273] hover:text-[#B91C1C] border border-[#E5E0F2] rounded-lg"
                      title="Delete claim"
                      aria-label="Delete claim"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {claim.note && (
                  <div className="rounded-xl bg-[#FAF9FE] border border-[#EFEBF7] p-3.5 text-sm text-[#19122B] leading-relaxed whitespace-pre-line sm:ml-10">
                    {claim.note}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Journal Claim?"
        message={`Remove the 2-month Trading Journal claim submitted by ${deleteTarget?.studentName}?`}
        confirmLabel="Delete Claim"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
