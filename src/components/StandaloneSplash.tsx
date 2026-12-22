import React, { useEffect, useState } from 'react';
import { isRunningStandalone } from '../lib/usePWAInstall';

/**
 * Shown ONLY when the app is opened as an installed PWA / Add-to-Home-Screen app.
 * Regular web browser visitors never see this launch splash.
 */
export function StandaloneSplash() {
  const [visible, setVisible] = useState<boolean>(() => isRunningStandalone());
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const fadeTimer = window.setTimeout(() => {
      setFading(true);
    }, 1150);
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, 1520);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-gradient-to-b from-[#FFFFFF] via-[#FAF8FF] to-[#EDE9FE] px-6 ${
        fading ? 'splash-fade-out pointer-events-none' : ''
      }`}
      aria-label="Launching WealthOn Trading Academy"
    >
      <div className="relative flex flex-col items-center">
        <div className="relative w-44 h-28 sm:w-52 sm:h-32 flex items-center justify-center">
          <div className="absolute inset-2 rounded-full bg-gradient-to-tr from-[#6D28D9]/25 via-[#10B981]/25 to-[#4C1D95]/20 blur-xl bull-anim-glow" />
          <img
            src="/assets/aistudio/wealthon_bull_hd.png"
            alt="WealthOn Trading Academy Bull"
            decoding="sync"
            className="relative z-10 w-full h-full object-contain bull-anim-charge drop-shadow-[0_10px_22px_rgba(37,11,82,0.18)]"
          />
        </div>

        <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-[#19122B]">
          Wealth<span className="text-[#15803D]">On</span>
        </h1>
        <p className="mt-1 text-xs font-medium tracking-wide text-[#5B5273]">
          Trading Academy
        </p>

        <div className="mt-6 w-36 h-1 rounded-full bg-[#DDD6FE] overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#15803D] bull-anim-sweep" />
        </div>
      </div>
    </div>
  );
}
