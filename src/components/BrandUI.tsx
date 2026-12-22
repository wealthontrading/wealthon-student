import React, { useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X, PlayCircle, TrendingUp } from 'lucide-react';

export const ACADEMY_LOGO_SRC = '/assets/aistudio/wealthon_logo_trimmed.png';
export const BULL_HD_SRC = '/assets/aistudio/wealthon_bull_hd.png';
export const HERO_BANNER_SRC = '/src/assets/images/hero_trading_academy_1797873708500.jpg';

export function BullLoader({
  label,
  subtitle,
  size = 'md',
  dark = false,
  className = '',
}: {
  label?: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  dark?: boolean;
  className?: string;
}) {
  const imgBox =
    size === 'sm'
      ? 'w-14 h-9'
      : size === 'lg'
        ? 'w-32 h-20 sm:w-36 sm:h-24'
        : 'w-24 h-16';
  const barWidth = size === 'sm' ? 'w-16' : size === 'lg' ? 'w-32' : 'w-24';

  return (
    <div className={`flex flex-col items-center justify-center text-center gap-2.5 ${className}`}>
      <div className={`relative ${imgBox} flex items-center justify-center`}>
        <div
          className={`absolute inset-0 rounded-full blur-lg bull-anim-glow ${
            dark ? 'bg-[#7C3AED]/45' : 'bg-[#6D28D9]/25'
          }`}
        />
        <img
          src={BULL_HD_SRC}
          alt="WealthOn Bull"
          decoding="async"
          className="relative z-10 w-full h-full object-contain bull-anim-charge drop-shadow-[0_6px_14px_rgba(37,11,82,0.22)]"
        />
      </div>
      <div
        className={`${barWidth} h-1 rounded-full overflow-hidden ${
          dark ? 'bg-white/15' : 'bg-[#DDD6FE]'
        }`}
      >
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#15803D] bull-anim-sweep" />
      </div>
      {label && (
        <p className={`text-sm font-semibold ${dark ? 'text-white' : 'text-[#250B52]'}`}>
          {label}
        </p>
      )}
      {subtitle && (
        <p className={`text-xs max-w-md leading-relaxed ${dark ? 'text-[#DDD6FE]' : 'text-[#5B5273]'}`}>
          {subtitle}
        </p>
      )}
    </div>
  );
}

export function AcademyLogo({
  heightClass = 'h-9',
  className = '',
}: {
  heightClass?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className={`inline-flex items-center gap-2 font-display font-bold text-[#19122B] ${className}`}>
        <TrendingUp className="w-6 h-6 text-[#5B21B6]" />
        <span className="tracking-tight">WealthOn</span>
      </span>
    );
  }

  return (
    <img
      src={ACADEMY_LOGO_SRC}
      alt="WealthOn Trading Academy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${heightClass} w-auto object-contain select-none ${className}`}
    />
  );
}

export function SafeThumbnail({
  src,
  alt,
  className = '',
  showPlayOverlay = false,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  showPlayOverlay?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative flex items-center justify-center bg-gradient-to-br from-[#F3EFFE] via-[#E9E2FB] to-[#DDD6FE] text-[#4C1D95] overflow-hidden ${className}`}
      >
        <TrendingUp className="w-8 h-8 opacity-60" aria-hidden="true" />
        {showPlayOverlay && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#250B52]/10">
            <PlayCircle className="w-10 h-10 text-white drop-shadow" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#F2EFFA] ${className}`}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
      {showPlayOverlay && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#19122B]/25 transition-colors group-hover:bg-[#19122B]/40">
          <PlayCircle className="w-10 h-10 text-white drop-shadow-md" />
        </div>
      )}
    </div>
  );
}

export function ProgressBar({
  value,
  size = 'md',
  showLabel = false,
  className = '',
}: {
  value: number;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value * 10) / 10));
  const heightClass = size === 'sm' ? 'h-1.5' : size === 'lg' ? 'h-3' : 'h-2';

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div
        className={`flex-1 ${heightClass} bg-[#EBE5FA] rounded-full overflow-hidden`}
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${
            clamped >= 90 ? 'bg-[#4C1D95]' : 'bg-[#6D28D9]'
          }`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className="font-mono text-xs font-medium text-[#3B0764] tabular-nums w-12 text-right shrink-0">
          {Number.isInteger(clamped) ? `${clamped}%` : `${clamped.toFixed(1)}%`}
        </span>
      )}
    </div>
  );
}

export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)]"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const tone =
          t.type === 'success'
            ? 'bg-white border-[#BBF7D0] text-[#14532D]'
            : t.type === 'error'
              ? 'bg-white border-[#FECACA] text-[#7F1D1D]'
              : 'bg-white border-[#DDD6FE] text-[#250B52]';
        const Icon =
          t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        const iconColor =
          t.type === 'success'
            ? 'text-[#15803D]'
            : t.type === 'error'
              ? 'text-[#B91C1C]'
              : 'text-[#5B21B6]';

        return (
          <div
            key={t.id}
            className={`animate-fade-in flex items-start gap-3 px-4 py-3 rounded-xl border shadow-lg ${tone}`}
          >
            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
            <p className="text-sm font-medium leading-snug flex-1">{t.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[#7C7394] hover:text-[#19122B] p-0.5 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px]">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-xl p-6 animate-fade-in">
        <h3 className="text-lg font-semibold text-[#19122B]">{title}</h3>
        <p className="text-sm text-[#5B5273] mt-2 leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-[#5B5273] hover:text-[#19122B] rounded-lg border border-[#E5E0F2] hover:bg-[#F5F2FF] transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              danger
                ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                : 'bg-[#4C1D95] hover:bg-[#3B0764]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
