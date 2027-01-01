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
  userAgent = '',
  isInstalledApp = false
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
  const installedFlag = isInstalledApp ? 1 : 0;

  db.prepare(
    `INSERT INTO push_subscriptions (user_type, user_id, endpoint, p256dh, auth, user_agent, is_installed_app, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_type = excluded.user_type,
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       is_installed_app = excluded.is_installed_app,
       updated_at = excluded.updated_at`
  ).run(userType, userId, endpoint, p256dh, auth, safeUa, installedFlag, now, now);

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
    .prepare(
      'SELECT COUNT(*) AS c FROM push_subscriptions WHERE user_type = ? AND user_id = ? AND is_installed_app = 1'
    )
    .get(userType, userId) as { c: number } | undefined;
  return Number(row?.c ?? 0);
}

export interface PushDeliveryResult {
  sent: number;
  failed: number;
  lastError: string | null;
}

async function deliverToRowsDetailed(
  rows: PushSubRow[],
  payload: WebPushPayload
): Promise<PushDeliveryResult> {
  if (!rows.length) return { sent: 0, failed: 0, lastError: null };
  try {
    ensureVapidConfig();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'VAPID initialization failed';
    console.error('[push] VAPID error:', msg);
    return { sent: 0, failed: rows.length, lastError: msg };
  }

  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/',
    tag: payload.tag || 'wealthon-update',
    tab: payload.tab || '',
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-badge-96x96.png',
    timestamp: Date.now(),
    vibrate: [250, 100, 250, 100, 250],
  });

  let sent = 0;
  let failed = 0;
  let lastError: string | null = null;

  await Promise.allSettled(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          serialized,
          { TTL: 60 * 60 * 24 * 3, urgency: 'high' }
        );
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        const errBody = (err as { body?: string; message?: string })?.body || (err as Error)?.message || 'Unknown push error';
        lastError = `${statusCode ? `HTTP ${statusCode}: ` : ''}${String(errBody).slice(0, 140)}`;
        if (statusCode === 404 || statusCode === 410) {
          try {
            db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
          } catch {
            // Non-fatal cleanup error
          }
        } else {
          console.warn('[push] Delivery failed:', lastError);
        }
      }
    })
  );

  return { sent, failed, lastError };
}

async function deliverToRows(rows: PushSubRow[], payload: WebPushPayload): Promise<number> {
  const result = await deliverToRowsDetailed(rows, payload);
  return result.sent;
}

export async function sendTestPushToUser(
  userType: 'student' | 'admin',
  userId: number,
  payload: WebPushPayload
): Promise<PushDeliveryResult> {
  const rows = db
    .prepare(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_type = ? AND user_id = ? AND is_installed_app = 1'
    )
    .all(userType, userId) as unknown as PushSubRow[];
  return deliverToRowsDetailed(rows, payload);
}

export async function sendPushToUser(
  userType: 'student' | 'admin',
  userId: number,
  payload: WebPushPayload
): Promise<number> {
  const rows = db
    .prepare(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_type = ? AND user_id = ? AND is_installed_app = 1'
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
         AND ps.is_installed_app = 1
         AND s.approval_status = 'approved'
         AND s.is_active = 1
         AND ps.user_id IN (${placeholders})`
    )
    .all(...cleanIds) as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToCourseEnrolledStudents(
  courseId: number,
  payload: WebPushPayload
): Promise<number> {
  const rows = db
    .prepare(
      `SELECT DISTINCT ps.id, ps.endpoint, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       INNER JOIN students s ON s.id = ps.user_id
       INNER JOIN student_courses sc ON sc.student_id = s.id
       WHERE ps.user_type = 'student'
         AND ps.is_installed_app = 1
         AND s.approval_status = 'approved'
         AND s.is_active = 1
         AND sc.course_id = ?`
    )
    .all(courseId) as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToAllApprovedStudents(payload: WebPushPayload): Promise<number> {
  const rows = db
    .prepare(
      `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       INNER JOIN students s ON s.id = ps.user_id
       WHERE ps.user_type = 'student'
         AND ps.is_installed_app = 1
         AND s.approval_status = 'approved'
         AND s.is_active = 1`
    )
    .all() as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToAllPremiumStudents(payload: WebPushPayload): Promise<number> {
  const rows = db
    .prepare(
      `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       INNER JOIN students s ON s.id = ps.user_id
       WHERE ps.user_type = 'student'
         AND ps.is_installed_app = 1
         AND s.approval_status = 'approved'
         AND s.is_active = 1
         AND s.plan_tier = 'premium'`
    )
    .all() as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

export async function sendPushToAllAdmins(payload: WebPushPayload): Promise<number> {
  const rows = db
    .prepare(
      `SELECT id, endpoint, p256dh, auth
       FROM push_subscriptions
       WHERE user_type = 'admin'
         AND is_installed_app = 1`
    )
    .all() as unknown as PushSubRow[];
  return deliverToRows(rows, payload);
}

const INACTIVITY_THRESHOLD_MS = 8 * 60 * 60 * 1000; // 8 hours
const INACTIVITY_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Check every 5 minutes
let inactivityTimer: ReturnType<typeof setInterval> | null = null;
let inactivityCheckRunning = false;

export async function runInactivityReminderCheck(
  getStudentProgressPct: (studentId: number) => number
): Promise<number> {
  if (inactivityCheckRunning) return 0;
  inactivityCheckRunning = true;
  let remindedCount = 0;

  try {
    const cutoffIso = new Date(Date.now() - INACTIVITY_THRESHOLD_MS).toISOString();
    const candidates = db
      .prepare(
        `SELECT DISTINCT s.id, s.name,
                COALESCE(s.last_active_at, s.last_login_at, s.created_at) AS ref_active,
                s.last_inactivity_push_at
         FROM students s
         INNER JOIN push_subscriptions ps
           ON ps.user_type = 'student' AND ps.user_id = s.id
         WHERE s.approval_status = 'approved'
           AND s.is_active = 1
           AND COALESCE(s.last_active_at, s.last_login_at, s.created_at) <= ?
           AND (s.last_inactivity_push_at IS NULL
                OR s.last_inactivity_push_at < COALESCE(s.last_active_at, s.last_login_at, s.created_at))`
      )
      .all(cutoffIso) as unknown as Array<{
      id: number;
      name: string;
      ref_active: string;
      last_inactivity_push_at: string | null;
    }>;

    const nowIso = new Date().toISOString();
    for (const student of candidates) {
      const completedRaw = getStudentProgressPct(student.id);
      const completedPct = Math.max(0, Math.min(100, Math.round(completedRaw)));
      const remainingPct = Math.max(0, 100 - completedPct);

      // Only nudge students who still have course content left to finish
      if (remainingPct > 0) {
        const sent = await sendPushToUser('student', student.id, {
          title: 'Come back! Your Algo Strategy is waiting',
          body: `You have ${remainingPct}% left to complete (${completedPct}% done). Tap to continue learning!`,
          url: '/?openTab=dashboard',
          tab: 'dashboard',
          tag: `wealthon-inactivity-${student.id}`,
        });
        if (sent > 0) remindedCount += 1;
      }

      db.prepare('UPDATE students SET last_inactivity_push_at = ? WHERE id = ?').run(nowIso, student.id);
    }
  } catch (err) {
    console.warn('[push] Inactivity check error:', err instanceof Error ? err.message : err);
  } finally {
    inactivityCheckRunning = false;
  }

  return remindedCount;
}

export function startInactivityReminderScheduler(
  getStudentProgressPct: (studentId: number) => number
): void {
  if (inactivityTimer) return;
  // Initial check shortly after startup
  const initialTimeout = setTimeout(() => {
    void runInactivityReminderCheck(getStudentProgressPct);
  }, 20_000);
  if (typeof initialTimeout.unref === 'function') initialTimeout.unref();

  inactivityTimer = setInterval(() => {
    void runInactivityReminderCheck(getStudentProgressPct);
  }, INACTIVITY_CHECK_INTERVAL_MS);
  if (typeof inactivityTimer.unref === 'function') inactivityTimer.unref();
}
