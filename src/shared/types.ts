export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type PlanTier = 'basic' | 'premium';
export type TicketStatus = 'open' | 'replied' | 'resolved';
export type UpgradeRequestStatus = 'pending' | 'approved' | 'declined';
export type EbookVisibilityMode = 'all' | 'selected';

export interface EbookItem {
  id: string;
  title: string;
  category: string;
  description: string;
  originalName: string;
  fileSizeBytes: number;
  pageCount: number;
  visibilityMode: EbookVisibilityMode;
  isPublished: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  // Admin-only audience details
  allowedStudentIds?: string[];
  allowedStudentNames?: string[];
}

export interface UpgradeRequestItem {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentMobile: string;
  currentPlan: PlanTier;
  amountInr: number;
  wantsUpgrade: boolean;
  note: string;
  status: UpgradeRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface JournalClaimItem {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentMobile: string;
  planTier: PlanTier;
  months: number;
  note: string;
  isConfirmed: boolean;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoticeSeenEntry {
  studentId: string;
  name: string;
  email: string;
  readAt: string;
}

export interface AdminAccountRecord {
  uid: string;
  adminId: string;
  email: string;
  updatedAt: string;
}

export interface AcademyInfo {
  academyName: string;
  courseName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  courseOverview: string;
  announcement: string;
}

export interface StudentProfile {
  id: string;
  name: string;
  email: string;
  mobile: string;
  approvalStatus: ApprovalStatus;
  planTier: PlanTier;
  isActive: boolean;
  assignedCourseIds: string[];
  createdAt: string;
  lastLoginAt: string | null;
  termsAccepted?: boolean;
  termsAcceptedAt?: string | null;
}

export interface LessonProgressView {
  lessonId: string;
  lastPositionSeconds: number;
  maxWatchedSeconds?: number;
  watchedSecondsTotal: number;
  videoDurationSeconds: number;
  watchedPercentage: number;
  isCompleted: boolean;
  lastWatchedAt: string | null;
}

export interface StudentLesson {
  id: string;
  moduleId: string;
  courseId?: string;
  title: string;
  description: string;
  youtubeUrl: string;
  youtubeVideoId: string;
  thumbnailUrl: string;
  durationSeconds: number;
  sortOrder: number;
  isPublished: boolean;
  progress: LessonProgressView;
}

export interface StudentModule {
  id: string;
  courseId?: string;
  title: string;
  description: string;
  sortOrder: number;
  isPublished: boolean;
  totalLessons: number;
  completedLessons: number;
  progressPercentage: number;
  lessons: StudentLesson[];
}

export interface StudentCourseSummary {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  badge: string;
  sortOrder: number;
  isPublished: boolean;
  isUnlocked: boolean;
  totalModules: number;
  totalLessons: number;
  completedLessons: number;
  progressPercentage: number;
  continueLessonId: string | null;
  modules: StudentModule[];
}

export interface ActiveDeviceSession {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface NoticeItem {
  id: string;
  title: string;
  message: string;
  isImportant: boolean;
  createdAt: string;
  updatedAt: string;
  isRead?: boolean;
  // Admin-only read receipts
  seenCount?: number;
  totalApprovedStudents?: number;
  seenBy?: NoticeSeenEntry[];
}

export interface QuickLinkItem {
  id: string;
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  badge: string;
  sortOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketItem {
  id: string;
  ownerId: string;
  studentName: string;
  studentEmail: string;
  studentMobile: string;
  subject: string;
  reason: string;
  status: TicketStatus;
  adminReply: string;
  repliedAt: string | null;
  studentHasUnreadReply: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentDashboardSummary {
  courseName: string;
  totalModules: number;
  totalLessons: number;
  completedLessons: number;
  pendingLessons: number;
  overallProgressPercentage: number;
  courseCompleted: boolean;
  unreadNoticeCount: number;
  lastWatchedLesson: {
    lessonId: string;
    lessonTitle: string;
    courseId?: string;
    moduleId: string;
    moduleTitle: string;
    thumbnailUrl: string;
    watchedPercentage: number;
    lastPositionSeconds: number;
    durationSeconds: number;
    lastWatchedAt: string;
  } | null;
  continueLessonId: string | null;
  courses: StudentCourseSummary[];
  modules: StudentModule[];
  student: StudentProfile;
  academy: AcademyInfo;
}

export interface AdminStats {
  totalStudents: number;
  approvedStudents: number;
  pendingStudents: number;
  rejectedStudents: number;
  activeStudents: number;
  inactiveStudents: number;
  basicStudents: number;
  premiumStudents: number;
  totalCourses?: number;
  publishedCourses?: number;
  totalModules: number;
  publishedModules: number;
  totalLessons: number;
  publishedLessons: number;
  averageCourseProgress: number;
  totalCompletedEnrollments: number;
  openResetRequests: number;
  totalNotices?: number;
}

export interface AdminStudentRow extends StudentProfile {
  completedLessons: number;
  totalLessons: number;
  pendingLessons: number;
  overallProgressPercentage: number;
  lastWatchedLessonTitle: string | null;
  lastWatchedAt: string | null;
  hasOpenResetRequest: boolean;
  activeDevicesCount?: number;
  isOnlineNow?: boolean;
  lastSeenAt?: string | null;
  assignedCourseIds: string[];
  assignedCourseTitles: string[];
}

export interface AdminStudentDetail {
  student: StudentProfile;
  overallProgressPercentage: number;
  completedLessons: number;
  totalLessons: number;
  pendingLessons: number;
  lastWatchedLessonTitle: string | null;
  lastWatchedAt: string | null;
  hasOpenResetRequest: boolean;
  isOnlineNow?: boolean;
  lastSeenAt?: string | null;
  assignedCourseIds: string[];
  assignedCourseTitles: string[];
  modules: Array<{
    moduleId: string;
    courseId?: string;
    courseTitle?: string;
    moduleTitle: string;
    sortOrder: number;
    isPublished: boolean;
    totalLessons: number;
    completedLessons: number;
    progressPercentage: number;
    lessons: Array<{
      lessonId: string;
      title: string;
      sortOrder: number;
      isPublished: boolean;
      durationSeconds: number;
      watchedPercentage: number;
      lastPositionSeconds: number;
      isCompleted: boolean;
      lastWatchedAt: string | null;
    }>;
  }>;
}

export interface AdminLesson {
  id: string;
  moduleId: string;
  courseId?: string;
  title: string;
  description: string;
  youtubeUrl: string;
  youtubeVideoId: string;
  thumbnailUrl: string;
  durationSeconds: number;
  sortOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminModule {
  id: string;
  courseId?: string;
  title: string;
  description: string;
  sortOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  lessons: AdminLesson[];
}

export interface AdminCourse {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  badge: string;
  sortOrder: number;
  isPublished: boolean;
  totalModules: number;
  totalLessons: number;
  enrolledStudentsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicCoursePreview {
  academy: AcademyInfo;
  totalModules: number;
  totalLessons: number;
  modules: Array<{
    id: string;
    title: string;
    description: string;
    sortOrder: number;
    lessonCount: number;
    lessonTitles: string[];
  }>;
}
