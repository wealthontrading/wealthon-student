import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Gift,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Save,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import type { JournalClaimItem } from '../shared/types';
import type { StudentEmailContext } from '../lib/adminEmail';
import { formatDateTime } from '../lib/api';
import {
  deleteJournalClaim,
  saveJournalClaimCredentials,
  updateJournalClaimConfirmed,
} from '../lib/serverStore';
import { ConfirmModal } from './BrandUI';

interface AdminJournalClaimsManagerProps {
  claims: JournalClaimItem[];
  onClaimsChange: (claims: JournalClaimItem[]) => void;
  onSendEmail?: (ctx: StudentEmailContext) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ClaimFilter = 'all' | 'pending' | 'confirmed';

export function AdminJournalClaimsManager({
  claims,
  onClaimsChange,
  onSendEmail,
  onNotify,
}: AdminJournalClaimsManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ClaimFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JournalClaimItem | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { journalId: string; journalPassword: string }>>({});
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  const getDraft = (claim: JournalClaimItem) => {
    return (
      drafts[claim.id] ?? {
        journalId: claim.journalId || '',
        journalPassword: claim.journalPassword || '',
      }
    );
  };

  const updateDraft = (
    claim: JournalClaimItem,
    field: 'journalId' | 'journalPassword',
    value: string
  ) => {
    const current = getDraft(claim);
    setDrafts((prev) => ({
      ...prev,
      [claim.id]: { ...current, [field]: value },
    }));
  };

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
        c.journalId.toLowerCase().includes(q) ||
        c.note.toLowerCase().includes(q)
      );
    });
  }, [claims, searchQuery, filter]);

  async function handleSaveCredentials(claim: JournalClaimItem, approve: boolean) {
    const draft = getDraft(claim);
    const trimmedId = draft.journalId.trim();
    const trimmedPass = draft.journalPassword.trim();
    if (approve && (!trimmedId || !trimmedPass)) {
      onNotify(
        'error',
        'Please paste both the Trading Journal ID and Password before approving.'
      );
      return;
    }

    setBusyId(claim.id);
    try {
      const res = await saveJournalClaimCredentials(claim.id, {
        journalId: trimmedId,
        journalPassword: trimmedPass,
        isConfirmed: approve ? true : claim.isConfirmed,
      });
      onClaimsChange(res.claims);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[claim.id];
        return next;
      });
      onNotify('success', res.message);
      if (approve && trimmedId && trimmedPass && onSendEmail) {
        onSendEmail({
          studentName: claim.studentName,
          studentEmail: claim.studentEmail,
          studentMobile: claim.studentMobile,
          planTier: 'premium',
          journalId: trimmedId,
          journalPassword: trimmedPass,
          journalLink: claim.journalLink || 'https://wealthonjournal.in/',
          journalMonths: claim.months,
          initialTemplate: 'journal-approved',
          contextLabel: 'Journal Activated — Send Login Email',
        });
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save journal credentials.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleConfirmed(claim: JournalClaimItem) {
    const nextConfirmed = !claim.isConfirmed;
    setBusyId(claim.id);
    try {
      const draft = getDraft(claim);
      const res =
        nextConfirmed && (draft.journalId.trim() || draft.journalPassword.trim())
          ? await saveJournalClaimCredentials(claim.id, {
              journalId: draft.journalId.trim(),
              journalPassword: draft.journalPassword.trim(),
              isConfirmed: true,
            })
          : await updateJournalClaimConfirmed(claim.id, nextConfirmed);
      onClaimsChange(res.claims);
      onNotify(
        'success',
        nextConfirmed
          ? `Confirmed ${claim.studentName}'s Trading Journal claim.`
          : `Unmarked confirmation for ${claim.studentName} (link locked again).`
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
      onNotify('success', 'Credentials cleared and portal link locked.');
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
          All approved <span className="font-semibold text-[#19122B]">Premium Plan</span> students
          appear here automatically (no student request needed). Paste each student&apos;s Trading
          Journal ID and Password, then click{' '}
          <span className="font-semibold text-[#19122B]">Save &amp; Approve</span> so it appears on
          their Claim Journal page and unlocks the portal link.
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
            <span>Pending Setup</span>
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#B45309] mt-1">
            {counts.pending}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#BBF7D0] p-4">
          <p className="text-xs text-[#15803D] font-medium">Approved &amp; Live</p>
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
            placeholder="Search by student, email, mobile, or journal ID..."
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
            Approved Premium Plan students appear here automatically so you can assign their
            2-month Trading Journal ID and Password.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredClaims.map((claim) => {
            const isBusy = busyId === claim.id;
            const draft = getDraft(claim);
            const isRevealed = Boolean(revealedIds[claim.id]);
            const hasSavedCreds = Boolean(
              claim.journalId.trim() && claim.journalPassword.trim() && claim.isConfirmed
            );
            const isDirty =
              draft.journalId !== (claim.journalId || '') ||
              draft.journalPassword !== (claim.journalPassword || '');

            return (
              <article
                key={claim.id}
                className={`bg-white rounded-2xl border p-5 space-y-4 transition-colors ${
                  hasSavedCreds ? 'border-[#BBF7D0]' : 'border-[#FCD34D]'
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
                        {hasSavedCreds ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Credentials Live</span>
                          </span>
                        ) : claim.isConfirmed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                            <span>Confirmed — Paste ID &amp; Password</span>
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
                        {claim.studentMobile ? ` · ${claim.studentMobile}` : ''} · Requested{' '}
                        {formatDateTime(claim.createdAt)}
                        {claim.isConfirmed && claim.confirmedAt
                          ? ` · Confirmed ${formatDateTime(claim.confirmedAt)}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(claim)}
                    className="p-2 text-[#5B5273] hover:text-[#B91C1C] border border-[#E5E0F2] rounded-lg self-end sm:self-start shrink-0"
                    title="Clear credentials & lock link"
                    aria-label="Clear credentials & lock link"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Admin Credentials Form: ID | PASSWORD | PERMANENT LINK */}
                <div className="sm:ml-10 rounded-xl bg-[#FAF9FE] border border-[#E5E0F2] p-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5B5273] mb-1">
                        <User className="w-3 h-3 text-[#5B21B6]" />
                        <span>Trading Journal ID</span>
                      </label>
                      <input
                        type="text"
                        value={draft.journalId}
                        onChange={(e) => updateDraft(claim, 'journalId', e.target.value)}
                        placeholder="Paste approved ID…"
                        maxLength={120}
                        className="w-full px-3 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm font-mono text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                      />
                    </div>

                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5B5273] mb-1">
                        <KeyRound className="w-3 h-3 text-[#5B21B6]" />
                        <span>Trading Journal Password</span>
                      </label>
                      <div className="relative">
                        <input
                          type={isRevealed ? 'text' : 'password'}
                          value={draft.journalPassword}
                          onChange={(e) => updateDraft(claim, 'journalPassword', e.target.value)}
                          placeholder="Paste approved password…"
                          maxLength={120}
                          className="w-full pl-3 pr-9 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm font-mono text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => ({ ...prev, [claim.id]: !prev[claim.id] }))
                          }
                          className="p-1.5 text-[#7C7394] hover:text-[#4C1D95] absolute right-1.5 top-1/2 -translate-y-1/2"
                          aria-label={isRevealed ? 'Hide password' : 'Show password'}
                        >
                          {isRevealed ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5B5273] mb-1">
                        <Link2 className="w-3 h-3 text-[#5B21B6]" />
                        <span>Permanent Link</span>
                      </label>
                      <a
                        href={claim.journalLink || 'https://wealthonjournal.in/'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full px-3 py-2 rounded-lg border border-[#DDD6FE] bg-[#F3EFFE] text-xs font-semibold text-[#4C1D95] flex items-center justify-between gap-2 hover:bg-[#EDE9FE] transition-colors"
                      >
                        <span className="truncate">wealthonjournal.in</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-[#7C7394]">
                      {hasSavedCreds
                        ? 'Student can currently see ID, Password, and click the portal link.'
                        : 'Link stays locked for this student until you save ID & Password and approve.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {onSendEmail && (
                        <button
                          type="button"
                          onClick={() =>
                            onSendEmail({
                              studentName: claim.studentName,
                              studentEmail: claim.studentEmail,
                              studentMobile: claim.studentMobile,
                              planTier: 'premium',
                              journalId: draft.journalId.trim() || claim.journalId,
                              journalPassword: draft.journalPassword.trim() || claim.journalPassword,
                              journalLink: claim.journalLink || 'https://wealthonjournal.in/',
                              journalMonths: claim.months,
                              initialTemplate: 'journal-approved',
                              contextLabel: 'Send Journal Login Email',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-[#DDD6FE] text-[#4C1D95] bg-white hover:bg-[#F5F2FF] transition-colors"
                          title={`Send email to ${claim.studentEmail} from help.wealthon@gmail.com`}
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Send Mail</span>
                        </button>
                      )}
                      {claim.isConfirmed && isDirty && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveCredentials(claim, false)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#4C1D95] text-[#4C1D95] bg-white hover:bg-[#F5F2FF] disabled:opacity-55 transition-colors"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save Update</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveCredentials(claim, true)}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-55 ${
                          hasSavedCreds && !isDirty
                            ? 'bg-[#15803D] text-white hover:bg-[#166534]'
                            : 'bg-[#4C1D95] text-white hover:bg-[#3B0764]'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {hasSavedCreds && !isDirty
                            ? 'Approved & Saved ✓'
                            : 'Save & Approve'}
                        </span>
                      </button>
                    </div>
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
        title="Clear Journal Credentials?"
        message={`Clear the saved Trading Journal ID and Password and lock the portal link for ${deleteTarget?.studentName}? Their Premium account will remain listed as Pending Setup.`}
        confirmLabel="Clear & Lock"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
