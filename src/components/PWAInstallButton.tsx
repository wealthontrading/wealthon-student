import React, { useState } from 'react';
import { CheckCircle2, Download, Share, ShieldCheck, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'drawer' | 'dark-sidebar';
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PWAInstallButton({ variant = 'header', onNotify }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Hide completely when already running inside an installed app / home-screen shell
  if (isInstalled) return null;

  async function handleConfirmYes() {
    setInstalling(true);
    try {
      if (isInstallable) {
        const result = await install();
        setConfirmOpen(false);
        if (result === 'accepted') {
          onNotify?.('success', 'WealthOn app installed! Open it anytime from your home screen.');
        } else if (result === 'unavailable') {
          setGuideOpen(true);
        }
      } else {
        setConfirmOpen(false);
        setGuideOpen(true);
      }
    } finally {
      setInstalling(false);
    }
  }

  function handleConfirmNo() {
    setConfirmOpen(false);
  }

  const buttonClass =
    variant === 'sidebar'
      ? 'w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] transition-colors whitespace-nowrap shrink-0'
      : variant === 'drawer'
        ? 'w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] transition-colors whitespace-nowrap shrink-0'
        : variant === 'dark-sidebar'
          ? 'w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#250B52] bg-white hover:bg-[#F5F2FF] transition-colors whitespace-nowrap shrink-0'
          : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0';

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        className={buttonClass}
        aria-label="Install WealthOn App"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>Install App</span>
        {variant === 'header' && <span className="sm:hidden">Install</span>}
      </button>

      {/* Safe-to-Install Confirmation Modal (Yes / No) */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px]"
          onClick={handleConfirmNo}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#F5F2FF] border-b border-[#E5E0F2] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-white border border-[#DDD6FE] flex items-center justify-center p-1.5 shrink-0">
                  <img
                    src="/assets/aistudio/wealthon_bull_hd.png"
                    alt="WealthOn Bull"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#250B52]">Install WealthOn App</h3>
                  <p className="text-xs text-[#5B5273]">Fast &amp; Easy Access</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleConfirmNo}
                className="p-1.5 text-[#5B5273] hover:text-[#19122B] rounded-lg"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0]">
                <ShieldCheck className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm text-[#14532D] leading-relaxed">
                  <p className="font-semibold">Safe to install on your device</p>
                  <p className="text-xs sm:text-sm text-[#166534]">
                    We do not take any of your personal data. This app is only for an easy-to-use
                    platform experience. You can also continue using the website anytime.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-[#5B5273]">
                <CheckCircle2 className="w-4 h-4 text-[#4C1D95] shrink-0" />
                <span>Works smoothly on Android, iPhone, and Desktop with no extra storage bloat.</span>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmNo}
                  className="py-2.5 px-4 rounded-xl border border-[#E5E0F2] bg-white hover:bg-[#F8F7FC] text-sm font-semibold text-[#5B5273] hover:text-[#19122B] transition-colors"
                >
                  No, Use Web
                </button>
                <button
                  type="button"
                  disabled={installing}
                  onClick={() => void handleConfirmYes()}
                  className="py-2.5 px-4 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-sm font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-70"
                >
                  <Download className="w-4 h-4" />
                  <span>{installing ? 'Opening…' : 'Yes, Install'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Guided Home Screen Install Instructions (iOS Safari / browsers without native prompt) */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px]"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#F5F2FF] border-b border-[#E5E0F2] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-[#4C1D95]" />
                <h3 className="text-base font-bold text-[#250B52]">
                  {isIOS ? 'Install on iPhone / iPad' : 'Add WealthOn to Your Device'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="p-1.5 text-[#5B5273] hover:text-[#19122B] rounded-lg"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {isIOS ? (
                <ol className="space-y-3 text-sm text-[#19122B] leading-relaxed">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Tap the <strong>Share</strong> icon{' '}
                      <Share className="w-4 h-4 inline text-[#4C1D95] -mt-0.5" /> in your Safari
                      toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Tap <strong>Add</strong> in the top corner. The WealthOn app icon will appear
                      on your home screen.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-3 text-sm text-[#19122B] leading-relaxed">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Open your browser menu (<strong>⋮</strong> on Android Chrome or the install icon
                      in the desktop address bar).
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </span>
                  </li>
                </ol>
              )}

              <p className="text-xs text-[#5B5273] bg-[#F8F7FC] border border-[#E5E0F2] rounded-xl p-3">
                Safe to install — we do not take any of your data, and you can also keep using the
                website anytime.
              </p>

              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-sm font-semibold text-white transition-colors"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
