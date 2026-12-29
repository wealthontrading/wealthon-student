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
  if (existing?.active) {
    return existing;
  }
  const timeoutPromise = new Promise<never>((_, reject) => {
    window.setTimeout(() => {
      reject(new Error('Notification service is still starting. Please try again in a few seconds.'));
    }, 12_000);
  });
  return Promise.race([navigator.serviceWorker.ready, timeoutPromise]);
}

function uint8ArrayMatchesBase64Url(a: ArrayBuffer | null | undefined, expectedBase64Url: string): boolean {
  if (!a) return false;
  try {
    const expected = urlBase64ToUint8Array(expectedBase64Url);
    const actual = new Uint8Array(a);
    if (actual.length !== expected.length) return false;
    for (let i = 0; i < actual.length; i += 1) {
      if (actual[i] !== expected[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchVapidPublicKey(): Promise<string> {
  const keyResp = await fetch('/api/push/public-key', {
    headers: buildAuthHeaders(false),
    cache: 'no-store',
  });
  if (!keyResp.ok) {
    throw new Error('Unable to initialize push notification service.');
  }
  const { publicKey } = (await keyResp.json()) as { publicKey?: string };
  if (!publicKey) {
    throw new Error('Push notification server key is unavailable.');
  }
  return publicKey;
}

async function ensureSubscribedWithServer(role: 'student' | 'admin'): Promise<void> {
  const publicKey = await fetchVapidPublicKey();
  const reg = await getReadyRegistration();
  let sub = await reg.pushManager.getSubscription();

  // Re-subscribe if server VAPID key rotated or changed
  if (sub && sub.options?.applicationServerKey && !uint8ArrayMatchesBase64Url(sub.options.applicationServerKey, publicKey)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }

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
      cache: 'no-store',
    });
    if (!resp.ok) return true;
    const data = (await resp.json()) as { subscribed?: boolean; subscriptionCount?: number };
    return Boolean(data.subscribed || (data.subscriptionCount ?? 0) > 0);
  } catch {
    return false;
  }
}

export async function syncPushSubscriptionIfGranted(role: 'student' | 'admin'): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    await ensureSubscribedWithServer(role);
    return true;
  } catch {
    return false;
  }
}

export async function subscribeDeviceToPush(role: 'student' | 'admin'): Promise<void> {
  if (!isPushSupported()) {
    throw new Error(
      isIOSDevice() && !isStandalonePWA()
        ? 'On iPhone/iPad, tap Share → Add to Home Screen first, then open the installed app to enable phone notifications.'
        : 'Push notifications are not supported in this browser. Please open in Chrome.'
    );
  }

  const permission =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked in your browser settings. Please allow notifications for this site.'
        : 'Notification permission was dismissed.'
    );
  }

  await ensureSubscribedWithServer(role);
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
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not send test notification.');
  }
  if (data.ok === false) {
    throw new Error(data.message || 'Could not deliver test notification to this device.');
  }
  return data.message || 'Test notification sent.';
}

export function consumeOpenTabParam(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const openTab = url.searchParams.get('openTab');
    if (openTab) {
      url.searchParams.delete('openTab');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      return openTab;
    }
  } catch {
    // ignore
  }
  return null;
}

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
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
