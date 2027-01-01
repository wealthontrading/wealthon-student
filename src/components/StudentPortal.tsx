import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bell,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crown,
  FileText,
  Gift,
  Headphones,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Play,
  Search,
  Send,
  User,
  Video,
  X,
  ExternalLink,
} from 'lucide-react';
import type {
  EbookItem,
  LessonProgressView,
  NoticeItem,
  QuickLinkItem,
  StudentDashboardSummary,
  StudentLesson,
  StudentProfile,
  SupportTicketItem,
  VideoSlotItem,
} from '../shared/types';
import { formatDate, formatDateTime, formatDuration } from '../lib/api';
import {
  changeStudentPassword,
  downloadEbookPdf,
  getCurrentSession,
  loadFullStudentDashboard,
  loadQuickLinks,
  loadStudentChatUnread,
  loadStudentEbooks,
  loadStudentNotices,
  loadStudentTickets,
  markNoticesRead,
  recordStudentQuickLinkClick,
  updateStudentOwnProfile,
} from '../lib/serverStore';
import { installChatAudioUnlockListeners, playChatNotificationSound } from '../lib/chatAudio';
import { AcademyLogo, BullLoader, ProgressBar, SafeThumbnail } from './BrandUI';
import { YouTubeLessonPlayer } from './YouTubeLessonPlayer';
import { PWAInstallButton } from './PWAInstallButton';
import { TradingJournalPage, UpgradeToPremiumPage } from './BasicPlanPages';
import { ClaimJournalPage } from './ClaimJournalPage';
import { StudentTicketsPage } from './StudentTicketsPage';
import { StudentEbookStudyPage } from './StudentEbookStudyPage';
import { EbookPortraitReader } from './EbookPortraitReader';
import { StudentChatPage } from './StudentChatPage';
import { StudentVideoConferencePage } from './StudentVideoConferencePage';
import {
  formatSlotDateReadable,
  formatTime12Hour,
  loadStudentVideoConferenceOverview,
} from '../lib/videoConferenceApi';
import { PushNotificationButton } from './PushNotificationButton';
import { StudentCertificatePage } from './StudentCertificatePage';
import {
  consumeOpenTabParam,
  installPushServiceWorkerListener,
  syncPushSubscriptionIfGranted,
} from '../lib/pushNotifications';

type StudentTab =
  | 'dashboard'
  | 'course'
  | 'ebooks'
  | 'quick-links'
  | 'notices'
  | 'tickets'
  | 'chat'
  | 'video-conference'
  | 'upgrade'
  | 'journal'
  | 'claim-journal'
  | 'profile';

const PREMIUM_SUPPORT_PHONE = '8547742160';
const PREMIUM_SUPPORT_WA = 'https://wa.me/918547742160';

interface StudentPortalProps {
  initialStudent: StudentProfile;
  isAdminPreview?: boolean;
  onSwitchToAdminView?: () => void;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function StudentPortal({
  initialStudent,
  isAdminPreview = false,
  onSwitchToAdminView,
  onLogout,
  onNotify,
}: StudentPortalProps) {
  const [tab, setTab] = useState<StudentTab>('dashboard');
  const [profileSubTab, setProfileSubTab] = useState<'details' | 'certificate'>('details');
  const [dashboard, setDashboard] = useState<StudentDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [lessonSearch, setLessonSearch] = useState('');
  // Exclusive accordion: only one module stays open at a time
  const [expandedModuleId, setExpandedModuleId] = useState<string | null>(null);

  // Notices state
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [loadingNotices, setLoadingNotices] = useState(false);
  const [unreadNoticeCount, setUnreadNoticeCount] = useState(0);

  // Quick links state
  const [quickLinks, setQuickLinks] = useState<QuickLinkItem[]>([]);
  const [loadingQuickLinks, setLoadingQuickLinks] = useState(false);
  const [quickLinksError, setQuickLinksError] = useState<string | null>(null);

  // Support tickets state
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);

  // E-Book Study state (available to both Basic and Premium students)
  const [ebooks, setEbooks] = useState<EbookItem[]>([]);
  const [loadingEbooks, setLoadingEbooks] = useState(true);
  const [readingEbook, setReadingEbook] = useState<EbookItem | null>(null);

  // Private 1-to-1 Chat unread state (Basic & Premium)
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const lastSeenAdminChatMsgIdRef = useRef<number>(0);
  const chatPollInitRef = useRef<boolean>(false);

  // Video Conference upcoming bookings & announced free slots (Dashboard alert banner)
  const [vcUpcomingBookings, setVcUpcomingBookings] = useState<VideoSlotItem[]>([]);
  const [vcOpenSlotsCount, setVcOpenSlotsCount] = useState(0);

  // Profile state
  const [profileName, setProfileName] = useState(initialStudent.name);
  const [profileMobile, setProfileMobile] = useState(initialStudent.mobile);
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Premium Support WhatsApp form modal state
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [supportReasons, setSupportReasons] = useState<{
    courseMatter: boolean;
    siteMatter: boolean;
    others: boolean;
  }>({
    courseMatter: false,
    siteMatter: false,
    others: false,
  });
  const [supportOtherText, setSupportOtherText] = useState('');
  const [supportFormError, setSupportFormError] = useState<string | null>(null);

  const dashboardRef = useRef<StudentDashboardSummary | null>(null);
  dashboardRef.current = dashboard;
  const tabRef = useRef<StudentTab>(tab);
  tabRef.current = tab;
  const selectedCourseIdRef = useRef<string | null>(selectedCourseId);
  selectedCourseIdRef.current = selectedCourseId;
  const activeLessonIdRef = useRef<string | null>(activeLessonId);
  activeLessonIdRef.current = activeLessonId;
  const mobileMenuOpenRef = useRef<boolean>(mobileMenuOpen);
  mobileMenuOpenRef.current = mobileMenuOpen;
  const supportModalOpenRef = useRef<boolean>(supportModalOpen);
  supportModalOpenRef.current = supportModalOpen;
  const readingEbookRef = useRef<EbookItem | null>(readingEbook);
  readingEbookRef.current = readingEbook;

  const isPopNavRef = useRef(false);
  const historyInitializedRef = useRef(false);
  const lastHistoryKeyRef = useRef<string>('');

  // Keep mobile back button / edge swipe inside the portal (closes overlays first, then steps back through views)
  useEffect(() => {
    const buildState = (t: StudentTab, courseId: string | null, lessonId: string | null, sentinel = false) => ({
      wealthonPortal: 'student',
      sentinel,
      tab: t,
      courseId,
      lessonId,
    });
    const makeKey = (t: StudentTab, courseId: string | null, lessonId: string | null) =>
      `${t}::${courseId ?? ''}::${lessonId ?? ''}`;

    if (!historyInitializedRef.current) {
      historyInitializedRef.current = true;
      window.history.replaceState(buildState('dashboard', null, null, true), '');
      window.history.pushState(buildState('dashboard', null, null, false), '');
      lastHistoryKeyRef.current = makeKey('dashboard', null, null);
    }

    const onPopState = (event: PopStateEvent) => {
      // EbookPortraitReader manages its own history entry when open
      if (readingEbookRef.current) {
        return;
      }
      // Close overlays first without leaving the current view
      if (supportModalOpenRef.current) {
        setSupportModalOpen(false);
        setSupportFormError(null);
        window.history.pushState(
          buildState(tabRef.current, selectedCourseIdRef.current, activeLessonIdRef.current, false),
          ''
        );
        return;
      }
      if (mobileMenuOpenRef.current) {
        setMobileMenuOpen(false);
        window.history.pushState(
          buildState(tabRef.current, selectedCourseIdRef.current, activeLessonIdRef.current, false),
          ''
        );
        return;
      }

      const st = event.state as {
        wealthonPortal?: string;
        sentinel?: boolean;
        tab?: StudentTab;
        courseId?: string | null;
        lessonId?: string | null;
      } | null;

      if (st && st.wealthonPortal === 'student' && !st.sentinel && st.tab) {
        isPopNavRef.current = true;
        const nextTab = st.tab;
        const nextCourseId = st.courseId ?? null;
        const nextLessonId = st.lessonId ?? null;
        lastHistoryKeyRef.current = makeKey(nextTab, nextCourseId, nextLessonId);
        setTab(nextTab);
        setSelectedCourseId(nextCourseId);
        setActiveLessonId(nextLessonId);
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      // Reached root sentinel or external boundary: stay safely on Dashboard instead of exiting the site
      if (tabRef.current !== 'dashboard' || selectedCourseIdRef.current !== null) {
        isPopNavRef.current = true;
        lastHistoryKeyRef.current = makeKey('dashboard', null, null);
        setTab('dashboard');
        setSelectedCourseId(null);
        setLessonSearch('');
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      window.history.pushState(buildState('dashboard', null, null, false), '');
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!historyInitializedRef.current) return;
    if (isPopNavRef.current) {
      isPopNavRef.current = false;
      return;
    }
    const effectiveCourseId = tab === 'course' ? selectedCourseId : null;
    const effectiveLessonId = tab === 'course' && selectedCourseId ? activeLessonId : null;
    const nextKey = `${tab}::${effectiveCourseId ?? ''}::${effectiveLessonId ?? ''}`;
    if (nextKey === lastHistoryKeyRef.current) return;
    lastHistoryKeyRef.current = nextKey;
    window.history.pushState(
      {
        wealthonPortal: 'student',
        sentinel: false,
        tab,
        courseId: effectiveCourseId,
        lessonId: effectiveLessonId,
      },
      ''
    );
  }, [tab, selectedCourseId, activeLessonId]);

  const fetchDashboard = useCallback(async (opts?: { silent?: boolean }) => {
    const isSilent = Boolean(opts?.silent && dashboardRef.current);
    try {
      if (!isSilent) {
        setError(null);
      }
      const data = await loadFullStudentDashboard(isAdminPreview);
      setDashboard(data);
      setError(null);
      setUnreadNoticeCount(data.unreadNoticeCount ?? 0);
      setProfileName(data.student.name);
      setProfileMobile(data.student.mobile);
      const initialLessonId = data.continueLessonId ?? null;
      setActiveLessonId((prev) => prev ?? initialLessonId);
      setExpandedModuleId((prev) => {
        if (prev !== null) return prev;
        if (initialLessonId) {
          const owner = data.modules.find((m) =>
            m.lessons.some((l) => l.id === initialLessonId)
          );
          if (owner) return owner.id;
        }
        return data.modules[0]?.id ?? null;
      });
    } catch (err) {
      // Never wipe out or close an already-open dashboard/video player on a background refresh error
      if (!dashboardRef.current && !isSilent) {
        setError(err instanceof Error ? err.message : 'Unable to load your course dashboard.');
      }
    } finally {
      setLoading(false);
    }
  }, [isAdminPreview]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  // Patch lesson progress silently in place so the video player never unmounts or refetches the full dashboard every 10s
  const handleLessonProgressSaved = useCallback((saved: LessonProgressView) => {
    setDashboard((prev) => {
      if (!prev) return prev;
      const updateModules = (mods: typeof prev.modules) =>
        mods.map((mod) => {
          if (!mod.lessons.some((l) => l.id === saved.lessonId)) return mod;
          const nextLessons = mod.lessons.map((l) =>
            l.id === saved.lessonId
              ? {
                  ...l,
                  durationSeconds:
                    saved.videoDurationSeconds > 0
                      ? Math.round(saved.videoDurationSeconds)
                      : l.durationSeconds,
                  progress: saved,
                }
              : l
          );
          const completedCount = nextLessons.filter((l) => l.progress.isCompleted).length;
          const pctSum = nextLessons.reduce(
            (sum, l) => sum + (l.progress.isCompleted ? 100 : l.progress.watchedPercentage || 0),
            0
          );
          return {
            ...mod,
            lessons: nextLessons,
            completedLessons: completedCount,
            progressPercentage:
              nextLessons.length > 0
                ? Math.round((pctSum / nextLessons.length) * 10) / 10
                : 0,
          };
        });

      const nextCourses = (prev.courses ?? []).map((course) => {
        const hasLesson = course.modules.some((m) =>
          m.lessons.some((l) => l.id === saved.lessonId)
        );
        if (!hasLesson) return course;
        const nextMods = updateModules(course.modules);
        const totalLessons = nextMods.reduce((sum, m) => sum + m.lessons.length, 0);
        const completedLessons = nextMods.reduce((sum, m) => sum + m.completedLessons, 0);
        const pctSum = nextMods.reduce(
          (sum, m) =>
            sum +
            m.lessons.reduce(
              (s, l) => s + (l.progress.isCompleted ? 100 : l.progress.watchedPercentage || 0),
              0
            ),
          0
        );
        return {
          ...course,
          modules: nextMods,
          totalLessons,
          completedLessons,
          progressPercentage:
            totalLessons > 0 ? Math.round((pctSum / totalLessons) * 10) / 10 : 0,
        };
      });

      const nextModules = updateModules(prev.modules);
      const totalLessons = nextModules.reduce((sum, m) => sum + m.lessons.length, 0);
      const completedLessons = nextModules.reduce((sum, m) => sum + m.completedLessons, 0);
      const pctSum = nextModules.reduce(
        (sum, m) =>
          sum +
          m.lessons.reduce(
            (s, l) => s + (l.progress.isCompleted ? 100 : l.progress.watchedPercentage || 0),
            0
          ),
        0
      );
      const overallPct =
        totalLessons > 0 ? Math.round((pctSum / totalLessons) * 10) / 10 : 0;

      return {
        ...prev,
        courses: nextCourses,
        modules: nextModules,
        totalLessons,
        completedLessons,
        pendingLessons: Math.max(0, totalLessons - completedLessons),
        overallProgressPercentage: overallPct,
        courseCompleted: totalLessons > 0 && completedLessons >= totalLessons,
      };
    });
  }, []);

  const loadNotices = useCallback(
    async (markRead = false) => {
      if (isAdminPreview) {
        setNotices([]);
        setUnreadNoticeCount(0);
        return;
      }
      setLoadingNotices(true);
      try {
        const data = markRead ? await markNoticesRead() : await loadStudentNotices();
        setNotices(data.notices);
        setUnreadNoticeCount(data.unreadCount);
        setDashboard((prev) => (prev ? { ...prev, unreadNoticeCount: data.unreadCount } : prev));
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load notices.');
      } finally {
        setLoadingNotices(false);
      }
    },
    [isAdminPreview, onNotify]
  );

  useEffect(() => {
    if (tab === 'notices') {
      void loadNotices(true);
    }
  }, [tab, loadNotices]);

  const loadQuickLinksList = useCallback(async () => {
    setLoadingQuickLinks(true);
    setQuickLinksError(null);
    try {
      const links = await loadQuickLinks(isAdminPreview);
      setQuickLinks(links);
    } catch (err) {
      setQuickLinksError(err instanceof Error ? err.message : 'Unable to load quick links.');
    } finally {
      setLoadingQuickLinks(false);
    }
  }, [isAdminPreview]);

  useEffect(() => {
    if (tab === 'quick-links') {
      void loadQuickLinksList();
    }
  }, [tab, loadQuickLinksList]);

  const refreshTickets = useCallback(async () => {
    if (isAdminPreview) {
      setTickets([]);
      setLoadingTickets(false);
      return;
    }
    try {
      const list = await loadStudentTickets();
      setTickets(list);
    } catch {
      // Ignore transient errors
    } finally {
      setLoadingTickets(false);
    }
  }, [isAdminPreview]);

  useEffect(() => {
    void refreshTickets();
  }, [refreshTickets, tab]);

  const refreshEbooks = useCallback(async (opts?: { silent?: boolean }) => {
    if (isAdminPreview) {
      setEbooks([]);
      setLoadingEbooks(false);
      return;
    }
    if (!opts?.silent) setLoadingEbooks(true);
    try {
      const list = await loadStudentEbooks();
      setEbooks(list);
    } catch {
      // Ignore transient errors during background polling
    } finally {
      setLoadingEbooks(false);
    }
  }, [isAdminPreview]);

  useEffect(() => {
    void refreshEbooks({ silent: tab !== 'ebooks' });
  }, [refreshEbooks, tab]);

  // Install audio unlock, silent push sync, openTab deep-link, & Web Push notification click listener
  useEffect(() => {
    installChatAudioUnlockListeners();
    if (!isAdminPreview) {
      void syncPushSubscriptionIfGranted('student');
    }
    const navigateFromNotif = (nextTab: string) => {
      if (nextTab === 'certificate') {
        setTab('profile');
        setProfileSubTab('certificate');
        return;
      }
      if (
        nextTab === 'dashboard' ||
        nextTab === 'course' ||
        nextTab === 'ebooks' ||
        nextTab === 'quick-links' ||
        nextTab === 'notices' ||
        nextTab === 'chat' ||
        nextTab === 'video-conference' ||
        nextTab === 'claim-journal' ||
        nextTab === 'profile'
      ) {
        const currentTier = dashboard?.student.planTier ?? initialStudent.planTier;
        if (nextTab === 'claim-journal' && currentTier !== 'premium') return;
        setTab(nextTab as StudentTab);
      }
    };
    const openTab = consumeOpenTabParam();
    if (openTab) {
      navigateFromNotif(openTab);
    }
    const cleanup = installPushServiceWorkerListener(
      navigateFromNotif,
      isAdminPreview ? undefined : 'student'
    );
    return cleanup;
  }, [dashboard?.student.planTier, initialStudent.planTier, isAdminPreview]);

  // Fast 4s chat unread polling (lightweight, never interrupts video or PDF reading)
  useEffect(() => {
    if (isAdminPreview) return;
    let cancelled = false;
    const pollChatUnread = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await loadStudentChatUnread();
        if (cancelled) return;
        setUnreadChatCount(tabRef.current === 'chat' ? 0 : res.unreadCount);
        if (
          chatPollInitRef.current &&
          res.latestAdminMessageId > lastSeenAdminChatMsgIdRef.current &&
          tabRef.current !== 'chat'
        ) {
          playChatNotificationSound();
          onNotify('info', 'New message from Chat Support!');
        }
        lastSeenAdminChatMsgIdRef.current = Math.max(
          lastSeenAdminChatMsgIdRef.current,
          res.latestAdminMessageId
        );
        chatPollInitRef.current = true;
      } catch {
        // Ignore transient network errors
      }
    };
    void pollChatUnread();
    const id = window.setInterval(() => void pollChatUnread(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [isAdminPreview, onNotify]);

  // Sync Video Conference upcoming bookings & announced slots for dashboard notification banner
  useEffect(() => {
    if (isAdminPreview) return;
    let cancelled = false;
    const syncVc = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await loadStudentVideoConferenceOverview();
        if (cancelled) return;
        const upcoming = (res.myBookings || []).filter(
          (b) => b.status === 'booked' || b.status === 'confirmed'
        );
        setVcUpcomingBookings(upcoming);
        setVcOpenSlotsCount((res.availableSlots || []).length);
      } catch {
        // Non-fatal background check
      }
    };
    void syncVc();
    const id = window.setInterval(() => void syncVc(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [isAdminPreview]);

  // Refresh dashboard, notices, e-books, and ticket replies live across devices — keep video & PDF reading uninterrupted
  useEffect(() => {
    const syncNow = () => {
      if (document.visibilityState !== 'visible') return;
      if ((tabRef.current === 'course' && selectedCourseIdRef.current !== null) || readingEbookRef.current !== null) {
        // Lightweight heartbeat keeps admin portal "Live" indicator active without disturbing the video player or PDF reader
        if (!isAdminPreview) {
          void getCurrentSession();
        }
        return;
      }
      void fetchDashboard({ silent: true });
      void refreshTickets();
      void refreshEbooks({ silent: true });
    };

    const onFocus = () => {
      syncNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(syncNow, 12_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [fetchDashboard, refreshTickets, refreshEbooks, isAdminPreview]);

  const unreadTicketRepliesCount = useMemo(
    () => tickets.filter((t) => t.studentHasUnreadReply).length,
    [tickets]
  );

  const coursesList = useMemo(() => dashboard?.courses ?? [], [dashboard]);

  const activeCourse = useMemo(() => {
    if (!selectedCourseId) return null;
    return coursesList.find((c) => c.id === selectedCourseId && c.isUnlocked) ?? null;
  }, [coursesList, selectedCourseId]);

  const flatLessons = useMemo(() => {
    if (!activeCourse) return [] as Array<{ lesson: StudentLesson; moduleId: string; moduleTitle: string }>;
    const list: Array<{ lesson: StudentLesson; moduleId: string; moduleTitle: string }> = [];
    for (const mod of activeCourse.modules) {
      for (const lesson of mod.lessons) {
        list.push({ lesson, moduleId: mod.id, moduleTitle: mod.title });
      }
    }
    return list;
  }, [activeCourse]);

  const activeLessonIndex = flatLessons.findIndex((item) => item.lesson.id === activeLessonId);
  const activeEntry = activeLessonIndex >= 0 ? flatLessons[activeLessonIndex] : flatLessons[0] ?? null;
  const prevEntry = activeLessonIndex > 0 ? flatLessons[activeLessonIndex - 1] : null;
  const nextEntry =
    activeLessonIndex >= 0 && activeLessonIndex < flatLessons.length - 1
      ? flatLessons[activeLessonIndex + 1]
      : null;

  const filteredModules = useMemo(() => {
    if (!activeCourse) return [];
    const q = lessonSearch.trim().toLowerCase();
    if (!q) return activeCourse.modules;
    return activeCourse.modules
      .map((mod) => {
        const modMatch =
          mod.title.toLowerCase().includes(q) || mod.description.toLowerCase().includes(q);
        const matchingLessons = modMatch
          ? mod.lessons
          : mod.lessons.filter(
              (l) => l.title.toLowerCase().includes(q) || l.description.toLowerCase().includes(q)
            );
        return { ...mod, lessons: matchingLessons };
      })
      .filter((mod) => mod.lessons.length > 0);
  }, [activeCourse, lessonSearch]);

  function openCoursesCatalog() {
    setSelectedCourseId(null);
    setLessonSearch('');
    setTab('course');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openCourse(courseId: string) {
    const target = coursesList.find((c) => c.id === courseId);
    if (!target || !target.isUnlocked) return;
    setSelectedCourseId(target.id);
    setLessonSearch('');
    const nextLessonId = target.continueLessonId ?? target.modules[0]?.lessons[0]?.id ?? null;
    setActiveLessonId(nextLessonId);
    const ownerMod = nextLessonId
      ? target.modules.find((m) => m.lessons.some((l) => l.id === nextLessonId))
      : target.modules[0];
    setExpandedModuleId(ownerMod?.id ?? target.modules[0]?.id ?? null);
    setTab('course');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openLesson(lessonId: string) {
    setActiveLessonId(lessonId);
    if (dashboard) {
      const ownerCourse = (dashboard.courses ?? []).find(
        (c) => c.isUnlocked && c.modules.some((m) => m.lessons.some((l) => l.id === lessonId))
      );
      if (ownerCourse) {
        setSelectedCourseId(ownerCourse.id);
        const ownerMod = ownerCourse.modules.find((m) => m.lessons.some((l) => l.id === lessonId));
        if (ownerMod) setExpandedModuleId(ownerMod.id);
      } else {
        const ownerMod = dashboard.modules.find((m) => m.lessons.some((l) => l.id === lessonId));
        if (ownerMod) setExpandedModuleId(ownerMod.id);
      }
    }
    setLessonSearch('');
    setTab('course');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleToggleModule(moduleId: string) {
    setExpandedModuleId((prev) => (prev === moduleId ? null : moduleId));
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateStudentOwnProfile(profileName, profileMobile);
      setDashboard((prev) => (prev ? { ...prev, student: updated } : prev));
      onNotify('success', 'Profile details updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      onNotify('error', 'New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const message = await changeStudentPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onNotify('success', message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  }

  const currentStudent = dashboard?.student ?? initialStudent;
  const isPremium = currentStudent.planTier === 'premium';
  const planLabel = isPremium ? 'Premium' : 'Basic';
  const supportPhone = dashboard?.academy.supportPhone || PREMIUM_SUPPORT_PHONE;
  const supportDigits = supportPhone.replace(/\D/g, '');
  const supportWaUrl =
    supportDigits.length === 10
      ? `https://wa.me/91${supportDigits}`
      : supportDigits.length > 10
        ? `https://wa.me/${supportDigits}`
        : PREMIUM_SUPPORT_WA;

  const selectedSupportLabels: string[] = [];
  if (supportReasons.courseMatter) selectedSupportLabels.push('Course Matter');
  if (supportReasons.siteMatter) selectedSupportLabels.push('Site Matter');
  if (supportReasons.others) selectedSupportLabels.push('Others');

  const isSupportFormValid =
    selectedSupportLabels.length > 0 &&
    (!supportReasons.others || supportOtherText.trim().length > 0);

  const supportMessageLines = [
    'Hello WealthOn Trading Academy Support,',
    '',
    `Name: ${currentStudent.name}`,
    `Plan: ${planLabel}`,
    `Email: ${currentStudent.email}`,
    `Mobile: ${currentStudent.mobile}`,
    `Reason: ${selectedSupportLabels.join(', ')}`,
  ];
  if (supportReasons.others && supportOtherText.trim()) {
    supportMessageLines.push(`Details: ${supportOtherText.trim()}`);
  }
  const supportFormWaUrl = `${supportWaUrl}?text=${encodeURIComponent(supportMessageLines.join('\n'))}`;

  function openSupportModal() {
    setSupportFormError(null);
    setSupportModalOpen(true);
    setMobileMenuOpen(false);
  }

  function closeSupportModal() {
    setSupportModalOpen(false);
    setSupportFormError(null);
  }

  function handleSupportReasonToggle(key: 'courseMatter' | 'siteMatter' | 'others') {
    setSupportReasons((prev) => ({ ...prev, [key]: !prev[key] }));
    setSupportFormError(null);
  }

  function handleSupportSendClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (selectedSupportLabels.length === 0) {
      e.preventDefault();
      setSupportFormError('Please select at least one reason.');
      return;
    }
    if (supportReasons.others && supportOtherText.trim().length === 0) {
      e.preventDefault();
      setSupportFormError('Please enter your reason in the box below.');
      return;
    }
    setSupportFormError(null);
    window.setTimeout(() => {
      setSupportModalOpen(false);
      setSupportReasons({ courseMatter: false, siteMatter: false, others: false });
      setSupportOtherText('');
    }, 250);
  }

  const navItems: Array<{
    id: StudentTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
    { id: 'course', label: 'Course', shortLabel: 'Course', icon: BookOpen },
    {
      id: 'ebooks',
      label: 'E-Book Study',
      shortLabel: 'E-Books',
      icon: FileText,
      badgeCount: ebooks.length > 0 ? ebooks.length : undefined,
    },
    { id: 'quick-links', label: 'Quick Links', shortLabel: 'Links', icon: Link2 },
    {
      id: 'notices',
      label: 'Notices',
      shortLabel: 'Notices',
      icon: Bell,
      badgeCount: unreadNoticeCount > 0 ? unreadNoticeCount : undefined,
    },
    {
      id: 'chat',
      label: 'Chat Support',
      shortLabel: 'Chat',
      icon: MessageCircle,
      badgeCount: unreadChatCount > 0 ? unreadChatCount : undefined,
    },
    {
      id: 'tickets',
      label: 'Raise Ticket',
      shortLabel: 'Ticket',
      icon: LifeBuoy,
      badgeCount: unreadTicketRepliesCount > 0 ? unreadTicketRepliesCount : undefined,
    },
    {
      id: 'video-conference' as StudentTab,
      label: 'Video Conference',
      shortLabel: 'Video',
      icon: Video,
      badgeCount:
        isPremium && vcUpcomingBookings.length > 0 ? vcUpcomingBookings.length : undefined,
    },
    ...(isPremium
      ? [
          {
            id: 'claim-journal' as StudentTab,
            label: 'Claim Journal (2 Mo)',
            shortLabel: 'Claim',
            icon: Gift,
          },
        ]
      : [
          {
            id: 'journal' as StudentTab,
            label: 'Trading Journal',
            shortLabel: 'Journal',
            icon: BookMarked,
          },
        ]),
    { id: 'profile', label: 'My Profile', shortLabel: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-[100dvh] flex bg-[#F8F7FC] text-[#19122B]">
      {/* Desktop Sidebar — sticky full-viewport height so Progress % and Sign Out stay visible without scrolling */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:sticky lg:top-0 lg:h-[100dvh] bg-white border-r border-[#E5E0F2] shrink-0">
        <div className="h-[72px] px-5 flex items-center border-b border-[#E5E0F2] shrink-0">
          <AcademyLogo heightClass="h-10 max-w-[205px]" />
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            const hasUnreadNotice =
              (item.id === 'notices' || item.id === 'chat') && item.badgeCount !== undefined;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'course') {
                    openCoursesCatalog();
                  } else {
                    setTab(item.id);
                  }
                }}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#F3EFFE] text-[#4C1D95] font-semibold'
                    : hasUnreadNotice
                      ? 'bg-[#FEF2F2] text-[#991B1B] font-semibold ring-1 ring-[#FCA5A5]'
                      : 'text-[#5B5273] hover:bg-[#F8F7FC] hover:text-[#19122B]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="relative flex items-center justify-center">
                    <Icon className="w-4 h-4 shrink-0" />
                    {hasUnreadNotice && !active && (
                      <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#DC2626]" />
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </span>
                {item.badgeCount !== undefined && (
                  <span className="relative inline-flex items-center justify-center font-mono text-[11px] font-bold tabular-nums text-white bg-[#DC2626] px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-60" />
                    <span className="relative">{item.badgeCount}</span>
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              if (isPremium) {
                openSupportModal();
              } else {
                setTab('upgrade');
              }
            }}
            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 mt-3 ${
              !isPremium && tab === 'upgrade'
                ? 'bg-[#4C1D95] text-white'
                : 'text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] ring-1 ring-[#C4B5FD]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4 shrink-0" />
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#059669]" />
                </span>
              </span>
              <span className="truncate text-[13px]">Mentor &amp; Technical Support</span>
            </span>
          </button>
        </nav>

        <div className="p-4 border-t border-[#E5E0F2] space-y-3 shrink-0 bg-white">
          <PWAInstallButton variant="sidebar" onNotify={onNotify} />
          <div className="px-1">
            <p className="text-xs text-[#7C7394]">Overall Progress</p>
            <p className="text-sm font-mono font-semibold text-[#4C1D95] tabular-nums mt-0.5">
              {dashboard?.overallProgressPercentage ?? 0}% Completed
            </p>
            <ProgressBar value={dashboard?.overallProgressPercentage ?? 0} size="sm" className="mt-2" />
          </div>
          {isAdminPreview && onSwitchToAdminView && (
            <button
              type="button"
              onClick={onSwitchToAdminView}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-semibold text-[#4C1D95] bg-[#F3EFFE] hover:bg-[#EDE9FE] transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Admin</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-[#5B5273] hover:bg-[#FEF2F2] hover:text-[#991B1B] transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#19122B]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white h-[100dvh] flex flex-col border-r border-[#E5E0F2] shadow-xl">
            <div className="h-[72px] px-5 flex items-center justify-between border-b border-[#E5E0F2] shrink-0">
              <AcademyLogo heightClass="h-10 max-w-[195px]" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-[#E5E0F2] bg-white text-[#5B5273] hover:text-[#19122B] shrink-0"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                const hasUnreadNotice =
                  (item.id === 'notices' || item.id === 'chat') && item.badgeCount !== undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'course') {
                        openCoursesCatalog();
                      } else {
                        setTab(item.id);
                        setMobileMenuOpen(false);
                      }
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#F3EFFE] text-[#4C1D95] font-semibold'
                        : hasUnreadNotice
                          ? 'bg-[#FEF2F2] text-[#991B1B] font-semibold ring-1 ring-[#FCA5A5]'
                          : 'text-[#5B5273] hover:bg-[#F8F7FC]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="relative flex items-center justify-center">
                        <Icon className="w-4 h-4" />
                        {hasUnreadNotice && !active && (
                          <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-75" />
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#DC2626]" />
                          </span>
                        )}
                      </span>
                      <span>{item.label}</span>
                    </span>
                    {item.badgeCount !== undefined && (
                      <span className="relative inline-flex items-center justify-center font-mono text-[11px] font-bold tabular-nums text-white bg-[#DC2626] px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-60" />
                        <span className="relative">{item.badgeCount}</span>
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  if (isPremium) {
                    openSupportModal();
                  } else {
                    setTab('upgrade');
                    setMobileMenuOpen(false);
                  }
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors mt-3 ${
                  !isPremium && tab === 'upgrade'
                    ? 'bg-[#4C1D95] text-white'
                    : 'text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] ring-1 ring-[#C4B5FD]'
                }`}
              >
                <span className="relative flex items-center justify-center shrink-0">
                  <Headphones className="w-4 h-4" />
                  <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#059669]" />
                  </span>
                </span>
                <span>Mentor &amp; Technical Support</span>
              </button>
            </nav>
            <div className="p-4 border-t border-[#E5E0F2] space-y-3 shrink-0 bg-white">
              <PWAInstallButton variant="drawer" onNotify={onNotify} />
              <div className="px-1">
                <p className="text-xs text-[#7C7394]">Overall Progress</p>
                <p className="text-sm font-mono font-semibold text-[#4C1D95] tabular-nums mt-0.5">
                  {dashboard?.overallProgressPercentage ?? 0}% Completed
                </p>
                <ProgressBar value={dashboard?.overallProgressPercentage ?? 0} size="sm" className="mt-2" />
              </div>
              {isAdminPreview && onSwitchToAdminView && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSwitchToAdminView();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-semibold text-[#4C1D95] bg-[#F3EFFE]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Admin</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#991B1B] bg-[#FEF2F2]"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip">
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/98 sm:bg-white/95 sm:backdrop-blur border-b border-[#E5E0F2] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1 text-[#5B5273] hover:text-[#19122B] shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#19122B] truncate">
                {tab === 'dashboard'
                  ? 'Dashboard'
                  : tab === 'course'
                    ? activeCourse
                      ? activeCourse.title
                      : 'Courses'
                    : tab === 'ebooks'
                      ? 'E-Book Study'
                      : tab === 'quick-links'
                        ? 'Quick Links'
                        : tab === 'notices'
                          ? 'Notices'
                          : tab === 'tickets'
                            ? 'Raise Ticket'
                            : tab === 'upgrade'
                              ? 'Mentor & Technical Support'
                              : tab === 'journal'
                                ? 'Trading Journal'
                                : tab === 'claim-journal'
                                  ? 'Claim Trading Journal'
                                  : tab === 'video-conference'
                                    ? 'Video Conference'
                                    : 'Profile'}
              </p>
              <p className="text-xs text-[#7C7394] truncate hidden sm:block">
                {dashboard?.courseName || 'Algo Trading Setup'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className="flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm text-[#5B5273] hover:text-[#4C1D95] whitespace-nowrap shrink-0"
            >
              <span className="font-semibold text-[#19122B] max-w-[140px] sm:max-w-[220px] lg:max-w-none truncate">
                {currentStudent.name}
              </span>
              <span aria-hidden="true" className="text-[#C4B5FD]">·</span>
              <span className={`font-semibold ${isPremium ? 'text-[#5B21B6]' : 'text-[#5B5273]'}`}>
                {planLabel}
              </span>
            </button>
          </div>
        </header>

        <main
          className={`flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0 ${
            tab === 'course' && activeCourse ? 'px-0 pt-0 sm:pt-6' : 'px-3 pt-4 sm:pt-6'
          }`}
        >
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center">
              <BullLoader size="lg" label="Loading your dashboard…" />
            </div>
          ) : error ? (
            <div className="bg-white rounded-2xl border border-[#FECACA] p-6 sm:p-8 text-center max-w-lg mx-auto my-12 space-y-3">
              <BullLoader size="md" />
              <p className="text-sm font-medium text-[#991B1B]">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void fetchDashboard();
                }}
                className="mt-2 px-5 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg"
              >
                Try Again
              </button>
            </div>
          ) : dashboard ? (
            <>
              {/* ========= DASHBOARD TAB ========= */}
              {tab === 'dashboard' && (
                <div className="space-y-6 animate-fade-in">
                  {/* Welcome Banner */}
                  <section className="bg-[#250B52] text-white rounded-2xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
                    <div className="max-w-2xl min-w-0">
                      <p className="text-xs font-medium text-[#DDD6FE]">
                        {dashboard.academy.academyName}
                        <span className="mx-2" aria-hidden="true">·</span>
                        {planLabel} Plan
                        {dashboard.courseCompleted ? ' · Completed' : ''}
                      </p>
                      <h1 className="text-xl sm:text-3xl font-bold tracking-tight mt-1.5 break-words">
                        Welcome back, {dashboard.student.name}
                      </h1>
                      <p className="text-sm sm:text-base text-[#EDE9FE] mt-2 leading-relaxed">
                        {dashboard.courseName}
                      </p>
                      {dashboard.academy.announcement && (
                        <p className="text-xs sm:text-sm text-[#DDD6FE]/90 mt-3 leading-relaxed border-t border-white/15 pt-3">
                          {dashboard.academy.announcement}
                        </p>
                      )}
                    </div>

                    <div className="lg:min-w-[260px] bg-white/12 rounded-xl p-5 sm:backdrop-blur-sm">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-medium text-[#EDE9FE]">Course Progress</span>
                        <span className="text-2xl font-bold font-mono tabular-nums">
                          {dashboard.overallProgressPercentage}%
                        </span>
                      </div>
                      <div className="mt-3 h-2.5 bg-white/20 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#DDD6FE] rounded-full transition-[width] duration-300"
                          style={{ width: `${Math.min(100, dashboard.overallProgressPercentage)}%` }}
                        />
                      </div>
                      {dashboard.continueLessonId && (
                        <button
                          type="button"
                          onClick={() => openLesson(dashboard.continueLessonId!)}
                          className="w-full mt-4 py-2.5 px-4 bg-white text-[#250B52] hover:bg-[#F5F2FF] text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                        >
                          <Play className="w-4 h-4" />
                          <span>Continue Learning</span>
                        </button>
                      )}
                    </div>
                  </section>

                  {/* Unread notice blinking indicator banner */}
                  {unreadNoticeCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('notices')}
                      className="w-full text-left bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FCA5A5] rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors ring-2 ring-[#EF4444]/30"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#DC2626] text-white flex items-center justify-center shrink-0 relative">
                          <Bell className="w-4 h-4" />
                          <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-80" />
                            <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-[#B91C1C] border-2 border-[#FEF2F2]" />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#7F1D1D]">
                            {unreadNoticeCount}{' '}
                            {unreadNoticeCount === 1 ? 'New Notice Available' : 'New Notices Available'}
                          </p>
                          <p className="text-xs text-[#991B1B] truncate">
                            Tap to read important academy updates and portal guidelines.
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#991B1B] whitespace-nowrap shrink-0">
                        Open →
                      </span>
                    </button>
                  )}

                  {/* Video Call Booking & New Slot Notification Banner on Student Dashboard */}
                  {isPremium && vcUpcomingBookings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab('video-conference');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-full text-left bg-[#F5F2FF] hover:bg-[#EDE9FE] border border-[#C4B5FD] rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#4C1D95] text-white flex items-center justify-center shrink-0 relative">
                          <Video className="w-5 h-5" />
                          <span className="absolute -top-1 -right-1 flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-[#059669] border-2 border-[#F5F2FF]" />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#250B52]">
                            {vcUpcomingBookings[0].status === 'confirmed'
                              ? 'Your Video Call is Confirmed!'
                              : 'Video Call Slot Booked — Pending Confirmation'}
                          </p>
                          <p className="text-xs text-[#4C1D95] truncate">
                            {formatSlotDateReadable(vcUpcomingBookings[0].slotDate)} at{' '}
                            {formatTime12Hour(vcUpcomingBookings[0].startTime)} with{' '}
                            {vcUpcomingBookings[0].mentorName} · Reminders every 30 min
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#4C1D95] whitespace-nowrap shrink-0">
                        Open →
                      </span>
                    </button>
                  )}

                  {isPremium && vcUpcomingBookings.length === 0 && vcOpenSlotsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab('video-conference');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-full text-left bg-[#ECFDF5] hover:bg-[#D1FAE5] border border-[#6EE7B7] rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
                          <Video className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#064E3B]">
                            {vcOpenSlotsCount}{' '}
                            {vcOpenSlotsCount === 1
                              ? 'New Video Call Slot Open'
                              : 'New Video Call Slots Open'}
                          </p>
                          <p className="text-xs text-[#047857] truncate">
                            Tap to reserve your 1-on-1 mentor session now.
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#047857] whitespace-nowrap shrink-0">
                        Book →
                      </span>
                    </button>
                  )}

                  {/* Quick Links shortcut banner for fast 1-tap access on mobile & desktop */}
                  <button
                    type="button"
                    onClick={() => {
                      setTab('quick-links');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full text-left bg-white hover:bg-[#FAF9FE] border border-[#E5E0F2] hover:border-[#C4B5FD] rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center shrink-0">
                        <Link2 className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#19122B]">
                          Quick Links — Broker, Algo, Tools &amp; Community
                        </p>
                        <p className="text-xs text-[#5B5273] truncate">
                          Open Dhan, DhanHQ, Cloud AI, Trading Journal, Risk Calculator &amp; WhatsApp
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#4C1D95] whitespace-nowrap shrink-0">
                      Open →
                    </span>
                  </button>

                  {/* 4 KPI Summary Strip */}
                  <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Total Modules</p>
                      <p className="text-2xl sm:text-3xl font-bold text-[#19122B] font-mono tabular-nums mt-1.5">
                        {dashboard.totalModules}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Total Lessons</p>
                      <p className="text-2xl sm:text-3xl font-bold text-[#19122B] font-mono tabular-nums mt-1.5">
                        {dashboard.totalLessons}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Completed Lessons</p>
                      <p className="text-2xl sm:text-3xl font-bold text-[#15803D] font-mono tabular-nums mt-1.5">
                        {dashboard.completedLessons}
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 sm:p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Pending Lessons</p>
                      <p className="text-2xl sm:text-3xl font-bold text-[#5B21B6] font-mono tabular-nums mt-1.5">
                        {dashboard.pendingLessons}
                      </p>
                    </div>
                  </section>

                  {/* Main 2-column grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Module Progress Breakdown */}
                    <section className="lg:col-span-7 bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6">
                      <div className="flex items-center justify-between gap-4 mb-5">
                        <div>
                          <h2 className="text-lg font-semibold text-[#19122B]">Module Progress</h2>
                          <p className="text-xs text-[#7C7394] mt-0.5">
                            Select any module to open its video lessons
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={openCoursesCatalog}
                          className="text-xs font-semibold text-[#5B21B6] hover:text-[#3B0764] whitespace-nowrap shrink-0"
                        >
                          All Courses
                        </button>
                      </div>

                      {dashboard.modules.length === 0 ? (
                        <p className="text-sm text-[#5B5273] py-6">
                          No published modules are available yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#EFEBF7]">
                          {dashboard.modules.map((mod) => (
                            <div key={mod.id} className="py-4 first:pt-0 last:pb-0">
                              <div className="flex items-start justify-between gap-4">
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const firstLesson = mod.lessons[0];
                                      if (firstLesson) openLesson(firstLesson.id);
                                    }}
                                    className="text-sm font-semibold text-[#19122B] hover:text-[#4C1D95] text-left transition-colors"
                                  >
                                    {mod.title}
                                  </button>
                                  <p className="text-xs text-[#7C7394] mt-0.5">
                                    {mod.completedLessons} of {mod.totalLessons} lessons completed
                                    {mod.progressPercentage >= 100 ? ' · Completed' : ''}
                                  </p>
                                </div>
                                <span className="font-mono text-sm font-semibold text-[#4C1D95] tabular-nums shrink-0">
                                  {mod.progressPercentage}%
                                </span>
                              </div>
                              <ProgressBar value={mod.progressPercentage} size="md" className="mt-2.5" />
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Right Column: Recently Watched + Account */}
                    <div className="lg:col-span-5 space-y-6">
                      <section className="bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6">
                        <h2 className="text-lg font-semibold text-[#19122B] mb-4">
                          Recently Watched Lesson
                        </h2>
                        {dashboard.lastWatchedLesson ? (
                          <div className="space-y-4">
                            <button
                              type="button"
                              onClick={() => openLesson(dashboard.lastWatchedLesson!.lessonId)}
                              className="group w-full text-left block"
                            >
                              <SafeThumbnail
                                src={dashboard.lastWatchedLesson.thumbnailUrl}
                                alt={dashboard.lastWatchedLesson.lessonTitle}
                                showPlayOverlay
                                className="w-full aspect-video rounded-xl border border-[#E5E0F2]"
                              />
                              <p className="text-xs text-[#5B21B6] font-medium mt-3">
                                {dashboard.lastWatchedLesson.moduleTitle}
                              </p>
                              <h3 className="text-sm font-semibold text-[#19122B] group-hover:text-[#4C1D95] mt-0.5">
                                {dashboard.lastWatchedLesson.lessonTitle}
                              </h3>
                              <p className="text-xs text-[#7C7394] mt-1">
                                Last watched {formatDateTime(dashboard.lastWatchedLesson.lastWatchedAt)}
                              </p>
                            </button>
                            {dashboard.lastWatchedLesson.durationSeconds > 0 && (
                              <ProgressBar
                                value={dashboard.lastWatchedLesson.watchedPercentage}
                                showLabel
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => openLesson(dashboard.lastWatchedLesson!.lessonId)}
                              className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors"
                            >
                              Resume Lesson
                            </button>
                          </div>
                        ) : (
                          <div className="py-4 text-sm text-[#5B5273] space-y-3">
                            <p>Start with Module 01 to begin your algo trading setup.</p>
                            {dashboard.continueLessonId && (
                              <button
                                type="button"
                                onClick={() => openLesson(dashboard.continueLessonId!)}
                                className="px-4 py-2 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors"
                              >
                                Start First Lesson
                              </button>
                            )}
                          </div>
                        )}
                      </section>

                      <section className="bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6">
                        <div className="flex items-center justify-between mb-3">
                          <h2 className="text-base font-semibold text-[#19122B]">Account Details</h2>
                          <button
                            type="button"
                            onClick={() => setTab('profile')}
                            className="text-xs font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                          >
                            Edit
                          </button>
                        </div>
                        <dl className="space-y-2.5 text-sm">
                          <div className="flex justify-between gap-4">
                            <dt className="text-[#7C7394]">Name</dt>
                            <dd className="font-medium text-[#19122B] text-right">{dashboard.student.name}</dd>
                          </div>
                          <div className="flex justify-between gap-4">
                            <dt className="text-[#7C7394]">Plan</dt>
                            <dd className={`font-semibold text-right ${isPremium ? 'text-[#5B21B6]' : 'text-[#19122B]'}`}>
                              {planLabel}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-4">
                            <dt className="text-[#7C7394] shrink-0">Email</dt>
                            <dd className="font-medium text-[#19122B] text-right truncate min-w-0">
                              {dashboard.student.email}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-4">
                            <dt className="text-[#7C7394]">Mobile</dt>
                            <dd className="font-medium text-[#19122B] font-mono tabular-nums text-right">
                              {dashboard.student.mobile}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-4">
                            <dt className="text-[#7C7394]">Joined</dt>
                            <dd className="text-[#19122B] text-right">
                              {formatDate(dashboard.student.createdAt)}
                            </dd>
                          </div>
                        </dl>

                        {isPremium && (
                          <div className="mt-4 pt-4 border-t border-[#EFEBF7] flex gap-2">
                            <button
                              type="button"
                              onClick={openSupportModal}
                              className="flex-1 py-2 px-3 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Headphones className="w-3.5 h-3.5" />
                              <span>Mentor &amp; Technical Support</span>
                            </button>
                          </div>
                        )}
                      </section>

                      {/* Quick access card to E-Book Study (Basic & Premium) */}
                      <section className="rounded-2xl bg-gradient-to-br from-[#F5F1FF] to-[#EDE9FE] border border-[#DDD6FE] p-5 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[#4C1D95] font-semibold text-sm">
                            <FileText className="w-4 h-4 shrink-0" />
                            <span>E-Book Study</span>
                          </div>
                          <p className="text-xs text-[#5B5273] mt-1 leading-relaxed">
                            {ebooks.length > 0
                              ? `${ebooks.length} study ${ebooks.length === 1 ? 'e-book' : 'e-books'} ready to read in full portrait mode.`
                              : 'Browse topic-wise study PDFs inside the portal.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTab('ebooks');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-3.5 py-2 text-xs font-semibold transition cursor-pointer shadow-sm"
                        >
                          <span>Open</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </section>
                    </div>
                  </div>
                </div>
              )}

              {/* ========= COURSES CATALOG & UNIFIED COURSE PLAYER TAB ========= */}
              {tab === 'course' && !activeCourse && (
                <div className="space-y-5 sm:space-y-6 animate-fade-in">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">My Courses</h1>
                    <p className="text-xs sm:text-sm text-[#5B5273] mt-1">
                      Select an unlocked course to watch classes, or contact admin to unlock
                      additional programs.
                    </p>
                  </div>

                  {coursesList.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-2">
                      <BookOpen className="w-8 h-8 text-[#C4B5FD] mx-auto" />
                      <p className="text-sm font-medium text-[#19122B]">
                        No courses are published yet.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
                      {coursesList.map((course) => {
                        const unlockWaUrl = `${supportWaUrl}?text=${encodeURIComponent(
                          `Hello WealthOn Trading Academy,\n\nI would like to unlock the course: ${course.title}\n\nName: ${currentStudent.name}\nEmail: ${currentStudent.email}\nMobile: ${currentStudent.mobile}`
                        )}`;
                        return (
                          <article
                            key={course.id}
                            className={`bg-white rounded-2xl border overflow-hidden flex flex-col transition-all ${
                              course.isUnlocked
                                ? 'border-[#E5E0F2] hover:border-[#7C3AED] hover:shadow-lg'
                                : 'border-[#E5E0F2] opacity-95'
                            }`}
                          >
                            <div
                              onClick={() => {
                                if (course.isUnlocked) openCourse(course.id);
                              }}
                              className={`relative aspect-video w-full bg-[#250B52] overflow-hidden ${
                                course.isUnlocked ? 'cursor-pointer group' : 'cursor-not-allowed'
                              }`}
                            >
                              {course.thumbnailUrl ? (
                                <img
                                  src={course.thumbnailUrl}
                                  alt={course.title}
                                  loading="lazy"
                                  className={`w-full h-full object-cover transition-transform duration-300 ${
                                    course.isUnlocked
                                      ? 'group-hover:scale-[1.03]'
                                      : 'grayscale-[35%] brightness-[0.6]'
                                  }`}
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[#DDD6FE]">
                                  <BookOpen className="w-10 h-10" />
                                </div>
                              )}

                              <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                                {course.isUnlocked ? (
                                  <span className="px-2.5 py-0.5 rounded-md bg-[#15803D] text-white text-[10px] font-bold uppercase tracking-wide">
                                    Unlocked
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#19122B]/90 text-white text-[10px] font-bold uppercase tracking-wide">
                                    <Lock className="w-3 h-3" />
                                    <span>Locked</span>
                                  </span>
                                )}
                                {course.badge && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#250B52]/90 text-white text-[10px] font-bold uppercase tracking-wide">
                                    {course.badge}
                                  </span>
                                )}
                              </div>

                              {!course.isUnlocked && (
                                <div className="absolute inset-0 flex items-center justify-center bg-[#19122B]/35">
                                  <div className="w-12 h-12 rounded-full bg-white/95 text-[#250B52] shadow-lg flex items-center justify-center">
                                    <Lock className="w-5 h-5" />
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-xs text-[#7C7394] font-mono tabular-nums">
                                  <span>
                                    {course.totalModules}{' '}
                                    {course.totalModules === 1 ? 'module' : 'modules'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {course.totalLessons}{' '}
                                    {course.totalLessons === 1 ? 'lesson' : 'lessons'}
                                  </span>
                                </div>
                                <h2 className="text-base sm:text-lg font-bold text-[#19122B] mt-1 leading-snug">
                                  {course.title}
                                </h2>
                                {course.description && (
                                  <p className="text-xs sm:text-sm text-[#5B5273] mt-1.5 leading-relaxed line-clamp-3">
                                    {course.description}
                                  </p>
                                )}
                              </div>

                              <div className="mt-auto pt-2 space-y-3">
                                {course.isUnlocked ? (
                                  <>
                                    <div>
                                      <div className="flex items-center justify-between text-xs text-[#5B5273] mb-1">
                                        <span>
                                          {course.completedLessons}/{course.totalLessons} completed
                                        </span>
                                        <span className="font-mono font-semibold text-[#4C1D95] tabular-nums">
                                          {course.progressPercentage}%
                                        </span>
                                      </div>
                                      <ProgressBar value={course.progressPercentage} size="sm" />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => openCourse(course.id)}
                                      className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                                    >
                                      <Play className="w-4 h-4" />
                                      <span>
                                        {course.progressPercentage > 0
                                          ? 'Continue Learning'
                                          : 'Open Course'}
                                      </span>
                                    </button>
                                  </>
                                ) : (
                                  <div className="space-y-2">
                                    <p className="text-xs text-[#7C7394] flex items-center gap-1.5">
                                      <Lock className="w-3.5 h-3.5 shrink-0" />
                                      <span>Access not assigned to your account yet.</span>
                                    </p>
                                    <a
                                      href={unlockWaUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-full py-2.5 px-4 bg-[#F5F2FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[#4C1D95] text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      <span>Request Access on WhatsApp</span>
                                    </a>
                                  </div>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {tab === 'course' && activeCourse && (
                <div className="space-y-3 sm:space-y-4">
                  <div className="px-3 pt-3 sm:px-0 sm:pt-0 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={openCoursesCatalog}
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#4C1D95] hover:text-[#3B0764] transition-colors"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>All Courses</span>
                    </button>
                    <p className="text-xs font-semibold text-[#5B5273] truncate max-w-[70%] sm:max-w-none">
                      {activeCourse.title}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-6 items-start">
                    {/* Left: Responsive Video Player & Lesson Info */}
                    <div className="xl:col-span-8 space-y-3 sm:space-y-5 min-w-0">
                      {activeEntry ? (
                        <>
                          <div className="bg-white w-full rounded-none sm:rounded-2xl border-b sm:border border-[#E5E0F2] p-0 sm:p-3">
                            <YouTubeLessonPlayer
                              lesson={activeEntry.lesson}
                              studentUid={currentStudent.id}
                              onProgressSaved={handleLessonProgressSaved}
                            />
                          </div>

                        <div className="mx-3 sm:mx-0 bg-white rounded-xl sm:rounded-2xl border border-[#E5E0F2] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
                            <div className="min-w-0">
                              <p className="text-[11px] sm:text-xs font-semibold text-[#5B21B6] truncate">
                                {activeEntry.moduleTitle}
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                Lesson {activeEntry.lesson.sortOrder}
                              </p>
                              <h1 className="text-base sm:text-2xl font-bold text-[#19122B] mt-0.5 sm:mt-1 leading-snug">
                                {activeEntry.lesson.title}
                              </h1>
                            </div>
                            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                              <button
                                type="button"
                                disabled={!prevEntry}
                                onClick={() => prevEntry && openLesson(prevEntry.lesson.id)}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-[#E5E0F2] text-[#19122B] hover:bg-[#F5F2FF] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
                              >
                                <ArrowLeft className="w-4 h-4" />
                                <span>Previous</span>
                              </button>
                              <button
                                type="button"
                                disabled={!nextEntry}
                                onClick={() => nextEntry && openLesson(nextEntry.lesson.id)}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#4C1D95] text-white hover:bg-[#3B0764] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
                              >
                                <span>Next Lesson</span>
                                <ArrowRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {activeEntry.lesson.durationSeconds > 0 && (
                            <div className="pt-3 border-t border-[#EFEBF7]">
                              <div className="flex items-center justify-between text-xs text-[#5B5273] mb-1.5">
                                <span>Lesson progress</span>
                                <span className="font-mono font-semibold text-[#4C1D95] tabular-nums">
                                  {activeEntry.lesson.progress.watchedPercentage}%
                                </span>
                              </div>
                              <ProgressBar value={activeEntry.lesson.progress.watchedPercentage} size="md" />
                            </div>
                          )}

                          {activeEntry.lesson.description && (
                            <div className="pt-3 border-t border-[#EFEBF7]">
                              <h2 className="text-sm font-semibold text-[#19122B] mb-1.5">
                                About this lesson
                              </h2>
                              <p className="text-sm text-[#5B5273] leading-relaxed">
                                {activeEntry.lesson.description}
                              </p>
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center">
                        <p className="text-sm text-[#5B5273]">
                          No video lessons have been published yet.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Right / Below: Exclusive Accordion Module & Lesson List with Thumbnails */}
                  <aside className="mx-3 sm:mx-0 xl:col-span-4 bg-white rounded-xl sm:rounded-2xl border border-[#E5E0F2] overflow-hidden flex flex-col xl:max-h-[calc(100vh-7rem)] xl:sticky xl:top-20">
                    <div className="p-4 border-b border-[#E5E0F2] space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-[#19122B]">Course Modules</h2>
                        <span className="text-xs font-mono text-[#5B21B6] tabular-nums">
                          {activeCourse.totalModules} modules · {activeCourse.totalLessons} lessons
                        </span>
                      </div>
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={lessonSearch}
                          onChange={(e) => setLessonSearch(e.target.value)}
                          placeholder="Search modules or lessons..."
                          className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#DCD5EC] bg-[#F8F7FC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>
                    </div>

                    <div className="overflow-y-auto flex-1 divide-y divide-[#EFEBF7]">
                      {filteredModules.map((mod) => {
                        const isOpen =
                          lessonSearch.trim().length > 0 ? true : expandedModuleId === mod.id;
                        return (
                          <div key={mod.id}>
                            <button
                              type="button"
                              onClick={() => handleToggleModule(mod.id)}
                              className={`w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left transition-colors ${
                                isOpen ? 'bg-[#F3EFFE]' : 'bg-[#FAF9FE] hover:bg-[#F5F2FF]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#19122B] leading-snug">
                                  {mod.title}
                                </p>
                                <p className="text-[11px] text-[#7C7394] font-mono tabular-nums mt-0.5">
                                  {mod.totalLessons} {mod.totalLessons === 1 ? 'lesson' : 'lessons'}
                                  {mod.progressPercentage > 0 ? ` · ${mod.progressPercentage}%` : ''}
                                </p>
                              </div>
                              {isOpen ? (
                                <ChevronDown className="w-4 h-4 text-[#4C1D95] shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-[#5B5273] shrink-0" />
                              )}
                            </button>

                            {isOpen && (
                              <div className="divide-y divide-[#F2EFFA] bg-white">
                                {mod.lessons.map((lesson) => {
                                  const isSelected = activeEntry?.lesson.id === lesson.id;
                                  return (
                                    <button
                                      key={lesson.id}
                                      type="button"
                                      onClick={() => openLesson(lesson.id)}
                                      className={`w-full p-3 text-left flex items-start gap-3 transition-colors ${
                                        isSelected
                                          ? 'bg-[#F5F2FF] text-[#250B52]'
                                          : 'hover:bg-[#FAF9FE] text-[#19122B]'
                                      }`}
                                    >
                                      <div className="relative w-24 shrink-0">
                                        <SafeThumbnail
                                          src={lesson.thumbnailUrl}
                                          alt={lesson.title}
                                          showPlayOverlay={isSelected}
                                          className={`w-full aspect-video rounded-lg border ${
                                            isSelected ? 'border-[#6D28D9]' : 'border-[#E5E0F2]'
                                          }`}
                                        />
                                        {lesson.progress.isCompleted && (
                                          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white flex items-center justify-center shadow-sm">
                                            <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                                          </span>
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-1 pt-0.5">
                                        <p
                                          className={`text-xs leading-snug line-clamp-2 ${
                                            isSelected ? 'font-semibold text-[#4C1D95]' : 'font-medium'
                                          }`}
                                        >
                                          {lesson.title}
                                        </p>
                                        {lesson.progress.isCompleted ? (
                                          <p className="text-[11px] font-semibold text-[#15803D] mt-1">
                                            Completed
                                          </p>
                                        ) : lesson.durationSeconds > 0 ? (
                                          <>
                                            <div className="flex items-center justify-between text-[11px] text-[#7C7394] mt-1 font-mono tabular-nums">
                                              <span>{formatDuration(lesson.durationSeconds)}</span>
                                              <span className="text-[#4C1D95]">
                                                {lesson.progress.watchedPercentage}%
                                              </span>
                                            </div>
                                            <ProgressBar
                                              value={lesson.progress.watchedPercentage}
                                              size="sm"
                                              className="mt-1.5"
                                            />
                                          </>
                                        ) : isSelected ? (
                                          <p className="text-[11px] font-medium text-[#5B21B6] mt-1">
                                            Now playing
                                          </p>
                                        ) : null}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {filteredModules.length === 0 && (
                        <p className="p-6 text-xs text-center text-[#7C7394]">
                          No modules or lessons match your search.
                        </p>
                      )}
                    </div>
                  </aside>
                  </div>
                </div>
              )}

              {/* ========= NOTICES TAB ========= */}
              {tab === 'notices' && (
                <div className="space-y-5 max-w-4xl animate-fade-in">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">
                      Academy Notices
                    </h1>
                    <p className="text-xs sm:text-sm text-[#5B5273] mt-1">
                      Important updates, schedule announcements, and student portal guidelines.
                    </p>
                  </div>

                  {!isAdminPreview && (
                    <PushNotificationButton role="student" variant="card" onNotify={onNotify} />
                  )}

                  {loadingNotices ? (
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 flex items-center justify-center">
                      <BullLoader size="md" label="Loading notices…" />
                    </div>
                  ) : notices.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 text-center space-y-2">
                      <Bell className="w-7 h-7 text-[#C4B5FD] mx-auto" />
                      <p className="text-sm font-medium text-[#19122B]">No notices yet</p>
                      <p className="text-xs text-[#7C7394]">
                        Check back here for updates from WealthOn Trading Academy.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {notices.map((notice) => (
                        <article
                          key={notice.id}
                          className={`rounded-2xl border p-5 sm:p-6 space-y-2.5 ${
                            notice.isImportant
                              ? 'bg-[#F5F2FF] border-[#C4B5FD]'
                              : 'bg-white border-[#E5E0F2]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Bell
                                className={`w-4 h-4 shrink-0 ${
                                  notice.isImportant ? 'text-[#4C1D95]' : 'text-[#7C7394]'
                                }`}
                              />
                              <h2 className="text-base font-bold text-[#19122B] leading-snug">
                                {notice.title}
                              </h2>
                            </div>
                            {notice.isImportant && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#4C1D95] text-white shrink-0">
                                Important
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-[#3F3752] leading-relaxed whitespace-pre-line">
                            {notice.message}
                          </p>
                          <p className="text-xs text-[#7C7394] pt-1">
                            Posted {formatDateTime(notice.createdAt)}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ========= RAISE TICKET TAB ========= */}
              {tab === 'tickets' && (
                <StudentTicketsPage
                  student={currentStudent}
                  tickets={tickets}
                  onTicketsChange={setTickets}
                  loading={loadingTickets}
                  onNotify={onNotify}
                />
              )}

              {/* ========= PROFILE TAB ========= */}
              {tab === 'profile' && (
                <div className="space-y-5 animate-fade-in">
                  {/* Profile sub-page navigation: Details | Certificate */}
                  <div className="flex flex-wrap items-center gap-2 bg-white rounded-2xl border border-[#E5E0F2] p-2">
                    <button
                      type="button"
                      onClick={() => setProfileSubTab('details')}
                      className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                        profileSubTab === 'details'
                          ? 'bg-[#4C1D95] text-white shadow-xs'
                          : 'text-[#5B5273] hover:bg-[#F5F2FF] hover:text-[#250B52]'
                      }`}
                    >
                      <User className="w-4 h-4" />
                      <span>Profile Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileSubTab('certificate')}
                      className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                        profileSubTab === 'certificate'
                          ? 'bg-[#4C1D95] text-white shadow-xs'
                          : 'text-[#5B5273] hover:bg-[#F5F2FF] hover:text-[#250B52]'
                      }`}
                    >
                      <Award className="w-4 h-4" />
                      <span>Certificate</span>
                    </button>
                  </div>

                  {profileSubTab === 'certificate' ? (
                    <StudentCertificatePage onNotify={onNotify} />
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <section className="bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-5">
                    <div>
                      <h1 className="text-xl font-bold text-[#19122B]">My Profile</h1>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Plan: <strong className="text-[#4C1D95]">{planLabel}</strong>
                      </p>
                    </div>

                    <form onSubmit={handleSaveProfile} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Email Address
                        </label>
                        <input
                          type="email"
                          disabled
                          value={dashboard.student.email}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm text-[#5B5273]"
                        />
                      </div>
                      <div>
                        <label htmlFor="p-name" className="block text-sm font-medium text-[#19122B] mb-1">
                          Full Name
                        </label>
                        <input
                          id="p-name"
                          type="text"
                          required
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>
                      <div>
                        <label htmlFor="p-mobile" className="block text-sm font-medium text-[#19122B] mb-1">
                          Mobile Number
                        </label>
                        <input
                          id="p-mobile"
                          type="tel"
                          required
                          value={profileMobile}
                          onChange={(e) => setProfileMobile(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="px-5 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                      >
                        {savingProfile ? 'Saving…' : 'Save Changes'}
                      </button>
                    </form>
                  </section>

                  <section className="bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-5">
                    <div>
                      <h2 className="text-xl font-bold text-[#19122B]">Change Password</h2>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Choose a strong password to keep your account secure.
                      </p>
                    </div>

                    <form onSubmit={handleChangePassword} className="space-y-4">
                      <div>
                        <label htmlFor="cp-curr" className="block text-sm font-medium text-[#19122B] mb-1">
                          Current Password
                        </label>
                        <input
                          id="cp-curr"
                          type="password"
                          required
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>
                      <div>
                        <label htmlFor="cp-new" className="block text-sm font-medium text-[#19122B] mb-1">
                          New Password
                        </label>
                        <input
                          id="cp-new"
                          type="password"
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>
                      <div>
                        <label htmlFor="cp-conf" className="block text-sm font-medium text-[#19122B] mb-1">
                          Confirm New Password
                        </label>
                        <input
                          id="cp-conf"
                          type="password"
                          required
                          minLength={6}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingPassword}
                        className="px-5 py-2.5 bg-[#250B52] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                      >
                        {savingPassword ? 'Updating…' : 'Update Password'}
                      </button>
                    </form>
                  </section>

                  {!isAdminPreview && (
                    <div className="lg:col-span-2">
                      <PushNotificationButton role="student" variant="card" onNotify={onNotify} />
                    </div>
                  )}

                  {isPremium && (
                    <section className="lg:col-span-2 bg-[#F5F2FF] rounded-2xl border border-[#DDD6FE] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#250B52]">
                          Mentor &amp; Technical Support
                        </h3>
                        <p className="text-sm text-[#5B5273] mt-0.5">
                          Reach WealthOn Trading Academy mentors directly on WhatsApp for course
                          and technical assistance.
                        </p>
                      </div>
                      <div className="flex items-stretch sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={openSupportModal}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap w-full sm:w-auto"
                        >
                          <Headphones className="w-4 h-4" />
                          <span>WhatsApp Support</span>
                        </button>
                      </div>
                    </section>
                  )}
                    </div>
                  )}
                </div>
              )}

              {/* ========= QUICK LINKS TAB (All Students) ========= */}
              {tab === 'quick-links' && (
                <div className="space-y-6 animate-fade-in">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">Quick Links</h1>
                    <p className="text-sm text-[#5B5273] mt-1">
                      Tap any card below to open the official broker, algo platform, trading tool,
                      or WealthOn community directly.
                    </p>
                  </div>

                  {loadingQuickLinks ? (
                    <div className="py-16 flex items-center justify-center">
                      <BullLoader size="md" label="Loading quick links…" />
                    </div>
                  ) : quickLinksError ? (
                    <div className="bg-white rounded-2xl border border-[#FECACA] p-8 text-center space-y-3">
                      <p className="text-sm font-medium text-[#991B1B]">{quickLinksError}</p>
                      <button
                        type="button"
                        onClick={() => void loadQuickLinksList()}
                        className="px-4 py-2 bg-[#4C1D95] text-white text-sm font-semibold rounded-lg"
                      >
                        Retry
                      </button>
                    </div>
                  ) : quickLinks.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center text-sm text-[#5B5273]">
                      No quick links are published yet. Check back soon.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                      {quickLinks.map((link) => (
                        <a
                          key={link.id}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (!isAdminPreview) {
                              recordStudentQuickLinkClick(link.id);
                            }
                          }}
                          className="group bg-white rounded-2xl border border-[#E5E0F2] hover:border-[#7C3AED] hover:shadow-lg overflow-hidden flex flex-col transition-all duration-150"
                        >
                          <div className="relative aspect-video bg-[#19122B] overflow-hidden">
                            {link.imageUrl ? (
                              <img
                                src={link.imageUrl}
                                alt={link.title}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[#A78BFA]">
                                <Link2 className="w-10 h-10" />
                              </div>
                            )}
                            {link.badge && (
                              <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-md bg-[#250B52]/90 text-white text-[10px] font-bold tracking-wide uppercase">
                                {link.badge}
                              </span>
                            )}
                            <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white/90 text-[#4C1D95] flex items-center justify-center shadow-sm">
                              <ExternalLink className="w-3.5 h-3.5" />
                            </span>
                          </div>

                          <div className="p-4 flex-1 flex flex-col gap-1.5">
                            <h2 className="text-sm sm:text-base font-bold text-[#19122B] group-hover:text-[#4C1D95] leading-snug transition-colors">
                              {link.title}
                            </h2>
                            {link.description && (
                              <p className="text-xs sm:text-sm text-[#5B5273] leading-relaxed line-clamp-2">
                                {link.description}
                              </p>
                            )}
                            <div className="mt-auto pt-3 flex items-center gap-1.5 text-xs font-semibold text-[#4C1D95]">
                              <span>Open Official Site</span>
                              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                            </div>
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ========= UPGRADE TO PREMIUM TAB (Basic Plan Students Only) ========= */}
              {tab === 'upgrade' && !isPremium && (
                <UpgradeToPremiumPage
                  student={dashboard.student}
                  onOpenJournal={() => {
                    setTab('journal');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onNotify={onNotify}
                />
              )}

              {/* ========= TRADING JOURNAL TAB (Basic Plan Students Only) ========= */}
              {tab === 'journal' && !isPremium && (
                <TradingJournalPage
                  onOpenUpgrade={() => {
                    setTab('upgrade');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              )}

              {/* ========= E-BOOK STUDY TAB (Basic & Premium Students) ========= */}
              {tab === 'ebooks' && (
                <StudentEbookStudyPage
                  ebooks={ebooks}
                  loading={loadingEbooks}
                  onOpenEbook={(book) => setReadingEbook(book)}
                  onNotify={onNotify}
                />
              )}

              {/* ========= PRIVATE 1-TO-1 TECHNICAL SUPPORT CHAT (Basic & Premium) ========= */}
              {tab === 'chat' && !isAdminPreview && (
                <StudentChatPage
                  student={dashboard.student}
                  onUnreadChange={setUnreadChatCount}
                  onNotify={onNotify}
                />
              )}

              {/* ========= VIDEO CONFERENCE (Basic sees Upgrade + Slots, Premium books & joins) ========= */}
              {tab === 'video-conference' && (
                <StudentVideoConferencePage
                  planTier={isPremium ? 'premium' : 'basic'}
                  supportPhone={supportPhone}
                  onOpenUpgrade={() => {
                    setTab('upgrade');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onNotify={onNotify}
                />
              )}

              {/* ========= CLAIM TRADING JOURNAL TAB (Premium Plan Students Only) ========= */}
              {tab === 'claim-journal' && isPremium && (
                <ClaimJournalPage
                  student={dashboard.student}
                  onNotify={onNotify}
                />
              )}
            </>
          ) : null}
        </main>

        {/* Full-screen Portrait PDF Reader — hides all portal options while reading */}
        {readingEbook && (
          <EbookPortraitReader
            title={readingEbook.title}
            category={readingEbook.category}
            fileUrl={
              isAdminPreview
                ? `/api/admin/ebooks/${encodeURIComponent(readingEbook.id)}/file`
                : `/api/student/ebooks/${encodeURIComponent(readingEbook.id)}/file`
            }
            onDownload={() =>
              downloadEbookPdf(
                readingEbook.id,
                readingEbook.originalName || `${readingEbook.title}.pdf`,
                isAdminPreview
              ).catch((err) => {
                onNotify('error', err instanceof Error ? err.message : 'Unable to download PDF.');
              })
            }
            onClose={() => setReadingEbook(null)}
          />
        )}

        {/* Simple Mobile Bottom Navigation Bar — Course, Notices, Claim/Journal, Profile, Support */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/98 sm:bg-white/95 sm:backdrop-blur border-t border-[#E5E0F2] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16">
            <button
              type="button"
              onClick={openCoursesCatalog}
              className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                tab === 'course' ? 'text-[#4C1D95] font-semibold' : 'text-[#7C7394]'
              }`}
            >
              <BookOpen className="w-5 h-5" />
              <span>Course</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('notices')}
              className={`relative flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                tab === 'notices'
                  ? 'text-[#4C1D95] font-semibold'
                  : unreadNoticeCount > 0
                    ? 'text-[#DC2626] font-bold notice-blink'
                    : 'text-[#7C7394]'
              }`}
            >
              <span className="relative">
                <Bell className="w-5 h-5" />
                {unreadNoticeCount > 0 && (
                  <span className="absolute -top-1 -right-1.5 flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-85" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-[#DC2626] border-2 border-white" />
                  </span>
                )}
              </span>
              <span>Notices</span>
            </button>

            {isPremium ? (
              <button
                type="button"
                onClick={() => setTab('claim-journal')}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  tab === 'claim-journal' ? 'text-[#4C1D95] font-semibold' : 'text-[#7C7394]'
                }`}
              >
                <Gift className="w-5 h-5" />
                <span>Claim</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTab('upgrade')}
                className={`relative flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors ${
                  tab === 'upgrade' ? 'text-[#4C1D95]' : 'text-[#059669] notice-blink'
                }`}
              >
                <span className="relative">
                  <Headphones className="w-5 h-5" />
                  <span className="absolute -top-1 -right-1.5 flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#059669] border border-white" />
                  </span>
                </span>
                <span>Support</span>
              </button>
            )}

            {isPremium ? (
              <button
                type="button"
                onClick={openSupportModal}
                className="relative flex flex-col items-center justify-center gap-1 text-[10px] font-semibold text-[#059669] notice-blink transition-colors"
              >
                <span className="relative">
                  <Headphones className="w-5 h-5" />
                  <span className="absolute -top-1 -right-1.5 flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#059669] border border-white" />
                  </span>
                </span>
                <span>Support</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTab('journal')}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  tab === 'journal' ? 'text-[#15803D] font-semibold' : 'text-[#7C7394]'
                }`}
              >
                <BookMarked className="w-5 h-5" />
                <span>Journal</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                tab === 'profile' ? 'text-[#4C1D95] font-semibold' : 'text-[#7C7394]'
              }`}
            >
              <User className="w-5 h-5" />
              <span>Profile</span>
            </button>
          </div>
        </nav>
      </div>

      {/* Mentor & Technical Support Checklist Form Modal → WhatsApp */}
      {isPremium && supportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px]"
          onClick={closeSupportModal}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#F5F2FF] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#4C1D95] text-white flex items-center justify-center shrink-0">
                  <Headphones className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#250B52]">
                    Mentor &amp; Technical Support
                  </h2>
                  <p className="text-xs text-[#5B5273]">Direct WhatsApp Support</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeSupportModal}
                className="w-9 h-9 flex items-center justify-center text-[#5B5273] hover:text-[#19122B] bg-white border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg shrink-0"
                aria-label="Close support form"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                  Student Name
                </label>
                <input
                  type="text"
                  readOnly
                  value={currentStudent.name}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0F2] bg-[#F8F7FC] text-sm font-semibold text-[#19122B]"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-[#5B5273] mb-1">
                  Select Reason
                </legend>

                <label className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E0F2] hover:bg-[#FAF9FE] cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={supportReasons.courseMatter}
                    onChange={() => handleSupportReasonToggle('courseMatter')}
                    className="w-4 h-4 rounded accent-[#4C1D95]"
                  />
                  <span className="text-sm font-medium text-[#19122B]">Course Matter</span>
                </label>

                <label className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E0F2] hover:bg-[#FAF9FE] cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={supportReasons.siteMatter}
                    onChange={() => handleSupportReasonToggle('siteMatter')}
                    className="w-4 h-4 rounded accent-[#4C1D95]"
                  />
                  <span className="text-sm font-medium text-[#19122B]">Site Matter</span>
                </label>

                <label className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E0F2] hover:bg-[#FAF9FE] cursor-pointer transition-colors">
                  <input
                    type="checkbox"
                    checked={supportReasons.others}
                    onChange={() => handleSupportReasonToggle('others')}
                    className="w-4 h-4 rounded accent-[#4C1D95]"
                  />
                  <span className="text-sm font-medium text-[#19122B]">Others</span>
                </label>
              </fieldset>

              {supportReasons.others && (
                <div>
                  <label
                    htmlFor="support-other-reason"
                    className="block text-xs font-semibold text-[#5B5273] mb-1"
                  >
                    Enter your reason
                  </label>
                  <textarea
                    id="support-other-reason"
                    rows={3}
                    value={supportOtherText}
                    onChange={(e) => {
                      setSupportOtherText(e.target.value);
                      setSupportFormError(null);
                    }}
                    placeholder="Write your question or issue here…"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                  />
                </div>
              )}

              {supportFormError && (
                <p className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                  {supportFormError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeSupportModal}
                  className="px-4 py-2.5 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] hover:bg-[#F8F7FC] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <a
                  href={isSupportFormValid ? supportFormWaUrl : '#'}
                  target={isSupportFormValid ? '_blank' : undefined}
                  rel={isSupportFormValid ? 'noopener noreferrer' : undefined}
                  onClick={handleSupportSendClick}
                  className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors ${
                    isSupportFormValid
                      ? 'bg-[#15803D] hover:bg-[#166534] text-white'
                      : 'bg-[#15803D]/60 text-white cursor-pointer'
                  }`}
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
