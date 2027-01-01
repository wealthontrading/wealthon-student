import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, CheckCircle2, Download, Loader2, Send, Share, Smartphone, X } from 'lucide-react';
import {
  getCurrentPushSubscribed,
  getNotificationPermission,
  isInstalledMobileApp,
  isIOSDevice,
  isPhoneDevice,
  isPushSupported,
  sendTestPushNotification,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
} from '../lib/pushNotifications';
import { playChatNotificationSound } from '../lib/chatAudio';
import { usePWAInstall } from '../lib/usePWAInstall';

interface PushNotificationButtonProps {
  role: 'student' | 'admin';
  variant?: 'compact' | 'card' | 'headerDark';
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PushNotificationButton({
  role,
  variant = 'compact',
  onNotify,
}: PushNotificationButtonProps) {
  const { isInstallable, isIOS, install } = usePWAInstall();
  const [installedMobile, setInstalledMobile] = useState<boolean>(() => isInstalledMobileApp());
  const [onPhone, setOnPhone] = useState<boolean>(() => isPhoneDevice());
  const [supported, setSupported] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    const refreshEnv = () => {
      const mobileInstalled = isInstalledMobileApp();
      setInstalledMobile(mobileInstalled);
      setOnPhone(isPhoneDevice());
      const ok = isPushSupported();
      setSupported(ok);
      setPermission(getNotificationPermission());
      if (mobileInstalled && ok) {
        void getCurrentPushSubscribed(role).then((val) => setSubscribed(val));
      } else {
        setSubscribed(false);
      }
    };

    refreshEnv();
    const mq = window.matchMedia?.('(display-mode: standalone)');
    mq?.addEventListener?.('change', refreshEnv);
    return () => {
      mq?.removeEventListener?.('change', refreshEnv);
    };
  }, [role]);

  const handleToggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (subscribed) {
        await unsubscribeDeviceFromPush(role);
        setSubscribed(false);
        setPermission(getNotificationPermission());
        onNotify?.('info', 'Phone notifications turned off on this device.');
      } else {
        await subscribeDeviceToPush(role);
        setSubscribed(true);
        setPermission('granted');
        playChatNotificationSound(true);
        onNotify?.(
          'success',
          'Phone notifications enabled! Alerts will appear with sound in your phone notification bar even when the app is closed.'
        );
      }
    } catch (err) {
      setPermission(getNotificationPermission());
      onNotify?.(
        'error',
        err instanceof Error ? err.message : 'Unable to update phone notification settings.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    try {
      playChatNotificationSound(true);
      const msg = await sendTestPushNotification(role);
      onNotify?.('success', msg);
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Unable to send test alert.');
    } finally {
      setTesting(false);
    }
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        onNotify?.(
          'success',
          'WealthOn installed! Open it from your home screen to enable phone notifications with sound.'
        );
        return;
      }
    }
    setGuideOpen(true);
  };

  // Strictly restrict push controls to installed / Add-to-Home-Screen phone app only
  if (!installedMobile) {
    if (variant !== 'card') {
      return null;
    }

    return (
      <>
        <div className="rounded-2xl border border-[#DDD6FE] bg-[#F8F7FC] p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#EDE9FE] text-[#4C1D95] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#19122B]">
                  Phone Notifications (Installed App Only)
                </h2>
                <p className="text-xs text-[#5B5273] mt-0.5 leading-relaxed">
                  {onPhone
                    ? isIOS || isIOSDevice()
                      ? 'Background notifications with sound in your phone notification bar work only inside the installed app. Tap Share → Add to Home Screen, then open WealthOn from your home screen.'
                      : 'Background notifications with sound in your phone notification bar work only inside the installed app. Add WealthOn to your home screen first, then open it to enable alerts.'
                    : 'Background notifications with sound are enabled only on phones using the installed WealthOn app (Add to Home Screen).'}
                </p>
              </div>
            </div>

            {onPhone && (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold transition shrink-0 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isInstallable ? 'Install App' : 'Add to Home Screen'}</span>
              </button>
            )}
          </div>
        </div>

        {guideOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/60"
            onClick={() => setGuideOpen(false)}
          >
            <div
              className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#F5F2FF] border-b border-[#E5E0F2] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[#4C1D95]" />
                  <h3 className="text-base font-bold text-[#250B52]">
                    {isIOS || isIOSDevice()
                      ? 'Add to Home Screen (iPhone / iPad)'
                      : 'Add WealthOn to Home Screen'}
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

              <div className="p-5 space-y-4 text-sm text-[#19122B]">
                {isIOS || isIOSDevice() ? (
                  <ol className="space-y-3 leading-relaxed">
                    <li className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Tap <strong>Share</strong>{' '}
                        <Share className="w-4 h-4 inline text-[#4C1D95] -mt-0.5" /> in Safari.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        Choose <strong>Add to Home Screen</strong> and tap <strong>Add</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span>
                        Open WealthOn from your home screen and tap <strong>Enable Alerts</strong>.
                      </span>
                    </li>
                  </ol>
                ) : (
                  <ol className="space-y-3 leading-relaxed">
                    <li className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Open your browser menu (<strong>⋮</strong>) and tap{' '}
                        <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span>
                        Open WealthOn from your home screen and tap <strong>Enable Alerts</strong>{' '}
                        to get sound alerts in your phone notification bar.
                      </span>
                    </li>
                  </ol>
                )}

                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="w-full py-2.5 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold"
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

  if (variant === 'headerDark') {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleToggle()}
        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition shrink-0 cursor-pointer disabled:opacity-60 ${
          subscribed
            ? 'bg-[#22C55E]/20 text-[#DCFCE7] border border-[#86EFAC]/40 hover:bg-[#22C55E]/30'
            : 'bg-white/15 text-white hover:bg-white/25'
        }`}
        title={
          subscribed
            ? 'Phone notifications ON (with sound in notification bar). Tap to turn off.'
            : 'Enable phone notifications with sound'
        }
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : subscribed ? (
          <BellRing className="h-3.5 w-3.5 text-[#86EFAC]" />
        ) : (
          <Bell className="h-3.5 w-3.5" />
        )}
        <span className="hidden sm:inline">{subscribed ? 'Alerts On' : 'Phone Alerts'}</span>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleToggle()}
        className={`p-2 rounded-lg border transition shrink-0 cursor-pointer disabled:opacity-60 ${
          subscribed
            ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D]'
            : 'bg-white border-[#E5E0F2] text-[#5B5273] hover:text-[#4C1D95] hover:border-[#C4B5FD]'
        }`}
        title={
          subscribed
            ? 'Phone notifications enabled (works when app is closed)'
            : 'Enable phone notifications with sound'
        }
        aria-label={subscribed ? 'Disable phone notifications' : 'Enable phone notifications'}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : subscribed ? (
          <BellRing className="h-4 w-4" />
        ) : (
          <Bell className="h-4 w-4" />
        )}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-[#E5E0F2] bg-white p-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              subscribed ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#F3EFFE] text-[#4C1D95]'
            }`}
          >
            {subscribed ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#19122B]">
                Phone Notifications
              </h2>
              {subscribed && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[11px] font-semibold">
                  <CheckCircle2 className="w-3 h-3" />
                  Active
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B5273] mt-0.5 leading-relaxed">
              {!supported
                ? 'Your current phone browser version does not support background push notifications.'
                : permission === 'denied'
                  ? 'Notifications are blocked in your phone Settings. Allow notifications & sound for WealthOn, then reopen this app.'
                  : subscribed
                    ? 'Active on this installed app. Alerts will appear with sound in your phone notification bar even when the app is closed.'
                    : 'Turn on alerts to receive messages, notices, video call reminders, and updates with sound in your phone notification bar.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {subscribed && (
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DDD6FE] bg-[#F8F7FC] hover:bg-[#EDE9FE] text-[#4C1D95] text-xs font-semibold transition cursor-pointer disabled:opacity-60"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>Test</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy || !supported}
            onClick={() => void handleToggle()}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer disabled:opacity-55 ${
              subscribed
                ? 'border border-[#E5E0F2] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#B91C1C] text-[#5B5273]'
                : 'bg-[#4C1D95] hover:bg-[#3B0764] text-white'
            }`}
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : subscribed ? (
              <BellOff className="w-3.5 h-3.5" />
            ) : (
              <BellRing className="w-3.5 h-3.5" />
            )}
            <span>{subscribed ? 'Turn Off' : 'Enable Alerts'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
