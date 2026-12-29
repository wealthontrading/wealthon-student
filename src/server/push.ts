import * as webpush from 'web-push';
import { db } from './db.js';

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  tab?: string;
  icon?: string;
  badge?: string;
}

interface PushSubRow {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

let vapidInitialized = false;
let cachedPublicKey = '';

function getSecret(key: string): string {
  const row = db
    .prepare('SELECT value FROM server_secrets WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row?.value || '';
}

function setSecret(key: string, value: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO server_secrets (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

function getContactEmail(): string {
  const row = db
    .prepare("SELECT value FROM academy_settings WHERE key = 'supportEmail'")
    .get() as { value: string } | undefined;
  const raw = (row?.value || '').trim();
  if (raw && raw.includes('@')) return `mailto:${raw}`;
  return 'mailto:help.wealthon@gmail.com';
}

export function ensureVapidConfig(): string {
  if (vapidInitialized && cachedPublicKey) return cachedPublicKey;

  let publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  let privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();

  if (!publicKey || !privateKey) {
    publicKey = getSecret('web_push_vapid_public_key');
    privateKey = getSecret('web_push_vapid_private_key');
  }

  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    setSecret('web_push_vapid_public_key', publicKey);
    setSecret('web_push_vapid_private_key', privateKey);
  }

  webpush.setVapidDetails(getContactEmail(), publicKey, privateKey);
  cachedPublicKey = publicKey;
  vapidInitialized = true;
  return publicKey;
}

export function getVapidPublicKey(): string {
  return ensureVapidConfig();
}

export function savePushSubscription(
  userType: 'student' | 'admin',
  userId: number,
  subscription: unknown,
  userAgent = ''
): { ok: true } | { error: string } {
  if (!subscription || typeof subscription !== 'object') {
    return { error: 'Invalid push subscription payload.' };
  }
  const obj = subscription as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  const p256dh = typeof obj.keys?.p256dh === 'string' ? obj.keys.p256dh.trim() : '';
  const auth = typeof obj.keys?.auth === 'string' ? obj.keys.auth.trim() : '';

  if (!endpoint || !endpoint.startsWith('https://') || endpoint.length > 2048) {
    return { error: 'Push subscription endpoint must be a valid HTTPS URL.' };
  }
  if (!p256dh || !auth || p256dh.length > 512 || auth.length > 256) {
    return { error: 'Push subscription encryption keys are missing or invalid.' };
  }

  const now = new Date().toISOString();
  const safeUa = (userAgent || '').slice(0, 300);

  db.prepare(
    `INSERT INTO push_subscriptions (user_type, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_type = excluded.user_type,
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       updated_at = excluded.updated_at`
  ).run(userType, userId, endpoint, p256dh, auth, safeUa, now, now);

  return { ok: true };
}

export function deletePushSubscription(
  userType: 'student' | 'admin',
  userId: number,
  endpoint: string
): void {
  const clean = (endpoint || '').trim();
  if (!clean) return;
  db.prepare(
    'DELETE FROM push_subscriptions WHERE user_type = ? AND user_id = ? AND endpoint = ?'
  ).run(userType, userId, clean);
}

export function getPushSubscriptionCount(userType: 'student' | 'admin', userId: number): number {
  const row = db
    .prepare('SELECT COUNT(*) AS c FROM push_subscriptions WHERE user_type = ? AND user_id = ?')
    .get(userType, userId) as { c: number } | undefined;
  return Number(row?.c ?? 0);
}

async function deliverToRows(rows: PushSubRow[], payload: WebPushPayload): Promise<number> {
  if (!rows.length) return 0;
  try {
    ensureVapidConfig();
  } catch {
    return 0;
  }

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/',
    tag: payload.tag || 'wealthon-update',
    tab: payload.tab || '',
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    vibrate: [160, 70, 160],
  });

  let sentCount = 0;
  await Promise.allSettled(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          serialized,
          { TTL: 60 * 60 * 24 } // Keep queued for 24h if phone is temporarily offline
        );
        sentCount += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          try {
            db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
          } catch {
            // Non-fatal cleanup error
          }
        }
      }
    })
  );

  return sentCount;
}

export async function sendPushToUser(
  userType: 'student' | 'admin',
  userId: number,
  payload: WebPushPayload
): Promise<number> {
  const rows = db
    .prepare(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_type = ? AND user_id = ?'
    )
    .all(userType, userId) as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToStudents(
  studentIds: number[],
  payload: WebPushPayload
): Promise<number> {
  const cleanIds = Array.from(
    new Set(studentIds.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))
  );
  if (!cleanIds.length) return 0;
  const placeholders = cleanIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       INNER JOIN students s ON s.id = ps.user_id
       WHERE ps.user_type = 'student'
         AND s.approval_status = 'approved'
         AND s.is_active = 1
         AND ps.user_id IN (${placeholders})`
    )
    .all(...cleanIds) as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToAllApprovedStudents(payload: WebPushPayload): Promise<number> {
  const rows = db
    .prepare(
      `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       INNER JOIN students s ON s.id = ps.user_id
       WHERE ps.user_type = 'student'
         AND s.approval_status = 'approved'
         AND s.is_active = 1`
    )
    .all() as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToAllAdmins(payload: WebPushPayload): Promise<number> {
  const rows = db
    .prepare(
      `SELECT id, endpoint, p256dh, auth
       FROM push_subscriptions
       WHERE user_type = 'admin'`
    )
    .all() as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}
