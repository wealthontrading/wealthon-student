import crypto from 'node:crypto';
import type {
  CertificateRecord,
  CertificateStatus,
  StudentCertificateOverview,
} from '../shared/types.js';
import { db } from './db.js';
import { buildStudentDashboard } from './progress.js';

export const CERTIFICATE_REQUIRED_PERCENTAGE = 95;

interface CertificateJoinedRow {
  id: number;
  student_id: number;
  student_email: string;
  student_mobile: string;
  plan_tier: string;
  certificate_code: string | null;
  recipient_name: string;
  course_name: string;
  join_date: string;
  completion_date: string;
  progress_percentage: number;
  status: string;
  is_early_grant: number;
  student_note: string;
  admin_note: string;
  submitted_at: string;
  approved_at: string | null;
  updated_at: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!DATE_RE.test(trimmed)) return false;
  const d = new Date(`${trimmed}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === trimmed;
}

function toDateOnly(iso: string | null | undefined, fallback?: string): string {
  if (iso && typeof iso === 'string') {
    const slice = iso.trim().slice(0, 10);
    if (isValidIsoDate(slice)) return slice;
  }
  if (fallback && isValidIsoDate(fallback)) return fallback;
  return new Date().toISOString().slice(0, 10);
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function mapCertificateRow(
  row: CertificateJoinedRow,
  currentProgressPercentage?: number
): CertificateRecord {
  const status: CertificateStatus =
    row.status === 'approved' || row.status === 'rejected' ? row.status : 'pending';
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    studentEmail: row.student_email || '',
    studentMobile: row.student_mobile || '',
    planTier: row.plan_tier === 'premium' ? 'premium' : 'basic',
    certificateCode: row.certificate_code || null,
    recipientName: row.recipient_name,
    courseName: row.course_name,
    joinDate: row.join_date,
    completionDate: row.completion_date,
    progressPercentage: Number(row.progress_percentage) || 0,
    currentProgressPercentage,
    status,
    isEarlyGrant: Boolean(row.is_early_grant),
    studentNote: row.student_note || '',
    adminNote: row.admin_note || '',
    submittedAt: row.submitted_at,
    approvedAt: row.approved_at || null,
    updatedAt: row.updated_at,
  };
}

function generateUniqueCertificateCode(): string {
  const year = new Date().getFullYear();
  const countRow = db
    .prepare('SELECT COUNT(*) AS count FROM certificates WHERE certificate_code IS NOT NULL')
    .get() as { count: number };
  let seq = Number(countRow?.count ?? 0) + 1;

  for (let i = 0; i < 20; i += 1) {
    const candidate = `WO-${year}-${String(seq + i).padStart(4, '0')}`;
    const exists = db
      .prepare('SELECT 1 FROM certificates WHERE certificate_code = ?')
      .get(candidate);
    if (!exists) return candidate;
  }

  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `WO-${year}-${rand}`;
}

function getCertificateByStudentId(studentId: number): CertificateRecord | null {
  const row = db
    .prepare(
      `SELECT c.*, s.email AS student_email, s.mobile AS student_mobile, s.plan_tier
       FROM certificates c
       INNER JOIN students s ON s.id = c.student_id
       WHERE c.student_id = ?
       LIMIT 1`
    )
    .get(studentId) as CertificateJoinedRow | undefined;
  return row ? mapCertificateRow(row) : null;
}

function getSuggestedCourseNameForStudent(
  dashboard: NonNullable<ReturnType<typeof buildStudentDashboard>>
): string {
  const courses = Array.isArray(dashboard.courses)
    ? (dashboard.courses as Array<{ isUnlocked?: boolean; title?: string }>)
    : [];
  const unlocked = courses.filter((c) => Boolean(c.isUnlocked));
  if (unlocked.length > 0 && unlocked[0].title) {
    return unlocked[0].title;
  }
  if (dashboard.courseName && dashboard.courseName.trim()) {
    return dashboard.courseName.trim();
  }
  return dashboard.academy.courseName || 'Ready Made Algo Full Guidance & Basics of Indian Stock Market';
}

export function buildStudentCertificateOverview(
  studentId: number
): StudentCertificateOverview | null {
  const dashboard = buildStudentDashboard(studentId);
  if (!dashboard) return null;

  const progressPercentage = Number(dashboard.overallProgressPercentage) || 0;
  const certificate = getCertificateByStudentId(studentId);
  const canSubmit = progressPercentage >= CERTIFICATE_REQUIRED_PERCENTAGE;
  const eligible = canSubmit || certificate?.status === 'approved';

  const latestLessonDate = dashboard.lastWatchedLesson?.lastWatchedAt ?? null;

  return {
    eligible,
    canSubmit,
    requiredPercentage: CERTIFICATE_REQUIRED_PERCENTAGE,
    progressPercentage,
    completedLessons: dashboard.completedLessons,
    totalLessons: dashboard.totalLessons,
    suggestedName: dashboard.student.name,
    suggestedCourseName: getSuggestedCourseNameForStudent(dashboard),
    suggestedJoinDate: toDateOnly(dashboard.student.createdAt),
    suggestedCompletionDate: toDateOnly(latestLessonDate),
    certificate,
  };
}

export function submitStudentCertificateRequest(
  studentId: number,
  input: {
    recipientName?: unknown;
    courseName?: unknown;
    joinDate?: unknown;
    completionDate?: unknown;
    studentNote?: unknown;
  }
): { ok: true; overview: StudentCertificateOverview; certificate: CertificateRecord } | { ok: false; status: number; error: string } {
  const dashboard = buildStudentDashboard(studentId);
  if (!dashboard) {
    return { ok: false, status: 404, error: 'Student account not found.' };
  }

  const progressPercentage = Number(dashboard.overallProgressPercentage) || 0;
  if (progressPercentage < CERTIFICATE_REQUIRED_PERCENTAGE) {
    return {
      ok: false,
      status: 403,
      error: `Complete at least ${CERTIFICATE_REQUIRED_PERCENTAGE}% of your course videos to apply for your certificate. Current progress: ${progressPercentage.toFixed(1)}%.`,
    };
  }

  const existing = getCertificateByStudentId(studentId);
  if (existing?.status === 'approved') {
    return {
      ok: false,
      status: 409,
      error: 'Your certificate has already been approved and is ready to download.',
    };
  }

  const recipientName =
    sanitizeText(input.recipientName, 120) || sanitizeText(dashboard.student.name, 120);
  const courseName =
    sanitizeText(input.courseName, 160) || sanitizeText(getSuggestedCourseNameForStudent(dashboard), 160);
  const joinDate = isValidIsoDate(input.joinDate)
    ? input.joinDate.trim()
    : toDateOnly(dashboard.student.createdAt);
  const completionDate = isValidIsoDate(input.completionDate)
    ? input.completionDate.trim()
    : toDateOnly(dashboard.lastWatchedLesson?.lastWatchedAt);
  const studentNote = sanitizeText(input.studentNote, 400);

  if (recipientName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter a valid full name for your certificate.' };
  }
  if (courseName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter a valid course name.' };
  }
  if (completionDate < joinDate) {
    return { ok: false, status: 400, error: 'Completion date cannot be earlier than your join date.' };
  }

  const now = new Date().toISOString();

  if (existing) {
    db.prepare(
      `UPDATE certificates
       SET recipient_name = ?,
           course_name = ?,
           join_date = ?,
           completion_date = ?,
           progress_percentage = ?,
           status = 'pending',
           is_early_grant = 0,
           student_note = ?,
           admin_note = '',
           submitted_at = ?,
           approved_at = NULL,
           updated_at = ?
       WHERE student_id = ?`
    ).run(
      recipientName,
      courseName,
      joinDate,
      completionDate,
      progressPercentage,
      studentNote,
      now,
      now,
      studentId
    );
  } else {
    db.prepare(
      `INSERT INTO certificates
        (student_id, certificate_code, recipient_name, course_name, join_date, completion_date,
         progress_percentage, status, is_early_grant, student_note, admin_note,
         submitted_at, approved_at, updated_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, 'pending', 0, ?, '', ?, NULL, ?)`
    ).run(
      studentId,
      recipientName,
      courseName,
      joinDate,
      completionDate,
      progressPercentage,
      studentNote,
      now,
      now
    );
  }

  const overview = buildStudentCertificateOverview(studentId);
  if (!overview || !overview.certificate) {
    return { ok: false, status: 500, error: 'Could not save certificate request.' };
  }

  return { ok: true, overview, certificate: overview.certificate };
}

export function listCertificatesAdmin(): CertificateRecord[] {
  const rows = db
    .prepare(
      `SELECT c.*, s.email AS student_email, s.mobile AS student_mobile, s.plan_tier
       FROM certificates c
       INNER JOIN students s ON s.id = c.student_id
       ORDER BY
         CASE c.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END ASC,
         c.updated_at DESC`
    )
    .all() as unknown as CertificateJoinedRow[];

  return rows.map((row) => {
    const dash = buildStudentDashboard(row.student_id);
    const currentPct = dash ? Number(dash.overallProgressPercentage) || 0 : row.progress_percentage;
    return mapCertificateRow(row, currentPct);
  });
}

export function grantEarlyCertificateAdmin(input: {
  studentId?: unknown;
  recipientName?: unknown;
  courseName?: unknown;
  joinDate?: unknown;
  completionDate?: unknown;
  adminNote?: unknown;
}): { ok: true; certificate: CertificateRecord; certificates: CertificateRecord[] } | { ok: false; status: number; error: string } {
  const studentId = Number(input.studentId);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    return { ok: false, status: 400, error: 'Please select a valid student.' };
  }

  const dashboard = buildStudentDashboard(studentId);
  if (!dashboard) {
    return { ok: false, status: 404, error: 'Selected student was not found.' };
  }

  const recipientName =
    sanitizeText(input.recipientName, 120) || sanitizeText(dashboard.student.name, 120);
  const courseName =
    sanitizeText(input.courseName, 160) || sanitizeText(getSuggestedCourseNameForStudent(dashboard), 160);
  const joinDate = isValidIsoDate(input.joinDate)
    ? input.joinDate.trim()
    : toDateOnly(dashboard.student.createdAt);
  const completionDate = isValidIsoDate(input.completionDate)
    ? input.completionDate.trim()
    : toDateOnly(null);
  const adminNote = sanitizeText(input.adminNote, 400);

  if (recipientName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter a valid recipient name.' };
  }
  if (courseName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter a valid course name.' };
  }
  if (completionDate < joinDate) {
    return { ok: false, status: 400, error: 'Completion date cannot be earlier than the join date.' };
  }

  const currentPct = Number(dashboard.overallProgressPercentage) || 0;
  const now = new Date().toISOString();
  const existing = getCertificateByStudentId(studentId);
  const code = existing?.certificateCode || generateUniqueCertificateCode();
  const isEarlyFlag = currentPct < CERTIFICATE_REQUIRED_PERCENTAGE ? 1 : 0;

  if (existing) {
    db.prepare(
      `UPDATE certificates
       SET certificate_code = ?,
           recipient_name = ?,
           course_name = ?,
           join_date = ?,
           completion_date = ?,
           progress_percentage = ?,
           status = 'approved',
           is_early_grant = ?,
           admin_note = ?,
           approved_at = ?,
           updated_at = ?
       WHERE student_id = ?`
    ).run(
      code,
      recipientName,
      courseName,
      joinDate,
      completionDate,
      currentPct,
      isEarlyFlag,
      adminNote,
      now,
      now,
      studentId
    );
  } else {
    db.prepare(
      `INSERT INTO certificates
        (student_id, certificate_code, recipient_name, course_name, join_date, completion_date,
         progress_percentage, status, is_early_grant, student_note, admin_note,
         submitted_at, approved_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, '', ?, ?, ?, ?)`
    ).run(
      studentId,
      code,
      recipientName,
      courseName,
      joinDate,
      completionDate,
      currentPct,
      isEarlyFlag,
      adminNote,
      now,
      now,
      now
    );
  }

  const updated = getCertificateByStudentId(studentId);
  if (!updated) {
    return { ok: false, status: 500, error: 'Failed to issue certificate.' };
  }

  return {
    ok: true,
    certificate: { ...updated, currentProgressPercentage: currentPct },
    certificates: listCertificatesAdmin(),
  };
}

export function reviewCertificateAdmin(
  certId: number,
  input: {
    action?: unknown;
    recipientName?: unknown;
    courseName?: unknown;
    joinDate?: unknown;
    completionDate?: unknown;
    adminNote?: unknown;
  }
): { ok: true; certificate: CertificateRecord; certificates: CertificateRecord[] } | { ok: false; status: number; error: string } {
  if (!Number.isInteger(certId) || certId <= 0) {
    return { ok: false, status: 400, error: 'Invalid certificate ID.' };
  }

  const action = input.action === 'approve' ? 'approve' : input.action === 'reject' ? 'reject' : null;
  if (!action) {
    return { ok: false, status: 400, error: 'Action must be "approve" or "reject".' };
  }

  const existing = db
    .prepare(
      `SELECT c.*, s.email AS student_email, s.mobile AS student_mobile, s.plan_tier
       FROM certificates c
       INNER JOIN students s ON s.id = c.student_id
       WHERE c.id = ?`
    )
    .get(certId) as CertificateJoinedRow | undefined;

  if (!existing) {
    return { ok: false, status: 404, error: 'Certificate record not found.' };
  }

  const recipientName = sanitizeText(input.recipientName, 120) || existing.recipient_name;
  const courseName = sanitizeText(input.courseName, 160) || existing.course_name;
  const joinDate = isValidIsoDate(input.joinDate) ? input.joinDate.trim() : existing.join_date;
  const completionDate = isValidIsoDate(input.completionDate)
    ? input.completionDate.trim()
    : existing.completion_date;
  const adminNote = sanitizeText(input.adminNote, 400);

  if (recipientName.length < 2) {
    return { ok: false, status: 400, error: 'Recipient name must be at least 2 characters.' };
  }
  if (courseName.length < 2) {
    return { ok: false, status: 400, error: 'Course name must be at least 2 characters.' };
  }
  if (completionDate < joinDate) {
    return { ok: false, status: 400, error: 'Completion date cannot be earlier than the join date.' };
  }

  const now = new Date().toISOString();
  const nextStatus: CertificateStatus = action === 'approve' ? 'approved' : 'rejected';
  const nextCode =
    action === 'approve'
      ? existing.certificate_code || generateUniqueCertificateCode()
      : existing.certificate_code;
  const approvedAt = action === 'approve' ? now : existing.approved_at;

  db.prepare(
    `UPDATE certificates
     SET certificate_code = ?,
         recipient_name = ?,
         course_name = ?,
         join_date = ?,
         completion_date = ?,
         status = ?,
         admin_note = ?,
         approved_at = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    nextCode,
    recipientName,
    courseName,
    joinDate,
    completionDate,
    nextStatus,
    adminNote,
    action === 'approve' ? approvedAt : null,
    now,
    certId
  );

  const refreshed = db
    .prepare(
      `SELECT c.*, s.email AS student_email, s.mobile AS student_mobile, s.plan_tier
       FROM certificates c
       INNER JOIN students s ON s.id = c.student_id
       WHERE c.id = ?`
    )
    .get(certId) as unknown as CertificateJoinedRow;

  const dash = buildStudentDashboard(refreshed.student_id);
  const currentPct = dash ? Number(dash.overallProgressPercentage) || 0 : refreshed.progress_percentage;

  return {
    ok: true,
    certificate: mapCertificateRow(refreshed, currentPct),
    certificates: listCertificatesAdmin(),
  };
}

export function deleteCertificateAdmin(certId: number): {
  ok: true;
  certificates: CertificateRecord[];
} | { ok: false; status: number; error: string } {
  if (!Number.isInteger(certId) || certId <= 0) {
    return { ok: false, status: 400, error: 'Invalid certificate ID.' };
  }
  const existing = db.prepare('SELECT id FROM certificates WHERE id = ?').get(certId);
  if (!existing) {
    return { ok: false, status: 404, error: 'Certificate not found.' };
  }
  db.prepare('DELETE FROM certificates WHERE id = ?').run(certId);
  return { ok: true, certificates: listCertificatesAdmin() };
}

export interface PublicVerifiedCertificate {
  valid: true;
  certificateCode: string;
  recipientName: string;
  courseName: string;
  joinDate: string;
  completionDate: string;
  approvedAt: string | null;
  progressPercentage: number;
  isEarlyGrant: boolean;
  academyName: string;
  signatories: Array<{ name: string; title: string }>;
}

export function verifyCertificateByCodePublic(
  rawCode: string
): PublicVerifiedCertificate | null {
  const cleanCode = sanitizeText(rawCode, 40).toUpperCase();
  if (!cleanCode || cleanCode.length < 4 || !/^[A-Z0-9-]+$/.test(cleanCode)) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT certificate_code, recipient_name, course_name, join_date, completion_date,
              progress_percentage, is_early_grant, approved_at
       FROM certificates
       WHERE UPPER(certificate_code) = ? AND status = 'approved'
       LIMIT 1`
    )
    .get(cleanCode) as
    | {
        certificate_code: string;
        recipient_name: string;
        course_name: string;
        join_date: string;
        completion_date: string;
        progress_percentage: number;
        is_early_grant: number;
        approved_at: string | null;
      }
    | undefined;

  if (!row || !row.certificate_code) {
    return null;
  }

  return {
    valid: true,
    certificateCode: row.certificate_code,
    recipientName: row.recipient_name,
    courseName: row.course_name,
    joinDate: row.join_date,
    completionDate: row.completion_date,
    approvedAt: row.approved_at || null,
    progressPercentage: Number(row.progress_percentage) || 0,
    isEarlyGrant: Boolean(row.is_early_grant),
    academyName: 'WealthOn Trading Academy',
    signatories: [
      { name: 'Akshay M Soman', title: 'Managing Director' },
      { name: 'Anson Mathukutty', title: 'Technical Head' },
    ],
  };
}

