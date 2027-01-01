import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import {
  ADMIN_SESSION_TTL_MS,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  generateSessionToken,
  hashPassword,
  hashToken,
  isValidEmail,
  isValidMobile,
  parseBearerToken,
  parseDeviceLabel,
  parseSessionCookie,
  STUDENT_SESSION_TTL_MS,
  verifyPassword,
} from './src/server/auth.js';
import {
  CHAT_AUDIO_DIR,
  CHAT_IMAGES_DIR,
  checkpointDatabase,
  db,
  EBOOKS_DIR,
  getAcademySettings,
  initDatabase,
  UPLOADS_DIR,
} from './src/server/db.js';
import {
  buildAdminStudentPreviewDashboard,
  buildStudentDashboard,
  canStudentAccessEbook,
  ensureJournalClaimRowsForAllPremiumStudents,
  exportDatabaseBackup,
  getAdminChatThreads,
  getAdminCourses,
  getAdminModules,
  getAdminStats,
  getAdminStudentDetail,
  getAdminStudentsList,
  getAllEbooksAdmin,
  getAllNoticesAdmin,
  getAllQuickLinksAdmin,
  getAllTicketsAdmin,
  getAllUpgradeRequestsAdmin,
  getAllJournalClaimsAdmin,
  getChatMessageFileRow,
  getChatMessagesForStudent,
  getEbookFileRow,
  getEbookViewSummariesAdmin,
  getEbooksForStudent,
  getJournalClaimsForStudent,
  getNoticesForStudent,
  getQuickLinkClickSummariesAdmin,
  getQuickLinksForStudent,
  getTicketsForStudent,
  getTotalUnreadChatCountForAdmin,
  getUnreadChatCountForStudent,
  getUpgradeRequestsForStudent,
  mapStudentProfile,
  recordEbookView,
  restoreDatabaseBackup,
  setEbookAllowedStudents,
  setStudentCourses,
  TRADING_JOURNAL_URL,
} from './src/server/progress.js';
import { defaultYouTubeThumbnail, isSafeMediaUrl, parseVideoSource } from './src/server/youtube.js';
import {
  deletePushSubscription,
  ensureVapidConfig,
  getPushSubscriptionCount,
  getVapidPublicKey,
  savePushSubscription,
  sendPushToAllAdmins,
  sendPushToAllApprovedStudents,
  sendPushToCourseEnrolledStudents,
  sendPushToStudents,
  sendPushToUser,
  sendTestPushToUser,
  startInactivityReminderScheduler,
} from './src/server/push.js';
import { initVideoConferenceTables, startVideoBookingReminderScheduler } from './src/server/videoConference.js';
import { createVideoConferenceRouter } from './src/server/videoConferenceRoutes.js';
import { createCertificateRouter } from './src/server/certificateRoutes.js';

initDatabase();
initVideoConferenceTables();
ensureVapidConfig();

const app = express();
const PORT = 3000;
const SEGMENT_SECONDS = 5;
const MAX_STUDENT_DEVICES = 2;

app.disable('x-powered-by');
app.disable('etag');
app.set('trust proxy', 1);
const defaultJsonParser = express.json({ limit: '4mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (
    req.path === '/api/admin/restore' ||
    req.path === '/api/admin/ebooks/upload' ||
    req.path === '/api/student/chat/audio' ||
    req.path === '/api/student/chat/image' ||
    /^\/api\/admin\/chat\/threads\/\d+\/audio$/.test(req.path) ||
    /^\/api\/admin\/chat\/threads\/\d+\/image$/.test(req.path)
  ) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

// Security response headers (keep framing allowed for AI Studio preview iframe)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=*, microphone=*, display-capture=*, fullscreen=*');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// Serve uploaded lesson thumbnails safely with path confinement
app.get('/uploads/thumbnails/:filename', (req: Request, res: Response) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid filename' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (!fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolved);
});

interface AuthenticatedRequest extends Request {
  sessionUser?: {
    userType: 'student' | 'admin';
    userId: number;
    tokenHash: string;
    expiresAt: string;
  };
}

function getActiveStudentDevices(studentId: number): Array<{
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}> {
  const nowIso = new Date().toISOString();
  // Prune expired sessions for this student first
  db.prepare(
    "DELETE FROM sessions WHERE user_type = 'student' AND user_id = ? AND expires_at <= ?"
  ).run(studentId, nowIso);

  const rows = db
    .prepare(
      `SELECT session_id, device_label, created_at, last_seen_at, expires_at
       FROM sessions
       WHERE user_type = 'student' AND user_id = ? AND expires_at > ?
       ORDER BY created_at ASC`
    )
    .all(studentId, nowIso) as unknown as Array<{
    session_id: string;
    device_label: string;
    created_at: string;
    last_seen_at: string | null;
    expires_at: string;
  }>;

  return rows.map((r) => ({
    id: r.session_id,
    deviceLabel: r.device_label || 'Web Browser',
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at || r.created_at,
    expiresAt: r.expires_at,
  }));
}

function isValidCookieCsrf(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader === 'WealthOnPortal') {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    return Boolean(originHost && (originHost === forwardedHost || originHost === host));
  } catch {
    return false;
  }
}

function extractRequestToken(req: Request): { token: string; viaCookie: boolean } | null {
  const bearer = parseBearerToken(req.headers.authorization);
  if (bearer) return { token: bearer, viaCookie: false };
  const cookieToken = parseSessionCookie(req.headers.cookie);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return null;
}

function lookupSession(req: Request): {
  userType: 'student' | 'admin';
  userId: number;
  tokenHash: string;
  expiresAt: string;
  viaCookie: boolean;
} | null {
  const extracted = extractRequestToken(req);
  if (!extracted) return null;
  const tokenHash = hashToken(extracted.token);
  const row = db
    .prepare('SELECT user_type, user_id, expires_at, last_seen_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as
    | { user_type: 'student' | 'admin'; user_id: number; expires_at: string; last_seen_at: string | null }
    | undefined;
  if (!row) return null;
  const nowMs = Date.now();
  if (new Date(row.expires_at).getTime() <= nowMs) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (!lastSeenMs || nowMs - lastSeenMs > 15_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(
      new Date(nowMs).toISOString(),
      tokenHash
    );
  }
  return {
    userType: row.user_type,
    userId: row.user_id,
    tokenHash,
    expiresAt: row.expires_at,
    viaCookie: extracted.viaCookie,
  };
}

function isMutatingMethod(method: string): boolean {
  return method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
}

function requireStudent(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const session = lookupSession(req);
  if (!session || session.userType !== 'student') {
    res.status(401).json({ error: 'Student authentication required.' });
    return;
  }
  if (session.viaCookie && isMutatingMethod(req.method) && !isValidCookieCsrf(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const student = db
    .prepare('SELECT approval_status, is_active FROM students WHERE id = ?')
    .get(session.userId) as { approval_status: string; is_active: number } | undefined;
  if (!student) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  if (student.approval_status !== 'approved') {
    res.status(403).json({
      error:
        student.approval_status === 'pending'
          ? 'Your account is pending admin approval.'
          : 'Your account registration was rejected.',
    });
    return;
  }
  if (student.is_active !== 1) {
    res.status(403).json({ error: 'Your account has been deactivated. Contact the academy administrator.' });
    return;
  }
  touchStudentLastActive(session.userId);
  req.sessionUser = session;
  next();
}

const studentLastActiveCache = new Map<number, number>();
const STUDENT_ACTIVE_THROTTLE_MS = 5 * 60 * 1000;

function touchStudentLastActive(studentId: number): void {
  const nowMs = Date.now();
  const prevMs = studentLastActiveCache.get(studentId) ?? 0;
  if (nowMs - prevMs < STUDENT_ACTIVE_THROTTLE_MS) return;
  studentLastActiveCache.set(studentId, nowMs);
  try {
    db.prepare('UPDATE students SET last_active_at = ? WHERE id = ?').run(
      new Date(nowMs).toISOString(),
      studentId
    );
  } catch {
    // Non-fatal activity timestamp update
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const session = lookupSession(req);
  if (!session || session.userType !== 'admin') {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  if (session.viaCookie && isMutatingMethod(req.method) && !isValidCookieCsrf(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const admin = db.prepare('SELECT id FROM admin_accounts WHERE id = ?').get(session.userId) as
    | { id: number }
    | undefined;
  if (!admin) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
    res.status(401).json({ error: 'Admin session expired.' });
    return;
  }
  req.sessionUser = session;
  next();
}

function parsePositiveInt(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

// ==========================================
// PUBLIC ROUTES
// ==========================================

app.get('/api/public/overview', (_req: Request, res: Response) => {
  const academy = getAcademySettings();
  const modules = db
    .prepare(
      'SELECT id, title, description, sort_order FROM modules WHERE is_published = 1 ORDER BY sort_order ASC, id ASC'
    )
    .all() as unknown as Array<{ id: number; title: string; description: string; sort_order: number }>;

  const lessons = db
    .prepare(
      `SELECT l.module_id, l.title
       FROM lessons l
       INNER JOIN modules m ON m.id = l.module_id
       WHERE m.is_published = 1 AND l.is_published = 1
       ORDER BY l.sort_order ASC, l.id ASC`
    )
    .all() as unknown as Array<{ module_id: number; title: string }>;

  const lessonsByMod = new Map<number, string[]>();
  for (const l of lessons) {
    const arr = lessonsByMod.get(l.module_id) ?? [];
    arr.push(l.title);
    lessonsByMod.set(l.module_id, arr);
  }

  res.json({
    academy,
    totalModules: modules.length,
    totalLessons: lessons.length,
    modules: modules.map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      sortOrder: m.sort_order,
      lessonCount: (lessonsByMod.get(m.id) ?? []).length,
      lessonTitles: lessonsByMod.get(m.id) ?? [],
    })),
  });
});

// ==========================================
// AUTH ROUTES (STUDENT & ADMIN)
// ==========================================

app.post('/api/auth/student/register', (req: Request, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const termsAccepted = req.body?.termsAccepted === true;

  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: 'Please enter your full name (2 to 100 characters).' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number (7 to 15 digits).' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    return;
  }
  if (!termsAccepted) {
    res.status(400).json({ error: 'Please accept the Terms & Conditions to complete registration.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM students WHERE LOWER(email) = ?').get(email) as
    | { id: number }
    | undefined;
  if (existing) {
    res.status(409).json({ error: 'An account with this email address is already registered.' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO students (name, email, mobile, password_hash, password_salt, approval_status, is_active, created_at, terms_accepted, terms_accepted_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 1, ?, 1, ?)`
  ).run(name, email, mobile, hash, salt, now, now);
  checkpointDatabase();

  res.status(201).json({
    message:
      'Registration submitted successfully. Your account status is Pending Approval. You can log in once the academy administrator approves your request.',
    approvalStatus: 'pending',
  });
});

app.post('/api/auth/student/login', (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Please enter both your email address and password.' });
    return;
  }

  const student = db
    .prepare(
      `SELECT id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier, is_active, created_at, last_login_at
       FROM students WHERE LOWER(email) = ?`
    )
    .get(email) as
    | {
        id: number;
        name: string;
        email: string;
        mobile: string;
        password_hash: string;
        password_salt: string;
        approval_status: 'pending' | 'approved' | 'rejected';
        plan_tier: 'basic' | 'premium';
        is_active: number;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!student || !verifyPassword(password, student.password_hash, student.password_salt)) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (student.approval_status === 'pending') {
    res.status(403).json({
      error:
        'Your account is Pending Approval. Please wait for the WealthOn Trading Academy administrator to approve your registration.',
      code: 'PENDING_APPROVAL',
    });
    return;
  }

  if (student.approval_status === 'rejected') {
    res.status(403).json({
      error: 'Your registration request was declined. Please contact the academy for assistance.',
      code: 'REJECTED',
    });
    return;
  }

  if (student.is_active !== 1) {
    res.status(403).json({
      error: 'Your student account is currently deactivated. Please contact the academy administrator.',
      code: 'DEACTIVATED',
    });
    return;
  }

  const activeDevices = getActiveStudentDevices(student.id);
  if (activeDevices.length >= MAX_STUDENT_DEVICES) {
    res.status(409).json({
      error: `Login limit reached. This student ID is already signed in on ${MAX_STUDENT_DEVICES} devices. Sign out one device below to continue.`,
      code: 'DEVICE_LIMIT_REACHED',
      maxDevices: MAX_STUDENT_DEVICES,
      devices: activeDevices,
    });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE students SET last_login_at = ? WHERE id = ?').run(now, student.id);

  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken('student');
  const deviceLabel = parseDeviceLabel(req.headers['user-agent']);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'student', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, student.id, now, expiresAt, sessionId, deviceLabel, now);
  checkpointDatabase();

  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(rawToken, Math.floor(STUDENT_SESSION_TTL_MS / 1000))
  );
  res.json({
    token: rawToken,
    role: 'student',
    expiresAt,
    student: mapStudentProfile({ ...student, last_login_at: now }),
  });
});

app.post('/api/auth/student/signout-device', (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const targetSessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';

  if (!email || !password || !targetSessionId) {
    res.status(400).json({ error: 'Missing required credentials or device selection.' });
    return;
  }

  const student = db
    .prepare(
      `SELECT id, name, email, mobile, password_hash, password_salt, approval_status, plan_tier, is_active, created_at, last_login_at
       FROM students WHERE LOWER(email) = ?`
    )
    .get(email) as
    | {
        id: number;
        name: string;
        email: string;
        mobile: string;
        password_hash: string;
        password_salt: string;
        approval_status: 'pending' | 'approved' | 'rejected';
        plan_tier: 'basic' | 'premium';
        is_active: number;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!student || !verifyPassword(password, student.password_hash, student.password_salt)) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (student.approval_status !== 'approved' || student.is_active !== 1) {
    res.status(403).json({ error: 'This student account is not currently active.' });
    return;
  }

  // Delete strictly the chosen active session belonging to this student
  db.prepare(
    "DELETE FROM sessions WHERE user_type = 'student' AND user_id = ? AND session_id = ?"
  ).run(student.id, targetSessionId);

  const remaining = getActiveStudentDevices(student.id);
  if (remaining.length >= MAX_STUDENT_DEVICES) {
    res.status(409).json({
      error: `Please sign out another active device to free a slot (maximum ${MAX_STUDENT_DEVICES} devices).`,
      code: 'DEVICE_LIMIT_REACHED',
      maxDevices: MAX_STUDENT_DEVICES,
      devices: remaining,
    });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE students SET last_login_at = ? WHERE id = ?').run(now, student.id);

  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken('student');
  const deviceLabel = parseDeviceLabel(req.headers['user-agent']);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'student', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, student.id, now, expiresAt, sessionId, deviceLabel, now);
  checkpointDatabase();

  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(rawToken, Math.floor(STUDENT_SESSION_TTL_MS / 1000))
  );
  res.json({
    token: rawToken,
    role: 'student',
    expiresAt,
    devices: remaining,
    student: mapStudentProfile({ ...student, last_login_at: now }),
  });
});

app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const student = db.prepare('SELECT id, email FROM students WHERE LOWER(email) = ?').get(email) as
    | { id: number; email: string }
    | undefined;

  if (student) {
    const existingOpen = db
      .prepare("SELECT id FROM password_reset_requests WHERE student_id = ? AND status = 'open'")
      .get(student.id) as { id: number } | undefined;
    if (!existingOpen) {
      db.prepare(
        "INSERT INTO password_reset_requests (student_id, email, status, requested_at) VALUES (?, ?, 'open', ?)"
      ).run(student.id, student.email, new Date().toISOString());
    }
  }

  res.json({
    message:
      'If an account matches that email address, a password reset request has been sent to the academy administrator.',
  });
});

app.get('/api/auth/admin/status', (_req: Request, res: Response) => {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM admin_accounts').get() as { count: number };
  res.json({
    setupRequired: countRow.count === 0,
    suggestedAdminId: (process.env.ADMIN_ID || 'Wealthonadmin').trim(),
  });
});

app.post('/api/auth/admin/setup', (req: Request, res: Response) => {
  const adminId = typeof req.body?.adminId === 'string' ? req.body.adminId.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (adminId.length < 4 || adminId.length > 64) {
    res.status(400).json({ error: 'Admin ID must be between 4 and 64 characters.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
    return;
  }

  const existingCount = db.prepare('SELECT COUNT(*) AS count FROM admin_accounts').get() as { count: number };
  if (existingCount.count > 0) {
    res.status(409).json({ error: 'Admin account is already configured. Please sign in.' });
    return;
  }

  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  const result = db
    .prepare(
      'INSERT INTO admin_accounts (admin_id, password_hash, password_salt, updated_at) VALUES (?, ?, ?, ?)'
    )
    .run(adminId, hash, salt, now);

  const userId = Number(result.lastInsertRowid);
  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken('admin');
  const deviceLabel = parseDeviceLabel(req.headers['user-agent']);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'admin', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, userId, now, expiresAt, sessionId, deviceLabel, now);
  checkpointDatabase();

  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(rawToken, Math.floor(ADMIN_SESSION_TTL_MS / 1000))
  );
  res.status(201).json({
    token: rawToken,
    role: 'admin',
    expiresAt,
    admin: { id: userId, adminId, updatedAt: now },
  });
});

app.post('/api/auth/admin/login', (req: Request, res: Response) => {
  const adminId = typeof req.body?.adminId === 'string' ? req.body.adminId.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!adminId || !password) {
    res.status(400).json({ error: 'Please enter both Admin ID and password.' });
    return;
  }

  const admin = db
    .prepare(
      'SELECT id, admin_id, password_hash, password_salt, updated_at FROM admin_accounts WHERE LOWER(admin_id) = LOWER(?)'
    )
    .get(adminId) as
    | { id: number; admin_id: string; password_hash: string; password_salt: string; updated_at: string }
    | undefined;

  if (!admin || !verifyPassword(password, admin.password_hash, admin.password_salt)) {
    res.status(401).json({ error: 'Invalid Admin ID or password.' });
    return;
  }

  const now = new Date().toISOString();
  const { rawToken, tokenHash, sessionId, expiresAt } = generateSessionToken('admin');
  const deviceLabel = parseDeviceLabel(req.headers['user-agent']);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_type, user_id, created_at, expires_at, session_id, device_label, last_seen_at) VALUES (?, 'admin', ?, ?, ?, ?, ?, ?)"
  ).run(tokenHash, admin.id, now, expiresAt, sessionId, deviceLabel, now);

  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(rawToken, Math.floor(ADMIN_SESSION_TTL_MS / 1000))
  );
  res.json({
    token: rawToken,
    role: 'admin',
    expiresAt,
    admin: { id: admin.id, adminId: admin.admin_id, updatedAt: admin.updated_at },
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const extracted = extractRequestToken(req);
  if (extracted) {
    if (!extracted.viaCookie || isValidCookieCsrf(req)) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(extracted.token));
    }
  }
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader());
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const session = lookupSession(req);
  if (!session) {
    if (parseSessionCookie(req.headers.cookie)) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader());
    }
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  if (session.userType === 'admin') {
    const admin = db
      .prepare('SELECT id, admin_id, updated_at FROM admin_accounts WHERE id = ?')
      .get(session.userId) as { id: number; admin_id: string; updated_at: string } | undefined;
    if (!admin) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader());
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    res.json({
      role: 'admin',
      expiresAt: session.expiresAt,
      admin: { id: admin.id, adminId: admin.admin_id, updatedAt: admin.updated_at },
    });
    return;
  }

  const student = db
    .prepare(
      'SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at FROM students WHERE id = ?'
    )
    .get(session.userId) as
    | {
        id: number;
        name: string;
        email: string;
        mobile: string;
        approval_status: 'pending' | 'approved' | 'rejected';
        plan_tier: 'basic' | 'premium';
        is_active: number;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!student || student.approval_status !== 'approved' || student.is_active !== 1) {
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader());
    res.status(401).json({ error: 'Session no longer active' });
    return;
  }

  res.json({ role: 'student', expiresAt: session.expiresAt, student: mapStudentProfile(student) });
});

// ==========================================
// STUDENT PROTECTED ROUTES
// ==========================================

app.get('/api/student/dashboard', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const dashboard = buildStudentDashboard(req.sessionUser!.userId);
  if (!dashboard) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }
  res.json(dashboard);
});

app.get('/api/student/tickets', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  res.json({ tickets: getTicketsForStudent(req.sessionUser!.userId) });
});

app.post('/api/student/tickets', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const student = db
    .prepare('SELECT id, name, email, mobile FROM students WHERE id = ?')
    .get(studentId) as { id: number; name: string; email: string; mobile: string } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }

  const subjectRaw = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 2000) {
    res.status(400).json({ error: 'Please describe your issue (3 to 2000 characters).' });
    return;
  }
  const subject = subjectRaw.slice(0, 140) || 'Course Support Request';
  const now = new Date().toISOString();

  const result = db
    .prepare(
      `INSERT INTO support_tickets
        (student_id, student_name, student_email, student_mobile, subject, reason, status, admin_reply, replied_at, student_has_unread_reply, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', '', NULL, 0, ?, ?)`
    )
    .run(student.id, student.name, student.email, student.mobile || '', subject, reason, now, now);
  checkpointDatabase();

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    tickets: getTicketsForStudent(studentId),
    message: 'Your support ticket has been submitted.',
  });
});

app.post('/api/student/tickets/mark-read', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const rawIds = Array.isArray(req.body?.ticketIds) ? req.body.ticketIds : null;
  if (rawIds && rawIds.length > 0) {
    const validIds = rawIds
      .map((v: unknown) => parsePositiveInt(v))
      .filter((v: number | null): v is number => v !== null);
    if (validIds.length > 0) {
      db.prepare(
        `UPDATE support_tickets SET student_has_unread_reply = 0 WHERE student_id = ? AND id IN (${validIds.map(() => '?').join(',')})`
      ).run(studentId, ...validIds);
    }
  } else {
    db.prepare('UPDATE support_tickets SET student_has_unread_reply = 0 WHERE student_id = ?').run(studentId);
  }
  res.json({ tickets: getTicketsForStudent(studentId) });
});

app.get('/api/student/upgrade-requests', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  res.json({ requests: getUpgradeRequestsForStudent(req.sessionUser!.userId) });
});

app.post('/api/student/upgrade-requests', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const student = db
    .prepare('SELECT id, name, email, mobile, plan_tier FROM students WHERE id = ?')
    .get(studentId) as
    | { id: number; name: string; email: string; mobile: string; plan_tier: string }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }

  if (typeof req.body?.wantsUpgrade !== 'boolean') {
    res.status(400).json({ error: 'Please select Yes or No before submitting.' });
    return;
  }

  const wantsUpgrade = req.body.wantsUpgrade;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  const now = new Date().toISOString();

  // Amount is server-authoritative (₹1,000)
  const result = db
    .prepare(
      `INSERT INTO upgrade_requests
        (student_id, student_name, student_email, student_mobile, current_plan, amount_inr, wants_upgrade, note, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1000, ?, ?, 'pending', ?, ?)`
    )
    .run(
      student.id,
      student.name,
      student.email,
      student.mobile || '',
      student.plan_tier === 'premium' ? 'premium' : 'basic',
      wantsUpgrade ? 1 : 0,
      note,
      now,
      now
    );
  checkpointDatabase();

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    requests: getUpgradeRequestsForStudent(studentId),
    message: wantsUpgrade
      ? 'Your upgrade request for ₹1,000 has been sent to the admin team.'
      : 'Your response has been saved.',
  });
});

// Premium-only: Claim 2 Months Free Trading Journal
app.get('/api/student/journal-claims', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const student = db
    .prepare('SELECT plan_tier FROM students WHERE id = ?')
    .get(studentId) as { plan_tier: string } | undefined;
  if (!student || student.plan_tier !== 'premium') {
    res.status(403).json({ error: 'This benefit is available for Premium Plan students only.' });
    return;
  }
  const claims = getJournalClaimsForStudent(studentId).map((c) => {
    const ready = Boolean(c.isConfirmed && c.journalId.trim() && c.journalPassword.trim());
    return {
      ...c,
      journalId: ready ? c.journalId : '',
      journalPassword: ready ? c.journalPassword : '',
      journalLink: TRADING_JOURNAL_URL,
    };
  });
  res.json({ claims });
});

app.post('/api/student/journal-claims', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const student = db
    .prepare('SELECT id, name, email, mobile, plan_tier FROM students WHERE id = ?')
    .get(studentId) as
    | { id: number; name: string; email: string; mobile: string; plan_tier: string }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }
  if (student.plan_tier !== 'premium') {
    res.status(403).json({ error: 'This benefit is available for Premium Plan students only.' });
    return;
  }

  const existingPending = db
    .prepare('SELECT id FROM journal_claims WHERE student_id = ? AND is_confirmed = 0 LIMIT 1')
    .get(studentId) as { id: number } | undefined;
  if (existingPending) {
    res.status(409).json({
      error: 'You already have a claim waiting for admin confirmation.',
      claims: getJournalClaimsForStudent(studentId),
    });
    return;
  }

  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  const now = new Date().toISOString();

  const result = db
    .prepare(
      `INSERT INTO journal_claims
        (student_id, student_name, student_email, student_mobile, plan_tier, months, note, is_confirmed, confirmed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'premium', 2, ?, 0, NULL, ?, ?)`
    )
    .run(student.id, student.name, student.email, student.mobile || '', note, now, now);
  checkpointDatabase();

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    claims: getJournalClaimsForStudent(studentId),
    message: 'Your 2 months free Trading Journal claim has been submitted to the admin.',
  });
});

app.get('/api/student/notices', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  res.json(getNoticesForStudent(req.sessionUser!.userId));
});

app.post('/api/student/notices/mark-read', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const now = new Date().toISOString();
  const specificId = req.body?.noticeId ? parsePositiveInt(req.body.noticeId) : null;

  if (specificId) {
    const exists = db.prepare('SELECT id FROM notices WHERE id = ?').get(specificId) as
      | { id: number }
      | undefined;
    if (exists) {
      db.prepare(
        'INSERT OR IGNORE INTO notice_reads (student_id, notice_id, read_at) VALUES (?, ?, ?)'
      ).run(studentId, specificId, now);
    }
  } else {
    const allIds = db.prepare('SELECT id FROM notices').all() as Array<{ id: number }>;
    const insertRead = db.prepare(
      'INSERT OR IGNORE INTO notice_reads (student_id, notice_id, read_at) VALUES (?, ?, ?)'
    );
    for (const row of allIds) {
      insertRead.run(studentId, row.id, now);
    }
  }

  checkpointDatabase();
  res.json(getNoticesForStudent(studentId));
});

app.put('/api/student/profile', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';

  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: 'Please enter a valid full name.' });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }

  db.prepare('UPDATE students SET name = ?, mobile = ? WHERE id = ?').run(
    name,
    mobile,
    req.sessionUser!.userId
  );

  const row = db
    .prepare(
      'SELECT id, name, email, mobile, approval_status, plan_tier, is_active, created_at, last_login_at FROM students WHERE id = ?'
    )
    .get(req.sessionUser!.userId) as unknown as Parameters<typeof mapStudentProfile>[0];

  res.json({ student: mapStudentProfile(row) });
});

app.post('/api/student/change-password', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword || newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    return;
  }

  const row = db
    .prepare('SELECT password_hash, password_salt FROM students WHERE id = ?')
    .get(req.sessionUser!.userId) as { password_hash: string; password_salt: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash, row.password_salt)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const { hash, salt } = hashPassword(newPassword);
  db.prepare('UPDATE students SET password_hash = ?, password_salt = ? WHERE id = ?').run(
    hash,
    salt,
    req.sessionUser!.userId
  );
  checkpointDatabase();

  res.json({ message: 'Your password has been updated successfully.' });
});

// Automatic server-authoritative video progress tracking
app.post(
  '/api/student/lessons/:lessonId/progress',
  requireStudent,
  (req: AuthenticatedRequest, res: Response) => {
    const studentId = req.sessionUser!.userId;
    const lessonId = parsePositiveInt(req.params.lessonId);
    if (!lessonId) {
      res.status(400).json({ error: 'Invalid lesson ID.' });
      return;
    }

    const lesson = db
      .prepare(
        `SELECT l.id, l.duration_seconds, m.course_id
         FROM lessons l
         INNER JOIN modules m ON m.id = l.module_id
         LEFT JOIN courses c ON c.id = m.course_id
         WHERE l.id = ? AND m.is_published = 1 AND l.is_published = 1 AND (c.id IS NULL OR c.is_published = 1)`
      )
      .get(lessonId) as { id: number; duration_seconds: number; course_id: number | null } | undefined;

    if (!lesson) {
      res.status(404).json({ error: 'Lesson not found.' });
      return;
    }

    if (lesson.course_id) {
      const enrolled = db
        .prepare('SELECT 1 FROM student_courses WHERE student_id = ? AND course_id = ?')
        .get(studentId, lesson.course_id);
      if (!enrolled) {
        res.status(403).json({ error: 'You do not have access to this course.' });
        return;
      }
    }

    const rawCurrentTime = Number(req.body?.currentTimeSeconds);
    const rawPrevTime = Number(req.body?.previousTimeSeconds);
    const rawDuration = Number(req.body?.durationSeconds);
    const event = typeof req.body?.event === 'string' ? req.body.event : 'tick';

    if (!Number.isFinite(rawCurrentTime) || rawCurrentTime < 0) {
      res.status(400).json({ error: 'Invalid playback timestamp.' });
      return;
    }

    const effectiveDuration =
      Number.isFinite(rawDuration) && rawDuration >= 10 && rawDuration <= 36000
        ? Math.round(rawDuration)
        : lesson.duration_seconds;

    // Keep the stored lesson duration accurate once the real YouTube player reports it
    if (
      Number.isFinite(rawDuration) &&
      rawDuration >= 10 &&
      rawDuration <= 36000 &&
      Math.abs(Math.round(rawDuration) - lesson.duration_seconds) >= 3
    ) {
      db.prepare('UPDATE lessons SET duration_seconds = ? WHERE id = ?').run(
        Math.round(rawDuration),
        lessonId
      );
    }

    const clampedPos = Math.min(effectiveDuration, Math.max(0, rawCurrentTime));
    const existing = db
      .prepare(
        `SELECT last_position_seconds, max_watched_seconds, watched_seconds_total,
                video_duration_seconds, watched_percentage, is_completed
         FROM lesson_progress WHERE student_id = ? AND lesson_id = ?`
      )
      .get(studentId, lessonId) as
      | {
          last_position_seconds: number;
          max_watched_seconds: number;
          watched_seconds_total: number;
          video_duration_seconds: number;
          watched_percentage: number;
          is_completed: number;
        }
      | undefined;

    const now = new Date().toISOString();

    // Only credit watched 5-second segments for realistic forward playback deltas when duration is known
    const segCountRowPre = db
      .prepare('SELECT COUNT(*) AS count FROM watch_segments WHERE student_id = ? AND lesson_id = ?')
      .get(studentId, lessonId) as { count: number };

    let computedPct = 0;
    let coveredSeconds = segCountRowPre.count * SEGMENT_SECONDS;

    if (effectiveDuration >= 10) {
      if (event === 'tick' || event === 'pause' || event === 'ended') {
        const insertSeg = db.prepare(
          'INSERT OR IGNORE INTO watch_segments (student_id, lesson_id, segment_index) VALUES (?, ?, ?)'
        );
        const maxSegIndex = Math.max(0, Math.floor((effectiveDuration - 0.1) / SEGMENT_SECONDS));

        if (Number.isFinite(rawPrevTime) && rawPrevTime >= 0) {
          const delta = clampedPos - rawPrevTime;
          if (delta >= 0 && delta <= 30) {
            const startSeg = Math.max(0, Math.min(maxSegIndex, Math.floor(rawPrevTime / SEGMENT_SECONDS)));
            const endSeg = Math.max(0, Math.min(maxSegIndex, Math.floor(clampedPos / SEGMENT_SECONDS)));
            for (let seg = startSeg; seg <= endSeg; seg += 1) {
              insertSeg.run(studentId, lessonId, seg);
            }
          } else {
            const curSeg = Math.max(0, Math.min(maxSegIndex, Math.floor(clampedPos / SEGMENT_SECONDS)));
            if (Math.abs(clampedPos - (existing?.last_position_seconds ?? 0)) <= 30) {
              insertSeg.run(studentId, lessonId, curSeg);
            }
          }
        }
      }

      const segCountRow = db
        .prepare('SELECT COUNT(*) AS count FROM watch_segments WHERE student_id = ? AND lesson_id = ?')
        .get(studentId, lessonId) as { count: number };

      const totalPossibleSegments = Math.max(1, Math.ceil(effectiveDuration / SEGMENT_SECONDS));
      coveredSeconds = Math.min(effectiveDuration, segCountRow.count * SEGMENT_SECONDS);
      computedPct = Math.min(100, Math.round((segCountRow.count / totalPossibleSegments) * 1000) / 10);

      if (event === 'ended' && computedPct >= 90) {
        computedPct = 100;
      }
    }

    const persistedPct = Math.max(existing?.watched_percentage ?? 0, computedPct);
    const isCompleted = existing?.is_completed === 1 || persistedPct >= 90 ? 1 : 0;
    const maxWatched = Math.max(existing?.max_watched_seconds ?? 0, clampedPos);

    if (existing) {
      db.prepare(
        `UPDATE lesson_progress
         SET last_position_seconds = ?,
             max_watched_seconds = ?,
             watched_seconds_total = ?,
             video_duration_seconds = ?,
             watched_percentage = ?,
             is_completed = ?,
             last_watched_at = ?
         WHERE student_id = ? AND lesson_id = ?`
      ).run(
        clampedPos,
        maxWatched,
        Math.max(existing.watched_seconds_total, coveredSeconds),
        effectiveDuration,
        persistedPct,
        isCompleted,
        now,
        studentId,
        lessonId
      );
    } else {
      db.prepare(
        `INSERT INTO lesson_progress
          (student_id, lesson_id, last_position_seconds, max_watched_seconds, watched_seconds_total, video_duration_seconds, watched_percentage, is_completed, last_watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(studentId, lessonId, clampedPos, maxWatched, coveredSeconds, effectiveDuration, persistedPct, isCompleted, now);
    }

    if (event === 'pause' || event === 'ended' || isCompleted === 1) {
      checkpointDatabase();
    }

    const dashboard = buildStudentDashboard(studentId);
    res.json({
      lessonProgress: {
        lessonId,
        lastPositionSeconds: clampedPos,
        watchedSecondsTotal: Math.max(existing?.watched_seconds_total ?? 0, coveredSeconds),
        videoDurationSeconds: effectiveDuration,
        watchedPercentage: persistedPct,
        isCompleted: isCompleted === 1,
        lastWatchedAt: now,
      },
      dashboard,
    });
  }
);

// ==========================================
// ADMIN PROTECTED ROUTES
// ==========================================

app.get('/api/admin/overview', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    stats: getAdminStats(),
    academy: getAcademySettings(),
  });
});

app.get('/api/admin/student-preview', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const admin = db
    .prepare('SELECT admin_id FROM admin_accounts WHERE id = ?')
    .get(req.sessionUser!.userId) as { admin_id: string } | undefined;
  res.json(buildAdminStudentPreviewDashboard(admin?.admin_id || 'Admin'));
});

app.get('/api/admin/students', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  res.json({ students: getAdminStudentsList(search, status) });
});

app.post('/api/admin/students', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const planTier = req.body?.planTier === 'premium' ? 'premium' : 'basic';
  const assignedCourseIds = Array.isArray(req.body?.assignedCourseIds) ? req.body.assignedCourseIds : [];

  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: 'Please enter the student full name (2 to 100 characters).' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid student email address.' });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number (7 to 15 digits).' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Initial password must be at least 6 characters long.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM students WHERE LOWER(email) = ?').get(email) as
    | { id: number }
    | undefined;
  if (existing) {
    res.status(409).json({ error: 'A student with this email address already exists.' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO students (name, email, mobile, password_hash, password_salt, approval_status, plan_tier, is_active, created_at, terms_accepted, terms_accepted_at)
       VALUES (?, ?, ?, ?, ?, 'approved', ?, 1, ?, 1, ?)`
    )
    .run(name, email, mobile, hash, salt, planTier, now, now);
  const studentId = Number(result.lastInsertRowid);
  if (assignedCourseIds.length > 0) {
    setStudentCourses(studentId, assignedCourseIds);
  }
  if (planTier === 'premium') {
    ensureJournalClaimRowsForAllPremiumStudents();
  }
  checkpointDatabase();

  const detail = getAdminStudentDetail(studentId);
  res.status(201).json({ student: detail?.student, detail });
});

app.put('/api/admin/students/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, name, email, mobile, plan_tier FROM students WHERE id = ?')
    .get(id) as
    | { id: number; name: string; email: string; mobile: string; plan_tier: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : existing.email;
  const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : existing.mobile;
  const planTier =
    req.body?.planTier === 'premium' || req.body?.planTier === 'basic'
      ? req.body.planTier
      : existing.plan_tier;

  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ error: 'Please enter a valid student name.' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidMobile(mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }

  const emailTaken = db
    .prepare('SELECT id FROM students WHERE LOWER(email) = LOWER(?) AND id != ?')
    .get(email, id) as { id: number } | undefined;
  if (emailTaken) {
    res.status(409).json({ error: 'Another student is already using that email address.' });
    return;
  }

  db.prepare('UPDATE students SET name = ?, email = ?, mobile = ?, plan_tier = ? WHERE id = ?').run(
    name,
    email,
    mobile,
    planTier,
    id
  );
  if (Array.isArray(req.body?.assignedCourseIds)) {
    setStudentCourses(id, req.body.assignedCourseIds);
  }
  if (planTier === 'premium') {
    ensureJournalClaimRowsForAllPremiumStudents();
  }
  checkpointDatabase();
  res.json({ student: getAdminStudentDetail(id) });
});

app.get('/api/admin/students/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const detail = getAdminStudentDetail(id);
  if (!detail) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  res.json(detail);
});

app.patch('/api/admin/students/:id/status', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }

  const approvalStatus = req.body?.approvalStatus;
  const planTier = req.body?.planTier;
  const isActive = req.body?.isActive;
  const courseIds = req.body?.courseIds;

  const existing = db.prepare('SELECT id FROM students WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  if (approvalStatus === 'pending' || approvalStatus === 'approved' || approvalStatus === 'rejected') {
    db.prepare('UPDATE students SET approval_status = ? WHERE id = ?').run(approvalStatus, id);
    if (approvalStatus !== 'approved') {
      db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
    }
  }

  if (planTier === 'basic' || planTier === 'premium') {
    db.prepare('UPDATE students SET plan_tier = ? WHERE id = ?').run(planTier, id);
  }

  if (typeof isActive === 'boolean') {
    db.prepare('UPDATE students SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id);
    if (!isActive) {
      db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
    }
  }

  if (Array.isArray(courseIds)) {
    setStudentCourses(id, courseIds);
  }

  ensureJournalClaimRowsForAllPremiumStudents();
  checkpointDatabase();
  res.json({ student: getAdminStudentDetail(id), courses: getAdminCourses() });
});

app.put('/api/admin/students/:id/courses', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM students WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  if (!Array.isArray(req.body?.courseIds)) {
    res.status(400).json({ error: 'Please provide a valid list of course IDs.' });
    return;
  }

  setStudentCourses(id, req.body.courseIds);
  checkpointDatabase();
  res.json({ student: getAdminStudentDetail(id), courses: getAdminCourses() });
});

app.post('/api/admin/students/:id/reset-password', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'Temporary password must be at least 6 characters long.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM students WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  const { hash, salt } = hashPassword(newPassword);
  const now = new Date().toISOString();
  db.prepare('UPDATE students SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, id);
  db.prepare("UPDATE password_reset_requests SET status = 'resolved', resolved_at = ? WHERE student_id = ? AND status = 'open'").run(
    now,
    id
  );
  db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
  checkpointDatabase();

  res.json({ message: 'Student password reset successfully. All previous sessions have been signed out.' });
});

app.delete('/api/admin/students/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
  const result = db.prepare('DELETE FROM students WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  checkpointDatabase();
  res.json({ ok: true });
});

app.post('/api/admin/students/:id/logout-devices', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM students WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  const result = db.prepare("DELETE FROM sessions WHERE user_type = 'student' AND user_id = ?").run(id);
  res.json({
    ok: true,
    cleared: Number(result.changes || 0),
    message: 'All active student devices have been signed out.',
  });
});

// Support Tickets Management
app.get('/api/admin/tickets', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ tickets: getAllTicketsAdmin() });
});

app.patch('/api/admin/tickets/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid ticket ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, admin_reply, status FROM support_tickets WHERE id = ?')
    .get(id) as { id: number; admin_reply: string; status: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  const adminReply =
    typeof req.body?.adminReply === 'string' ? req.body.adminReply.trim().slice(0, 2500) : existing.admin_reply;
  const status =
    req.body?.status === 'open' || req.body?.status === 'replied' || req.body?.status === 'resolved'
      ? req.body.status
      : adminReply
        ? 'replied'
        : existing.status;
  const now = new Date().toISOString();
  const hasReplyChange = adminReply !== existing.admin_reply && adminReply.length > 0;
  const repliedAt = adminReply.length > 0 ? now : null;

  db.prepare(
    `UPDATE support_tickets
     SET admin_reply = ?, status = ?, replied_at = COALESCE(?, replied_at),
         student_has_unread_reply = CASE WHEN ? THEN 1 ELSE student_has_unread_reply END,
         updated_at = ?
     WHERE id = ?`
  ).run(adminReply, status, repliedAt, hasReplyChange ? 1 : 0, now, id);
  checkpointDatabase();

  res.json({ tickets: getAllTicketsAdmin() });
});

app.delete('/api/admin/tickets/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid ticket ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM support_tickets WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }
  checkpointDatabase();
  res.json({ ok: true, tickets: getAllTicketsAdmin() });
});

// Upgrade Requests Management (Basic → Premium ₹1,000)
app.get('/api/admin/upgrade-requests', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ requests: getAllUpgradeRequestsAdmin() });
});

app.patch('/api/admin/upgrade-requests/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid request ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, student_id, status FROM upgrade_requests WHERE id = ?')
    .get(id) as { id: number; student_id: number; status: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Upgrade request not found.' });
    return;
  }

  const nextStatus =
    req.body?.status === 'pending' || req.body?.status === 'approved' || req.body?.status === 'declined'
      ? req.body.status
      : existing.status;
  const upgradeStudent = Boolean(req.body?.upgradeStudent) && nextStatus === 'approved';
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare('UPDATE upgrade_requests SET status = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      now,
      id
    );
    if (upgradeStudent) {
      db.prepare("UPDATE students SET plan_tier = 'premium' WHERE id = ?").run(existing.student_id);
      db.prepare("UPDATE upgrade_requests SET current_plan = 'premium', updated_at = ? WHERE id = ?").run(
        now,
        id
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  if (upgradeStudent) {
    ensureJournalClaimRowsForAllPremiumStudents();
  }
  checkpointDatabase();

  res.json({ requests: getAllUpgradeRequestsAdmin(), upgraded: upgradeStudent });
});

app.delete('/api/admin/upgrade-requests/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid request ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM upgrade_requests WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Upgrade request not found.' });
    return;
  }
  checkpointDatabase();
  res.json({ ok: true, requests: getAllUpgradeRequestsAdmin() });
});

// Journal Claims Management (Premium 2 Months Free Trading Journal)
app.get('/api/admin/journal-claims', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ claims: getAllJournalClaimsAdmin() });
});

app.patch('/api/admin/journal-claims/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid claim ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, student_id, is_confirmed, confirmed_at, journal_id, journal_password FROM journal_claims WHERE id = ?')
    .get(id) as
    | {
        id: number;
        student_id: number;
        is_confirmed: number;
        confirmed_at: string | null;
        journal_id: string;
        journal_password: string;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Journal claim not found.' });
    return;
  }

  const nextJournalId =
    typeof req.body?.journalId === 'string'
      ? req.body.journalId.trim().slice(0, 120)
      : (existing.journal_id || '');
  const nextJournalPassword =
    typeof req.body?.journalPassword === 'string'
      ? req.body.journalPassword.trim().slice(0, 120)
      : (existing.journal_password || '');

  const nextConfirmed =
    typeof req.body?.isConfirmed === 'boolean'
      ? req.body.isConfirmed
      : existing.is_confirmed === 0;
  const now = new Date().toISOString();
  const nextConfirmedAt = nextConfirmed ? (existing.confirmed_at || now) : null;

  db.prepare(
    `UPDATE journal_claims
     SET journal_id = ?, journal_password = ?, is_confirmed = ?, confirmed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextJournalId, nextJournalPassword, nextConfirmed ? 1 : 0, nextConfirmedAt, now, id);
  checkpointDatabase();

  let message = 'Trading Journal claim updated.';
  if (nextConfirmed && nextJournalId && nextJournalPassword) {
    message = 'Trading Journal ID & Password saved and enabled for the student.';
    void sendPushToUser('student', existing.student_id, {
      title: 'Trading Journal Ready!',
      body: 'Your Trading Journal ID and password are now active. Open Claim Journal to log in.',
      url: '/',
      tab: 'claim-journal',
      tag: `wealthon-journal-${existing.student_id}`,
    }).catch(() => {});
  } else if (nextConfirmed) {
    message = 'Trading Journal claim marked as confirmed.';
  } else {
    message = 'Trading Journal claim updated (pending confirmation).';
  }

  res.json({
    claims: getAllJournalClaimsAdmin(),
    isConfirmed: nextConfirmed,
    message,
  });
});

app.delete('/api/admin/journal-claims/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid claim ID.' });
    return;
  }
  const existing = db
    .prepare(
      `SELECT jc.id, jc.student_id, s.plan_tier, s.approval_status
       FROM journal_claims jc
       LEFT JOIN students s ON s.id = jc.student_id
       WHERE jc.id = ?`
    )
    .get(id) as
    | { id: number; student_id: number; plan_tier?: string; approval_status?: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Journal claim not found.' });
    return;
  }
  if (existing.plan_tier === 'premium' && existing.approval_status === 'approved') {
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE journal_claims
       SET journal_id = '', journal_password = '', is_confirmed = 0, confirmed_at = NULL, updated_at = ?
       WHERE id = ?`
    ).run(now, id);
  } else {
    db.prepare('DELETE FROM journal_claims WHERE id = ?').run(id);
  }
  checkpointDatabase();
  res.json({ ok: true, claims: getAllJournalClaimsAdmin() });
});

// Notices Management
app.get('/api/admin/notices', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ notices: getAllNoticesAdmin() });
});

app.post('/api/admin/notices', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const isImportant = req.body?.isImportant === true;

  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: 'Notice title must be between 2 and 160 characters.' });
    return;
  }
  if (message.length < 2 || message.length > 2000) {
    res.status(400).json({ error: 'Notice message must be between 2 and 2000 characters.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO notices (title, message, is_important, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(title, message, isImportant ? 1 : 0, now, now);
  checkpointDatabase();

  void sendPushToAllApprovedStudents({
    title: isImportant ? `Important Notice: ${title}` : `New Notice: ${title}`,
    body: message.slice(0, 140),
    url: '/',
    tab: 'notices',
    tag: 'wealthon-notice',
  }).catch(() => {});

  res.status(201).json({ notices: getAllNoticesAdmin(), message: 'Notice published to all students.' });
});

app.put('/api/admin/notices/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid notice ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, title, message, is_important FROM notices WHERE id = ?')
    .get(id) as { id: number; title: string; message: string; is_important: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Notice not found.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : existing.message;
  const isImportant =
    typeof req.body?.isImportant === 'boolean' ? (req.body.isImportant ? 1 : 0) : existing.is_important;

  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: 'Notice title must be between 2 and 160 characters.' });
    return;
  }
  if (message.length < 2 || message.length > 2000) {
    res.status(400).json({ error: 'Notice message must be between 2 and 2000 characters.' });
    return;
  }

  db.prepare('UPDATE notices SET title = ?, message = ?, is_important = ?, updated_at = ? WHERE id = ?').run(
    title,
    message,
    isImportant,
    new Date().toISOString(),
    id
  );
  checkpointDatabase();

  res.json({ notices: getAllNoticesAdmin(), message: 'Notice updated.' });
});

app.delete('/api/admin/notices/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid notice ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM notices WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Notice not found.' });
    return;
  }
  checkpointDatabase();
  res.json({ notices: getAllNoticesAdmin(), message: 'Notice deleted.' });
});

function isValidExternalHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// Quick Links (Student view)
app.get('/api/student/quick-links', requireStudent, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ links: getQuickLinksForStudent() });
});

// Quick Link click tracking (returns no analytics to students)
app.post('/api/student/quick-links/:id/click', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const linkId = parsePositiveInt(req.params.id);
  if (!linkId) {
    res.status(400).json({ error: 'Invalid quick link ID.' });
    return;
  }
  const linkExists = db
    .prepare('SELECT id FROM quick_links WHERE id = ? AND is_published = 1')
    .get(linkId) as { id: number } | undefined;
  if (!linkExists) {
    res.status(404).json({ error: 'Quick link not found.' });
    return;
  }
  db.prepare(
    'INSERT INTO quick_link_clicks (quick_link_id, student_id, clicked_at) VALUES (?, ?, ?)'
  ).run(linkId, studentId, new Date().toISOString());
  checkpointDatabase();
  res.json({ ok: true });
});

// ==========================================
// PRIVATE 1-TO-1 CHAT (All Plans <-> Admin "Chat Support")
// ==========================================
const MAX_CHAT_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

function detectSafeImageFormat(buffer: Buffer): { mimeType: string; ext: string } | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: '.png' };
  }
  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return { mimeType: 'image/gif', ext: '.gif' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mimeType: 'image/webp', ext: '.webp' };
  }
  return null;
}

function resolveSafeChatImagePath(fileName: string): string | null {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return null;
  }
  const safeBase = path.basename(fileName);
  const resolved = path.resolve(CHAT_IMAGES_DIR, safeBase);
  if (!resolved.startsWith(CHAT_IMAGES_DIR + path.sep)) return null;
  return resolved;
}

function safeDeleteChatImageIfUnused(fileName: string): void {
  if (!fileName) return;
  try {
    const countRow = db
      .prepare('SELECT COUNT(*) AS c FROM chat_messages WHERE image_file_name = ?')
      .get(fileName) as { c: number };
    if ((countRow?.c ?? 0) === 0) {
      const resolved = resolveSafeChatImagePath(fileName);
      if (resolved && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function saveChatImageBuffer(
  buffer: unknown,
  rawContentType: string | undefined
): { fileName: string; mimeType: string } | { error: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { error: 'Please select a valid photo file (JPG, PNG, WebP, or GIF).' };
  }
  if (buffer.length > MAX_CHAT_IMAGE_BYTES) {
    return { error: 'Photo must be smaller than 10 MB.' };
  }
  const declared = String(rawContentType || '').toLowerCase();
  if (declared.includes('pdf') || declared.includes('svg')) {
    return { error: 'Only photo files (JPG, PNG, WebP, GIF) are allowed. PDFs are not supported in chat.' };
  }
  const detected = detectSafeImageFormat(buffer);
  if (!detected) {
    return { error: 'Only real photo files (JPG, PNG, WebP, GIF) are allowed. PDF and document uploads are blocked.' };
  }
  const fileName = `${crypto.randomUUID()}${detected.ext}`;
  const target = resolveSafeChatImagePath(fileName);
  if (!target) {
    return { error: 'Could not save uploaded photo.' };
  }
  fs.writeFileSync(target, buffer);
  return { fileName, mimeType: detected.mimeType };
}

function decodeCaptionHeader(raw: string | string[] | undefined): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return '';
  try {
    return decodeURIComponent(val).trim().slice(0, 600);
  } catch {
    return String(val).trim().slice(0, 600);
  }
}
const UUID_AUDIO_REGEX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(webm|mp4|ogg|mp3|wav|m4a|aac)$/i;

const AUDIO_MIME_TO_EXT: Record<string, { ext: string; canonicalMime: string }> = {
  'audio/webm': { ext: 'webm', canonicalMime: 'audio/webm' },
  'audio/mp4': { ext: 'mp4', canonicalMime: 'audio/mp4' },
  'audio/x-m4a': { ext: 'm4a', canonicalMime: 'audio/mp4' },
  'audio/m4a': { ext: 'm4a', canonicalMime: 'audio/mp4' },
  'audio/ogg': { ext: 'ogg', canonicalMime: 'audio/ogg' },
  'audio/mpeg': { ext: 'mp3', canonicalMime: 'audio/mpeg' },
  'audio/mp3': { ext: 'mp3', canonicalMime: 'audio/mpeg' },
  'audio/wav': { ext: 'wav', canonicalMime: 'audio/wav' },
  'audio/x-wav': { ext: 'wav', canonicalMime: 'audio/wav' },
  'audio/aac': { ext: 'aac', canonicalMime: 'audio/aac' },
};

function resolveSafeChatAudioPath(fileName: string): string | null {
  const safeBase = path.basename(String(fileName || ''));
  if (!UUID_AUDIO_REGEX.test(safeBase)) return null;
  const resolved = path.resolve(CHAT_AUDIO_DIR, safeBase);
  if (!resolved.startsWith(CHAT_AUDIO_DIR + path.sep)) return null;
  return resolved;
}

function safeDeleteChatAudioIfUnused(fileName: string): void {
  if (!fileName) return;
  const stillUsed = db
    .prepare('SELECT COUNT(*) AS count FROM chat_messages WHERE audio_file_name = ?')
    .get(fileName) as { count: number };
  if (stillUsed.count > 0) return;
  const resolved = resolveSafeChatAudioPath(fileName);
  if (!resolved) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function detectAudioMagic(buffer: Buffer): { ext: string; canonicalMime: string } | null {
  if (buffer.length < 12) return null;
  // WebM / Matroska EBML header
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { ext: 'webm', canonicalMime: 'audio/webm' };
  }
  // OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { ext: 'ogg', canonicalMime: 'audio/ogg' };
  }
  // MP4 / M4A ftyp box at offset 4
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { ext: 'mp4', canonicalMime: 'audio/mp4' };
  }
  // WAV RIFF...WAVE
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return { ext: 'wav', canonicalMime: 'audio/wav' };
  }
  // MP3 ID3 or MPEG frame sync
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') {
    return { ext: 'mp3', canonicalMime: 'audio/mpeg' };
  }
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    // ADTS AAC or MP3 sync bits
    if (buffer[1] === 0xf1 || buffer[1] === 0xf9) {
      return { ext: 'aac', canonicalMime: 'audio/aac' };
    }
    return { ext: 'mp3', canonicalMime: 'audio/mpeg' };
  }
  return null;
}

function saveChatAudioBuffer(
  buffer: unknown,
  mimeHeader: string | undefined
): { fileName: string; mimeType: string } | { error: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { error: 'Please record a valid voice message.' };
  }
  if (buffer.length > MAX_CHAT_AUDIO_BYTES) {
    return { error: 'Voice message must be 10 MB or smaller.' };
  }

  const baseMime = String(mimeHeader || '').split(';')[0].trim().toLowerCase();
  const magic = detectAudioMagic(buffer);
  const declared = AUDIO_MIME_TO_EXT[baseMime];
  if (!magic && !declared) {
    return { error: 'Unsupported audio format. Please record using your microphone.' };
  }
  if (!magic) {
    return { error: 'Voice message data could not be verified as a valid audio file.' };
  }

  const chosenExt = declared && declared.ext === magic.ext ? declared.ext : magic.ext;
  const canonicalMime = magic.canonicalMime;
  const fileName = `${crypto.randomUUID()}.${chosenExt}`;
  const target = resolveSafeChatAudioPath(fileName);
  if (!target) {
    return { error: 'Unable to save voice message securely.' };
  }
  fs.writeFileSync(target, buffer);
  return { fileName, mimeType: canonicalMime };
}

function streamChatAudioResponse(req: Request, res: Response, filePath: string, mimeType: string): void {
  const safeMime = AUDIO_MIME_TO_EXT[mimeType.toLowerCase()]?.canonicalMime || 'audio/webm';
  const stat = fs.statSync(filePath);
  res.setHeader('Content-Type', safeMime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end < stat.size) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on('error', () => {
          if (!res.headersSent) res.status(404).end();
          else res.end();
        });
        stream.pipe(res);
        return;
      }
    }
  }

  res.setHeader('Content-Length', String(stat.size));
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(404).json({ error: 'Voice message not found.' });
    else res.end();
  });
  stream.pipe(res);
}

function getLatestAdminChatMessageIdForStudent(studentId: number): number {
  const row = db
    .prepare("SELECT MAX(id) AS max_id FROM chat_messages WHERE student_id = ? AND sender_role = 'admin'")
    .get(studentId) as { max_id: number | null };
  return Number(row?.max_id) || 0;
}

function getLatestStudentChatMessageIdForAdmin(): number {
  const row = db
    .prepare("SELECT MAX(id) AS max_id FROM chat_messages WHERE sender_role = 'student'")
    .get() as { max_id: number | null };
  return Number(row?.max_id) || 0;
}

// Student Chat Routes (Basic & Premium — strictly isolated to their own thread with Admin "Technical Support")
app.get('/api/student/chat', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  if (req.query.markRead === '1') {
    db.prepare(
      "UPDATE chat_messages SET is_read_by_student = 1 WHERE student_id = ? AND sender_role = 'admin' AND is_read_by_student = 0"
    ).run(studentId);
  }
  res.json({
    messages: getChatMessagesForStudent(studentId),
    unreadCount: getUnreadChatCountForStudent(studentId),
    latestAdminMessageId: getLatestAdminChatMessageIdForStudent(studentId),
  });
});

app.get('/api/student/chat/unread', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  res.json({
    unreadCount: getUnreadChatCountForStudent(studentId),
    latestAdminMessageId: getLatestAdminChatMessageIdForStudent(studentId),
  });
});

app.post('/api/student/chat/messages', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (body.length < 1 || body.length > 2000) {
    res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_messages
      (student_id, sender_role, message_type, body, audio_file_name, audio_mime_type, audio_duration_seconds, is_read_by_admin, is_read_by_student, created_at)
     VALUES (?, 'student', 'text', ?, '', '', 0, 0, 1, ?)`
  ).run(studentId, body, now);
  checkpointDatabase();

  const senderRow = db.prepare('SELECT name FROM students WHERE id = ?').get(studentId) as
    | { name: string }
    | undefined;
  void sendPushToAllAdmins({
    title: senderRow?.name || 'Student Message',
    body: body.slice(0, 140),
    url: '/',
    tab: 'chat',
    tag: `wealthon-chat-student-${studentId}`,
  }).catch(() => {});

  res.status(201).json({
    messages: getChatMessagesForStudent(studentId),
    unreadCount: getUnreadChatCountForStudent(studentId),
    latestAdminMessageId: getLatestAdminChatMessageIdForStudent(studentId),
  });
});

app.post(
  '/api/student/chat/image',
  requireStudent,
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: '10mb' }),
  (req: AuthenticatedRequest, res: Response) => {
    const studentId = req.sessionUser!.userId;
    const saved = saveChatImageBuffer(req.body, req.headers['content-type']);
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    const caption = decodeCaptionHeader(req.headers['x-image-caption']);
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO chat_messages
        (student_id, sender_role, message_type, body, audio_file_name, audio_mime_type, audio_duration_seconds,
         image_file_name, image_mime_type, is_read_by_admin, is_read_by_student, created_at)
       VALUES (?, 'student', 'image', ?, '', '', 0, ?, ?, 0, 1, ?)`
    ).run(studentId, caption, saved.fileName, saved.mimeType, now);
    checkpointDatabase();

    const senderRow = db.prepare('SELECT name FROM students WHERE id = ?').get(studentId) as
      | { name: string }
      | undefined;
    void sendPushToAllAdmins({
      title: senderRow?.name || 'Student Message',
      body: caption ? `Photo: ${caption.slice(0, 120)}` : 'Sent a photo',
      url: '/?openTab=chat',
      tab: 'chat',
      tag: `wealthon-chat-student-${studentId}`,
    }).catch(() => {});

    res.status(201).json({
      messages: getChatMessagesForStudent(studentId),
      unreadCount: getUnreadChatCountForStudent(studentId),
      latestAdminMessageId: getLatestAdminChatMessageIdForStudent(studentId),
    });
  }
);

app.get('/api/student/chat/image/:id', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const messageId = parsePositiveInt(req.params.id);
  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const row = getChatMessageFileRow(messageId);
  if (!row || row.message_type !== 'image' || !row.image_file_name) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  if (row.student_id !== studentId) {
    res.status(403).json({ error: 'You do not have permission to view this photo.' });
    return;
  }
  const resolved = resolveSafeChatImagePath(row.image_file_name);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Photo file is unavailable.' });
    return;
  }
  res.setHeader('Content-Type', row.image_mime_type || 'image/jpeg');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(resolved);
});

app.post(
  '/api/student/chat/audio',
  requireStudent,
  (_req: AuthenticatedRequest, res: Response) => {
    res.status(410).json({ error: 'Voice messages have been replaced by photo uploads.' });
  }
);

app.post('/api/student/chat/mark-read', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  db.prepare(
    "UPDATE chat_messages SET is_read_by_student = 1 WHERE student_id = ? AND sender_role = 'admin' AND is_read_by_student = 0"
  ).run(studentId);
  res.json({
    unreadCount: 0,
    latestAdminMessageId: getLatestAdminChatMessageIdForStudent(studentId),
  });
});

app.get('/api/student/chat/audio/:id', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const messageId = parsePositiveInt(req.params.id);
  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const row = getChatMessageFileRow(messageId);
  if (!row || row.message_type !== 'voice' || !row.audio_file_name) {
    res.status(404).json({ error: 'Voice message not found.' });
    return;
  }
  if (row.student_id !== studentId) {
    res.status(403).json({ error: 'You do not have permission to access this voice message.' });
    return;
  }
  const resolved = resolveSafeChatAudioPath(row.audio_file_name);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Voice message audio file is unavailable.' });
    return;
  }
  streamChatAudioResponse(req, res, resolved, row.audio_mime_type || 'audio/webm');
});

// Admin Chat Routes (Separate per-student threads, Premium always pinned at TOP)
app.get('/api/admin/chat/threads', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    threads: getAdminChatThreads(),
    totalUnread: getTotalUnreadChatCountForAdmin(),
    latestStudentMessageId: getLatestStudentChatMessageIdForAdmin(),
  });
});

app.get('/api/admin/chat/threads/:studentId', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const studentId = parsePositiveInt(req.params.studentId);
  if (!studentId) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const student = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId) as { id: number } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  if (req.query.markRead === '1') {
    db.prepare(
      "UPDATE chat_messages SET is_read_by_admin = 1 WHERE student_id = ? AND sender_role = 'student' AND is_read_by_admin = 0"
    ).run(studentId);
  }
  res.json({
    messages: getChatMessagesForStudent(studentId),
    totalUnread: getTotalUnreadChatCountForAdmin(),
    latestStudentMessageId: getLatestStudentChatMessageIdForAdmin(),
  });
});

app.post('/api/admin/chat/threads/:studentId/messages', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const studentId = parsePositiveInt(req.params.studentId);
  if (!studentId) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const student = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId) as { id: number } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (body.length < 1 || body.length > 2000) {
    res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_messages
      (student_id, sender_role, message_type, body, audio_file_name, audio_mime_type, audio_duration_seconds, is_read_by_admin, is_read_by_student, created_at)
     VALUES (?, 'admin', 'text', ?, '', '', 0, 1, 0, ?)`
  ).run(studentId, body, now);
  db.prepare(
    "UPDATE chat_messages SET is_read_by_admin = 1 WHERE student_id = ? AND sender_role = 'student' AND is_read_by_admin = 0"
  ).run(studentId);
  checkpointDatabase();

  void sendPushToUser('student', studentId, {
    title: 'Chat Support',
    body: body.slice(0, 140),
    url: '/?openTab=chat',
    tab: 'chat',
    tag: 'wealthon-chat-support',
  }).catch(() => {});

  res.status(201).json({
    messages: getChatMessagesForStudent(studentId),
    threads: getAdminChatThreads(),
    totalUnread: getTotalUnreadChatCountForAdmin(),
  });
});

app.post(
  '/api/admin/chat/threads/:studentId/image',
  requireAdmin,
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: '10mb' }),
  (req: AuthenticatedRequest, res: Response) => {
    const studentId = parsePositiveInt(req.params.studentId);
    if (!studentId) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const student = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId) as { id: number } | undefined;
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    const saved = saveChatImageBuffer(req.body, req.headers['content-type']);
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    const caption = decodeCaptionHeader(req.headers['x-image-caption']);
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO chat_messages
        (student_id, sender_role, message_type, body, audio_file_name, audio_mime_type, audio_duration_seconds,
         image_file_name, image_mime_type, is_read_by_admin, is_read_by_student, created_at)
       VALUES (?, 'admin', 'image', ?, '', '', 0, ?, ?, 1, 0, ?)`
    ).run(studentId, caption, saved.fileName, saved.mimeType, now);
    db.prepare(
      "UPDATE chat_messages SET is_read_by_admin = 1 WHERE student_id = ? AND sender_role = 'student' AND is_read_by_admin = 0"
    ).run(studentId);
    checkpointDatabase();

    void sendPushToUser('student', studentId, {
      title: 'Chat Support',
      body: caption ? `Photo: ${caption.slice(0, 120)}` : 'Sent a photo',
      url: '/?openTab=chat',
      tab: 'chat',
      tag: 'wealthon-chat-support',
    }).catch(() => {});

    res.status(201).json({
      messages: getChatMessagesForStudent(studentId),
      threads: getAdminChatThreads(),
      totalUnread: getTotalUnreadChatCountForAdmin(),
    });
  }
);

app.get('/api/admin/chat/image/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const messageId = parsePositiveInt(req.params.id);
  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const row = getChatMessageFileRow(messageId);
  if (!row || row.message_type !== 'image' || !row.image_file_name) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  const resolved = resolveSafeChatImagePath(row.image_file_name);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Photo file is unavailable.' });
    return;
  }
  res.setHeader('Content-Type', row.image_mime_type || 'image/jpeg');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(resolved);
});

app.post(
  '/api/admin/chat/threads/:studentId/audio',
  requireAdmin,
  (_req: AuthenticatedRequest, res: Response) => {
    res.status(410).json({ error: 'Voice messages have been replaced by photo uploads.' });
  }
);

// Web Push Notification Routes (Public key + Student/Admin subscription management)
app.get('/api/push/public-key', (_req: Request, res: Response) => {
  res.json({ publicKey: getVapidPublicKey() });
});

app.get('/api/student/push/status', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const count = getPushSubscriptionCount('student', req.sessionUser!.userId);
  res.json({ subscribed: count > 0, subscriptionCount: count });
});

app.post('/api/student/push/subscribe', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const isInstalledApp = req.body?.installedApp === true && req.body?.deviceType === 'mobile';
  if (!isInstalledApp) {
    res.status(403).json({
      error:
        'Background phone notifications are available only inside the installed WealthOn app on your phone. Add the app to your home screen first.',
    });
    return;
  }
  const result = savePushSubscription(
    'student',
    req.sessionUser!.userId,
    req.body?.subscription,
    String(req.headers['user-agent'] || ''),
    true
  );
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, subscribed: true });
});

app.delete('/api/student/push/subscribe', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  deletePushSubscription(
    'student',
    req.sessionUser!.userId,
    typeof req.body?.endpoint === 'string' ? req.body.endpoint : ''
  );
  res.json({ ok: true });
});

app.post('/api/student/push/test', requireStudent, async (req: AuthenticatedRequest, res: Response) => {
  const result = await sendTestPushToUser('student', req.sessionUser!.userId, {
    title: 'WealthOn Alerts Active',
    body: 'Phone notifications are working! You will get alerts with sound in your phone notification bar.',
    url: '/?openTab=chat',
    tab: 'chat',
    tag: `wealthon-test-${Date.now()}`,
  });
  res.json({
    ok: result.sent > 0,
    sent: result.sent,
    message:
      result.sent > 0
        ? 'Test notification sent! Check your phone notification bar.'
        : result.failed > 0
          ? `Push delivery failed (${result.lastError || 'unknown error'}). Try turning alerts off and back on.`
          : 'No active installed phone app subscription found. Open the installed app and tap Enable Alerts first.',
  });
});

app.get('/api/admin/push/status', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const count = getPushSubscriptionCount('admin', req.sessionUser!.userId);
  res.json({ subscribed: count > 0, subscriptionCount: count });
});

app.post('/api/admin/push/subscribe', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const isInstalledApp = req.body?.installedApp === true && req.body?.deviceType === 'mobile';
  if (!isInstalledApp) {
    res.status(403).json({
      error:
        'Background phone notifications are available only inside the installed WealthOn app on your phone. Add the app to your home screen first.',
    });
    return;
  }
  const result = savePushSubscription(
    'admin',
    req.sessionUser!.userId,
    req.body?.subscription,
    String(req.headers['user-agent'] || ''),
    true
  );
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, subscribed: true });
});

app.delete('/api/admin/push/subscribe', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  deletePushSubscription(
    'admin',
    req.sessionUser!.userId,
    typeof req.body?.endpoint === 'string' ? req.body.endpoint : ''
  );
  res.json({ ok: true });
});

app.post('/api/admin/push/test', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const result = await sendTestPushToUser('admin', req.sessionUser!.userId, {
    title: 'WealthOn Admin Alerts Active',
    body: 'You will receive phone alerts whenever a student sends a message or photo.',
    url: '/?openTab=chat',
    tab: 'chat',
    tag: `wealthon-admin-test-${Date.now()}`,
  });
  res.json({
    ok: result.sent > 0,
    sent: result.sent,
    message:
      result.sent > 0
        ? 'Test notification sent! Check your phone notification bar.'
        : result.failed > 0
          ? `Push delivery failed (${result.lastError || 'unknown error'}). Try turning alerts off and back on.`
          : 'No active push subscription found on this device. Please tap Enable Alerts first.',
  });
});

app.post('/api/admin/chat/threads/:studentId/mark-read', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const studentId = parsePositiveInt(req.params.studentId);
  if (!studentId) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  db.prepare(
    "UPDATE chat_messages SET is_read_by_admin = 1 WHERE student_id = ? AND sender_role = 'student' AND is_read_by_admin = 0"
  ).run(studentId);
  res.json({
    threads: getAdminChatThreads(),
    totalUnread: getTotalUnreadChatCountForAdmin(),
  });
});

app.delete('/api/admin/chat/messages/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const messageId = parsePositiveInt(req.params.id);
  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const existing = getChatMessageFileRow(messageId);
  if (!existing) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  db.prepare('DELETE FROM chat_messages WHERE id = ?').run(messageId);
  if (existing.audio_file_name) {
    safeDeleteChatAudioIfUnused(existing.audio_file_name);
  }
  if (existing.image_file_name) {
    safeDeleteChatImageIfUnused(existing.image_file_name);
  }
  checkpointDatabase();
  res.json({
    ok: true,
    messages: getChatMessagesForStudent(existing.student_id),
    threads: getAdminChatThreads(),
    totalUnread: getTotalUnreadChatCountForAdmin(),
  });
});

app.get('/api/admin/chat/audio/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const messageId = parsePositiveInt(req.params.id);
  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }
  const row = getChatMessageFileRow(messageId);
  if (!row || row.message_type !== 'voice' || !row.audio_file_name) {
    res.status(404).json({ error: 'Voice message not found.' });
    return;
  }
  const resolved = resolveSafeChatAudioPath(row.audio_file_name);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Voice message audio file is unavailable.' });
    return;
  }
  streamChatAudioResponse(req, res, resolved, row.audio_mime_type || 'audio/webm');
});

// ==========================================
// E-BOOK STUDY (Private PDF Storage & View-Only Streaming)
// ==========================================
const UUID_PDF_REGEX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.pdf$/i;
const MAX_EBOOK_BYTES = 50 * 1024 * 1024; // 50 MB

function resolveSafeEbookPath(fileName: string): string | null {
  const safeBase = path.basename(String(fileName || ''));
  if (!UUID_PDF_REGEX.test(safeBase)) return null;
  const resolved = path.resolve(EBOOKS_DIR, safeBase);
  if (!resolved.startsWith(EBOOKS_DIR + path.sep)) return null;
  return resolved;
}

function safeDeleteEbookFileIfUnused(fileName: string): void {
  const stillUsed = db
    .prepare('SELECT COUNT(*) AS count FROM ebooks WHERE file_name = ?')
    .get(fileName) as { count: number };
  if (stillUsed.count > 0) return;
  const resolved = resolveSafeEbookPath(fileName);
  if (!resolved) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function sanitizePdfDownloadName(raw: string): string {
  const base = path.basename(raw || 'ebook.pdf').replace(/["\r\n\\/:*?<>|]+/g, ' ').trim();
  const safe = base.replace(/\s+/g, ' ').slice(0, 120) || 'ebook.pdf';
  return safe.toLowerCase().endsWith('.pdf') ? safe : `${safe}.pdf`;
}

function streamEbookPdfResponse(
  res: Response,
  filePath: string,
  downloadFileName?: string
): void {
  try {
    const stat = fs.statSync(filePath);
    res.setHeader('Content-Length', String(stat.size));
  } catch {
    res.status(404).json({ error: 'PDF file not found on server. Please ask Admin to re-upload this e-book.' });
    return;
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Accept-Ranges', 'none');
  if (downloadFileName) {
    const safeName = sanitizePdfDownloadName(downloadFileName);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
  } else {
    res.setHeader('Content-Disposition', 'inline');
  }
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(404).json({ error: 'PDF file not found on server.' });
    } else {
      res.end();
    }
  });
  stream.pipe(res);
}

// Student E-Books list (strictly published + allowed)
app.get('/api/student/ebooks', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  res.json({ ebooks: getEbooksForStudent(req.sessionUser!.userId) });
});

// Student E-Book PDF stream & download (enforces per-student visibility & logs view/download for Admin)
app.get('/api/student/ebooks/:id/file', requireStudent, (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.sessionUser!.userId;
  const ebookId = parsePositiveInt(req.params.id);
  if (!ebookId) {
    res.status(400).json({ error: 'Invalid e-book ID.' });
    return;
  }
  if (!canStudentAccessEbook(studentId, ebookId)) {
    res.status(403).json({ error: 'You do not have access to this e-book.' });
    return;
  }
  const row = getEbookFileRow(ebookId);
  if (!row) {
    res.status(404).json({ error: 'E-book not found.' });
    return;
  }
  const resolved = resolveSafeEbookPath(row.file_name);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({
      error: 'This PDF file is currently being re-uploaded by the academy admin. Please check back shortly.',
    });
    return;
  }
  const isDownload = req.query.download === '1';
  try {
    recordEbookView(ebookId, studentId, isDownload ? 'download' : 'view');
  } catch {
    // Non-fatal analytics write error — still serve the PDF
  }
  streamEbookPdfResponse(
    res,
    resolved,
    isDownload ? (row.original_name || `${row.title}.pdf`) : undefined
  );
});

// Admin E-Books list
app.get('/api/admin/ebooks', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ ebooks: getAllEbooksAdmin() });
});

// Admin-only E-Book view/download analytics
app.get('/api/admin/ebooks/views', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ summaries: getEbookViewSummariesAdmin() });
});

// Admin E-Book raw binary PDF upload
app.post(
  '/api/admin/ebooks/upload',
  requireAdmin,
  express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '50mb' }),
  (req: AuthenticatedRequest, res: Response) => {
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      res.status(400).json({ error: 'Please upload a valid PDF file.' });
      return;
    }
    if (buffer.length > MAX_EBOOK_BYTES) {
      res.status(400).json({ error: 'PDF file must be 50 MB or smaller.' });
      return;
    }
    // Verify %PDF- magic signature
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
      return;
    }

    const fileName = `${crypto.randomUUID()}.pdf`;
    const target = resolveSafeEbookPath(fileName);
    if (!target) {
      res.status(500).json({ error: 'Unable to determine secure upload path.' });
      return;
    }

    fs.writeFileSync(target, buffer);
    res.status(201).json({
      fileName,
      fileSizeBytes: buffer.length,
    });
  }
);

// Admin E-Book PDF preview stream
app.get('/api/admin/ebooks/:id/file', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const ebookId = parsePositiveInt(req.params.id);
  if (!ebookId) {
    res.status(400).json({ error: 'Invalid e-book ID.' });
    return;
  }
  const row = getEbookFileRow(ebookId);
  if (!row) {
    res.status(404).json({ error: 'E-book not found.' });
    return;
  }
  const resolved = resolveSafeEbookPath(row.file_name);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'E-book PDF file not found on server.' });
    return;
  }
  const isDownload = req.query.download === '1';
  streamEbookPdfResponse(
    res,
    resolved,
    isDownload ? (row.original_name || `${row.title}.pdf`) : undefined
  );
});

// Admin create E-Book
app.post('/api/admin/ebooks', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const categoryRaw = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  const category = categoryRaw.slice(0, 60) || 'General';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 800) : '';
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  const originalName = typeof req.body?.originalName === 'string'
    ? path.basename(req.body.originalName.trim()).slice(0, 180)
    : 'ebook.pdf';
  const pageCountRaw = Number(req.body?.pageCount);
  const pageCount = Number.isFinite(pageCountRaw) && pageCountRaw >= 0 && pageCountRaw <= 5000
    ? Math.round(pageCountRaw)
    : 0;
  const visibilityMode = req.body?.visibilityMode === 'selected' ? 'selected' : 'all';
  const isPublished = req.body?.isPublished === true;
  const allowedStudentIds = Array.isArray(req.body?.allowedStudentIds) ? req.body.allowedStudentIds : [];

  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: 'E-book title must be between 2 and 160 characters.' });
    return;
  }
  const resolved = resolveSafeEbookPath(fileName);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(400).json({ error: 'Please upload a PDF file first.' });
    return;
  }
  if (isPublished && visibilityMode === 'selected' && allowedStudentIds.length === 0) {
    res.status(400).json({ error: 'Please select at least one student or choose All Students.' });
    return;
  }

  const stat = fs.statSync(resolved);
  const maxOrderRow = db.prepare('SELECT MAX(sort_order) AS max_order FROM ebooks').get() as {
    max_order: number | null;
  };
  const sortOrder = (maxOrderRow.max_order ?? 0) + 1;
  const now = new Date().toISOString();

  const result = db
    .prepare(
      `INSERT INTO ebooks
        (title, category, description, file_name, original_name, file_size_bytes, page_count, visibility_mode, is_published, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title,
      category,
      description,
      path.basename(resolved),
      originalName || 'ebook.pdf',
      stat.size,
      pageCount,
      visibilityMode,
      isPublished ? 1 : 0,
      sortOrder,
      now,
      now
    );

  const ebookId = Number(result.lastInsertRowid);
  if (visibilityMode === 'selected') {
    setEbookAllowedStudents(ebookId, allowedStudentIds);
  }
  checkpointDatabase();

  if (isPublished) {
    const ebookPayload = {
      title: `New E-Book: ${title}`,
      body: `Open E-Book Study to read "${title}" (${category}).`,
      url: '/',
      tab: 'ebooks',
      tag: `wealthon-ebook-${ebookId}`,
    };
    if (visibilityMode === 'all') {
      void sendPushToAllApprovedStudents(ebookPayload).catch(() => {});
    } else if (allowedStudentIds.length > 0) {
      const cleanIds = allowedStudentIds
        .map((v: unknown) => parsePositiveInt(String(v)))
        .filter((v: number | null): v is number => v !== null);
      if (cleanIds.length > 0) {
        void sendPushToStudents(cleanIds, ebookPayload).catch(() => {});
      }
    }
  }

  res.status(201).json({
    id: ebookId,
    ebooks: getAllEbooksAdmin(),
    message: isPublished ? 'E-book published successfully.' : 'E-book saved as draft.',
  });
});

// Admin update E-Book metadata / optional replacement PDF
app.put('/api/admin/ebooks/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid e-book ID.' });
    return;
  }
  const existing = getEbookFileRow(id);
  if (!existing) {
    res.status(404).json({ error: 'E-book not found.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
  const categoryRaw = typeof req.body?.category === 'string' ? req.body.category.trim() : existing.category;
  const category = categoryRaw.slice(0, 60) || 'General';
  const description = typeof req.body?.description === 'string'
    ? req.body.description.trim().slice(0, 800)
    : existing.description;
  const pageCountRaw = Number(req.body?.pageCount);
  const pageCount =
    req.body?.pageCount !== undefined && Number.isFinite(pageCountRaw) && pageCountRaw >= 0 && pageCountRaw <= 5000
      ? Math.round(pageCountRaw)
      : existing.page_count;

  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: 'E-book title must be between 2 and 160 characters.' });
    return;
  }

  let nextFileName = existing.file_name;
  let nextOriginalName = existing.original_name;
  let nextFileSize = existing.file_size_bytes;
  let oldFileToDelete: string | null = null;

  if (typeof req.body?.fileName === 'string' && req.body.fileName.trim() && req.body.fileName.trim() !== existing.file_name) {
    const resolved = resolveSafeEbookPath(req.body.fileName.trim());
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(400).json({ error: 'Uploaded replacement PDF file was not found.' });
      return;
    }
    const stat = fs.statSync(resolved);
    oldFileToDelete = existing.file_name;
    nextFileName = path.basename(resolved);
    nextOriginalName = typeof req.body?.originalName === 'string'
      ? path.basename(req.body.originalName.trim()).slice(0, 180) || 'ebook.pdf'
      : 'ebook.pdf';
    nextFileSize = stat.size;
  }

  const nextVisibility =
    req.body?.visibilityMode === 'selected'
      ? 'selected'
      : req.body?.visibilityMode === 'all'
        ? 'all'
        : existing.visibility_mode;
  const nextPublished =
    typeof req.body?.isPublished === 'boolean' ? (req.body.isPublished ? 1 : 0) : existing.is_published;

  const hasAllowedUpdate = Array.isArray(req.body?.allowedStudentIds);
  if (nextPublished === 1 && nextVisibility === 'selected' && hasAllowedUpdate && req.body.allowedStudentIds.length === 0) {
    res.status(400).json({ error: 'Please select at least one student or choose All Students.' });
    return;
  }

  db.prepare(
    `UPDATE ebooks
     SET title = ?, category = ?, description = ?, file_name = ?, original_name = ?,
         file_size_bytes = ?, page_count = ?, visibility_mode = ?, is_published = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    title,
    category,
    description,
    nextFileName,
    nextOriginalName,
    nextFileSize,
    pageCount,
    nextVisibility,
    nextPublished,
    new Date().toISOString(),
    id
  );

  if (nextVisibility === 'all') {
    db.prepare('DELETE FROM ebook_students WHERE ebook_id = ?').run(id);
  } else if (hasAllowedUpdate) {
    setEbookAllowedStudents(id, req.body.allowedStudentIds);
  }

  if (oldFileToDelete) {
    safeDeleteEbookFileIfUnused(oldFileToDelete);
  }

  checkpointDatabase();
  res.json({ ebooks: getAllEbooksAdmin(), message: 'E-book updated successfully.' });
});

// Admin confirm/update E-Book audience & publish state
app.patch('/api/admin/ebooks/:id/visibility', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid e-book ID.' });
    return;
  }
  const existing = getEbookFileRow(id);
  if (!existing) {
    res.status(404).json({ error: 'E-book not found.' });
    return;
  }

  const visibilityMode = req.body?.visibilityMode === 'selected' ? 'selected' : 'all';
  const isPublished = req.body?.isPublished === true;
  const allowedStudentIds = Array.isArray(req.body?.allowedStudentIds) ? req.body.allowedStudentIds : [];

  if (isPublished && visibilityMode === 'selected' && allowedStudentIds.length === 0) {
    res.status(400).json({ error: 'Please select at least one student or choose All Students.' });
    return;
  }

  db.prepare(
    `UPDATE ebooks SET visibility_mode = ?, is_published = ?, updated_at = ? WHERE id = ?`
  ).run(visibilityMode, isPublished ? 1 : 0, new Date().toISOString(), id);

  if (visibilityMode === 'selected') {
    setEbookAllowedStudents(id, allowedStudentIds);
  } else {
    db.prepare('DELETE FROM ebook_students WHERE ebook_id = ?').run(id);
  }

  checkpointDatabase();

  if (isPublished) {
    const ebookPayload = {
      title: `New E-Book: ${existing.title}`,
      body: `Open E-Book Study to read "${existing.title}" (${existing.category}).`,
      url: '/',
      tab: 'ebooks',
      tag: `wealthon-ebook-${id}`,
    };
    if (visibilityMode === 'all') {
      void sendPushToAllApprovedStudents(ebookPayload).catch(() => {});
    } else if (allowedStudentIds.length > 0) {
      const cleanIds = allowedStudentIds
        .map((v: unknown) => parsePositiveInt(String(v)))
        .filter((v: number | null): v is number => v !== null);
      if (cleanIds.length > 0) {
        void sendPushToStudents(cleanIds, ebookPayload).catch(() => {});
      }
    }
  }

  res.json({
    ebooks: getAllEbooksAdmin(),
    message: isPublished
      ? visibilityMode === 'all'
        ? 'E-book published to all students.'
        : 'E-book published to selected student(s).'
      : 'E-book saved as draft (hidden from students).',
  });
});

// Admin delete E-Book
app.delete('/api/admin/ebooks/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid e-book ID.' });
    return;
  }
  const existing = getEbookFileRow(id);
  if (!existing) {
    res.status(404).json({ error: 'E-book not found.' });
    return;
  }
  db.prepare('DELETE FROM ebook_students WHERE ebook_id = ?').run(id);
  db.prepare('DELETE FROM ebooks WHERE id = ?').run(id);
  safeDeleteEbookFileIfUnused(existing.file_name);
  checkpointDatabase();
  res.json({ ebooks: getAllEbooksAdmin(), message: 'E-book deleted permanently.' });
});

// Quick Links Management (Admin CRUD & Click Analytics)
app.get('/api/admin/quick-links', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ links: getAllQuickLinksAdmin() });
});

app.get('/api/admin/quick-links/clicks', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ summaries: getQuickLinkClickSummariesAdmin() });
});

app.post('/api/admin/quick-links', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
  const badge = typeof req.body?.badge === 'string' ? req.body.badge.trim().slice(0, 40) : '';
  const isPublished = req.body?.isPublished !== false;

  if (title.length < 2 || title.length > 140) {
    res.status(400).json({ error: 'Link title must be between 2 and 140 characters.' });
    return;
  }
  if (description.length > 360) {
    res.status(400).json({ error: 'Description must be under 360 characters.' });
    return;
  }
  if (!isValidExternalHttpUrl(url)) {
    res.status(400).json({ error: 'Please enter a valid http:// or https:// website URL.' });
    return;
  }
  if (imageUrl && !isSafeMediaUrl(imageUrl)) {
    res.status(400).json({ error: 'Image URL must be an uploaded image or valid http(s) URL.' });
    return;
  }

  const maxOrderRow = db.prepare('SELECT MAX(sort_order) AS max_order FROM quick_links').get() as {
    max_order: number | null;
  };
  const sortOrder =
    Number.isInteger(Number(req.body?.sortOrder)) && Number(req.body?.sortOrder) > 0
      ? Number(req.body?.sortOrder)
      : (maxOrderRow.max_order ?? 0) + 1;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO quick_links (title, description, url, image_url, badge, sort_order, is_published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(title, description, url, imageUrl, badge, sortOrder, isPublished ? 1 : 0, now, now);

  checkpointDatabase();

  if (isPublished) {
    void sendPushToAllApprovedStudents({
      title: `New Resource: ${title}`,
      body: description ? description.slice(0, 140) : 'A new quick link has been added to your portal.',
      url: '/?openTab=quick-links',
      tab: 'quick-links',
      tag: 'wealthon-quick-link',
    }).catch(() => {});
  }

  res.status(201).json({ links: getAllQuickLinksAdmin(), message: 'Quick link added.' });
});

app.put('/api/admin/quick-links/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid quick link ID.' });
    return;
  }
  const existing = db
    .prepare(
      'SELECT id, title, description, url, image_url, badge, sort_order, is_published FROM quick_links WHERE id = ?'
    )
    .get(id) as
    | {
        id: number;
        title: string;
        description: string;
        url: string;
        image_url: string;
        badge: string;
        sort_order: number;
        is_published: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Quick link not found.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim() : existing.description;
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : existing.url;
  const imageUrl =
    typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : existing.image_url;
  const badge =
    typeof req.body?.badge === 'string' ? req.body.badge.trim().slice(0, 40) : existing.badge;
  const sortOrder =
    Number.isInteger(Number(req.body?.sortOrder)) && Number(req.body?.sortOrder) > 0
      ? Number(req.body?.sortOrder)
      : existing.sort_order;
  const isPublished =
    typeof req.body?.isPublished === 'boolean' ? (req.body.isPublished ? 1 : 0) : existing.is_published;

  if (title.length < 2 || title.length > 140) {
    res.status(400).json({ error: 'Link title must be between 2 and 140 characters.' });
    return;
  }
  if (description.length > 360) {
    res.status(400).json({ error: 'Description must be under 360 characters.' });
    return;
  }
  if (!isValidExternalHttpUrl(url)) {
    res.status(400).json({ error: 'Please enter a valid http:// or https:// website URL.' });
    return;
  }
  if (imageUrl && !isSafeMediaUrl(imageUrl)) {
    res.status(400).json({ error: 'Image URL must be an uploaded image or valid http(s) URL.' });
    return;
  }

  db.prepare(
    `UPDATE quick_links
     SET title = ?, description = ?, url = ?, image_url = ?, badge = ?, sort_order = ?, is_published = ?, updated_at = ?
     WHERE id = ?`
  ).run(title, description, url, imageUrl, badge, sortOrder, isPublished, new Date().toISOString(), id);

  checkpointDatabase();
  res.json({ links: getAllQuickLinksAdmin(), message: 'Quick link updated.' });
});

app.delete('/api/admin/quick-links/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid quick link ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM quick_links WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Quick link not found.' });
    return;
  }
  checkpointDatabase();
  res.json({ links: getAllQuickLinksAdmin(), message: 'Quick link deleted.' });
});

// Course Management — Courses, Modules & Lessons
app.get('/api/admin/courses', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.post('/api/admin/courses', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const badge = typeof req.body?.badge === 'string' ? req.body.badge.trim().slice(0, 40) : '';
  const thumbnailUrl = typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl.trim() : '';
  const isPublished = req.body?.isPublished !== false;

  if (title.length < 2 || title.length > 180) {
    res.status(400).json({ error: 'Course title must be 2 to 180 characters.' });
    return;
  }
  if (thumbnailUrl && !isSafeMediaUrl(thumbnailUrl)) {
    res.status(400).json({ error: 'Course cover URL must be an uploaded image or valid http(s) URL.' });
    return;
  }

  const maxOrderRow = db.prepare('SELECT MAX(sort_order) AS max_order FROM courses').get() as {
    max_order: number | null;
  };
  const sortOrder =
    Number.isInteger(Number(req.body?.sortOrder)) && Number(req.body?.sortOrder) > 0
      ? Number(req.body.sortOrder)
      : (maxOrderRow.max_order ?? 0) + 1;

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO courses (title, description, thumbnail_url, badge, sort_order, is_published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(title, description.slice(0, 1200), thumbnailUrl, badge, sortOrder, isPublished ? 1 : 0, now, now);

  checkpointDatabase();

  if (isPublished) {
    void sendPushToAllApprovedStudents({
      title: `New Course Added: ${title}`,
      body: description ? description.slice(0, 140) : 'Open your student portal to explore the new course.',
      url: '/?openTab=dashboard',
      tab: 'dashboard',
      tag: `wealthon-course-${Number(result.lastInsertRowid)}`,
    }).catch(() => {});
  }

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    courses: getAdminCourses(),
    modules: getAdminModules(),
  });
});

app.put('/api/admin/courses/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid course ID.' });
    return;
  }
  const existing = db
    .prepare(
      'SELECT id, title, description, thumbnail_url, badge, sort_order, is_published FROM courses WHERE id = ?'
    )
    .get(id) as
    | {
        id: number;
        title: string;
        description: string;
        thumbnail_url: string;
        badge: string;
        sort_order: number;
        is_published: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Course not found.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim() : existing.description;
  const badge =
    typeof req.body?.badge === 'string' ? req.body.badge.trim().slice(0, 40) : existing.badge;
  const thumbnailUrl =
    typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl.trim() : existing.thumbnail_url;
  const sortOrder =
    req.body?.sortOrder !== undefined && Number.isInteger(Number(req.body.sortOrder))
      ? Math.max(1, Number(req.body.sortOrder))
      : existing.sort_order;
  const isPublished =
    typeof req.body?.isPublished === 'boolean' ? (req.body.isPublished ? 1 : 0) : existing.is_published;

  if (title.length < 2 || title.length > 180) {
    res.status(400).json({ error: 'Course title must be 2 to 180 characters.' });
    return;
  }
  if (thumbnailUrl && !isSafeMediaUrl(thumbnailUrl)) {
    res.status(400).json({ error: 'Course cover URL must be an uploaded image or valid http(s) URL.' });
    return;
  }

  db.prepare(
    `UPDATE courses
     SET title = ?, description = ?, thumbnail_url = ?, badge = ?, sort_order = ?, is_published = ?, updated_at = ?
     WHERE id = ?`
  ).run(title, description.slice(0, 1200), thumbnailUrl, badge, sortOrder, isPublished, new Date().toISOString(), id);

  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.delete('/api/admin/courses/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid course ID.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM courses WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Course not found.' });
    return;
  }
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM modules WHERE course_id = ?').run(id);
    db.prepare('DELETE FROM student_courses WHERE course_id = ?').run(id);
    db.prepare('DELETE FROM courses WHERE id = ?').run(id);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.get('/api/admin/course', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const courseId = req.query.courseId ? parsePositiveInt(req.query.courseId) ?? undefined : undefined;
  res.json({ courses: getAdminCourses(), modules: getAdminModules(courseId) });
});

app.post('/api/admin/modules', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const isPublished = req.body?.isPublished !== false;

  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: 'Module title must be 2 to 160 characters.' });
    return;
  }

  let courseId = req.body?.courseId !== undefined ? parsePositiveInt(req.body.courseId) : null;
  if (!courseId) {
    const firstCourse = db
      .prepare('SELECT id FROM courses ORDER BY sort_order ASC, id ASC LIMIT 1')
      .get() as { id: number } | undefined;
    courseId = firstCourse?.id ?? null;
  } else {
    const courseExists = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId) as
      | { id: number }
      | undefined;
    if (!courseExists) {
      res.status(404).json({ error: 'Selected course not found.' });
      return;
    }
  }

  const maxOrderRow = courseId
    ? (db.prepare('SELECT MAX(sort_order) AS max_order FROM modules WHERE course_id = ?').get(courseId) as {
        max_order: number | null;
      })
    : (db.prepare('SELECT MAX(sort_order) AS max_order FROM modules').get() as {
        max_order: number | null;
      });
  const sortOrder = Number.isInteger(Number(req.body?.sortOrder)) && Number(req.body?.sortOrder) > 0
    ? Number(req.body.sortOrder)
    : (maxOrderRow.max_order ?? 0) + 1;

  const now = new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO modules (course_id, title, description, sort_order, is_published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(courseId, title, description.slice(0, 800), sortOrder, isPublished ? 1 : 0, now, now);

  checkpointDatabase();
  res.status(201).json({
    id: Number(result.lastInsertRowid),
    courses: getAdminCourses(),
    modules: getAdminModules(),
  });
});

app.put('/api/admin/modules/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid module ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, course_id, title, description, sort_order, is_published FROM modules WHERE id = ?')
    .get(id) as
    | {
        id: number;
        course_id: number | null;
        title: string;
        description: string;
        sort_order: number;
        is_published: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Module not found.' });
    return;
  }

  let courseId = existing.course_id;
  if (req.body?.courseId !== undefined) {
    const parsedCourseId = parsePositiveInt(req.body.courseId);
    if (!parsedCourseId) {
      res.status(400).json({ error: 'Invalid course ID.' });
      return;
    }
    const courseExists = db.prepare('SELECT id FROM courses WHERE id = ?').get(parsedCourseId) as
      | { id: number }
      | undefined;
    if (!courseExists) {
      res.status(404).json({ error: 'Selected course not found.' });
      return;
    }
    courseId = parsedCourseId;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : existing.description;
  const sortOrder =
    req.body?.sortOrder !== undefined && Number.isInteger(Number(req.body.sortOrder))
      ? Math.max(1, Number(req.body.sortOrder))
      : existing.sort_order;
  const isPublished =
    typeof req.body?.isPublished === 'boolean' ? (req.body.isPublished ? 1 : 0) : existing.is_published;

  if (title.length < 2 || title.length > 160) {
    res.status(400).json({ error: 'Module title must be 2 to 160 characters.' });
    return;
  }

  db.prepare(
    'UPDATE modules SET course_id = ?, title = ?, description = ?, sort_order = ?, is_published = ?, updated_at = ? WHERE id = ?'
  ).run(courseId, title, description.slice(0, 800), sortOrder, isPublished, new Date().toISOString(), id);

  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.delete('/api/admin/modules/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid module ID.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM modules WHERE id = ?').get(id) as
    | { id: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Module not found.' });
    return;
  }
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(
      'DELETE FROM watch_segments WHERE lesson_id IN (SELECT id FROM lessons WHERE module_id = ?)'
    ).run(id);
    db.prepare(
      'DELETE FROM lesson_progress WHERE lesson_id IN (SELECT id FROM lessons WHERE module_id = ?)'
    ).run(id);
    db.prepare('DELETE FROM lessons WHERE module_id = ?').run(id);
    db.prepare('DELETE FROM modules WHERE id = ?').run(id);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.post('/api/admin/lessons', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const moduleId = parsePositiveInt(req.body?.moduleId);
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const youtubeUrl = typeof req.body?.youtubeUrl === 'string' ? req.body.youtubeUrl.trim() : '';
  const thumbnailUrl = typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl.trim() : '';
  const isPublished = req.body?.isPublished !== false;
  const durationSecondsRaw = Number(req.body?.durationSeconds);
  const durationSeconds =
    Number.isFinite(durationSecondsRaw) && durationSecondsRaw >= 0 && durationSecondsRaw <= 36000
      ? Math.round(durationSecondsRaw)
      : 0;

  if (!moduleId) {
    res.status(400).json({ error: 'Please select a valid module.' });
    return;
  }
  const modExists = db.prepare('SELECT id FROM modules WHERE id = ?').get(moduleId) as { id: number } | undefined;
  if (!modExists) {
    res.status(404).json({ error: 'Selected module not found.' });
    return;
  }
  if (title.length < 2 || title.length > 180) {
    res.status(400).json({ error: 'Lesson title must be 2 to 180 characters.' });
    return;
  }

  const parsedVideo = parseVideoSource(youtubeUrl);
  if (!parsedVideo) {
    res.status(400).json({
      error: 'Please enter a valid YouTube video URL or Google Drive video share link.',
    });
    return;
  }
  if (!isSafeMediaUrl(thumbnailUrl)) {
    res.status(400).json({ error: 'Thumbnail URL must use http, https, or an uploaded academy image path.' });
    return;
  }

  const maxOrderRow = db
    .prepare('SELECT MAX(sort_order) AS max_order FROM lessons WHERE module_id = ?')
    .get(moduleId) as { max_order: number | null };
  const sortOrder =
    req.body?.sortOrder !== undefined && Number.isInteger(Number(req.body.sortOrder))
      ? Math.max(1, Number(req.body.sortOrder))
      : (maxOrderRow.max_order ?? 0) + 1;

  const finalThumb = thumbnailUrl || defaultYouTubeThumbnail(parsedVideo.storedId);
  const now = new Date().toISOString();

  const result = db
    .prepare(
      `INSERT INTO lessons
        (module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      moduleId,
      title,
      description.slice(0, 1500),
      parsedVideo.canonicalUrl,
      parsedVideo.storedId,
      finalThumb,
      durationSeconds,
      sortOrder,
      isPublished ? 1 : 0,
      now,
      now
    );

  checkpointDatabase();

  if (isPublished) {
    const modMeta = db
      .prepare(
        `SELECT m.course_id, c.title AS course_title
         FROM modules m
         LEFT JOIN courses c ON c.id = m.course_id
         WHERE m.id = ?`
      )
      .get(moduleId) as { course_id: number | null; course_title?: string } | undefined;
    const payload = {
      title: `New Class: ${title}`,
      body: modMeta?.course_title
        ? `Added to ${modMeta.course_title}. Tap to start watching!`
        : 'A new recorded class is now available in your portal.',
      url: '/?openTab=dashboard',
      tab: 'dashboard',
      tag: `wealthon-lesson-${Number(result.lastInsertRowid)}`,
    };
    if (modMeta?.course_id) {
      void sendPushToCourseEnrolledStudents(modMeta.course_id, payload).catch(() => {});
    } else {
      void sendPushToAllApprovedStudents(payload).catch(() => {});
    }
  }

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    courses: getAdminCourses(),
    modules: getAdminModules(),
  });
});

app.put('/api/admin/lessons/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid lesson ID.' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT id, module_id, title, description, youtube_url, youtube_video_id, thumbnail_url, duration_seconds, sort_order, is_published
       FROM lessons WHERE id = ?`
    )
    .get(id) as
    | {
        id: number;
        module_id: number;
        title: string;
        description: string;
        youtube_url: string;
        youtube_video_id: string;
        thumbnail_url: string;
        duration_seconds: number;
        sort_order: number;
        is_published: number;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }

  const moduleId =
    req.body?.moduleId !== undefined ? parsePositiveInt(req.body.moduleId) ?? existing.module_id : existing.module_id;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : existing.description;
  const rawYt = typeof req.body?.youtubeUrl === 'string' ? req.body.youtubeUrl.trim() : existing.youtube_url;
  const parsedVideo = parseVideoSource(rawYt);
  if (!parsedVideo) {
    res.status(400).json({
      error: 'Please provide a valid YouTube video URL or Google Drive video share link.',
    });
    return;
  }

  const rawThumb =
    typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl.trim() : existing.thumbnail_url;
  if (!isSafeMediaUrl(rawThumb)) {
    res.status(400).json({ error: 'Invalid thumbnail URL.' });
    return;
  }

  const durRaw = Number(req.body?.durationSeconds);
  const durationSeconds =
    req.body?.durationSeconds !== undefined && Number.isFinite(durRaw) && durRaw >= 0 && durRaw <= 36000
      ? Math.round(durRaw)
      : existing.duration_seconds;

  const sortOrder =
    req.body?.sortOrder !== undefined && Number.isInteger(Number(req.body.sortOrder))
      ? Math.max(1, Number(req.body.sortOrder))
      : existing.sort_order;

  const isPublished =
    typeof req.body?.isPublished === 'boolean' ? (req.body.isPublished ? 1 : 0) : existing.is_published;

  db.prepare(
    `UPDATE lessons
     SET module_id = ?, title = ?, description = ?, youtube_url = ?, youtube_video_id = ?,
         thumbnail_url = ?, duration_seconds = ?, sort_order = ?, is_published = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    moduleId,
    title.slice(0, 180),
    description.slice(0, 1500),
    parsedVideo.canonicalUrl,
    parsedVideo.storedId,
    rawThumb || defaultYouTubeThumbnail(parsedVideo.storedId),
    durationSeconds,
    sortOrder,
    isPublished,
    new Date().toISOString(),
    id
  );

  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.post('/api/admin/lessons/reorder', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const lessonId = parsePositiveInt(req.body?.lessonId);
  const direction = req.body?.direction;
  if (!lessonId || (direction !== 'up' && direction !== 'down')) {
    res.status(400).json({ error: 'Invalid reorder request.' });
    return;
  }

  const current = db
    .prepare('SELECT id, module_id, sort_order FROM lessons WHERE id = ?')
    .get(lessonId) as { id: number; module_id: number; sort_order: number } | undefined;
  if (!current) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }

  const siblings = db
    .prepare('SELECT id, sort_order FROM lessons WHERE module_id = ? ORDER BY sort_order ASC, id ASC')
    .all(current.module_id) as unknown as Array<{ id: number; sort_order: number }>;

  const idx = siblings.findIndex((s) => s.id === lessonId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx >= 0 && swapIdx >= 0 && swapIdx < siblings.length) {
    const temp = siblings[idx];
    siblings[idx] = siblings[swapIdx];
    siblings[swapIdx] = temp;
    const upd = db.prepare('UPDATE lessons SET sort_order = ?, updated_at = ? WHERE id = ?');
    const now = new Date().toISOString();
    siblings.forEach((s, i) => upd.run(i + 1, now, s.id));
  }

  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.delete('/api/admin/lessons/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid lesson ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM lessons WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }
  checkpointDatabase();
  res.json({ courses: getAdminCourses(), modules: getAdminModules() });
});

app.post('/api/admin/upload-thumbnail', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Please upload a valid PNG, JPEG, or WebP image file.' });
    return;
  }

  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Thumbnail image must be smaller than 2 MB.' });
    return;
  }

  // Basic magic byte verification
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isPng && !isJpg && !isWebp) {
    res.status(400).json({ error: 'Uploaded file content does not match a valid image format.' });
    return;
  }

  const verifiedExt = isPng ? 'png' : isWebp ? 'webp' : 'jpg';
  const filename = `${crypto.randomUUID()}.${verifiedExt}`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(403).json({ error: 'Invalid upload destination.' });
    return;
  }

  fs.writeFileSync(target, buffer);
  res.status(201).json({ url: `/uploads/thumbnails/${filename}`, ext });
});

// Admin Account & Academy Settings
app.get('/api/admin/settings', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const admin = db
    .prepare('SELECT id, admin_id, updated_at FROM admin_accounts WHERE id = ?')
    .get(req.sessionUser!.userId) as { id: number; admin_id: string; updated_at: string } | undefined;
  res.json({
    academy: getAcademySettings(),
    admin: admin ? { id: admin.id, adminId: admin.admin_id, updatedAt: admin.updated_at } : null,
  });
});

app.put('/api/admin/settings/academy', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const allowedKeys = [
    'academyName',
    'courseName',
    'tagline',
    'supportEmail',
    'supportPhone',
    'courseOverview',
    'announcement',
  ] as const;

  const now = new Date().toISOString();
  const upsert = db.prepare(
    `INSERT INTO academy_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  );

  for (const key of allowedKeys) {
    if (typeof req.body?.[key] === 'string') {
      upsert.run(key, req.body[key].trim().slice(0, 1200), now);
    }
  }

  checkpointDatabase();
  res.json({ academy: getAcademySettings(), message: 'Academy information updated successfully.' });
});

app.post('/api/admin/settings/password', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const newAdminId = typeof req.body?.newAdminId === 'string' ? req.body.newAdminId.trim() : '';

  if (newPassword && (newPassword.length < 8 || newPassword.length > 128)) {
    res.status(400).json({ error: 'New admin password must be at least 8 characters long.' });
    return;
  }

  const admin = db
    .prepare('SELECT id, admin_id, password_hash, password_salt FROM admin_accounts WHERE id = ?')
    .get(req.sessionUser!.userId) as
    | { id: number; admin_id: string; password_hash: string; password_salt: string }
    | undefined;

  if (!admin || !verifyPassword(currentPassword, admin.password_hash, admin.password_salt)) {
    res.status(401).json({ error: 'Current admin password is incorrect.' });
    return;
  }

  const finalAdminId = newAdminId.length >= 4 && newAdminId.length <= 64 ? newAdminId : admin.admin_id;
  const now = new Date().toISOString();

  if (newPassword) {
    const { hash, salt } = hashPassword(newPassword);
    db.prepare(
      'UPDATE admin_accounts SET admin_id = ?, password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?'
    ).run(finalAdminId, hash, salt, now, admin.id);
  } else {
    db.prepare('UPDATE admin_accounts SET admin_id = ?, updated_at = ? WHERE id = ?').run(
      finalAdminId,
      now,
      admin.id
    );
  }

  checkpointDatabase();
  res.json({
    admin: { id: admin.id, adminId: finalAdminId, updatedAt: now },
    message: 'Admin account credentials updated securely.',
  });
});

// Admin Data Backup & Restore (explicit admin permission required for restore)
app.get('/api/admin/backup', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  checkpointDatabase();
  const backup = exportDatabaseBackup();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const dateStamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="wealthon-backup-${dateStamp}.json"`);
  res.send(JSON.stringify(backup, null, 2));
});

app.post(
  '/api/admin/restore',
  express.json({ limit: '10mb' }),
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (req.body?.confirmRestore !== true) {
      res.status(400).json({ error: 'Explicit admin confirmation is required to restore a backup.' });
      return;
    }
    const backup = req.body?.backup;
    if (!backup || typeof backup !== 'object') {
      res.status(400).json({ error: 'Please select a valid WealthOn backup JSON file.' });
      return;
    }
    try {
      const counts = restoreDatabaseBackup(backup);
      checkpointDatabase();
      res.json({
        ok: true,
        counts,
        message: `Backup restored: ${counts.students} students, ${counts.modules} modules, ${counts.lessons} lessons, and ${counts.notices} notices.`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to restore backup file.',
      });
    }
  }
);

app.use(createVideoConferenceRouter({ lookupSession, isValidCookieCsrf }));
app.use(createCertificateRouter({ lookupSession, isValidCookieCsrf }));

// ==========================================
// VITE MIDDLEWARE (DEV) / STATIC SERVE (PROD)
// ==========================================

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // In Vite 8 middleware mode with hmr/ws disabled, /@vite/client still dials port 24678.
    // Skip only that dead WebSocket handshake while keeping CSS/module helpers intact.
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'await wsTransport.connect(handlers);',
            '/* HMR disabled in preview */ return;'
          )
          .replace(
            'ws.send(JSON.stringify(data));',
            'ws?.send(JSON.stringify(data));'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const imagesDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    app.use('/src/assets/images', express.static(imagesDir, { fallthrough: true }));
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`WealthOn Trading Academy server running on http://localhost:${PORT}`);
    startInactivityReminderScheduler((studentId) => {
      const dash = buildStudentDashboard(studentId);
      return dash ? Number(dash.overallProgressPercentage) || 0 : 100;
    });
    startVideoBookingReminderScheduler();
  });

  const handleShutdown = () => {
    checkpointDatabase();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
