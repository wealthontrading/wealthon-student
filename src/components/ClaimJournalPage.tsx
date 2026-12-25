import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Gift,
  Loader2,
  Send,
  Sparkles,
} from 'lucide-react';
import type { JournalClaimItem, StudentProfile } from '../shared/types';
import { formatDateTime } from '../lib/api';
import { loadStudentJournalClaims, submitJournalClaim } from '../lib/serverStore';
import { BullLoader } from './BrandUI';

interface ClaimJournalPageProps {
  student: StudentProfile;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ClaimJournalPage({ student, onNotify }: ClaimJournalPageProps) {
  const [claims, setClaims] = useState<JournalClaimItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadClaims = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const list = await loadStudentJournalClaims();
      setClaims(list);
    } catch (err) {
      if (!opts?.silent) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load claim status.');
      }
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadClaims();
  }, [loadClaims]);

  // Refresh claim status periodically so admin confirmation tick reflects live
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadClaims({ silent: true });
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, [loadClaims]);

  const hasPendingClaim = claims.some((c) => !c.isConfirmed);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (hasPendingClaim) {
      onNotify('info', 'You already have a claim waiting for admin confirmation.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitJournalClaim(note);
      setClaims(res.claims);
      setNote('');
      onNotify('success', res.message || 'Your 2-month trading journal claim has been submitted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to submit claim.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl animate-fade-in">
      {/* Banner */}
      <section className="bg-gradient-to-br from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[#EDE9FE] text-xs font-semibold">
            <Crown className="w-3.5 h-3.5 text-[#FCD34D]" />
            <span>Premium Plan Exclusive Benefit</span>
          </div>
          <h1 className="text-xl sm:text-3xl font-bold tracking-tight">
            Claim Trading Journal (2 Months Free)
          </h1>
          <p className="text-sm sm:text-base text-[#EDE9FE] leading-relaxed">
            As a Premium member, you get 2 months of complimentary Trading Journal access. Submit
            the pre-filled form below and our admin team will confirm and activate it for you.
          </p>
        </div>
        <div className="hidden sm:flex w-16 h-16 rounded-2xl bg-white/15 border border-white/20 items-center justify-center shrink-0">
          <Gift className="w-8 h-8 text-[#FCD34D]" />
        </div>
      </section>

      {/* Pre-filled Claim Form */}
      <section className="bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#19122B]">
            Your Claim Details
          </h2>
          <p className="text-xs sm:text-sm text-[#5B5273] mt-0.5">
            Your basic account details are filled in automatically. Verify them and tap Submit.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                Full Name
              </label>
              <input
                type="text"
                readOnly
                value={student.name}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm font-semibold text-[#19122B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                Email ID
              </label>
              <input
                type="email"
                readOnly
                value={student.email}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm font-medium text-[#19122B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                Mobile Number
              </label>
              <input
                type="text"
                readOnly
                value={student.mobile || 'Not provided'}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm font-mono text-[#19122B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                Plan &amp; Benefit
              </label>
              <input
                type="text"
                readOnly
                value="Premium · 2 Months Free Trading Journal"
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DDD6FE] bg-[#F5F2FF] text-sm font-semibold text-[#4C1D95]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="journal-claim-note"
              className="block text-xs font-semibold text-[#5B5273] mb-1"
            >
              Optional Note
            </label>
            <textarea
              id="journal-claim-note"
              rows={3}
              maxLength={500}
              disabled={hasPendingClaim || submitting}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add any extra note or preferred activation date (optional)…"
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6] disabled:bg-[#F8F7FC] disabled:text-[#7C7394]"
            />
          </div>

          {hasPendingClaim && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-[#92400E]">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
              <span>
                Your claim is submitted and currently waiting for admin confirmation. Once the admin
                ticks and confirms it, your status below will update automatically.
              </span>
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={submitting || hasPendingClaim}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-55 text-white text-sm font-semibold transition-colors w-full sm:w-auto"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {hasPendingClaim ? 'Claim Submitted' : 'Submit Claim'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* Submission History */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-[#19122B]">Your Claim Status</h2>

        {loading ? (
          <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 flex items-center justify-center">
            <BullLoader size="md" label="Loading your claims…" />
          </div>
        ) : claims.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center space-y-2">
            <Sparkles className="w-7 h-7 text-[#C4B5FD] mx-auto" />
            <p className="text-sm font-semibold text-[#19122B]">No claim submitted yet</p>
            <p className="text-xs text-[#7C7394]">
              Use the form above to claim your complimentary 2-month Trading Journal.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {claims.map((claim) => (
              <article
                key={claim.id}
                className={`rounded-2xl border p-5 space-y-2.5 ${
                  claim.isConfirmed
                    ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                    : 'bg-white border-[#FDE68A]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gift
                      className={`w-4 h-4 shrink-0 ${
                        claim.isConfirmed ? 'text-[#15803D]' : 'text-[#D97706]'
                      }`}
                    />
                    <h3 className="text-sm sm:text-base font-bold text-[#19122B]">
                      {claim.months} Months Free Trading Journal
                    </h3>
                  </div>

                  {claim.isConfirmed ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#15803D] text-white text-[11px] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirmed by Admin</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] text-[11px] font-bold">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Pending Admin Confirmation</span>
                    </span>
                  )}
                </div>

                {claim.note && (
                  <p className="text-sm text-[#3F3752] leading-relaxed whitespace-pre-line">
                    {claim.note}
                  </p>
                )}

                <p className="text-xs text-[#5B5273]">
                  Submitted {formatDateTime(claim.createdAt)}
                  {claim.isConfirmed && claim.confirmedAt
                    ? ` · Confirmed ${formatDateTime(claim.confirmedAt)}`
                    : ''}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
