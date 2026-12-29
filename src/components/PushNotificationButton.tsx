import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, CheckCircle2, Loader2, Send } from 'lucide-react';
import {
  getCurrentPushSubscribed,
  getNotificationPermission,
  isIOSDevice,
  isPushSupported,
  isStandalonePWA,
  sendTestPushNotification,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
} from '../lib/pushNotifications';
import { playChatNotificationSound } from '../lib/chatAudio';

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
  const [supported, setSupported] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const ok = isPushSupported();
    setSupported(ok);
    setPermission(getNotificationPermission());
    if (ok) {
      void getCurrentPushSubscribed(role).then((val) => setSubscribed(val));
    }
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
          'Phone notifications enabled! You will now get alerts even when the site is closed.'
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

  const needsIOSInstall = !supported && isIOSDevice() && !isStandalonePWA();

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
            ? 'Phone notifications ON (even when app is closed). Tap to turn off.'
            : 'Enable phone notifications when away from the site'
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
            ? 'Phone notifications enabled (works when site is closed)'
            : 'Enable background phone notifications'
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
                Phone &amp; Background Notifications
              </h2>
              {subscribed && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[11px] font-semibold">
                  <CheckCircle2 className="w-3 h-3" />
                  Active
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B5273] mt-0.5 leading-relaxed">
              {needsIOSInstall
                ? 'On iPhone/iPad: tap Share → Add to Home Screen first, then open WealthOn from your home screen to turn on background notifications.'
                : !supported
                  ? 'Your current browser does not support background push notifications. Try Chrome on Android or desktop.'
                  : permission === 'denied'
                    ? 'Notifications are blocked in browser settings. Enable them in your phone/browser site permissions.'
                    : subscribed
                      ? 'You will receive alerts on your phone for new messages, notices, and updates even when the site is closed.'
                      : 'Get instant alerts on your phone for new messages, notices, e-books, and approvals — even when you are not live on the site.'}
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
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Test</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy || (!supported && !needsIOSInstall)}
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
