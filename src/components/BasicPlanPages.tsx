import React from 'react';
import {
  ArrowRight,
  BarChart3,
  BookMarked,
  Calendar,
  CheckCircle2,
  Crown,
  ExternalLink,
  Gift,
  Headphones,
  Layers,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import type { StudentProfile } from '../shared/types';
import { BULL_HD_SRC } from './BrandUI';

const ACADEMY_SITE_URL = 'https://wealthonacademy.in/';
const TRADING_JOURNAL_PAYMENT_URL = 'https://wealthonacademy.in/#trading-journal';
const TRADING_JOURNAL_PORTAL_URL = 'https://wealthonjournal.in/';

interface UpgradeToPremiumPageProps {
  student: StudentProfile;
  supportPhone: string;
  onOpenJournal: () => void;
}

export function UpgradeToPremiumPage({
  student,
  supportPhone,
  onOpenJournal,
}: UpgradeToPremiumPageProps) {
  const digits = supportPhone.replace(/\D/g, '');
  const waBase =
    digits.length === 10
      ? `https://wa.me/91${digits}`
      : digits.length > 10
        ? `https://wa.me/${digits}`
        : 'https://wa.me/918547742160';

  const upgradeMessage = [
    'Hello WealthOn Trading Academy,',
    '',
    'I would like to upgrade my account from Basic to Premium Plan.',
    `Name: ${student.name}`,
    `Email: ${student.email}`,
    `Mobile: ${student.mobile}`,
  ].join('\n');

  const upgradeWaUrl = `${waBase}?text=${encodeURIComponent(upgradeMessage)}`;

  const includedBullets = [
    'Personal guidance',
    '2 months Trading Journal access',
    'Additional support as specified',
  ];

  return (
    <div className="space-y-6 max-w-5xl animate-fade-in">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#250B52] via-[#3B0764] to-[#4C1D95] text-white p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wide uppercase text-[#FDE68A]">
              <Crown className="w-4 h-4" />
              <span>Upgrade to Premium Plan</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
              Unlock Personal 1-on-1 Guidance &amp; 2 Months FREE Trading Journal
            </h1>
            <p className="text-sm sm:text-base text-[#EDE9FE] leading-relaxed">
              Everything in Basic, plus: <span className="font-semibold text-white">• Personal guidance</span>{' '}
              <span className="font-semibold text-white">• 2 months Trading Journal access</span>{' '}
              <span className="font-semibold text-white">• Additional support as specified</span>
            </p>
          </div>

          <div className="lg:min-w-[250px] bg-white/12 border border-white/20 rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-8 shrink-0">
                <img
                  src={BULL_HD_SRC}
                  alt="WealthOn Bull"
                  className="w-full h-full object-contain drop-shadow"
                />
              </div>
              <div>
                <p className="text-xs text-[#DDD6FE]">Premium Package</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold font-mono tabular-nums text-white">₹1,999</span>
                  <span className="text-xs font-mono tabular-nums text-[#DDD6FE] line-through">
                    ₹11,500
                  </span>
                </div>
              </div>
            </div>

            <a
              href={upgradeWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-[#F5F2FF] text-[#250B52] text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <span>Upgrade on WhatsApp</span>
              <ArrowRight className="w-4 h-4" />
            </a>

            <a
              href={ACADEMY_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-white/20"
            >
              <span>View Official Website</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </section>

      {/* Two Highlight Cards — Exact Premium Benefits */}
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
            <h2 className="text-lg font-bold text-[#19122B]">Personal Guidance &amp; Support</h2>
            <p className="text-sm text-[#5B5273] mt-1.5 leading-relaxed">
              Get direct 1-on-1 guidance from WealthOn Trading Academy mentors, faster doubt
              clearance, and priority WhatsApp support whenever you need help.
            </p>
          </div>
          <div className="mt-auto pt-2 flex items-center gap-2 text-xs font-semibold text-[#4C1D95]">
            <Headphones className="w-4 h-4" />
            <span>Direct Priority Support · {supportPhone}</span>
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
              months of WealthOn Trading Journal included free with your Premium upgrade.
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

      {/* Complete Comparison / Summary Box */}
      <section className="bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#19122B]">What You Get in Premium</h2>
            <p className="text-sm text-[#5B5273] mt-0.5">
              Everything in Basic, plus these exclusive mentor &amp; tool upgrades:
            </p>
          </div>
          <span className="self-start sm:self-center text-xs font-semibold text-[#5B21B6] bg-[#F5F2FF] border border-[#DDD6FE] px-3 py-1.5 rounded-lg">
            Current Plan: Basic
          </span>
        </div>

        <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {includedBullets.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FAF9FE] border border-[#EFEBF7] text-sm font-medium text-[#19122B]"
            >
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E5E0F2]">
          <p className="text-xs text-[#5B5273] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#4C1D95] shrink-0" />
            <span>Your current course progress stays 100% safe when you upgrade to Premium.</span>
          </p>
          <a
            href={upgradeWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <span>Request Upgrade Now</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>
      </section>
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
