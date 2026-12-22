export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type PlanTier = 'basic' | 'premium';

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
  id: number;
  name: string;
  email: string;
  mobile: string;
  approvalStatus: ApprovalStatus;
  planTier: PlanTier;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  termsAccepted?: boolean;
  termsAcceptedAt?: string | null;
}

export interface LessonProgressView {
  lessonId: number;
  lastPositionSeconds: number;
  watchedSecondsTotal: number;
  videoDurationSeconds: number;
  watchedPercentage: number;
  isCompleted: boolean;
  lastWatchedAt: string | null;
}

export interface StudentLesson {
  id: number;
  moduleId: number;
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
  id: number;
  courseId?: number;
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
  id: number;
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
  continueLessonId: number | null;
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
  id: number;
  title: string;
  message: string;
  isImportant: boolean;
  createdAt: string;
  updatedAt: string;
  isRead?: boolean;
}

export interface QuickLinkItem {
  id: number;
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
    lessonId: number;
    lessonTitle: string;
    courseId?: number;
    moduleId: number;
    moduleTitle: string;
    thumbnailUrl: string;
    watchedPercentage: number;
    lastPositionSeconds: number;
    durationSeconds: number;
    lastWatchedAt: string;
  } | null;
  continueLessonId: number | null;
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
  assignedCourseIds: number[];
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
  assignedCourseIds: number[];
  assignedCourseTitles: string[];
  modules: Array<{
    moduleId: number;
    courseId?: number;
    courseTitle?: string;
    moduleTitle: string;
    sortOrder: number;
    isPublished: boolean;
    totalLessons: number;
    completedLessons: number;
    progressPercentage: number;
    lessons: Array<{
      lessonId: number;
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
  id: number;
  moduleId: number;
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
  id: number;
  courseId?: number;
  title: string;
  description: string;
  sortOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  lessons: AdminLesson[];
}

export interface AdminCourse {
  id: number;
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
    id: number;
    title: string;
    description: string;
    sortOrder: number;
    lessonCount: number;
    lessonTitles: string[];
  }>;
}
