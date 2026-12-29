import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Link2,
  Lock,
  User,
} from 'lucide-react';
import type { JournalClaimItem, StudentProfile } from '../shared/types';
import { formatDateTime } from '../lib/api';
import { loadStudentJournalClaims } from '../lib/serverStore';
import { BullLoader } from './BrandUI';

const PERMANENT_JOURNAL_URL = 'https://wealthonjournal.in/';

interface ClaimJournalPageProps {
  student: StudentProfile;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ClaimJournalPage({ student, onNotify }: ClaimJournalPageProps) {
  const [claims, setClaims] = useState<JournalClaimItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedField, setCopiedField] = useState<'id' | 'password' | null>(null);

  const loadClaims = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const list = await loadStudentJournalClaims();
        setClaims(list);
      } catch (err) {
        if (!opts?.silent) {
          onNotify('error', err instanceof Error ? err.message : 'Unable to load journal access.');
        }
      } finally {
        setLoading(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadClaims();
  }, [loadClaims]);

  // Poll every 10s so admin approval & saved credentials appear live
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadClaims({ silent: true });
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [loadClaims]);

  const latestClaim = claims[0] ?? null;
  const credentialsReady = Boolean(
    latestClaim &&
      latestClaim.isConfirmed &&
      latestClaim.journalId.trim() &&
      latestClaim.journalPassword.trim()
  );
  const journalUrl = latestClaim?.journalLink || PERMANENT_JOURNAL_URL;

  async function handleCopy(field: 'id' | 'password', value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      onNotify('success', field === 'id' ? 'Trading Journal ID copied.' : 'Password copied.');
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      onNotify('info', 'Copy not supported in this browser. Please select and copy manually.');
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
            Trading Journal Access (2 Months Free)
          </h1>
          <p className="text-sm sm:text-base text-[#EDE9FE] leading-relaxed">
            Your Trading Journal login ID and Password are issued directly by the Admin team after
            approval. Once saved, they will appear below and the portal link will unlock.
          </p>
        </div>
        <div className="hidden sm:flex w-16 h-16 rounded-2xl bg-white/15 border border-white/20 items-center justify-center shrink-0">
          <Gift className="w-8 h-8 text-[#FCD34D]" />
        </div>
      </section>

      {/* Main 3-Column Credentials Panel: ID | PASSWORD | LINK */}
      <section className="bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden">
        <div className="px-5 py-4 sm:px-6 border-b border-[#EFEBF7] flex flex-wrap items-center justify-between gap-3 bg-[#FAF9FE]">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#19122B]">
              Trading Journal Login Details
            </h2>
            <p className="text-xs text-[#5B5273] mt-0.5">
              Only the Admin team fills in your ID and Password after approving your account.
            </p>
          </div>

          {loading ? null : credentialsReady ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC] text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Approved &amp; Active</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] text-xs font-bold">
              <Clock className="w-3.5 h-3.5" />
              <span>Pending Admin Setup</span>
            </span>
          )}
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center">
            <BullLoader size="md" label="Checking your journal credentials…" />
          </div>
        ) : (
          <div className="p-5 sm:p-6">
            {/* Desktop 3-column table / Mobile stacked cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Column 1: ID */}
              <div className="rounded-xl border border-[#E5E0F2] bg-[#FAF9FE] p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5B5273]">
                  <User className="w-3.5 h-3.5 text-[#5B21B6]" />
                  <span>ID</span>
                </div>

                {credentialsReady && latestClaim ? (
                  <div className="flex items-center justify-between gap-2 bg-white border border-[#DCD5EC] rounded-lg px-3 py-2.5">
                    <span className="font-mono text-sm font-bold text-[#19122B] break-all select-all">
                      {latestClaim.journalId}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('id', latestClaim.journalId)}
                      className="p-1.5 rounded-md text-[#4C1D95] hover:bg-[#EDE9FE] transition-colors shrink-0"
                      title="Copy ID"
                      aria-label="Copy ID"
                    >
                      {copiedField === 'id' ? (
                        <Check className="w-4 h-4 text-[#15803D]" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 bg-white/80 border border-dashed border-[#D8D0EC] rounded-lg px-3 py-2.5">
                    <span className="font-mono text-base tracking-[0.25em] text-[#9A90B3] select-none">
                      ••••••••
                    </span>
                    <Lock className="w-3.5 h-3.5 text-[#B4ABC9] shrink-0" />
                  </div>
                )}

                <p className="text-[11px] text-[#7C7394]">
                  {credentialsReady ? 'Ready to sign in.' : 'Will appear after admin approval.'}
                </p>
              </div>

              {/* Column 2: PASSWORD */}
              <div className="rounded-xl border border-[#E5E0F2] bg-[#FAF9FE] p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5B5273]">
                  <KeyRound className="w-3.5 h-3.5 text-[#5B21B6]" />
                  <span>Password</span>
                </div>

                {credentialsReady && latestClaim ? (
                  <div className="flex items-center justify-between gap-1.5 bg-white border border-[#DCD5EC] rounded-lg px-3 py-2.5">
                    <span className="font-mono text-sm font-bold text-[#19122B] break-all select-all flex-1 min-w-0">
                      {showPassword ? latestClaim.journalPassword : '••••••••'}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="p-1.5 rounded-md text-[#5B5273] hover:bg-[#EDE9FE] hover:text-[#4C1D95] transition-colors"
                        title={showPassword ? 'Hide password' : 'Show password'}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy('password', latestClaim.journalPassword)}
                        className="p-1.5 rounded-md text-[#4C1D95] hover:bg-[#EDE9FE] transition-colors"
                        title="Copy password"
                        aria-label="Copy password"
                      >
                        {copiedField === 'password' ? (
                          <Check className="w-4 h-4 text-[#15803D]" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 bg-white/80 border border-dashed border-[#D8D0EC] rounded-lg px-3 py-2.5">
                    <span className="font-mono text-base tracking-[0.25em] text-[#9A90B3] select-none">
                      ••••••••
                    </span>
                    <Lock className="w-3.5 h-3.5 text-[#B4ABC9] shrink-0" />
                  </div>
                )}

                <p className="text-[11px] text-[#7C7394]">
                  {credentialsReady ? 'Tap eye icon to reveal.' : 'Provided by Admin only.'}
                </p>
              </div>

              {/* Column 3: LINK (Permanent URL — clickable ONLY after Admin saves ID & Password) */}
              <div className="rounded-xl border border-[#E5E0F2] bg-[#FAF9FE] p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5B5273]">
                  <Link2 className="w-3.5 h-3.5 text-[#5B21B6]" />
                  <span>Link</span>
                </div>

                {credentialsReady ? (
                  <a
                    href={journalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 bg-[#4C1D95] hover:bg-[#3B0764] text-white rounded-lg px-3 py-2.5 text-xs sm:text-sm font-semibold transition-colors shadow-sm"
                  >
                    <span className="truncate">{journalUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>
                ) : (
                  <div
                    aria-disabled="true"
                    className="flex items-center justify-between gap-2 bg-[#EFEBF7] border border-dashed border-[#CFC6E4] text-[#7C7394] rounded-lg px-3 py-2.5 text-xs sm:text-sm font-medium cursor-not-allowed select-none"
                  >
                    <span className="truncate">{journalUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                    <Lock className="w-4 h-4 shrink-0 text-[#9A90B3]" />
                  </div>
                )}

                <p className="text-[11px] text-[#7C7394]">
                  {credentialsReady
                    ? 'Link enabled — use the 3 quick login steps below.'
                    : 'Link unlocks after Admin saves your ID & Password.'}
                </p>
              </div>
            </div>

            {/* 3-Step Quick Login Panel when credentials are unlocked */}
            {credentialsReady && latestClaim && (
              <div className="mt-5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs sm:text-sm font-bold text-[#14532D]">
                    3-Step Quick Login
                  </p>
                  <p className="text-[11px] text-[#166534]">
                    Copy your ID &amp; Password below, then open the Trading Journal login page.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy('id', latestClaim.journalId)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#86EFAC] hover:bg-[#DCFCE7] text-[#14532D] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {copiedField === 'id' ? (
                      <Check className="w-4 h-4 text-[#15803D]" />
                    ) : (
                      <Copy className="w-4 h-4 text-[#15803D]" />
                    )}
                    <span>{copiedField === 'id' ? '1. ID Copied' : '1. Copy ID'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopy('password', latestClaim.journalPassword)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#86EFAC] hover:bg-[#DCFCE7] text-[#14532D] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {copiedField === 'password' ? (
                      <Check className="w-4 h-4 text-[#15803D]" />
                    ) : (
                      <Copy className="w-4 h-4 text-[#15803D]" />
                    )}
                    <span>{copiedField === 'password' ? '2. Password Copied' : '2. Copy Password'}</span>
                  </button>

                  <a
                    href={journalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs sm:text-sm font-semibold transition-colors shadow-sm"
                  >
                    <span>3. Open Journal Login</span>
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>
                </div>
              </div>
            )}

            {/* Automatic Account Status Strip (no student registration needed) */}
            <div className="mt-6 pt-5 border-t border-[#EFEBF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs sm:text-sm text-[#5B5273] space-y-1">
                <p>
                  <span className="font-semibold text-[#19122B]">Account:</span> {student.name} ({student.email})
                </p>
                {credentialsReady && latestClaim?.confirmedAt ? (
                  <p className="text-xs text-[#15803D]">
                    Approved &amp; unlocked {formatDateTime(latestClaim.confirmedAt)}
                  </p>
                ) : (
                  <p className="text-xs text-[#7C7394]">
                    Your Premium account is listed automatically for Admin setup. No registration is needed — your ID and Password will appear here as soon as Admin saves them.
                  </p>
                )}
              </div>

              {!credentialsReady && (
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-xs font-semibold shrink-0">
                  <Clock className="w-4 h-4 text-[#D97706]" />
                  <span>Waiting for Admin to add ID &amp; Password…</span>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
