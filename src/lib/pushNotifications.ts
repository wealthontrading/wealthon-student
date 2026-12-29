import { getAuthToken } from './api';
import { playChatNotificationSound } from './chatAudio';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function buildAuthHeaders(isJson = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'WealthOnPortal',
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service workers are not supported in this browser.');
  }
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  return navigator.serviceWorker.ready;
}

export async function getCurrentPushSubscribed(role: 'student' | 'admin'): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;
    const resp = await fetch(`/api/${role}/push/status`, {
      headers: buildAuthHeaders(false),
    });
    if (!resp.ok) return true;
    const data = (await resp.json()) as { subscribed?: boolean; subscriptionCount?: number };
    return Boolean(data.subscribed || (data.subscriptionCount ?? 0) > 0);
  } catch {
    return false;
  }
}

export async function subscribeDeviceToPush(role: 'student' | 'admin'): Promise<void> {
  if (!isPushSupported()) {
    throw new Error(
      isIOSDevice() && !isStandalonePWA()
        ? 'On iPhone/iPad, tap Share → Add to Home Screen first, then open the installed app to enable phone notifications.'
        : 'Push notifications are not supported in this browser.'
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked in your browser settings. Please allow notifications for this site.'
        : 'Notification permission was dismissed.'
    );
  }

  const keyResp = await fetch('/api/push/public-key', {
    headers: buildAuthHeaders(false),
  });
  if (!keyResp.ok) {
    throw new Error('Unable to initialize push notification service.');
  }
  const { publicKey } = (await keyResp.json()) as { publicKey?: string };
  if (!publicKey) {
    throw new Error('Push notification server key is unavailable.');
  }

  const reg = await getReadyRegistration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const saveResp = await fetch(`/api/${role}/push/subscribe`, {
    method: 'POST',
    headers: buildAuthHeaders(true),
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  if (!saveResp.ok) {
    const errData = (await saveResp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'Could not save phone notification subscription.');
  }
}

export async function unsubscribeDeviceFromPush(role: 'student' | 'admin'): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      await fetch(`/api/${role}/push/subscribe`, {
        method: 'DELETE',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ endpoint: sub.endpoint }),
      }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // Non-fatal
  }
}

export async function sendTestPushNotification(role: 'student' | 'admin'): Promise<string> {
  const resp = await fetch(`/api/${role}/push/test`, {
    method: 'POST',
    headers: buildAuthHeaders(true),
  });
  const data = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not send test notification.');
  }
  return data.message || 'Test notification sent.';
}

let swListenerInstalled = false;

export function installPushServiceWorkerListener(
  onNavigateTab?: (tab: string) => void
): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const handler = (event: MessageEvent) => {
    const data = event.data as {
      type?: string;
      tab?: string;
    } | null;
    if (!data?.type) return;
    if (data.type === 'WEALTHON_PUSH_RECEIVED') {
      playChatNotificationSound();
    } else if (data.type === 'WEALTHON_NOTIFICATION_CLICK' && data.tab && onNavigateTab) {
      onNavigateTab(data.tab);
    }
  };
  if (!swListenerInstalled) {
    swListenerInstalled = true;
  }
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
