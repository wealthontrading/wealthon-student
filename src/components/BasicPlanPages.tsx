import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookMarked,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  Gift,
  Headphones,
  Layers,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  ThumbsDown,
  ThumbsUp,
  Users,
  XCircle,
} from 'lucide-react';
import type { StudentProfile, UpgradeRequestItem } from '../shared/types';
import { formatDateTime } from '../lib/api';
import { loadStudentUpgradeRequests, submitUpgradeRequest } from '../lib/serverStore';
import { BULL_HD_SRC } from './BrandUI';

const TRADING_JOURNAL_PAYMENT_URL = 'https://wealthonacademy.in/#trading-journal';
const TRADING_JOURNAL_PORTAL_URL = 'https://wealthonjournal.in/';

interface UpgradeToPremiumPageProps {
  student: StudentProfile;
  onOpenJournal: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function UpgradeToPremiumPage({
  student,
  onOpenJournal,
  onNotify,
}: UpgradeToPremiumPageProps) {
  const [wantsUpgrade, setWantsUpgrade] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<UpgradeRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [justSubmittedMessage, setJustSubmittedMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function fetchRequests() {
      try {
        const list = await loadStudentUpgradeRequests();
        if (active) setRequests(list);
      } catch {
        // Keep page usable even if history fails to load
      } finally {
        if (active) setLoadingRequests(false);
      }
    }
    void fetchRequests();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (wantsUpgrade === null) {
      setFormError('Please select Yes or No before submitting.');
      return;
    }
    setFormError(null);
    setJustSubmittedMessage(null);
    setSubmitting(true);
    try {
      const res = await submitUpgradeRequest({
        wantsUpgrade,
        note: note.trim(),
      });
      setRequests(res.requests);
      setNote('');
      setJustSubmittedMessage(
        wantsUpgrade
          ? 'Your ₹1,000 Premium upgrade request has been sent to the admin team.'
          : 'Your response has been saved. You can upgrade anytime from this page.'
      );
      onNotify('success', res.message || 'Your response has been submitted.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit your response right now.';
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSubmitting(false);
    }
  }

  const advantages = [
    {
      title: 'Mentor & Technical Support',
      description: 'Direct WhatsApp mentor guidance and fast technical help whenever you get stuck.',
    },
    {
      title: '1-on-1 Personal Guidance',
      description: 'Personalized doubt clearance for your course lessons, charts, and setups.',
    },
    {
      title: '2 Months FREE Trading Journal',
      description: 'Track every trade, review mistakes, and build consistency free for 2 full months.',
    },
    {
      title: 'Setup & Algo Deployment Help',
      description: 'Guided walkthrough support while configuring your trading tools and algo setup.',
    },
    {
      title: 'Priority Course Updates',
      description: 'First access to newly added lessons, checklists, and academy announcements.',
    },
    {
      title: 'Progress 100% Preserved',
      description: 'All your watched lessons and course completion percentage stay completely safe.',
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl animate-fade-in">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wide uppercase text-[#FDE68A]">
              <Crown className="w-4 h-4" />
              <span>Mentor &amp; Technical Support · Upgrade</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
              Upgrade to Premium Plan for ₹1,000
            </h1>
            <p className="text-sm sm:text-base text-[#EDE9FE] leading-relaxed">
              Unlock direct Mentor &amp; Technical Support on WhatsApp, 1-on-1 personal guidance,
              and 2 months of FREE Trading Journal access while keeping all your course progress.
            </p>
          </div>

          <div className="lg:min-w-[235px] bg-white/12 border border-white/20 rounded-2xl p-5 flex items-center gap-4">
            <div className="w-12 h-10 shrink-0">
              <img
                src={BULL_HD_SRC}
                alt="WealthOn Bull"
                className="w-full h-full object-contain drop-shadow"
              />
            </div>
            <div>
              <p className="text-xs text-[#DDD6FE]">Upgrade Option</p>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono tabular-nums text-white">₹1,000</span>
              </div>
              <p className="text-[11px] text-[#FDE68A] font-semibold mt-0.5">
                Basic → Premium Plan
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Two Key Benefit Highlights */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-[#DDD6FE] p-6 shadow-sm flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center shrink-0">
              <Users className="w-6 h-6" />
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#4C1D95] text-white text-[11px] font-bold tracking-wide">
              1-ON-1
            </span>
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#19122B]">Mentor &amp; Technical Support</h2>
            <p className="text-sm text-[#5B5273] mt-1.5 leading-relaxed">
              Get direct WhatsApp mentor support, faster doubt clearance, and technical setup help
              whenever you need assistance inside your course portal.
            </p>
          </div>
          <div className="mt-auto pt-2 flex items-center gap-2 text-xs font-semibold text-[#4C1D95]">
            <Headphones className="w-4 h-4" />
            <span>Direct WhatsApp Priority Access</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#BBF7D0] p-6 shadow-sm flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#F0FDF4] text-[#15803D] flex items-center justify-center shrink-0">
              <Gift className="w-6 h-6" />
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#15803D] text-white text-[11px] font-bold tracking-wide">
              FREE BONUS
            </span>
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#19122B]">2 Months FREE Trading Journal</h2>
            <p className="text-sm text-[#5B5273] mt-1.5 leading-relaxed">
              Track every trade, spot mistakes, and build strong trading discipline with 2 full
              months of WealthOn Trading Journal included free with your upgrade.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenJournal}
            className="mt-auto self-start inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D] hover:text-[#166534]"
          >
            <span>Explore Trading Journal</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Complete Premium Plan Advantages */}
      <section className="bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#19122B]">Premium Plan Advantages</h2>
            <p className="text-sm text-[#5B5273] mt-0.5">
              Everything you already have in Basic, plus these exclusive upgrades:
            </p>
          </div>
          <span className="self-start sm:self-center text-xs font-semibold text-[#5B21B6] bg-[#F5F2FF] border border-[#DDD6FE] px-3 py-1.5 rounded-lg">
            Current Plan: Basic
          </span>
        </div>

        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {advantages.map((item) => (
            <li
              key={item.title}
              className="flex items-start gap-3 p-4 rounded-xl bg-[#FAF9FE] border border-[#EFEBF7]"
            >
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#19122B]">{item.title}</p>
                <p className="text-xs text-[#5B5273] mt-1 leading-relaxed">{item.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Yes / No Upgrade Request Form */}
      <section className="bg-white rounded-2xl border-2 border-[#DDD6FE] p-6 sm:p-7 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#250B52]">
              Upgrade Your Plan for ₹1,000
            </h2>
            <p className="text-sm text-[#5B5273] mt-0.5">
              Would you like to upgrade your account ({student.name}) to the Premium Plan for{' '}
              <strong className="text-[#250B52] font-mono tabular-nums">₹1,000</strong>?
            </p>
          </div>
          <span className="self-start sm:self-center px-3 py-1 rounded-lg bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E] text-xs font-bold font-mono tabular-nums">
            ₹1,000
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setWantsUpgrade(true);
                setFormError(null);
              }}
              className={`flex items-center justify-center gap-2.5 p-4 rounded-xl border-2 text-sm font-bold transition-all ${
                wantsUpgrade === true
                  ? 'border-[#15803D] bg-[#F0FDF4] text-[#14532D] shadow-sm'
                  : 'border-[#E5E0F2] bg-white text-[#19122B] hover:border-[#86EFAC] hover:bg-[#FAFDFB]'
              }`}
            >
              <ThumbsUp
                className={`w-5 h-5 ${wantsUpgrade === true ? 'text-[#15803D]' : 'text-[#7C7394]'}`}
              />
              <span>Yes, Upgrade to Premium (₹1,000)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setWantsUpgrade(false);
                setFormError(null);
              }}
              className={`flex items-center justify-center gap-2.5 p-4 rounded-xl border-2 text-sm font-bold transition-all ${
                wantsUpgrade === false
                  ? 'border-[#4C1D95] bg-[#F3EFFE] text-[#250B52] shadow-sm'
                  : 'border-[#E5E0F2] bg-white text-[#19122B] hover:border-[#C4B5FD] hover:bg-[#FAF9FE]'
              }`}
            >
              <ThumbsDown
                className={`w-5 h-5 ${wantsUpgrade === false ? 'text-[#4C1D95]' : 'text-[#7C7394]'}`}
              />
              <span>No, Stay on Basic Plan</span>
            </button>
          </div>

          <div>
            <label
              htmlFor="upgrade-note"
              className="block text-xs font-semibold text-[#5B5273] mb-1.5"
            >
              Message / Note (optional)
            </label>
            <textarea
              id="upgrade-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Any question or preferred time for admin to contact you..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
            />
          </div>

          {formError && (
            <p className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5">
              {formError}
            </p>
          )}

          {justSubmittedMessage && (
            <div className="flex items-start gap-2.5 text-xs sm:text-sm font-medium text-[#14532D] bg-[#F0FDF4] border border-[#86EFAC] rounded-xl px-4 py-3">
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
              <span>{justSubmittedMessage}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#5B5273] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#4C1D95] shrink-0" />
              <span>Your submission goes directly to our admin team for review.</span>
            </p>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{submitting ? 'Submitting…' : 'Submit'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Previous Upgrade Responses */}
      {(loadingRequests || requests.length > 0) && (
        <section className="bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6 space-y-3">
          <h2 className="text-base font-bold text-[#19122B]">Your Submitted Responses</h2>
          {loadingRequests ? (
            <p className="text-xs text-[#7C7394]">Loading previous responses…</p>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const badgeClass =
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
                      : 'Pending Review';

                return (
                  <div
                    key={req.id}
                    className="rounded-xl border border-[#EFEBF7] bg-[#FAF9FE] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold rounded-md border ${
                            req.wantsUpgrade
                              ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                              : 'bg-[#F3EFFE] text-[#4C1D95] border-[#DDD6FE]'
                          }`}
                        >
                          {req.wantsUpgrade
                            ? `Yes — Upgrade (₹${req.amountInr.toLocaleString('en-IN')})`
                            : 'No — Stay on Basic'}
                        </span>
                        <span className="text-xs text-[#7C7394]">
                          {formatDateTime(req.createdAt)}
                        </span>
                      </div>
                      {req.note && (
                        <p className="text-xs sm:text-sm text-[#19122B] whitespace-pre-line">
                          {req.note}
                        </p>
                      )}
                    </div>

                    <span
                      className={`self-start sm:self-center inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border shrink-0 ${badgeClass}`}
                    >
                      <StatusIcon className="w-3.5 h-3.5" />
                      <span>{statusLabel}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

interface TradingJournalPageProps {
  onOpenUpgrade: () => void;
}

export function TradingJournalPage({ onOpenUpgrade }: TradingJournalPageProps) {
  const features = [
    {
      icon: BarChart3,
      title: 'Trade Analytics',
      description: 'Review win rate, risk-reward, profit factor, and daily performance clearly.',
    },
    {
      icon: Layers,
      title: 'Strategy Builder',
      description: 'Group trades by setup so you know which strategy actually makes you money.',
    },
    {
      icon: Calendar,
      title: 'Heatmap Calendar',
      description: 'Spot winning streaks, losing days, and monthly consistency at a glance.',
    },
    {
      icon: Sparkles,
      title: 'AI Coach & Mistake Audit',
      description: 'Catch repeated mistakes quickly and build disciplined trading habits.',
    },
  ];

  const plans = [
    {
      name: '1 Month Plan',
      price: '₹99',
      regular: '₹399',
      note: 'Great for trying out journaling every trade',
      highlight: false,
    },
    {
      name: '6 Months Plan',
      price: '₹499',
      regular: '₹2,394',
      note: 'Popular for building long-term consistency',
      highlight: true,
    },
    {
      name: '1 Year Plan',
      price: '₹949',
      regular: '₹4,788',
      note: 'Best value for serious year-round traders',
      highlight: false,
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl animate-fade-in">
      {/* Hero Banner */}
      <section className="rounded-2xl bg-[#250B52] text-white p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wide uppercase text-[#86EFAC]">
            <BookMarked className="w-4 h-4" />
            <span>WealthOn Trading Journal</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
            All Your Trades. One Smart Journal.
          </h1>
          <p className="text-sm sm:text-base text-[#EDE9FE] leading-relaxed">
            Journal Today, Profit Tomorrow. Track every trade, spot mistakes, and build trading
            discipline with Analytics, Strategy Builder, AI Coach, and Heatmap Calendar.
          </p>
        </div>

        <div className="lg:min-w-[260px] flex flex-col gap-3">
          <a
            href={TRADING_JOURNAL_PAYMENT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-lg"
          >
            <span>Open Payment Gateway</span>
            <ExternalLink className="w-4 h-4" />
          </a>
          <a
            href={TRADING_JOURNAL_PORTAL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-white/20"
          >
            <span>Already subscribed? Open Journal</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </section>

      {/* Free Bonus Banner reminding Basic students */}
      <button
        type="button"
        onClick={onOpenUpgrade}
        className="w-full text-left bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#86EFAC] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#14532D]">
              2 Months FREE Trading Journal with Premium Plan!
            </p>
            <p className="text-xs sm:text-sm text-[#166534]">
              Upgrade to Premium to get personal 1-on-1 guidance plus 2 months Trading Journal access free.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#15803D] whitespace-nowrap shrink-0">
          <span>View Upgrade</span>
          <ArrowRight className="w-4 h-4" />
        </span>
      </button>

      {/* Features Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {features.map((f) => {
          const Icon = f.icon;
          return (
            <div
              key={f.title}
              className="bg-white rounded-2xl border border-[#E5E0F2] p-5 flex flex-col gap-3"
            >
              <div className="w-10 h-10 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#19122B]">{f.title}</h2>
                <p className="text-xs text-[#5B5273] mt-1 leading-relaxed">{f.description}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Plans Grid */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold text-[#19122B]">WealthOn Trading Journal Plans</h2>
          <p className="text-xs sm:text-sm text-[#5B5273] mt-0.5">
            Stop Guessing. Start Journaling. Select a plan on our secure checkout page.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={`rounded-2xl p-5 flex flex-col gap-4 border ${
                plan.highlight
                  ? 'bg-[#F5F2FF] border-[#6D28D9] ring-1 ring-[#6D28D9]/20'
                  : 'bg-white border-[#E5E0F2]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#19122B]">{plan.name}</h3>
                  <p className="text-xs text-[#5B5273] mt-0.5">{plan.note}</p>
                </div>
                {plan.highlight && (
                  <span className="px-2 py-0.5 rounded-full bg-[#4C1D95] text-white text-[10px] font-bold uppercase tracking-wide shrink-0">
                    Popular
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono tabular-nums text-[#250B52]">
                  {plan.price}
                </span>
                <span className="text-sm font-mono tabular-nums text-[#7C7394] line-through">
                  {plan.regular}
                </span>
              </div>

              <a
                href={TRADING_JOURNAL_PAYMENT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`mt-auto w-full py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  plan.highlight
                    ? 'bg-[#4C1D95] hover:bg-[#3B0764] text-white'
                    : 'bg-[#F3EFFE] hover:bg-[#EDE9FE] text-[#4C1D95]'
                }`}
              >
                <span>Buy via Payment Gateway</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Payment Safety Note */}
      <section className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5 flex items-start gap-3">
        <Target className="w-5 h-5 text-[#4C1D95] shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-[#5B5273] leading-relaxed">
          <p className="font-semibold text-[#19122B]">Smooth &amp; Error-Free Payment Checkout</p>
          <p className="mt-0.5">
            Clicking <strong>Open Payment Gateway</strong> or <strong>Buy via Payment Gateway</strong>{' '}
            opens <span className="font-medium text-[#4C1D95]">wealthonacademy.in/#trading-journal</span>{' '}
            directly in your browser so UPI, cards, and bank checkout complete smoothly without any
            payment screen errors.
          </p>
        </div>
      </section>
    </div>
  );
}
