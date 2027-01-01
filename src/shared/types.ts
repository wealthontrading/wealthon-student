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
  fileAvailable?: boolean;
  // Admin-only audience details
  allowedStudentIds?: string[];
  allowedStudentNames?: string[];
}

export interface EbookViewerSummary {
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentMobile: string;
  planTier: PlanTier;
  viewCount: number;
  downloadCount: number;
  lastViewedAt: string;
}

export interface EbookViewEvent {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  planTier: PlanTier;
  action: 'view' | 'download';
  viewedAt: string;
}

export interface EbookViewSummary {
  ebookId: string;
  title: string;
  category: string;
  totalViews: number;
  totalDownloads: number;
  uniqueStudents: number;
  lastViewedAt: string | null;
  viewers: EbookViewerSummary[];
  recentEvents: EbookViewEvent[];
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
  journalId: string;
  journalPassword: string;
  journalLink: string;
  isConfirmed: boolean;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ChatSenderRole = 'student' | 'admin';
export type ChatMessageType = 'text' | 'image' | 'voice';

export interface ChatMessageItem {
  id: string;
  studentId: string;
  senderRole: ChatSenderRole;
  senderLabel: string;
  messageType: ChatMessageType;
  body: string;
  audioDurationSeconds: number;
  audioMimeType: string;
  imageMimeType: string;
  hasImage: boolean;
  isReadByAdmin: boolean;
  isReadByStudent: boolean;
  createdAt: string;
}

export interface AdminChatThread {
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentMobile: string;
  planTier: PlanTier;
  joinedAt: string;
  overallProgressPercentage: number;
  isOnlineNow: boolean;
  lastMessageType: ChatMessageType | null;
  lastMessagePreview: string;
  lastMessageSenderRole: ChatSenderRole | null;
  lastMessageAt: string | null;
  unreadByAdminCount: number;
  totalMessages: number;
}

export interface QuickLinkClickStudentSummary {
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentMobile: string;
  planTier: PlanTier;
  clickCount: number;
  lastClickedAt: string;
}

export interface QuickLinkClickEvent {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  planTier: PlanTier;
  clickedAt: string;
}

export interface QuickLinkClickSummary {
  quickLinkId: string;
  title: string;
  badge: string;
  url: string;
  totalClicks: number;
  uniqueStudents: number;
  lastClickedAt: string | null;
  clickers: QuickLinkClickStudentSummary[];
  recentClicks: QuickLinkClickEvent[];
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

export type VideoSlotStatus = 'available' | 'booked' | 'confirmed' | 'completed' | 'cancelled';

export interface MentorPublicProfile {
  id: string;
  mentorId: string;
  name: string;
  specialty: string;
  bio: string;
  isActive: boolean;
}

export interface MentorAccountRecord extends MentorPublicProfile {
  email: string;
  createdAt: string;
  updatedAt: string;
  totalSlots?: number;
  availableSlots?: number;
  pendingBookings?: number;
  confirmedBookings?: number;
}

export interface VideoSlotItem {
  id: string;
  mentorDbId: string;
  mentorId: string;
  mentorName: string;
  mentorSpecialty: string;
  slotDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  timezone: string;
  startAtUtc: string;
  endAtUtc: string;
  label: string;
  status: VideoSlotStatus;
  createdAt: string;
  updatedAt: string;
  // Booking details (included only for owning student, assigned mentor, or admin)
  bookingId?: string;
  roomCode?: string;
  studentId?: string;
  studentName?: string;
  studentEmail?: string;
  studentMobile?: string;
  topic?: string;
  notes?: string;
  mentorNote?: string;
  bookedAt?: string;
  confirmedAt?: string | null;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface VideoCallRoomAccess {
  roomCode: string;
  bookingId: string;
  slotId: string;
  role: 'student' | 'mentor' | 'admin';
  displayName: string;
  peerLabel: string;
  topic: string;
  mentorName: string;
  studentName: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  startAtUtc: string;
  endAtUtc: string;
  status: VideoSlotStatus;
  iceServers: IceServerConfig[];
  signalingToken?: string;
}

export type CertificateStatus = 'pending' | 'approved' | 'rejected';

export interface CertificateRecord {
  id: string;
  studentId: string;
  studentEmail: string;
  studentMobile: string;
  planTier: PlanTier;
  certificateCode: string | null;
  recipientName: string;
  courseName: string;
  joinDate: string; // YYYY-MM-DD
  completionDate: string; // YYYY-MM-DD
  progressPercentage: number;
  currentProgressPercentage?: number;
  status: CertificateStatus;
  isEarlyGrant: boolean;
  studentNote: string;
  adminNote: string;
  submittedAt: string;
  approvedAt: string | null;
  updatedAt: string;
}

export interface StudentCertificateOverview {
  eligible: boolean;
  canSubmit: boolean;
  requiredPercentage: number;
  progressPercentage: number;
  completedLessons: number;
  totalLessons: number;
  suggestedName: string;
  suggestedCourseName: string;
  suggestedJoinDate: string;
  suggestedCompletionDate: string;
  certificate: CertificateRecord | null;
}
