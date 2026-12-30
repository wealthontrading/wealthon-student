import crypto from 'node:crypto';
import type {
  IceServerConfig,
  MentorAccountRecord,
  MentorPublicProfile,
  VideoCallRoomAccess,
  VideoSlotItem,
  VideoSlotStatus,
} from '../shared/types.js';
import { hashPassword, hashToken, verifyPassword } from './auth.js';
import { db } from './db.js';
import { sendPushToAllAdmins, sendPushToUser } from './push.js';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const MENTOR_SESSION_COOKIE_NAME = 'wealthon_mentor_session';
export const MENTOR_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function initVideoConferenceTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mentors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mentor_id TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      specialty TEXT NOT NULL DEFAULT 'Trading Mentor',
      bio TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mentor_sessions (
      token_hash TEXT PRIMARY KEY,
      mentor_db_id INTEGER NOT NULL REFERENCES mentors(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mentor_free_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mentor_db_id INTEGER NOT NULL REFERENCES mentors(id) ON DELETE CASCADE,
      slot_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      start_at_utc TEXT NOT NULL,
      end_at_utc TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'booked', 'confirmed', 'completed', 'cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS video_bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot_id INTEGER NOT NULL UNIQUE REFERENCES mentor_free_slots(id) ON DELETE CASCADE,
      mentor_db_id INTEGER NOT NULL REFERENCES mentors(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      room_code TEXT NOT NULL UNIQUE,
      topic TEXT NOT NULL DEFAULT 'One-on-One Video Conference',
      notes TEXT NOT NULL DEFAULT '',
      mentor_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'booked'
        CHECK (status IN ('booked', 'confirmed', 'completed', 'cancelled')),
      booked_at TEXT NOT NULL,
      confirmed_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mentor_free_slots_mentor_date
      ON mentor_free_slots(mentor_db_id, slot_date, start_time);
    CREATE INDEX IF NOT EXISTS idx_mentor_free_slots_status_start
      ON mentor_free_slots(status, start_at_utc);
    CREATE INDEX IF NOT EXISTS idx_video_bookings_student
      ON video_bookings(student_id, booked_at DESC);
    CREATE INDEX IF NOT EXISTS idx_video_bookings_mentor
      ON video_bookings(mentor_db_id, booked_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mentor_active_slot_unique
      ON mentor_free_slots(mentor_db_id, slot_date, start_time, end_time)
      WHERE status IN ('available', 'booked', 'confirmed');
  `);

  // Ensure last_reminder_push_at exists on existing databases
  try {
    const cols = db.prepare("PRAGMA table_info('video_bookings')").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'last_reminder_push_at')) {
      db.exec('ALTER TABLE video_bookings ADD COLUMN last_reminder_push_at TEXT;');
    }
  } catch {
    // Non-fatal migration check
  }
}

function getTzParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function wallTimeToUtcDate(slotDate: string, hhmm: string, timeZone = DEFAULT_TIMEZONE): Date {
  const tz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const [y, m, d] = slotDate.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const naiveUtcMs = Date.UTC(y, m - 1, d, h, min, 0, 0);
  let guessMs = naiveUtcMs;
  for (let i = 0; i < 2; i += 1) {
    const parts = getTzParts(new Date(guessMs), tz);
    const asUtcMs = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0
    );
    const offsetMs = asUtcMs - guessMs;
    guessMs = naiveUtcMs - offsetMs;
  }
  return new Date(guessMs);
}

export function isValidDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeStr(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function formatSlotTime12(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':').map(Number);
  const period = hRaw >= 12 ? 'PM' : 'AM';
  const h = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h}:${String(mRaw).padStart(2, '0')} ${period}`;
}

// ==========================================
// ICE SERVER CONFIG (STUN + Optional TURN)
// ==========================================

export function getIceServersConfig(): IceServerConfig[] {
  const servers: IceServerConfig[] = [];

  // Prefer user-configured TURN relay first if provided in environment
  const turnUrl = (process.env.TURN_URL || '').trim();
  const turnUser = (process.env.TURN_USERNAME || '').trim();
  const turnCred = (process.env.TURN_CREDENTIAL || '').trim();
  if (turnUrl) {
    const entry: IceServerConfig = {
      urls: turnUrl
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean),
    };
    if (turnUser) entry.username = turnUser;
    if (turnCred) entry.credential = turnCred;
    servers.push(entry);
  }

  // Multiple reliable public STUN servers across Google, Cloudflare, and Twilio
  servers.push(
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' }
  );

  return servers;
}

// ==========================================
// SHORT-LIVED ROOM-SCOPED SIGNALING TOKEN (FOR IFRAME / SAFARI SSE & POLLING)
// ==========================================

const SIGNALING_SECRET =
  (process.env.VC_SIGNALING_SECRET || process.env.SESSION_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

export interface SignalingTokenPayload {
  roomCode: string;
  role: 'student' | 'mentor' | 'admin';
  userId: number;
  displayName: string;
  exp: number;
}

export function createSignalingToken(payload: Omit<SignalingTokenPayload, 'exp'>): string {
  const full: SignalingTokenPayload = {
    ...payload,
    exp: Date.now() + 4 * 60 * 60 * 1000, // 4 hours
  };
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNALING_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignalingToken(
  token: string | undefined,
  expectedRoomCode: string
): SignalingTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SIGNALING_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignalingTokenPayload;
    if (!data || data.roomCode !== expectedRoomCode) return null;
    if (typeof data.exp !== 'number' || data.exp <= Date.now()) return null;
    if (!['student', 'mentor', 'admin'].includes(data.role)) return null;
    return data;
  } catch {
    return null;
  }
}

// ==========================================
// MENTOR COOKIE & SESSION HELPERS
// ==========================================

export function parseMentorSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== MENTOR_SESSION_COOKIE_NAME) continue;
    try {
      const value = decodeURIComponent(part.slice(eqIdx + 1).trim());
      return value.length >= 20 ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function buildMentorSessionCookieHeader(rawToken: string, maxAgeSeconds: number): string {
  return `${MENTOR_SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}

export function buildClearMentorSessionCookieHeader(): string {
  return `${MENTOR_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
}

export interface MentorRow {
  id: number;
  mentor_id: string;
  name: string;
  email: string;
  specialty: string;
  bio: string;
  password_hash: string;
  password_salt: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function mapMentorAccount(row: MentorRow): MentorAccountRecord {
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total_slots,
         SUM(CASE WHEN status = 'available' AND end_at_utc > ? THEN 1 ELSE 0 END) AS available_slots,
         SUM(CASE WHEN status = 'booked' THEN 1 ELSE 0 END) AS pending_bookings,
         SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_bookings
       FROM mentor_free_slots
       WHERE mentor_db_id = ?`
    )
    .get(new Date().toISOString(), row.id) as {
    total_slots: number | null;
    available_slots: number | null;
    pending_bookings: number | null;
    confirmed_bookings: number | null;
  };

  return {
    id: String(row.id),
    mentorId: row.mentor_id,
    name: row.name,
    email: row.email || '',
    specialty: row.specialty || 'Trading Mentor',
    bio: row.bio || '',
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    totalSlots: Number(counts?.total_slots || 0),
    availableSlots: Number(counts?.available_slots || 0),
    pendingBookings: Number(counts?.pending_bookings || 0),
    confirmedBookings: Number(counts?.confirmed_bookings || 0),
  };
}

export function mapMentorPublic(row: MentorRow): MentorPublicProfile {
  return {
    id: String(row.id),
    mentorId: row.mentor_id,
    name: row.name,
    specialty: row.specialty || 'Trading Mentor',
    bio: row.bio || '',
    isActive: Boolean(row.is_active),
  };
}

export function authenticateMentor(mentorIdInput: string, password: string): {
  mentor: MentorAccountRecord;
  rawToken: string;
  maxAgeSeconds: number;
} | null {
  const cleanId = mentorIdInput.trim();
  if (!cleanId || !password) return null;
  const row = db
    .prepare('SELECT * FROM mentors WHERE mentor_id = ? COLLATE NOCASE')
    .get(cleanId) as unknown as MentorRow | undefined;
  if (!row || !row.is_active) return null;
  if (!verifyPassword(password, row.password_hash, row.password_salt)) return null;

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const sessionId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + MENTOR_SESSION_TTL_MS).toISOString();

  db.prepare(
    `INSERT INTO mentor_sessions (token_hash, mentor_db_id, session_id, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, row.id, sessionId, nowIso, nowIso, expiresAt);

  return {
    mentor: mapMentorAccount(row),
    rawToken,
    maxAgeSeconds: Math.floor(MENTOR_SESSION_TTL_MS / 1000),
  };
}

export function lookupMentorSession(cookieHeader: string | undefined): {
  mentor: MentorRow;
  tokenHash: string;
} | null {
  const rawToken = parseMentorSessionCookie(cookieHeader);
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT ms.token_hash, ms.expires_at, ms.last_seen_at, m.*
       FROM mentor_sessions ms
       INNER JOIN mentors m ON m.id = ms.mentor_db_id
       WHERE ms.token_hash = ?`
    )
    .get(tokenHash) as unknown as (MentorRow & { expires_at: string; last_seen_at: string }) | undefined;

  if (!row) return null;
  const nowMs = Date.now();
  if (new Date(row.expires_at).getTime() <= nowMs || !row.is_active) {
    db.prepare('DELETE FROM mentor_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (!lastSeenMs || nowMs - lastSeenMs > 20_000) {
    db.prepare('UPDATE mentor_sessions SET last_seen_at = ? WHERE token_hash = ?').run(
      new Date(nowMs).toISOString(),
      tokenHash
    );
  }
  return { mentor: row, tokenHash };
}

export function deleteMentorSession(cookieHeader: string | undefined): void {
  const rawToken = parseMentorSessionCookie(cookieHeader);
  if (!rawToken) return;
  db.prepare('DELETE FROM mentor_sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

// ==========================================
// ADMIN-ONLY MENTOR MANAGEMENT
// ==========================================

export function listMentorsAdmin(): MentorAccountRecord[] {
  const rows = db
    .prepare('SELECT * FROM mentors ORDER BY is_active DESC, name ASC, id ASC')
    .all() as unknown as MentorRow[];
  return rows.map(mapMentorAccount);
}

export function listActiveMentorsPublic(): MentorPublicProfile[] {
  const rows = db
    .prepare('SELECT * FROM mentors WHERE is_active = 1 ORDER BY name ASC, id ASC')
    .all() as unknown as MentorRow[];
  return rows.map(mapMentorPublic);
}

export function createMentorAdmin(input: {
  mentorId: string;
  name: string;
  email?: string;
  specialty?: string;
  bio?: string;
  password: string;
}): MentorAccountRecord {
  const mentorId = String(input.mentorId || '').trim();
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const specialty = String(input.specialty || 'Trading Mentor').trim().slice(0, 120);
  const bio = String(input.bio || '').trim().slice(0, 500);
  const password = String(input.password || '');

  if (mentorId.length < 3 || mentorId.length > 48 || !/^[a-zA-Z0-9._-]+$/.test(mentorId)) {
    throw new Error('Mentor ID must be 3-48 characters using letters, numbers, dots, underscores, or hyphens.');
  }
  if (name.length < 2 || name.length > 100) {
    throw new Error('Mentor name must be 2-100 characters.');
  }
  if (password.length < 6) {
    throw new Error('Mentor password must be at least 6 characters.');
  }

  const existing = db
    .prepare('SELECT id FROM mentors WHERE mentor_id = ? COLLATE NOCASE')
    .get(mentorId) as { id: number } | undefined;
  if (existing) {
    throw new Error('That Mentor ID is already in use. Please choose another ID.');
  }

  const { hash, salt } = hashPassword(password);
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO mentors (mentor_id, name, email, specialty, bio, password_hash, password_salt, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(mentorId, name, email, specialty, bio, hash, salt, nowIso, nowIso);

  const created = db
    .prepare('SELECT * FROM mentors WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as MentorRow;
  return mapMentorAccount(created);
}

export function updateMentorAdmin(
  mentorDbId: number,
  input: {
    name?: string;
    email?: string;
    specialty?: string;
    bio?: string;
    isActive?: boolean;
    newPassword?: string;
  }
): MentorAccountRecord {
  const existing = db
    .prepare('SELECT * FROM mentors WHERE id = ?')
    .get(mentorDbId) as unknown as MentorRow | undefined;
  if (!existing) throw new Error('Mentor account not found.');

  const name = input.name !== undefined ? String(input.name).trim() : existing.name;
  const email = input.email !== undefined ? String(input.email).trim().toLowerCase() : existing.email;
  const specialty = input.specialty !== undefined ? String(input.specialty).trim().slice(0, 120) : existing.specialty;
  const bio = input.bio !== undefined ? String(input.bio).trim().slice(0, 500) : existing.bio;
  const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active;

  if (name.length < 2 || name.length > 100) {
    throw new Error('Mentor name must be 2-100 characters.');
  }

  const nowIso = new Date().toISOString();
  if (input.newPassword && input.newPassword.length > 0) {
    if (input.newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    const { hash, salt } = hashPassword(input.newPassword);
    db.prepare(
      `UPDATE mentors
       SET name = ?, email = ?, specialty = ?, bio = ?, is_active = ?, password_hash = ?, password_salt = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, email, specialty, bio, isActive, hash, salt, nowIso, mentorDbId);
    // Invalidate existing sessions on password change
    db.prepare('DELETE FROM mentor_sessions WHERE mentor_db_id = ?').run(mentorDbId);
  } else {
    db.prepare(
      `UPDATE mentors
       SET name = ?, email = ?, specialty = ?, bio = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, email, specialty, bio, isActive, nowIso, mentorDbId);
    if (!isActive) {
      db.prepare('DELETE FROM mentor_sessions WHERE mentor_db_id = ?').run(mentorDbId);
    }
  }

  const updated = db
    .prepare('SELECT * FROM mentors WHERE id = ?')
    .get(mentorDbId) as unknown as MentorRow;
  return mapMentorAccount(updated);
}

// ==========================================
// SLOT & BOOKING QUERIES
// ==========================================

interface SlotJoinRow {
  id: number;
  mentor_db_id: number;
  mentor_id_str: string;
  mentor_name: string;
  mentor_specialty: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  timezone: string;
  start_at_utc: string;
  end_at_utc: string;
  label: string;
  status: VideoSlotStatus;
  created_at: string;
  updated_at: string;
  booking_id: number | null;
  room_code: string | null;
  student_id: number | null;
  student_name: string | null;
  student_email: string | null;
  student_mobile: string | null;
  topic: string | null;
  notes: string | null;
  mentor_note: string | null;
  booked_at: string | null;
  confirmed_at: string | null;
}

function mapSlotRow(row: SlotJoinRow, includeBookingDetails: boolean): VideoSlotItem {
  const item: VideoSlotItem = {
    id: String(row.id),
    mentorDbId: String(row.mentor_db_id),
    mentorId: row.mentor_id_str,
    mentorName: row.mentor_name,
    mentorSpecialty: row.mentor_specialty || 'Trading Mentor',
    slotDate: row.slot_date,
    startTime: row.start_time,
    endTime: row.end_time,
    timezone: row.timezone || DEFAULT_TIMEZONE,
    startAtUtc: row.start_at_utc,
    endAtUtc: row.end_at_utc,
    label: row.label || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (includeBookingDetails && row.booking_id) {
    item.bookingId = String(row.booking_id);
    item.roomCode = row.room_code || undefined;
    item.studentId = row.student_id ? String(row.student_id) : undefined;
    item.studentName = row.student_name || undefined;
    item.studentEmail = row.student_email || undefined;
    item.studentMobile = row.student_mobile || undefined;
    item.topic = row.topic || undefined;
    item.notes = row.notes || undefined;
    item.mentorNote = row.mentor_note || undefined;
    item.bookedAt = row.booked_at || undefined;
    item.confirmedAt = row.confirmed_at || null;
  }
  return item;
}

const SLOT_JOIN_SELECT = `
  SELECT
    s.id,
    s.mentor_db_id,
    m.mentor_id AS mentor_id_str,
    m.name AS mentor_name,
    m.specialty AS mentor_specialty,
    s.slot_date,
    s.start_time,
    s.end_time,
    s.timezone,
    s.start_at_utc,
    s.end_at_utc,
    s.label,
    s.status,
    s.created_at,
    s.updated_at,
    b.id AS booking_id,
    b.room_code,
    b.student_id,
    st.name AS student_name,
    st.email AS student_email,
    st.mobile AS student_mobile,
    b.topic,
    b.notes,
    b.mentor_note,
    b.booked_at,
    b.confirmed_at
  FROM mentor_free_slots s
  INNER JOIN mentors m ON m.id = s.mentor_db_id
  LEFT JOIN video_bookings b ON b.slot_id = s.id
  LEFT JOIN students st ON st.id = b.student_id
`;

export function createMentorFreeSlot(input: {
  mentorDbId: number;
  slotDate: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  label?: string;
}): VideoSlotItem {
  const mentor = db
    .prepare('SELECT id, is_active FROM mentors WHERE id = ?')
    .get(input.mentorDbId) as { id: number; is_active: number } | undefined;
  if (!mentor || !mentor.is_active) {
    throw new Error('Selected mentor account is not active.');
  }

  const slotDate = String(input.slotDate || '').trim();
  const startTime = String(input.startTime || '').trim();
  const endTime = String(input.endTime || '').trim();
  const timezone =
    input.timezone && isValidTimeZone(String(input.timezone).trim())
      ? String(input.timezone).trim()
      : DEFAULT_TIMEZONE;
  const label = String(input.label || '').trim().slice(0, 120);

  if (!isValidDateStr(slotDate)) {
    throw new Error('Please choose a valid date (YYYY-MM-DD).');
  }
  if (!isValidTimeStr(startTime) || !isValidTimeStr(endTime)) {
    throw new Error('Please choose valid start and end times (HH:mm).');
  }
  if (toMinutes(endTime) <= toMinutes(startTime)) {
    throw new Error('End time must be after start time.');
  }
  if (toMinutes(endTime) - toMinutes(startTime) < 15) {
    throw new Error('Slot duration must be at least 15 minutes.');
  }

  const startAt = wallTimeToUtcDate(slotDate, startTime, timezone);
  const endAt = wallTimeToUtcDate(slotDate, endTime, timezone);

  if (endAt.getTime() <= Date.now()) {
    throw new Error('Please add a slot in the future.');
  }

  // Prevent overlapping active slots for the same mentor on the same date
  const overlaps = db
    .prepare(
      `SELECT id, start_time, end_time FROM mentor_free_slots
       WHERE mentor_db_id = ?
         AND slot_date = ?
         AND status IN ('available', 'booked', 'confirmed')
         AND NOT (end_at_utc <= ? OR start_at_utc >= ?)`
    )
    .get(input.mentorDbId, slotDate, startAt.toISOString(), endAt.toISOString()) as
    | { id: number; start_time: string; end_time: string }
    | undefined;
  if (overlaps) {
    throw new Error(
      `This overlaps with an existing slot (${formatSlotTime12(overlaps.start_time)} – ${formatSlotTime12(overlaps.end_time)}).`
    );
  }

  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO mentor_free_slots
        (mentor_db_id, slot_date, start_time, end_time, timezone, start_at_utc, end_at_utc, label, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'available', ?, ?)`
    )
    .run(
      input.mentorDbId,
      slotDate,
      startTime,
      endTime,
      timezone,
      startAt.toISOString(),
      endAt.toISOString(),
      label,
      nowIso,
      nowIso
    );

  const row = db
    .prepare(`${SLOT_JOIN_SELECT} WHERE s.id = ?`)
    .get(Number(res.lastInsertRowid)) as unknown as SlotJoinRow;
  return mapSlotRow(row, false);
}

export function deleteFreeSlot(slotId: number, scopedMentorDbId?: number): void {
  const row = db
    .prepare('SELECT id, mentor_db_id, status FROM mentor_free_slots WHERE id = ?')
    .get(slotId) as { id: number; mentor_db_id: number; status: VideoSlotStatus } | undefined;
  if (!row) throw new Error('Slot not found.');
  if (scopedMentorDbId !== undefined && row.mentor_db_id !== scopedMentorDbId) {
    throw new Error('You can only delete your own slots.');
  }
  if (row.status === 'booked' || row.status === 'confirmed') {
    throw new Error('Cannot delete a slot that has already been booked. Cancel the booking first.');
  }
  db.prepare('DELETE FROM mentor_free_slots WHERE id = ?').run(slotId);
}

export function listAvailableSlotsForStudents(mentorDbIdFilter?: number): VideoSlotItem[] {
  const nowIso = new Date().toISOString();
  const sql = mentorDbIdFilter
    ? `${SLOT_JOIN_SELECT}
       WHERE s.status = 'available'
         AND m.is_active = 1
         AND s.mentor_db_id = ?
         AND s.end_at_utc > ?
       ORDER BY s.start_at_utc ASC`
    : `${SLOT_JOIN_SELECT}
       WHERE s.status = 'available'
         AND m.is_active = 1
         AND s.end_at_utc > ?
       ORDER BY s.start_at_utc ASC`;

  const rows = (
    mentorDbIdFilter
      ? db.prepare(sql).all(mentorDbIdFilter, nowIso)
      : db.prepare(sql).all(nowIso)
  ) as unknown as SlotJoinRow[];

  // Never include booking details on public available slots
  return rows.map((r) => mapSlotRow(r, false));
}

export function listBookingsForStudent(studentId: number): VideoSlotItem[] {
  const rows = db
    .prepare(
      `${SLOT_JOIN_SELECT}
       WHERE b.student_id = ?
       ORDER BY s.start_at_utc DESC`
    )
    .all(studentId) as unknown as SlotJoinRow[];
  return rows.map((r) => mapSlotRow(r, true));
}

export function listSlotsForMentor(mentorDbId: number): VideoSlotItem[] {
  const rows = db
    .prepare(
      `${SLOT_JOIN_SELECT}
       WHERE s.mentor_db_id = ?
       ORDER BY s.start_at_utc ASC`
    )
    .all(mentorDbId) as unknown as SlotJoinRow[];
  return rows.map((r) => mapSlotRow(r, true));
}

export function listAllSlotsAdmin(): VideoSlotItem[] {
  const rows = db
    .prepare(
      `${SLOT_JOIN_SELECT}
       ORDER BY s.start_at_utc DESC`
    )
    .all() as unknown as SlotJoinRow[];
  return rows.map((r) => mapSlotRow(r, true));
}

export function bookFreeSlotAtomic(input: {
  slotId: number;
  studentId: number;
  topic: string;
  notes?: string;
}): VideoSlotItem {
  const topic = String(input.topic || '').trim().slice(0, 160) || 'One-on-One Doubt Clearing';
  const notes = String(input.notes || '').trim().slice(0, 1000);
  const nowIso = new Date().toISOString();
  const roomCode = `vc-${crypto.randomBytes(9).toString('hex')}`;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const slot = db
      .prepare(
        `SELECT s.id, s.mentor_db_id, s.status, s.end_at_utc, m.is_active AS mentor_active
         FROM mentor_free_slots s
         INNER JOIN mentors m ON m.id = s.mentor_db_id
         WHERE s.id = ?`
      )
      .get(input.slotId) as
      | { id: number; mentor_db_id: number; status: VideoSlotStatus; end_at_utc: string; mentor_active: number }
      | undefined;

    if (!slot || !slot.mentor_active) {
      throw Object.assign(new Error('This slot is no longer available.'), { status: 404, code: 'SLOT_UNAVAILABLE' });
    }
    if (slot.status !== 'available' || slot.end_at_utc <= nowIso) {
      throw Object.assign(
        new Error('This time slot was just booked by another student or has expired. Please choose another slot.'),
        { status: 409, code: 'SLOT_UNAVAILABLE' }
      );
    }

    const upd = db
      .prepare(
        `UPDATE mentor_free_slots
         SET status = 'booked', updated_at = ?
         WHERE id = ? AND status = 'available'`
      )
      .run(nowIso, slot.id);

    if (Number(upd.changes) !== 1) {
      throw Object.assign(
        new Error('This time slot was just booked by another student. Please pick another slot.'),
        { status: 409, code: 'SLOT_UNAVAILABLE' }
      );
    }

    db.prepare(
      `INSERT INTO video_bookings
        (slot_id, mentor_db_id, student_id, room_code, topic, notes, mentor_note, status, booked_at, confirmed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, '', 'booked', ?, NULL, ?)`
    ).run(slot.id, slot.mentor_db_id, input.studentId, roomCode, topic, notes, nowIso, nowIso);

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }

  const row = db
    .prepare(`${SLOT_JOIN_SELECT} WHERE s.id = ?`)
    .get(input.slotId) as unknown as SlotJoinRow;
  return mapSlotRow(row, true);
}

export function performBookingAction(input: {
  bookingId: number;
  action: 'confirm' | 'cancel' | 'complete';
  mentorNote?: string;
  reopenSlot?: boolean;
  scopedMentorDbId?: number;
}): { item: VideoSlotItem; studentId: number; reopenApplied: boolean } {
  const existing = db
    .prepare(
      `SELECT b.id, b.slot_id, b.mentor_db_id, b.student_id, b.status, s.end_at_utc
       FROM video_bookings b
       INNER JOIN mentor_free_slots s ON s.id = b.slot_id
       WHERE b.id = ?`
    )
    .get(input.bookingId) as
    | {
        id: number;
        slot_id: number;
        mentor_db_id: number;
        student_id: number;
        status: VideoSlotStatus;
        end_at_utc: string;
      }
    | undefined;

  if (!existing) throw new Error('Booking not found.');
  if (input.scopedMentorDbId !== undefined && existing.mentor_db_id !== input.scopedMentorDbId) {
    throw new Error('You can only manage your own bookings.');
  }

  const nowIso = new Date().toISOString();
  const note = String(input.mentorNote || '').trim().slice(0, 600);
  let reopenApplied = false;

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (input.action === 'confirm') {
      if (existing.status !== 'booked' && existing.status !== 'confirmed') {
        throw new Error('Only pending bookings can be confirmed.');
      }
      db.prepare(
        `UPDATE video_bookings
         SET status = 'confirmed', mentor_note = ?, confirmed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(note, nowIso, nowIso, existing.id);
      db.prepare(
        `UPDATE mentor_free_slots SET status = 'confirmed', updated_at = ? WHERE id = ?`
      ).run(nowIso, existing.slot_id);
    } else if (input.action === 'complete') {
      if (existing.status !== 'confirmed' && existing.status !== 'booked') {
        throw new Error('Only active bookings can be marked completed.');
      }
      db.prepare(
        `UPDATE video_bookings
         SET status = 'completed', mentor_note = CASE WHEN ? != '' THEN ? ELSE mentor_note END, updated_at = ?
         WHERE id = ?`
      ).run(note, note, nowIso, existing.id);
      db.prepare(
        `UPDATE mentor_free_slots SET status = 'completed', updated_at = ? WHERE id = ?`
      ).run(nowIso, existing.slot_id);
    } else if (input.action === 'cancel') {
      if (existing.status === 'completed') {
        throw new Error('Completed sessions cannot be cancelled.');
      }
      const canReopen = Boolean(input.reopenSlot) && existing.end_at_utc > nowIso;
      if (canReopen) {
        // Delete booking record and reopen slot atomically so it shows up as available again
        db.prepare('DELETE FROM video_bookings WHERE id = ?').run(existing.id);
        db.prepare(
          `UPDATE mentor_free_slots SET status = 'available', updated_at = ? WHERE id = ?`
        ).run(nowIso, existing.slot_id);
        reopenApplied = true;
      } else {
        db.prepare(
          `UPDATE video_bookings
           SET status = 'cancelled', mentor_note = CASE WHEN ? != '' THEN ? ELSE mentor_note END, updated_at = ?
           WHERE id = ?`
        ).run(note, note, nowIso, existing.id);
        db.prepare(
          `UPDATE mentor_free_slots SET status = 'cancelled', updated_at = ? WHERE id = ?`
        ).run(nowIso, existing.slot_id);
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  }

  const row = db
    .prepare(`${SLOT_JOIN_SELECT} WHERE s.id = ?`)
    .get(existing.slot_id) as unknown as SlotJoinRow;
  return {
    item: mapSlotRow(row, true),
    studentId: existing.student_id,
    reopenApplied,
  };
}

export function getAuthorizedRoomAccess(params: {
  roomCode: string;
  role: 'student' | 'mentor' | 'admin';
  userId: number;
  displayName: string;
}): VideoCallRoomAccess | null {
  const cleanCode = String(params.roomCode || '').trim();
  if (!cleanCode) return null;

  const row = db
    .prepare(`${SLOT_JOIN_SELECT} WHERE b.room_code = ?`)
    .get(cleanCode) as unknown as SlotJoinRow | undefined;

  if (!row || !row.booking_id || !row.room_code) return null;

  if (params.role === 'student' && row.student_id !== params.userId) return null;
  if (params.role === 'mentor' && row.mentor_db_id !== params.userId) return null;

  if (row.status !== 'confirmed') {
    throw Object.assign(
      new Error(
        row.status === 'booked'
          ? 'Waiting for the mentor to confirm this booking before joining the video call.'
          : 'This video call session is no longer active.'
      ),
      { status: 403 }
    );
  }

  const peerLabel =
    params.role === 'student'
      ? `${row.mentor_name} (Mentor)`
      : `${row.student_name || 'Student'} (Student)`;

  return {
    roomCode: row.room_code,
    bookingId: String(row.booking_id),
    slotId: String(row.id),
    role: params.role,
    displayName: params.displayName,
    peerLabel,
    topic: row.topic || 'One-on-One Video Conference',
    mentorName: row.mentor_name,
    studentName: row.student_name || 'Student',
    slotDate: row.slot_date,
    startTime: row.start_time,
    endTime: row.end_time,
    timezone: row.timezone || DEFAULT_TIMEZONE,
    startAtUtc: row.start_at_utc,
    endAtUtc: row.end_at_utc,
    status: row.status,
    iceServers: getIceServersConfig(),
    signalingToken: createSignalingToken({
      roomCode: row.room_code,
      role: params.role,
      userId: params.userId,
      displayName: params.displayName,
    }),
  };
}

// ==========================================
// EPHEMERAL IN-MEMORY WEBRTC SIGNALING (DUAL SSE + HTTP POLLING, NO RECORDING / NO STORAGE)
// ==========================================

export interface QueuedSignalEvent {
  seq: number;
  event: 'peer-joined' | 'peer-left' | 'signal';
  data: unknown;
  targetPeerId?: string;
  excludePeerId?: string;
  createdAt: number;
}

export interface SignalingPeer {
  peerId: string;
  role: 'student' | 'mentor' | 'admin';
  displayName: string;
  connectionId?: string;
  sendEvent?: (eventName: string, data: unknown, seq?: number) => void;
  close?: () => void;
  lastSeenAt: number;
}

interface RoomHub {
  peers: Map<string, SignalingPeer>;
  events: QueuedSignalEvent[];
  nextSeq: number;
}

const MAX_ROOM_EVENTS = 250;
const EVENT_TTL_MS = 90_000;
const POLL_PEER_STALE_MS = 25_000;
const roomHubsMap = new Map<string, RoomHub>();

function getOrCreateRoomHub(roomCode: string): RoomHub {
  let hub = roomHubsMap.get(roomCode);
  if (!hub) {
    hub = {
      peers: new Map(),
      events: [],
      nextSeq: 1,
    };
    roomHubsMap.set(roomCode, hub);
  }
  return hub;
}

function pruneRoomHub(roomCode: string, hub: RoomHub, allowDeleteEmpty = false): void {
  const now = Date.now();
  // Drop stale events
  const cutoff = now - EVENT_TTL_MS;
  if (hub.events.length > 0 && hub.events[0].createdAt < cutoff) {
    hub.events = hub.events.filter((e) => e.createdAt >= cutoff);
  }
  if (hub.events.length > MAX_ROOM_EVENTS) {
    hub.events = hub.events.slice(-MAX_ROOM_EVENTS);
  }

  // Drop stale polling-only peers (SSE peers stay active while connection open)
  const expiredPeerIds: string[] = [];
  for (const [pid, peer] of hub.peers.entries()) {
    if (!peer.connectionId && now - peer.lastSeenAt > POLL_PEER_STALE_MS) {
      expiredPeerIds.push(pid);
    }
  }
  for (const pid of expiredPeerIds) {
    hub.peers.delete(pid);
    pushRoomEvent(hub, 'peer-left', { peerId: pid }, undefined, pid);
  }

  if (allowDeleteEmpty && hub.peers.size === 0 && hub.events.length === 0) {
    roomHubsMap.delete(roomCode);
  }
}

function pushRoomEvent(
  hub: RoomHub,
  event: 'peer-joined' | 'peer-left' | 'signal',
  data: unknown,
  targetPeerId?: string,
  excludePeerId?: string
): number {
  const seq = hub.nextSeq++;
  const entry: QueuedSignalEvent = {
    seq,
    event,
    data,
    targetPeerId,
    excludePeerId,
    createdAt: Date.now(),
  };
  hub.events.push(entry);
  if (hub.events.length > MAX_ROOM_EVENTS) {
    hub.events.splice(0, hub.events.length - MAX_ROOM_EVENTS);
  }

  for (const peer of hub.peers.values()) {
    if (excludePeerId && peer.peerId === excludePeerId) continue;
    if (targetPeerId && peer.peerId !== targetPeerId) continue;
    if (peer.sendEvent) {
      peer.sendEvent(event, data, seq);
    }
  }
  return seq;
}

export function addSignalingPeer(
  roomCode: string,
  peer: {
    peerId: string;
    role: 'student' | 'mentor' | 'admin';
    displayName: string;
    connectionId: string;
    sendEvent: (eventName: string, data: unknown, seq?: number) => void;
    close: () => void;
  }
): {
  peers: Array<{ peerId: string; role: string; displayName: string }>;
  currentSeq: number;
} {
  const hub = getOrCreateRoomHub(roomCode);
  pruneRoomHub(roomCode, hub);

  const existing = hub.peers.get(peer.peerId);
  const wasAlreadyPresent = Boolean(existing);

  const existingList = Array.from(hub.peers.values())
    .filter((p) => p.peerId !== peer.peerId)
    .map((p) => ({
      peerId: p.peerId,
      role: p.role,
      displayName: p.displayName,
    }));

  hub.peers.set(peer.peerId, {
    peerId: peer.peerId,
    role: peer.role,
    displayName: peer.displayName,
    connectionId: peer.connectionId,
    sendEvent: peer.sendEvent,
    close: peer.close,
    lastSeenAt: Date.now(),
  });

  if (existing && existing.close && existing.connectionId !== peer.connectionId) {
    try {
      existing.close();
    } catch {
      // ignore stale socket close error
    }
  }

  if (!wasAlreadyPresent) {
    pushRoomEvent(
      hub,
      'peer-joined',
      {
        peerId: peer.peerId,
        role: peer.role,
        displayName: peer.displayName,
      },
      undefined,
      peer.peerId
    );
  }

  return {
    peers: existingList,
    currentSeq: hub.nextSeq - 1,
  };
}

export function removeSignalingPeer(
  roomCode: string,
  peerId: string,
  connectionId?: string
): void {
  const hub = roomHubsMap.get(roomCode);
  if (!hub) return;
  const current = hub.peers.get(peerId);
  if (!current) return;

  // CRITICAL: Ignore close events from a superseded SSE connection!
  if (connectionId && current.connectionId && current.connectionId !== connectionId) {
    return;
  }

  hub.peers.delete(peerId);
  pushRoomEvent(hub, 'peer-left', { peerId }, undefined, peerId);
  pruneRoomHub(roomCode, hub, true);
}

export function pollSignalingEvents(
  roomCode: string,
  peerInfo: { peerId: string; role: 'student' | 'mentor' | 'admin'; displayName: string },
  afterSeq: number
): {
  peers: Array<{ peerId: string; role: string; displayName: string }>;
  events: Array<{ seq: number; event: string; data: unknown }>;
  currentSeq: number;
} {
  const hub = getOrCreateRoomHub(roomCode);
  pruneRoomHub(roomCode, hub);

  const existing = hub.peers.get(peerInfo.peerId);
  if (!existing) {
    hub.peers.set(peerInfo.peerId, {
      peerId: peerInfo.peerId,
      role: peerInfo.role,
      displayName: peerInfo.displayName,
      lastSeenAt: Date.now(),
    });
    pushRoomEvent(
      hub,
      'peer-joined',
      {
        peerId: peerInfo.peerId,
        role: peerInfo.role,
        displayName: peerInfo.displayName,
      },
      undefined,
      peerInfo.peerId
    );
  } else {
    existing.lastSeenAt = Date.now();
  }

  const others = Array.from(hub.peers.values())
    .filter((p) => p.peerId !== peerInfo.peerId)
    .map((p) => ({
      peerId: p.peerId,
      role: p.role,
      displayName: p.displayName,
    }));

  const events = hub.events
    .filter((e) => {
      if (e.seq <= afterSeq) return false;
      if (e.excludePeerId && e.excludePeerId === peerInfo.peerId) return false;
      if (e.targetPeerId && e.targetPeerId !== peerInfo.peerId) return false;
      return true;
    })
    .map((e) => ({ seq: e.seq, event: e.event, data: e.data }));

  return {
    peers: others,
    events,
    currentSeq: hub.nextSeq - 1,
  };
}

export function relaySignalingMessage(
  roomCode: string,
  fromPeer: { peerId: string; role: 'student' | 'mentor' | 'admin'; displayName: string },
  targetPeerId: string | undefined,
  signalType: string,
  payload: unknown
): { delivered: boolean; seq: number } {
  const hub = getOrCreateRoomHub(roomCode);
  pruneRoomHub(roomCode, hub);

  let sender = hub.peers.get(fromPeer.peerId);
  if (!sender) {
    sender = {
      peerId: fromPeer.peerId,
      role: fromPeer.role,
      displayName: fromPeer.displayName,
      lastSeenAt: Date.now(),
    };
    hub.peers.set(fromPeer.peerId, sender);
    pushRoomEvent(
      hub,
      'peer-joined',
      {
        peerId: sender.peerId,
        role: sender.role,
        displayName: sender.displayName,
      },
      undefined,
      sender.peerId
    );
  } else {
    sender.lastSeenAt = Date.now();
  }

  const envelope = {
    fromPeerId: fromPeer.peerId,
    fromRole: sender.role,
    fromName: sender.displayName,
    type: signalType,
    payload,
  };

  const seq = pushRoomEvent(hub, 'signal', envelope, targetPeerId, fromPeer.peerId);
  const delivered = targetPeerId
    ? hub.peers.has(targetPeerId)
    : Array.from(hub.peers.keys()).some((pid) => pid !== fromPeer.peerId);

  return { delivered, seq };
}

// ==========================================
// 30-MINUTE UPCOMING VIDEO CALL REMINDER SCHEDULER
// ==========================================

const VC_REMINDER_INTERVAL_MS = 30 * 60 * 1000; // Every 30 minutes
const VC_REMINDER_POLL_MS = 60 * 1000; // Check every minute
let vcReminderTimer: ReturnType<typeof setInterval> | null = null;
let vcReminderRunning = false;

interface UpcomingBookingReminderRow {
  booking_id: number;
  student_id: number;
  student_name: string;
  mentor_name: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  start_at_utc: string;
  end_at_utc: string;
  status: VideoSlotStatus;
  topic: string;
  last_reminder_push_at: string | null;
}

export async function runVideoBookingReminderCheck(): Promise<number> {
  if (vcReminderRunning) return 0;
  vcReminderRunning = true;
  let sentCount = 0;

  try {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rows = db
      .prepare(
        `SELECT
           b.id AS booking_id,
           b.student_id,
           st.name AS student_name,
           m.name AS mentor_name,
           s.slot_date,
           s.start_time,
           s.end_time,
           s.start_at_utc,
           s.end_at_utc,
           b.status,
           b.topic,
           b.last_reminder_push_at
         FROM video_bookings b
         INNER JOIN mentor_free_slots s ON s.id = b.slot_id
         INNER JOIN students st ON st.id = b.student_id
         INNER JOIN mentors m ON m.id = b.mentor_db_id
         WHERE b.status IN ('booked', 'confirmed')
           AND s.end_at_utc > ?
         ORDER BY s.start_at_utc ASC`
      )
      .all(nowIso) as unknown as UpcomingBookingReminderRow[];

    for (const row of rows) {
      const lastMs = row.last_reminder_push_at ? new Date(row.last_reminder_push_at).getTime() : 0;
      if (lastMs && nowMs - lastMs < VC_REMINDER_INTERVAL_MS) {
        continue;
      }

      const startMs = new Date(row.start_at_utc).getTime();
      const diffMins = Math.round((startMs - nowMs) / 60_000);
      const timingText =
        diffMins <= 0
          ? 'is starting now'
          : diffMins < 60
            ? `starts in ${diffMins} min`
            : `is scheduled for ${row.slot_date} at ${formatSlotTime12(row.start_time)}`;

      const statusLabel = row.status === 'confirmed' ? 'Confirmed' : 'Pending confirmation';

      const studentSent = await sendPushToUser('student', row.student_id, {
        title: `Video Call Reminder (${statusLabel})`,
        body: `Your session with ${row.mentor_name} ${timingText}. Tap to open Video Conference.`,
        url: '/?openTab=video-conference',
        tab: 'video-conference',
        tag: `vc-reminder-s-${row.booking_id}`,
      });

      const adminSent = await sendPushToAllAdmins({
        title: `Upcoming Video Call (${statusLabel})`,
        body: `${row.student_name} with ${row.mentor_name} ${timingText}.`,
        url: '/?openTab=video-conference',
        tab: 'video-conference',
        tag: `vc-reminder-a-${row.booking_id}`,
      });

      // Mark reminder timestamp so it repeats every 30 minutes (even if user hasn't subscribed yet)
      db.prepare('UPDATE video_bookings SET last_reminder_push_at = ? WHERE id = ?').run(
        nowIso,
        row.booking_id
      );

      if (studentSent > 0 || adminSent > 0) sentCount += 1;
    }
  } catch (err) {
    console.warn('[video-call] Reminder check error:', err instanceof Error ? err.message : err);
  } finally {
    vcReminderRunning = false;
  }

  return sentCount;
}

export function startVideoBookingReminderScheduler(): void {
  if (vcReminderTimer) return;
  const initialTimeout = setTimeout(() => {
    void runVideoBookingReminderCheck();
  }, 15_000);
  if (typeof initialTimeout.unref === 'function') initialTimeout.unref();

  vcReminderTimer = setInterval(() => {
    void runVideoBookingReminderCheck();
  }, VC_REMINDER_POLL_MS);
  if (typeof vcReminderTimer.unref === 'function') vcReminderTimer.unref();
}

