import type {
  AcademyInfo,
  ActiveDeviceSession,
  AdminAccountRecord,
  AdminCourse,
  AdminLesson,
  AdminModule,
  AdminStats,
  AdminStudentDetail,
  AdminStudentRow,
  EbookItem,
  JournalClaimItem,
  LessonProgressView,
  NoticeItem,
  NoticeSeenEntry,
  PlanTier,
  QuickLinkItem,
  StudentCourseSummary,
  StudentDashboardSummary,
  StudentLesson,
  StudentModule,
  StudentProfile,
  SupportTicketItem,
  TicketStatus,
  UpgradeRequestItem,
  UpgradeRequestStatus,
} from '../shared/types';
import { ApiError, apiRequest, getAuthToken, setAuthToken } from './api';

export const DEFAULT_ADMIN_ID = 'Wealthonadmin';

export const DEFAULT_ACADEMY_INFO: AcademyInfo = {
  academyName: 'WealthOn Trading Academy',
  courseName: 'Algo Trading Setup',
  tagline: 'Structured algo trading education built for disciplined execution.',
  supportEmail: 'help.wealthon@gmail.com',
  supportPhone: '8547742160',
  courseOverview:
    'Step-by-step recorded video training covering market fundamentals, intraday structure, candlestick analysis, chart interfaces, option chains, and ready-made algo deployment setup.',
  announcement:
    'Welcome to WealthOn Trading Academy. Follow each module sequentially to complete your algo trading setup.',
};

function str(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val);
}

function strOrNull(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  return String(val);
}

function normalizeStudent(raw: Record<string, unknown>): StudentProfile {
  const assigned = Array.isArray(raw.assignedCourseIds)
    ? raw.assignedCourseIds.map((id) => String(id))
    : [];
  return {
    id: str(raw.id),
    name: str(raw.name),
    email: str(raw.email),
    mobile: str(raw.mobile),
    approvalStatus:
      raw.approvalStatus === 'approved' || raw.approvalStatus === 'rejected'
        ? raw.approvalStatus
        : 'pending',
    planTier: raw.planTier === 'premium' ? 'premium' : 'basic',
    isActive: Boolean(raw.isActive),
    assignedCourseIds: assigned,
    createdAt: str(raw.createdAt),
    lastLoginAt: strOrNull(raw.lastLoginAt),
    termsAccepted: Boolean(raw.termsAccepted),
    termsAcceptedAt: strOrNull(raw.termsAcceptedAt),
  };
}

function normalizeAdmin(raw: Record<string, unknown>): AdminAccountRecord {
  return {
    uid: str(raw.uid ?? raw.id),
    adminId: str(raw.adminId || DEFAULT_ADMIN_ID),
    email: str(raw.email),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeLessonProgress(raw: Record<string, unknown>): LessonProgressView {
  return {
    lessonId: str(raw.lessonId),
    lastPositionSeconds: Number(raw.lastPositionSeconds) || 0,
    maxWatchedSeconds: raw.maxWatchedSeconds !== undefined ? Number(raw.maxWatchedSeconds) || 0 : undefined,
    watchedSecondsTotal: Number(raw.watchedSecondsTotal) || 0,
    videoDurationSeconds: Number(raw.videoDurationSeconds) || 0,
    watchedPercentage: Number(raw.watchedPercentage) || 0,
    isCompleted: Boolean(raw.isCompleted),
    lastWatchedAt: strOrNull(raw.lastWatchedAt),
  };
}

function normalizeStudentLesson(raw: Record<string, unknown>, courseId?: string): StudentLesson {
  const progressRaw = (raw.progress && typeof raw.progress === 'object' ? raw.progress : {}) as Record<
    string,
    unknown
  >;
  return {
    id: str(raw.id),
    moduleId: str(raw.moduleId),
    courseId: raw.courseId !== undefined ? str(raw.courseId) : courseId,
    title: str(raw.title),
    description: str(raw.description),
    youtubeUrl: str(raw.youtubeUrl),
    youtubeVideoId: str(raw.youtubeVideoId),
    thumbnailUrl: str(raw.thumbnailUrl),
    durationSeconds: Number(raw.durationSeconds) || 0,
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    progress: normalizeLessonProgress({ ...progressRaw, lessonId: progressRaw.lessonId ?? raw.id }),
  };
}

function normalizeStudentModule(raw: Record<string, unknown>, courseId?: string): StudentModule {
  const cid = raw.courseId !== undefined ? str(raw.courseId) : courseId;
  const lessons = Array.isArray(raw.lessons)
    ? raw.lessons.map((l) => normalizeStudentLesson(l as Record<string, unknown>, cid))
    : [];
  return {
    id: str(raw.id),
    courseId: cid,
    title: str(raw.title),
    description: str(raw.description),
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    totalLessons: Number(raw.totalLessons) || lessons.length,
    completedLessons: Number(raw.completedLessons) || 0,
    progressPercentage: Number(raw.progressPercentage) || 0,
    lessons,
  };
}

function normalizeStudentCourse(raw: Record<string, unknown>): StudentCourseSummary {
  const cid = str(raw.id);
  const modules = Array.isArray(raw.modules)
    ? raw.modules.map((m) => normalizeStudentModule(m as Record<string, unknown>, cid))
    : [];
  return {
    id: cid,
    title: str(raw.title),
    description: str(raw.description),
    thumbnailUrl: str(raw.thumbnailUrl),
    badge: str(raw.badge),
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    isUnlocked: Boolean(raw.isUnlocked),
    totalModules: Number(raw.totalModules) || modules.length,
    totalLessons: Number(raw.totalLessons) || 0,
    completedLessons: Number(raw.completedLessons) || 0,
    progressPercentage: Number(raw.progressPercentage) || 0,
    continueLessonId: strOrNull(raw.continueLessonId),
    modules,
  };
}

function normalizeDashboard(raw: Record<string, unknown>): StudentDashboardSummary {
  const courses = Array.isArray(raw.courses)
    ? raw.courses.map((c) => normalizeStudentCourse(c as Record<string, unknown>))
    : [];
  const modules = Array.isArray(raw.modules)
    ? raw.modules.map((m) => normalizeStudentModule(m as Record<string, unknown>))
    : [];
  const lastRaw =
    raw.lastWatchedLesson && typeof raw.lastWatchedLesson === 'object'
      ? (raw.lastWatchedLesson as Record<string, unknown>)
      : null;

  return {
    courseName: str(raw.courseName),
    totalModules: Number(raw.totalModules) || 0,
    totalLessons: Number(raw.totalLessons) || 0,
    completedLessons: Number(raw.completedLessons) || 0,
    pendingLessons: Number(raw.pendingLessons) || 0,
    overallProgressPercentage: Number(raw.overallProgressPercentage) || 0,
    courseCompleted: Boolean(raw.courseCompleted),
    unreadNoticeCount: Number(raw.unreadNoticeCount) || 0,
    lastWatchedLesson: lastRaw
      ? {
          lessonId: str(lastRaw.lessonId),
          lessonTitle: str(lastRaw.lessonTitle),
          courseId: lastRaw.courseId !== undefined ? str(lastRaw.courseId) : undefined,
          moduleId: str(lastRaw.moduleId),
          moduleTitle: str(lastRaw.moduleTitle),
          thumbnailUrl: str(lastRaw.thumbnailUrl),
          watchedPercentage: Number(lastRaw.watchedPercentage) || 0,
          lastPositionSeconds: Number(lastRaw.lastPositionSeconds) || 0,
          durationSeconds: Number(lastRaw.durationSeconds) || 0,
          lastWatchedAt: str(lastRaw.lastWatchedAt),
        }
      : null,
    continueLessonId: strOrNull(raw.continueLessonId),
    courses,
    modules,
    student: normalizeStudent((raw.student || {}) as Record<string, unknown>),
    academy: (raw.academy as AcademyInfo) || DEFAULT_ACADEMY_INFO,
  };
}

function normalizeNotice(raw: Record<string, unknown>): NoticeItem {
  const seenByRaw = Array.isArray(raw.seenBy) ? raw.seenBy : undefined;
  const seenBy: NoticeSeenEntry[] | undefined = seenByRaw
    ? seenByRaw.map((entry) => {
        const e = entry as Record<string, unknown>;
        return {
          studentId: str(e.studentId),
          name: str(e.name),
          email: str(e.email),
          readAt: str(e.readAt),
        };
      })
    : undefined;

  return {
    id: str(raw.id),
    title: str(raw.title),
    message: str(raw.message),
    isImportant: Boolean(raw.isImportant),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
    isRead: raw.isRead !== undefined ? Boolean(raw.isRead) : undefined,
    seenCount: raw.seenCount !== undefined ? Number(raw.seenCount) || 0 : undefined,
    totalApprovedStudents:
      raw.totalApprovedStudents !== undefined
        ? Number(raw.totalApprovedStudents) || 0
        : undefined,
    seenBy,
  };
}

function normalizeQuickLink(raw: Record<string, unknown>): QuickLinkItem {
  return {
    id: str(raw.id),
    title: str(raw.title),
    description: str(raw.description),
    url: str(raw.url),
    imageUrl: str(raw.imageUrl),
    badge: str(raw.badge),
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeTicket(raw: Record<string, unknown>): SupportTicketItem {
  return {
    id: str(raw.id),
    ownerId: str(raw.ownerId),
    studentName: str(raw.studentName),
    studentEmail: str(raw.studentEmail),
    studentMobile: str(raw.studentMobile),
    subject: str(raw.subject || 'Course Support Request'),
    reason: str(raw.reason),
    status:
      raw.status === 'replied' || raw.status === 'resolved' ? raw.status : 'open',
    adminReply: str(raw.adminReply),
    repliedAt: strOrNull(raw.repliedAt),
    studentHasUnreadReply: Boolean(raw.studentHasUnreadReply),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeUpgradeRequest(raw: Record<string, unknown>): UpgradeRequestItem {
  return {
    id: str(raw.id),
    studentId: str(raw.studentId),
    studentName: str(raw.studentName),
    studentEmail: str(raw.studentEmail),
    studentMobile: str(raw.studentMobile),
    currentPlan: raw.currentPlan === 'premium' ? 'premium' : 'basic',
    amountInr: Number(raw.amountInr) || 1000,
    wantsUpgrade: Boolean(raw.wantsUpgrade),
    note: str(raw.note),
    status:
      raw.status === 'approved' || raw.status === 'declined' ? raw.status : 'pending',
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeJournalClaim(raw: Record<string, unknown>): JournalClaimItem {
  return {
    id: str(raw.id),
    studentId: str(raw.studentId),
    studentName: str(raw.studentName),
    studentEmail: str(raw.studentEmail),
    studentMobile: str(raw.studentMobile),
    planTier: raw.planTier === 'premium' ? 'premium' : 'basic',
    months: Number(raw.months) || 2,
    note: str(raw.note),
    isConfirmed: Boolean(raw.isConfirmed),
    confirmedAt: strOrNull(raw.confirmedAt),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeEbook(raw: Record<string, unknown>): EbookItem {
  return {
    id: str(raw.id),
    title: str(raw.title),
    category: str(raw.category) || 'General',
    description: str(raw.description),
    originalName: str(raw.originalName) || 'ebook.pdf',
    fileSizeBytes: Number(raw.fileSizeBytes) || 0,
    pageCount: Number(raw.pageCount) || 0,
    visibilityMode: raw.visibilityMode === 'selected' ? 'selected' : 'all',
    isPublished: Boolean(raw.isPublished),
    sortOrder: Number(raw.sortOrder) || 1,
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
    allowedStudentIds: Array.isArray(raw.allowedStudentIds)
      ? raw.allowedStudentIds.map((id) => String(id))
      : undefined,
    allowedStudentNames: Array.isArray(raw.allowedStudentNames)
      ? raw.allowedStudentNames.map((name) => String(name))
      : undefined,
  };
}

function normalizeAdminCourse(raw: Record<string, unknown>): AdminCourse {
  return {
    id: str(raw.id),
    title: str(raw.title),
    description: str(raw.description),
    thumbnailUrl: str(raw.thumbnailUrl),
    badge: str(raw.badge),
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    totalModules: Number(raw.totalModules) || 0,
    totalLessons: Number(raw.totalLessons) || 0,
    enrolledStudentsCount: Number(raw.enrolledStudentsCount) || 0,
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeAdminLesson(raw: Record<string, unknown>, courseId?: string): AdminLesson {
  return {
    id: str(raw.id),
    moduleId: str(raw.moduleId),
    courseId: raw.courseId !== undefined ? str(raw.courseId) : courseId,
    title: str(raw.title),
    description: str(raw.description),
    youtubeUrl: str(raw.youtubeUrl),
    youtubeVideoId: str(raw.youtubeVideoId),
    thumbnailUrl: str(raw.thumbnailUrl),
    durationSeconds: Number(raw.durationSeconds) || 0,
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function normalizeAdminModule(raw: Record<string, unknown>): AdminModule {
  const courseId = raw.courseId !== undefined && raw.courseId !== null ? str(raw.courseId) : undefined;
  const lessons = Array.isArray(raw.lessons)
    ? raw.lessons.map((l) => normalizeAdminLesson(l as Record<string, unknown>, courseId))
    : [];
  return {
    id: str(raw.id),
    courseId,
    title: str(raw.title),
    description: str(raw.description),
    sortOrder: Number(raw.sortOrder) || 1,
    isPublished: raw.isPublished !== false,
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
    lessons,
  };
}

function normalizeAdminStudentRow(raw: Record<string, unknown>): AdminStudentRow {
  const base = normalizeStudent(raw);
  return {
    ...base,
    completedLessons: Number(raw.completedLessons) || 0,
    totalLessons: Number(raw.totalLessons) || 0,
    pendingLessons: Number(raw.pendingLessons) || 0,
    overallProgressPercentage: Number(raw.overallProgressPercentage) || 0,
    lastWatchedLessonTitle: strOrNull(raw.lastWatchedLessonTitle),
    lastWatchedAt: strOrNull(raw.lastWatchedAt),
    hasOpenResetRequest: Boolean(raw.hasOpenResetRequest),
    activeDevicesCount: Number(raw.activeDevicesCount) || 0,
    isOnlineNow: raw.isOnlineNow !== undefined ? Boolean(raw.isOnlineNow) : undefined,
    lastSeenAt: raw.lastSeenAt !== undefined ? strOrNull(raw.lastSeenAt) : undefined,
    assignedCourseIds: Array.isArray(raw.assignedCourseIds)
      ? raw.assignedCourseIds.map((id) => String(id))
      : [],
    assignedCourseTitles: Array.isArray(raw.assignedCourseTitles)
      ? raw.assignedCourseTitles.map((t) => String(t))
      : [],
  };
}

function normalizeAdminStudentDetail(raw: Record<string, unknown>): AdminStudentDetail {
  const modulesRaw = Array.isArray(raw.modules) ? raw.modules : [];
  return {
    student: normalizeStudent((raw.student || {}) as Record<string, unknown>),
    overallProgressPercentage: Number(raw.overallProgressPercentage) || 0,
    completedLessons: Number(raw.completedLessons) || 0,
    totalLessons: Number(raw.totalLessons) || 0,
    pendingLessons: Number(raw.pendingLessons) || 0,
    lastWatchedLessonTitle: strOrNull(raw.lastWatchedLessonTitle),
    lastWatchedAt: strOrNull(raw.lastWatchedAt),
    hasOpenResetRequest: Boolean(raw.hasOpenResetRequest),
    isOnlineNow: raw.isOnlineNow !== undefined ? Boolean(raw.isOnlineNow) : undefined,
    lastSeenAt: raw.lastSeenAt !== undefined ? strOrNull(raw.lastSeenAt) : undefined,
    assignedCourseIds: Array.isArray(raw.assignedCourseIds)
      ? raw.assignedCourseIds.map((id) => String(id))
      : [],
    assignedCourseTitles: Array.isArray(raw.assignedCourseTitles)
      ? raw.assignedCourseTitles.map((t) => String(t))
      : [],
    modules: modulesRaw.map((mRaw) => {
      const m = mRaw as Record<string, unknown>;
      const lessonsRaw = Array.isArray(m.lessons) ? m.lessons : [];
      return {
        moduleId: str(m.moduleId),
        courseId: m.courseId !== undefined && m.courseId !== null ? str(m.courseId) : undefined,
        courseTitle: m.courseTitle ? str(m.courseTitle) : undefined,
        moduleTitle: str(m.moduleTitle),
        sortOrder: Number(m.sortOrder) || 1,
        isPublished: m.isPublished !== false,
        totalLessons: Number(m.totalLessons) || 0,
        completedLessons: Number(m.completedLessons) || 0,
        progressPercentage: Number(m.progressPercentage) || 0,
        lessons: lessonsRaw.map((lRaw) => {
          const l = lRaw as Record<string, unknown>;
          return {
            lessonId: str(l.lessonId),
            title: str(l.title),
            sortOrder: Number(l.sortOrder) || 1,
            isPublished: l.isPublished !== false,
            durationSeconds: Number(l.durationSeconds) || 0,
            watchedPercentage: Number(l.watchedPercentage) || 0,
            lastPositionSeconds: Number(l.lastPositionSeconds) || 0,
            isCompleted: Boolean(l.isCompleted),
            lastWatchedAt: strOrNull(l.lastWatchedAt),
          };
        }),
      };
    }),
  };
}

// ================================
// AUTH API
// ================================

export type SessionCheckResult =
  | { role: 'guest' }
  | { role: 'student'; student: StudentProfile }
  | { role: 'admin'; admin: AdminAccountRecord };

export async function getCurrentSession(): Promise<SessionCheckResult> {
  try {
    const res = await apiRequest<{
      role: 'student' | 'admin';
      student?: Record<string, unknown>;
      admin?: Record<string, unknown>;
    }>('/api/auth/me');
    if (res.role === 'admin' && res.admin) {
      return { role: 'admin', admin: normalizeAdmin(res.admin) };
    }
    if (res.role === 'student' && res.student) {
      return { role: 'student', student: normalizeStudent(res.student) };
    }
    return { role: 'guest' };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setAuthToken(null);
      return { role: 'guest' };
    }
    return { role: 'guest' };
  }
}

export async function getPublicSupportEmail(): Promise<string> {
  try {
    const res = await apiRequest<{ academy?: AcademyInfo }>('/api/public/overview');
    return res.academy?.supportEmail || DEFAULT_ACADEMY_INFO.supportEmail;
  } catch {
    return DEFAULT_ACADEMY_INFO.supportEmail;
  }
}

export async function getAdminAuthStatus(): Promise<{
  setupRequired: boolean;
  suggestedAdminId: string;
}> {
  return apiRequest<{ setupRequired: boolean; suggestedAdminId: string }>('/api/auth/admin/status');
}

export async function signInStudent(
  email: string,
  password: string
): Promise<{ student: StudentProfile }> {
  const res = await apiRequest<{
    token: string;
    student: Record<string, unknown>;
  }>('/api/auth/student/login', {
    method: 'POST',
    json: { email: email.trim().toLowerCase(), password },
  });
  setAuthToken(res.token);
  return { student: normalizeStudent(res.student) };
}

export async function signOutStudentDevice(params: {
  email: string;
  password: string;
  sessionId: string;
}): Promise<{
  student?: StudentProfile;
  devices: ActiveDeviceSession[];
  message?: string;
}> {
  const res = await apiRequest<{
    token?: string;
    student?: Record<string, unknown>;
    devices?: ActiveDeviceSession[];
    message?: string;
  }>('/api/auth/student/signout-device', {
    method: 'POST',
    json: {
      email: params.email.trim().toLowerCase(),
      password: params.password,
      sessionId: params.sessionId,
    },
  });
  if (res.token && res.student) {
    setAuthToken(res.token);
    return {
      student: normalizeStudent(res.student),
      devices: Array.isArray(res.devices) ? res.devices : [],
      message: res.message,
    };
  }
  return {
    devices: Array.isArray(res.devices) ? res.devices : [],
    message: res.message,
  };
}

export async function registerStudentAccount(params: {
  name: string;
  email: string;
  mobile: string;
  password: string;
  termsAccepted: boolean;
}): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/auth/student/register', {
    method: 'POST',
    json: {
      name: params.name.trim(),
      email: params.email.trim().toLowerCase(),
      mobile: params.mobile.trim(),
      password: params.password,
      termsAccepted: params.termsAccepted,
    },
  });
}

export async function requestPasswordReset(email: string): Promise<string> {
  const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
    method: 'POST',
    json: { email: email.trim().toLowerCase() },
  });
  return res.message;
}

export async function setupFirstAdminAccount(params: {
  adminId: string;
  password: string;
}): Promise<{ admin: AdminAccountRecord }> {
  const res = await apiRequest<{
    token: string;
    admin: Record<string, unknown>;
  }>('/api/auth/admin/setup', {
    method: 'POST',
    json: { adminId: params.adminId.trim(), password: params.password },
  });
  setAuthToken(res.token);
  return { admin: normalizeAdmin(res.admin) };
}

export async function signInAdmin(
  adminId: string,
  password: string
): Promise<{ admin: AdminAccountRecord }> {
  const res = await apiRequest<{
    token: string;
    admin: Record<string, unknown>;
  }>('/api/auth/admin/login', {
    method: 'POST',
    json: { adminId: adminId.trim(), password },
  });
  setAuthToken(res.token);
  return { admin: normalizeAdmin(res.admin) };
}

export async function signOutCurrentUser(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore errors during sign out
  } finally {
    setAuthToken(null);
  }
}

// ================================
// STUDENT API
// ================================

export async function loadFullStudentDashboard(
  isAdminPreview = false
): Promise<StudentDashboardSummary> {
  const path = isAdminPreview ? '/api/admin/student-preview' : '/api/student/dashboard';
  const res = await apiRequest<Record<string, unknown>>(path);
  return normalizeDashboard(res);
}

export async function loadStudentNotices(): Promise<{
  notices: NoticeItem[];
  unreadCount: number;
}> {
  const res = await apiRequest<{ notices: Array<Record<string, unknown>>; unreadCount: number }>(
    '/api/student/notices'
  );
  return {
    notices: (res.notices || []).map(normalizeNotice),
    unreadCount: Number(res.unreadCount) || 0,
  };
}

export async function markNoticesRead(noticeId?: string): Promise<{
  notices: NoticeItem[];
  unreadCount: number;
}> {
  const res = await apiRequest<{ notices: Array<Record<string, unknown>>; unreadCount: number }>(
    '/api/student/notices/mark-read',
    {
      method: 'POST',
      json: noticeId ? { noticeId: Number(noticeId) } : {},
    }
  );
  return {
    notices: (res.notices || []).map(normalizeNotice),
    unreadCount: Number(res.unreadCount) || 0,
  };
}

export async function loadQuickLinks(
  isAdmin = false
): Promise<QuickLinkItem[]> {
  const path = isAdmin ? '/api/admin/quick-links' : '/api/student/quick-links';
  const res = await apiRequest<{ links: Array<Record<string, unknown>> }>(path);
  return (res.links || []).map(normalizeQuickLink);
}

export async function updateStudentOwnProfile(
  name: string,
  mobile: string
): Promise<StudentProfile> {
  const res = await apiRequest<{ student: Record<string, unknown> }>('/api/student/profile', {
    method: 'PUT',
    json: { name: name.trim(), mobile: mobile.trim() },
  });
  return normalizeStudent(res.student);
}

export async function changeStudentPassword(
  currentPassword: string,
  newPassword: string
): Promise<string> {
  const res = await apiRequest<{ message: string }>('/api/student/change-password', {
    method: 'POST',
    json: { currentPassword, newPassword },
  });
  return res.message;
}

export async function saveLessonProgress(params: {
  lessonId: string;
  currentTimeSeconds: number;
  previousTimeSeconds: number;
  durationSeconds: number;
  event: 'tick' | 'pause' | 'ended';
}): Promise<LessonProgressView> {
  const res = await apiRequest<{ lessonProgress: Record<string, unknown> }>(
    `/api/student/lessons/${Number(params.lessonId)}/progress`,
    {
      method: 'POST',
      json: {
        currentTimeSeconds: params.currentTimeSeconds,
        previousTimeSeconds: params.previousTimeSeconds,
        durationSeconds: params.durationSeconds,
        event: params.event,
      },
    }
  );
  return normalizeLessonProgress(res.lessonProgress);
}

export async function loadStudentTickets(): Promise<SupportTicketItem[]> {
  const res = await apiRequest<{ tickets: Array<Record<string, unknown>> }>('/api/student/tickets');
  return (res.tickets || []).map(normalizeTicket);
}

export async function createSupportTicket(params: {
  subject: string;
  reason: string;
}): Promise<SupportTicketItem[]> {
  const res = await apiRequest<{ tickets: Array<Record<string, unknown>> }>('/api/student/tickets', {
    method: 'POST',
    json: { subject: params.subject.trim(), reason: params.reason.trim() },
  });
  return (res.tickets || []).map(normalizeTicket);
}

export async function markTicketRepliesRead(ticketIds: string[]): Promise<SupportTicketItem[]> {
  const res = await apiRequest<{ tickets: Array<Record<string, unknown>> }>(
    '/api/student/tickets/mark-read',
    {
      method: 'POST',
      json: { ticketIds: ticketIds.map((id) => Number(id)).filter((n) => n > 0) },
    }
  );
  return (res.tickets || []).map(normalizeTicket);
}

export async function loadStudentUpgradeRequests(): Promise<UpgradeRequestItem[]> {
  const res = await apiRequest<{ requests: Array<Record<string, unknown>> }>(
    '/api/student/upgrade-requests'
  );
  return (res.requests || []).map(normalizeUpgradeRequest);
}

export async function submitUpgradeRequest(params: {
  wantsUpgrade: boolean;
  note?: string;
}): Promise<{ requests: UpgradeRequestItem[]; message: string }> {
  const res = await apiRequest<{
    requests: Array<Record<string, unknown>>;
    message: string;
  }>('/api/student/upgrade-requests', {
    method: 'POST',
    json: {
      wantsUpgrade: params.wantsUpgrade,
      note: (params.note || '').trim(),
    },
  });
  return {
    requests: (res.requests || []).map(normalizeUpgradeRequest),
    message: res.message,
  };
}

export async function loadStudentJournalClaims(): Promise<JournalClaimItem[]> {
  const res = await apiRequest<{ claims: Array<Record<string, unknown>> }>(
    '/api/student/journal-claims'
  );
  return (res.claims || []).map(normalizeJournalClaim);
}

export async function submitJournalClaim(
  note?: string
): Promise<{ claims: JournalClaimItem[]; message: string }> {
  const res = await apiRequest<{
    claims: Array<Record<string, unknown>>;
    message: string;
  }>('/api/student/journal-claims', {
    method: 'POST',
    json: { note: (note || '').trim() },
  });
  return {
    claims: (res.claims || []).map(normalizeJournalClaim),
    message: res.message,
  };
}

export async function loadStudentEbooks(): Promise<EbookItem[]> {
  const res = await apiRequest<{ ebooks: Array<Record<string, unknown>> }>('/api/student/ebooks');
  return (res.ebooks || []).map(normalizeEbook);
}

// ================================
// ADMIN API
// ================================

export async function loadAdminPortalSnapshot(): Promise<{
  stats: AdminStats;
  academy: AcademyInfo;
  students: AdminStudentRow[];
  courses: AdminCourse[];
  modules: AdminModule[];
  notices: NoticeItem[];
  quickLinks: QuickLinkItem[];
  tickets: SupportTicketItem[];
  upgradeRequests: UpgradeRequestItem[];
  journalClaims: JournalClaimItem[];
  ebooks: EbookItem[];
}> {
  const [
    overview,
    studentsRes,
    coursesRes,
    courseRes,
    noticesRes,
    quickLinksRes,
    ticketsRes,
    upgradeRes,
    claimsRes,
    ebooksRes,
  ] = await Promise.all([
    apiRequest<{ stats: AdminStats; academy: AcademyInfo }>('/api/admin/overview'),
    apiRequest<{ students: Array<Record<string, unknown>> }>('/api/admin/students'),
    apiRequest<{ courses: Array<Record<string, unknown>> }>('/api/admin/courses'),
    apiRequest<{ modules: Array<Record<string, unknown>> }>('/api/admin/course'),
    apiRequest<{ notices: Array<Record<string, unknown>> }>('/api/admin/notices'),
    apiRequest<{ links: Array<Record<string, unknown>> }>('/api/admin/quick-links'),
    apiRequest<{ tickets: Array<Record<string, unknown>> }>('/api/admin/tickets'),
    apiRequest<{ requests: Array<Record<string, unknown>> }>('/api/admin/upgrade-requests'),
    apiRequest<{ claims: Array<Record<string, unknown>> }>('/api/admin/journal-claims'),
    apiRequest<{ ebooks: Array<Record<string, unknown>> }>('/api/admin/ebooks'),
  ]);

  return {
    stats: overview.stats,
    academy: overview.academy,
    students: (studentsRes.students || []).map(normalizeAdminStudentRow),
    courses: (coursesRes.courses || []).map(normalizeAdminCourse),
    modules: (courseRes.modules || []).map(normalizeAdminModule),
    notices: (noticesRes.notices || []).map(normalizeNotice),
    quickLinks: (quickLinksRes.links || []).map(normalizeQuickLink),
    tickets: (ticketsRes.tickets || []).map(normalizeTicket),
    upgradeRequests: (upgradeRes.requests || []).map(normalizeUpgradeRequest),
    journalClaims: (claimsRes.claims || []).map(normalizeJournalClaim),
    ebooks: (ebooksRes.ebooks || []).map(normalizeEbook),
  };
}

export async function getAdminStudentDetail(studentId: string): Promise<AdminStudentDetail> {
  const res = await apiRequest<Record<string, unknown>>(`/api/admin/students/${Number(studentId)}`);
  return normalizeAdminStudentDetail(res);
}

export async function createAdminStudentAccount(params: {
  name: string;
  email: string;
  mobile: string;
  password: string;
  planTier: PlanTier;
  assignedCourseIds: string[];
}): Promise<StudentProfile> {
  const res = await apiRequest<{ student: Record<string, unknown> }>('/api/admin/students', {
    method: 'POST',
    json: {
      name: params.name.trim(),
      email: params.email.trim().toLowerCase(),
      mobile: params.mobile.trim(),
      password: params.password,
      planTier: params.planTier,
      assignedCourseIds: params.assignedCourseIds.map((id) => Number(id)).filter((n) => n > 0),
    },
  });
  return normalizeStudent(res.student);
}

export async function updateAdminStudent(
  id: string,
  patch: {
    name?: string;
    email?: string;
    mobile?: string;
    approvalStatus?: 'pending' | 'approved' | 'rejected';
    isActive?: boolean;
    planTier?: PlanTier;
    assignedCourseIds?: string[];
  }
): Promise<AdminStudentDetail> {
  const courseIdsNum = patch.assignedCourseIds
    ? patch.assignedCourseIds.map((cid) => Number(cid)).filter((n) => n > 0)
    : undefined;

  if (patch.name !== undefined || patch.email !== undefined || patch.mobile !== undefined) {
    const res = await apiRequest<{ student: Record<string, unknown> }>(
      `/api/admin/students/${Number(id)}`,
      {
        method: 'PUT',
        json: {
          name: patch.name,
          email: patch.email,
          mobile: patch.mobile,
          planTier: patch.planTier,
          assignedCourseIds: courseIdsNum,
        },
      }
    );
    return normalizeAdminStudentDetail(res.student);
  }

  const res = await apiRequest<{ student: Record<string, unknown> }>(
    `/api/admin/students/${Number(id)}/status`,
    {
      method: 'PATCH',
      json: {
        approvalStatus: patch.approvalStatus,
        isActive: patch.isActive,
        planTier: patch.planTier,
        courseIds: courseIdsNum,
      },
    }
  );
  return normalizeAdminStudentDetail(res.student);
}

export async function resetAdminStudentPassword(
  studentId: string,
  newPassword: string
): Promise<string> {
  const res = await apiRequest<{ message: string }>(
    `/api/admin/students/${Number(studentId)}/reset-password`,
    {
      method: 'POST',
      json: { newPassword },
    }
  );
  return res.message;
}

export async function logoutStudentDevices(studentId: string): Promise<string> {
  const res = await apiRequest<{ message: string }>(
    `/api/admin/students/${Number(studentId)}/logout-devices`,
    { method: 'POST' }
  );
  return res.message;
}

export async function deleteAdminStudent(studentId: string): Promise<void> {
  await apiRequest(`/api/admin/students/${Number(studentId)}`, { method: 'DELETE' });
}

type AdminCatalogResponse = {
  courses: AdminCourse[];
  modules: AdminModule[];
};

function normalizeCatalogResponse(res: {
  courses?: Array<Record<string, unknown>>;
  modules?: Array<Record<string, unknown>>;
}): AdminCatalogResponse {
  return {
    courses: (res.courses || []).map(normalizeAdminCourse),
    modules: (res.modules || []).map(normalizeAdminModule),
  };
}

export async function saveAdminCourse(
  courseId: string | null,
  payload: Partial<{
    title: string;
    description: string;
    badge: string;
    thumbnailUrl: string;
    sortOrder: number;
    isPublished: boolean;
  }>
): Promise<AdminCatalogResponse> {
  const res = courseId
    ? await apiRequest<{
        courses?: Array<Record<string, unknown>>;
        modules?: Array<Record<string, unknown>>;
      }>(`/api/admin/courses/${Number(courseId)}`, {
        method: 'PUT',
        json: payload,
      })
    : await apiRequest<{
        courses?: Array<Record<string, unknown>>;
        modules?: Array<Record<string, unknown>>;
      }>('/api/admin/courses', {
        method: 'POST',
        json: payload,
      });
  return normalizeCatalogResponse(res);
}

export async function deleteAdminCourse(courseId: string): Promise<AdminCatalogResponse> {
  const res = await apiRequest<{
    courses?: Array<Record<string, unknown>>;
    modules?: Array<Record<string, unknown>>;
  }>(`/api/admin/courses/${Number(courseId)}`, { method: 'DELETE' });
  return normalizeCatalogResponse(res);
}

export async function saveAdminModule(
  moduleId: string | null,
  payload: Partial<{
    courseId: string;
    title: string;
    description: string;
    sortOrder: number;
    isPublished: boolean;
  }>
): Promise<AdminCatalogResponse> {
  const body = {
    ...payload,
    courseId: payload.courseId ? Number(payload.courseId) : undefined,
  };
  const res = moduleId
    ? await apiRequest<{
        courses?: Array<Record<string, unknown>>;
        modules?: Array<Record<string, unknown>>;
      }>(`/api/admin/modules/${Number(moduleId)}`, {
        method: 'PUT',
        json: body,
      })
    : await apiRequest<{
        courses?: Array<Record<string, unknown>>;
        modules?: Array<Record<string, unknown>>;
      }>('/api/admin/modules', {
        method: 'POST',
        json: body,
      });
  return normalizeCatalogResponse(res);
}

export async function deleteAdminModule(moduleId: string): Promise<AdminCatalogResponse> {
  const res = await apiRequest<{
    courses?: Array<Record<string, unknown>>;
    modules?: Array<Record<string, unknown>>;
  }>(`/api/admin/modules/${Number(moduleId)}`, { method: 'DELETE' });
  return normalizeCatalogResponse(res);
}

export async function saveAdminLesson(
  lessonId: string | null,
  moduleId: string,
  payload: Partial<{
    title: string;
    description: string;
    youtubeUrl: string;
    thumbnailUrl: string;
    durationSeconds: number;
    sortOrder: number;
    isPublished: boolean;
  }>
): Promise<AdminCatalogResponse> {
  const res = lessonId
    ? await apiRequest<{
        courses?: Array<Record<string, unknown>>;
        modules?: Array<Record<string, unknown>>;
      }>(`/api/admin/lessons/${Number(lessonId)}`, {
        method: 'PUT',
        json: { ...payload, moduleId: Number(moduleId) },
      })
    : await apiRequest<{
        courses?: Array<Record<string, unknown>>;
        modules?: Array<Record<string, unknown>>;
      }>('/api/admin/lessons', {
        method: 'POST',
        json: { ...payload, moduleId: Number(moduleId) },
      });
  return normalizeCatalogResponse(res);
}

export async function reorderAdminLesson(
  lessonId: string,
  direction: 'up' | 'down'
): Promise<AdminCatalogResponse> {
  const res = await apiRequest<{
    courses?: Array<Record<string, unknown>>;
    modules?: Array<Record<string, unknown>>;
  }>('/api/admin/lessons/reorder', {
    method: 'POST',
    json: { lessonId: Number(lessonId), direction },
  });
  return normalizeCatalogResponse(res);
}

export async function deleteAdminLesson(lessonId: string): Promise<AdminCatalogResponse> {
  const res = await apiRequest<{
    courses?: Array<Record<string, unknown>>;
    modules?: Array<Record<string, unknown>>;
  }>(`/api/admin/lessons/${Number(lessonId)}`, { method: 'DELETE' });
  return normalizeCatalogResponse(res);
}

export async function saveAdminQuickLink(
  linkId: string | null,
  payload: Partial<{
    title: string;
    description: string;
    url: string;
    imageUrl: string;
    badge: string;
    sortOrder: number;
    isPublished: boolean;
  }>
): Promise<void> {
  if (linkId) {
    await apiRequest(`/api/admin/quick-links/${Number(linkId)}`, {
      method: 'PUT',
      json: payload,
    });
  } else {
    await apiRequest('/api/admin/quick-links', {
      method: 'POST',
      json: payload,
    });
  }
}

export async function deleteAdminQuickLink(linkId: string): Promise<void> {
  await apiRequest(`/api/admin/quick-links/${Number(linkId)}`, { method: 'DELETE' });
}

export async function saveAdminNotice(
  noticeId: string | null,
  payload: { title: string; message: string; isImportant: boolean }
): Promise<void> {
  if (noticeId) {
    await apiRequest(`/api/admin/notices/${Number(noticeId)}`, {
      method: 'PUT',
      json: payload,
    });
  } else {
    await apiRequest('/api/admin/notices', {
      method: 'POST',
      json: payload,
    });
  }
}

export async function deleteAdminNotice(noticeId: string): Promise<void> {
  await apiRequest(`/api/admin/notices/${Number(noticeId)}`, { method: 'DELETE' });
}

export async function replyToSupportTicket(
  ticketId: string,
  payload: { adminReply: string; status: TicketStatus }
): Promise<SupportTicketItem[]> {
  const res = await apiRequest<{ tickets: Array<Record<string, unknown>> }>(
    `/api/admin/tickets/${Number(ticketId)}`,
    {
      method: 'PATCH',
      json: payload,
    }
  );
  return (res.tickets || []).map(normalizeTicket);
}

export async function deleteSupportTicket(ticketId: string): Promise<SupportTicketItem[]> {
  const res = await apiRequest<{ tickets: Array<Record<string, unknown>> }>(
    `/api/admin/tickets/${Number(ticketId)}`,
    { method: 'DELETE' }
  );
  return (res.tickets || []).map(normalizeTicket);
}

export async function updateUpgradeRequestStatus(
  requestId: string,
  payload: { status: UpgradeRequestStatus; upgradeStudent?: boolean }
): Promise<{ requests: UpgradeRequestItem[]; message: string }> {
  const res = await apiRequest<{
    requests: Array<Record<string, unknown>>;
    message: string;
  }>(`/api/admin/upgrade-requests/${Number(requestId)}`, {
    method: 'PATCH',
    json: payload,
  });
  return {
    requests: (res.requests || []).map(normalizeUpgradeRequest),
    message: res.message,
  };
}

export async function deleteUpgradeRequest(requestId: string): Promise<UpgradeRequestItem[]> {
  const res = await apiRequest<{ requests: Array<Record<string, unknown>> }>(
    `/api/admin/upgrade-requests/${Number(requestId)}`,
    { method: 'DELETE' }
  );
  return (res.requests || []).map(normalizeUpgradeRequest);
}

export async function updateJournalClaimConfirmed(
  claimId: string,
  isConfirmed: boolean
): Promise<{ claims: JournalClaimItem[]; message: string }> {
  const res = await apiRequest<{
    claims: Array<Record<string, unknown>>;
    message: string;
  }>(`/api/admin/journal-claims/${Number(claimId)}`, {
    method: 'PATCH',
    json: { isConfirmed },
  });
  return {
    claims: (res.claims || []).map(normalizeJournalClaim),
    message: res.message,
  };
}

export async function deleteJournalClaim(claimId: string): Promise<JournalClaimItem[]> {
  const res = await apiRequest<{ claims: Array<Record<string, unknown>> }>(
    `/api/admin/journal-claims/${Number(claimId)}`,
    { method: 'DELETE' }
  );
  return (res.claims || []).map(normalizeJournalClaim);
}

export async function uploadAdminEbookPdf(file: File): Promise<{
  fileName: string;
  fileSizeBytes: number;
}> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/pdf',
    'X-Requested-With': 'WealthOnPortal',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch('/api/admin/ebooks/upload', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers,
    body: file,
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errObj = data && typeof data === 'object' ? (data as { error?: string }) : {};
    throw new ApiError(errObj.error || `Upload failed (${res.status})`, res.status);
  }
  const parsed = data as { fileName: string; fileSizeBytes: number };
  return { fileName: parsed.fileName, fileSizeBytes: Number(parsed.fileSizeBytes) || file.size };
}

export async function saveAdminEbook(
  ebookId: string | null,
  payload: {
    title: string;
    category: string;
    description: string;
    fileName?: string;
    originalName?: string;
    pageCount?: number;
    visibilityMode: 'all' | 'selected';
    isPublished: boolean;
    allowedStudentIds: string[];
  }
): Promise<{ ebooks: EbookItem[]; message: string; id?: string }> {
  const body = {
    ...payload,
    allowedStudentIds: payload.allowedStudentIds.map((id) => Number(id)).filter((n) => n > 0),
  };
  const res = ebookId
    ? await apiRequest<{ ebooks: Array<Record<string, unknown>>; message: string }>(
        `/api/admin/ebooks/${Number(ebookId)}`,
        { method: 'PUT', json: body }
      )
    : await apiRequest<{ id?: number; ebooks: Array<Record<string, unknown>>; message: string }>(
        '/api/admin/ebooks',
        { method: 'POST', json: body }
      );
  return {
    id: 'id' in res && res.id !== undefined ? String(res.id) : ebookId || undefined,
    ebooks: (res.ebooks || []).map(normalizeEbook),
    message: res.message,
  };
}

export async function updateAdminEbookVisibility(
  ebookId: string,
  payload: {
    visibilityMode: 'all' | 'selected';
    isPublished: boolean;
    allowedStudentIds: string[];
  }
): Promise<{ ebooks: EbookItem[]; message: string }> {
  const res = await apiRequest<{ ebooks: Array<Record<string, unknown>>; message: string }>(
    `/api/admin/ebooks/${Number(ebookId)}/visibility`,
    {
      method: 'PATCH',
      json: {
        visibilityMode: payload.visibilityMode,
        isPublished: payload.isPublished,
        allowedStudentIds: payload.allowedStudentIds.map((id) => Number(id)).filter((n) => n > 0),
      },
    }
  );
  return {
    ebooks: (res.ebooks || []).map(normalizeEbook),
    message: res.message,
  };
}

export async function deleteAdminEbook(ebookId: string): Promise<EbookItem[]> {
  const res = await apiRequest<{ ebooks: Array<Record<string, unknown>> }>(
    `/api/admin/ebooks/${Number(ebookId)}`,
    { method: 'DELETE' }
  );
  return (res.ebooks || []).map(normalizeEbook);
}

export async function saveAcademySettings(info: AcademyInfo): Promise<AcademyInfo> {
  const res = await apiRequest<{ academy: AcademyInfo }>('/api/admin/settings/academy', {
    method: 'PUT',
    json: info,
  });
  return res.academy;
}

export async function updateAdminCredentials(params: {
  currentPassword: string;
  newAdminId: string;
  newPassword?: string;
}): Promise<{ admin: AdminAccountRecord; message: string }> {
  const res = await apiRequest<{ admin: Record<string, unknown>; message: string }>(
    '/api/admin/settings/password',
    {
      method: 'POST',
      json: {
        currentPassword: params.currentPassword,
        newAdminId: params.newAdminId.trim(),
        newPassword: params.newPassword || '',
      },
    }
  );
  return { admin: normalizeAdmin(res.admin), message: res.message };
}

export async function exportDatabaseBackupJson(): Promise<unknown> {
  return apiRequest<unknown>('/api/admin/backup');
}

export async function restoreDatabaseBackupJson(backup: unknown): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/admin/restore', {
    method: 'POST',
    json: { backup, confirmRestore: true },
  });
}
