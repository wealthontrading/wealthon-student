import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Download,
  Eye,
  FileText,
  Gift,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  AcademyInfo,
  AdminAccountRecord,
  AdminChatThread,
  AdminCourse,
  AdminModule,
  AdminStats,
  AdminStudentDetail,
  AdminStudentRow,
  EbookItem,
  EbookViewSummary,
  JournalClaimItem,
  NoticeItem,
  PlanTier,
  QuickLinkClickSummary,
  QuickLinkItem,
  SupportTicketItem,
  UpgradeRequestItem,
  VideoSlotItem,
} from '../shared/types';
import { formatDate, formatDateTime, formatDuration } from '../lib/api';
import {
  createAdminStudentAccount,
  deleteAdminNotice,
  deleteAdminStudent,
  exportDatabaseBackupJson,
  getAdminStudentDetail,
  loadAdminCertificates,
  loadAdminChatThreads,
  loadAdminEbookViews,
  loadAdminPortalSnapshot,
  loadAdminQuickLinkClicks,
  resetAdminStudentPassword,
  restoreDatabaseBackupJson,
  saveAcademySettings,
  saveAdminNotice,
  updateAdminCredentials,
  updateAdminStudent,
} from '../lib/serverStore';
import { installChatAudioUnlockListeners, playChatNotificationSound } from '../lib/chatAudio';
import { AcademyLogo, BullLoader, ConfirmModal, ProgressBar } from './BrandUI';
import { AdminCourseManager } from './AdminCourseManager';
import { AdminQuickLinksManager } from './AdminQuickLinksManager';
import { AdminTicketsManager } from './AdminTicketsManager';
import { AdminUpgradeRequestsManager } from './AdminUpgradeRequestsManager';
import { AdminJournalClaimsManager } from './AdminJournalClaimsManager';
import { AdminEbooksManager } from './AdminEbooksManager';
import { AdminChatManager } from './AdminChatManager';
import { AdminVideoConferenceManager } from './AdminVideoConferenceManager';
import { AdminPremiumWhatsAppPage } from './AdminPremiumWhatsAppPage';
import { AdminCertificatesManager } from './AdminCertificatesManager';
import {
  formatSlotDateReadable,
  formatTime12Hour,
  loadAdminVideoConferenceOverview,
} from '../lib/videoConferenceApi';
import { SendStudentEmailModal } from './SendStudentEmailModal';
import type { StudentEmailContext, StudentEmailTemplate } from '../lib/adminEmail';
import { PWAInstallButton } from './PWAInstallButton';
import { PushNotificationButton } from './PushNotificationButton';
import {
  consumeOpenTabParam,
  installPushServiceWorkerListener,
  syncPushSubscriptionIfGranted,
} from '../lib/pushNotifications';

type AdminTab =
  | 'dashboard'
  | 'students'
  | 'premium-students'
  | 'courses'
  | 'ebooks'
  | 'quick-links'
  | 'notices'
  | 'chat'
  | 'video-conference'
  | 'certificates'
  | 'tickets'
  | 'upgrade-requests'
  | 'journal-claims'
  | 'progress'
  | 'settings';

interface AdminPortalProps {
  initialAdmin: AdminAccountRecord;
  onSwitchToStudentView?: () => void;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AdminPortal({
  initialAdmin,
  onSwitchToStudentView,
  onLogout,
  onNotify,
}: AdminPortalProps) {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [adminUser, setAdminUser] = useState<AdminAccountRecord>(initialAdmin);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [allStudents, setAllStudents] = useState<AdminStudentRow[]>([]);
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [modules, setModules] = useState<AdminModule[]>([]);
  const [academy, setAcademy] = useState<AcademyInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingCertificatesCount, setPendingCertificatesCount] = useState(0);

  // Student filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);

  // Detailed student report modal
  const [selectedDetail, setSelectedDetail] = useState<AdminStudentDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reset password modal (sets temporary password directly)
  const [resetTarget, setResetTarget] = useState<AdminStudentRow | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [resetting, setResetting] = useState(false);

  // Add Student modal
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addMobile, setAddMobile] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addPlan, setAddPlan] = useState<PlanTier>('basic');
  const [addCourseIds, setAddCourseIds] = useState<string[]>([]);
  const [creatingStudent, setCreatingStudent] = useState(false);

  // Edit Student modal
  const [editStudentTarget, setEditStudentTarget] = useState<AdminStudentRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editPlan, setEditPlan] = useState<PlanTier>('basic');
  const [savingEditStudent, setSavingEditStudent] = useState(false);

  // Approve / manage course access modal
  const [courseAccessTarget, setCourseAccessTarget] = useState<{
    id: string;
    name: string;
    email: string;
    mode: 'approve' | 'edit';
  } | null>(null);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [savingCourseAccess, setSavingCourseAccess] = useState(false);

  // Delete student modal
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<AdminStudentRow | null>(null);

  // Notices management state
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [editingNotice, setEditingNotice] = useState<NoticeItem | null>(null);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeImportant, setNoticeImportant] = useState(false);
  const [savingNotice, setSavingNotice] = useState(false);
  const [deleteNoticeTarget, setDeleteNoticeTarget] = useState<NoticeItem | null>(null);
  const [expandedNoticeReadsId, setExpandedNoticeReadsId] = useState<Record<string, boolean>>({});

  // Quick Links management state & Admin-only click analytics
  const [quickLinks, setQuickLinks] = useState<QuickLinkItem[]>([]);
  const [quickLinkClickSummaries, setQuickLinkClickSummaries] = useState<QuickLinkClickSummary[]>([]);

  // Private 1-to-1 Student Chats state
  const [chatThreads, setChatThreads] = useState<AdminChatThread[]>([]);
  const [unreadChatTotal, setUnreadChatTotal] = useState(0);
  const lastSeenStudentChatMsgIdRef = useRef<number>(0);
  const chatPollInitRef = useRef<boolean>(false);

  // Account settings forms
  const [newAdminId, setNewAdminId] = useState(initialAdmin.adminId);
  const [currentAdminPass, setCurrentAdminPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');
  const [savingAdminCreds, setSavingAdminCreds] = useState(false);

  const [academyForm, setAcademyForm] = useState<AcademyInfo>({
    academyName: 'WealthOn Trading Academy',
    courseName: 'Algo Trading Setup',
    tagline: '',
    supportEmail: '',
    supportPhone: '',
    courseOverview: '',
    announcement: '',
  });
  const [savingAcademy, setSavingAcademy] = useState(false);

  // Export / Restore state
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);

  // Support tickets, upgrade requests, journal claims, and E-Books state
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [upgradeRequests, setUpgradeRequests] = useState<UpgradeRequestItem[]>([]);
  const [journalClaims, setJournalClaims] = useState<JournalClaimItem[]>([]);
  const [ebooks, setEbooks] = useState<EbookItem[]>([]);
  const [ebookViewSummaries, setEbookViewSummaries] = useState<EbookViewSummary[]>([]);
  const [videoSlots, setVideoSlots] = useState<VideoSlotItem[]>([]);
  const [emailModalContext, setEmailModalContext] = useState<StudentEmailContext | null>(null);
  // Strictly in-memory map for the current admin tab session (never stored in DB/localStorage)
  const recentPasswordsRef = useRef<Map<string, string>>(new Map());

  const snapshotSeqRef = useRef(0);
  const tabRef = useRef<AdminTab>(tab);
  tabRef.current = tab;
  const mobileMenuOpenRef = useRef(mobileMenuOpen);
  mobileMenuOpenRef.current = mobileMenuOpen;
  const overlaysRef = useRef({
    selectedDetail: false,
    addStudentOpen: false,
    editStudentTarget: false,
    courseAccessTarget: false,
    resetTarget: false,
    deleteStudentTarget: false,
    deleteNoticeTarget: false,
  });
  overlaysRef.current = {
    selectedDetail: Boolean(selectedDetail),
    addStudentOpen,
    editStudentTarget: Boolean(editStudentTarget),
    courseAccessTarget: Boolean(courseAccessTarget),
    resetTarget: Boolean(resetTarget),
    deleteStudentTarget: Boolean(deleteStudentTarget),
    deleteNoticeTarget: Boolean(deleteNoticeTarget),
  };

  const isPopNavRef = useRef(false);
  const historyInitializedRef = useRef(false);
  const lastHistoryKeyRef = useRef<string>('');

  // Keep mobile back button / edge swipe inside Admin Portal (closes modals/drawer first, then returns to previous tab)
  useEffect(() => {
    const buildState = (t: AdminTab, sentinel = false) => ({
      wealthonPortal: 'admin',
      sentinel,
      tab: t,
    });

    if (!historyInitializedRef.current) {
      historyInitializedRef.current = true;
      window.history.replaceState(buildState('dashboard', true), '');
      window.history.pushState(buildState('dashboard', false), '');
      lastHistoryKeyRef.current = 'dashboard';
    }

    const onPopState = (event: PopStateEvent) => {
      const ov = overlaysRef.current;
      if (ov.deleteNoticeTarget) {
        setDeleteNoticeTarget(null);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (ov.deleteStudentTarget) {
        setDeleteStudentTarget(null);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (ov.courseAccessTarget) {
        setCourseAccessTarget(null);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (ov.editStudentTarget) {
        setEditStudentTarget(null);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (ov.resetTarget) {
        setResetTarget(null);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (ov.addStudentOpen) {
        setAddStudentOpen(false);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (ov.selectedDetail) {
        setSelectedDetail(null);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }
      if (mobileMenuOpenRef.current) {
        setMobileMenuOpen(false);
        window.history.pushState(buildState(tabRef.current, false), '');
        return;
      }

      const st = event.state as {
        wealthonPortal?: string;
        sentinel?: boolean;
        tab?: AdminTab;
      } | null;

      if (st && st.wealthonPortal === 'admin' && !st.sentinel && st.tab) {
        isPopNavRef.current = true;
        lastHistoryKeyRef.current = st.tab;
        setTab(st.tab);
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      // Reached root sentinel: stay safely inside Admin Portal on Dashboard
      if (tabRef.current !== 'dashboard') {
        isPopNavRef.current = true;
        lastHistoryKeyRef.current = 'dashboard';
        setTab('dashboard');
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      window.history.pushState(buildState('dashboard', false), '');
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
    if (tab === lastHistoryKeyRef.current) return;
    lastHistoryKeyRef.current = tab;
    window.history.pushState(
      {
        wealthonPortal: 'admin',
        sentinel: false,
        tab,
      },
      ''
    );
  }, [tab]);

  const refreshSnapshot = useCallback(async (opts?: { silent?: boolean }) => {
    const isSilent = Boolean(opts?.silent);
    const seq = ++snapshotSeqRef.current;
    try {
      const snap = await loadAdminPortalSnapshot();
      if (seq !== snapshotSeqRef.current) return;
      setStats(snap.stats);
      setAcademy(snap.academy);
      if (!isSilent || tabRef.current !== 'settings') {
        setAcademyForm(snap.academy);
      }
      setAllStudents(snap.students);
      setCourses(snap.courses);
      setModules(snap.modules);
      setNotices(snap.notices);
      setQuickLinks(snap.quickLinks);
      setQuickLinkClickSummaries(snap.quickLinkClickSummaries);
      setTickets(snap.tickets);
      setUpgradeRequests(snap.upgradeRequests);
      setJournalClaims(snap.journalClaims);
      setEbooks(snap.ebooks);
      setEbookViewSummaries(snap.ebookViewSummaries);
      void loadAdminVideoConferenceOverview()
        .then((vc) => {
          if (seq === snapshotSeqRef.current) {
            setVideoSlots(vc.slots || []);
          }
        })
        .catch(() => {
          // Non-fatal background sync
        });
    } catch (err) {
      if (seq === snapshotSeqRef.current && !isSilent) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load academy records.');
      }
    } finally {
      if (seq === snapshotSeqRef.current) {
        setLoading(false);
      }
    }
  }, [onNotify]);

  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot]);

  // Live background sync keeps online status, notice reads, claims, tickets, and progress up to date
  useEffect(() => {
    const onFocus = () => {
      void refreshSnapshot({ silent: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshSnapshot({ silent: true });
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshSnapshot({ silent: true });
      }
    }, 10_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [refreshSnapshot]);

  // Install audio unlock, silent push sync, openTab deep-link, & notification click listener
  useEffect(() => {
    installChatAudioUnlockListeners();
    void syncPushSubscriptionIfGranted('admin');
    const openTab = consumeOpenTabParam();
    if (
      openTab === 'chat' ||
      openTab === 'video-conference' ||
      openTab === 'certificates' ||
      openTab === 'premium-students'
    ) {
      setTab(openTab as AdminTab);
    }
    const cleanup = installPushServiceWorkerListener((nextTab) => {
      if (
        nextTab === 'chat' ||
        nextTab === 'video-conference' ||
        nextTab === 'certificates' ||
        nextTab === 'premium-students'
      ) {
        setTab(nextTab as AdminTab);
      }
    }, 'admin');
    return cleanup;
  }, []);

  // Load pending certificate badge count quietly
  useEffect(() => {
    let active = true;
    const syncCertCount = async () => {
      try {
        const list = await loadAdminCertificates();
        if (active) {
          setPendingCertificatesCount(list.filter((c) => c.status === 'pending').length);
        }
      } catch {
        // Silent background badge sync
      }
    };
    void syncCertCount();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncCertCount();
      }
    }, 30000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Fast 4s poll for student chats so blinking unread badge & phone chime fire immediately
  useEffect(() => {
    let cancelled = false;
    const pollChats = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await loadAdminChatThreads();
        if (cancelled) return;
        setChatThreads(res.threads);
        setUnreadChatTotal(res.totalUnread);
        if (
          chatPollInitRef.current &&
          res.latestStudentMessageId > lastSeenStudentChatMsgIdRef.current
        ) {
          playChatNotificationSound();
          if (tabRef.current !== 'chat') {
            onNotify('info', 'New chat message received from a student!');
          }
        }
        lastSeenStudentChatMsgIdRef.current = Math.max(
          lastSeenStudentChatMsgIdRef.current,
          res.latestStudentMessageId
        );
        chatPollInitRef.current = true;
      } catch {
        // Ignore transient network errors
      }
    };
    void pollChats();
    const id = window.setInterval(() => void pollChats(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [onNotify]);

  const handleRefreshQuickLinkClicks = useCallback(async () => {
    try {
      const summaries = await loadAdminQuickLinkClicks();
      setQuickLinkClickSummaries(summaries);
    } catch {
      // Ignore transient error
    }
  }, []);

  const handleRefreshEbookViews = useCallback(async () => {
    try {
      const summaries = await loadAdminEbookViews();
      setEbookViewSummaries(summaries);
    } catch {
      // Ignore transient error
    }
  }, []);

  const handleChatThreadsChange = useCallback(
    (nextThreads: AdminChatThread[], totalUnread: number) => {
      setChatThreads(nextThreads);
      setUnreadChatTotal(totalUnread);
    },
    []
  );

  const openTicketsCount = tickets.filter((t) => t.status === 'open').length;
  const pendingUpgradeCount = upgradeRequests.filter(
    (r) => r.status === 'pending' && r.wantsUpgrade
  ).length;
  const pendingJournalClaimsCount = journalClaims.filter((c) => !c.isConfirmed).length;
  const liveStudentsCount = allStudents.filter((s) => Boolean(s.isOnlineNow)).length;

  const students = allStudents.filter((s) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q) ||
      s.mobile.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (statusFilter === 'all') return true;
    if (statusFilter === 'live') return Boolean(s.isOnlineNow);
    if (statusFilter === 'basic' || statusFilter === 'premium') return s.planTier === statusFilter;
    if (statusFilter === 'active') return s.isActive;
    if (statusFilter === 'inactive') return !s.isActive;
    return s.approvalStatus === statusFilter;
  });

  function openStudentEmailModal(
    student: {
      id: string;
      name: string;
      email: string;
      mobile?: string;
      planTier?: PlanTier;
      assignedCourseIds?: string[];
    },
    opts?: {
      password?: string;
      initialTemplate?: StudentEmailTemplate;
      contextLabel?: string;
      assignedCourseCount?: number;
    }
  ) {
    const emailKey = student.email.trim().toLowerCase();
    const cachedPassword =
      opts?.password ||
      recentPasswordsRef.current.get(student.id) ||
      recentPasswordsRef.current.get(emailKey) ||
      '';
    setEmailModalContext({
      studentName: student.name,
      studentEmail: student.email,
      studentMobile: student.mobile,
      planTier: student.planTier,
      password: cachedPassword || undefined,
      assignedCourseCount:
        opts?.assignedCourseCount ??
        (Array.isArray(student.assignedCourseIds) ? student.assignedCourseIds.length : undefined),
      initialTemplate: opts?.initialTemplate ?? 'activation',
      contextLabel: opts?.contextLabel,
    });
  }

  async function updateStudentStatus(
    id: string,
    patch: {
      approvalStatus?: 'pending' | 'approved' | 'rejected';
      isActive?: boolean;
      planTier?: PlanTier;
      assignedCourseIds?: string[];
    },
    successMsg: string
  ) {
    try {
      await updateAdminStudent(id, patch);
      if (selectedDetail?.student.id === id) {
        const refreshed = await getAdminStudentDetail(id);
        setSelectedDetail(refreshed);
      }
      await refreshSnapshot();
      onNotify('success', successMsg);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update student.');
    }
  }

  function openAddStudentModal() {
    setAddName('');
    setAddEmail('');
    setAddMobile('');
    setAddPassword('');
    setAddPlan('basic');
    const firstPublished = courses.find((c) => c.isPublished) ?? courses[0];
    setAddCourseIds(firstPublished ? [firstPublished.id] : []);
    setAddStudentOpen(true);
  }

  function toggleAddCourse(courseId: string) {
    setAddCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setCreatingStudent(true);
    try {
      const createdPassword = addPassword;
      const fallbackEmail = addEmail.trim().toLowerCase();
      const fallbackName = addName.trim();
      const fallbackMobile = addMobile.trim();
      const fallbackPlan = addPlan;
      const created = await createAdminStudentAccount({
        name: fallbackName,
        email: fallbackEmail,
        mobile: fallbackMobile,
        password: createdPassword,
        planTier: fallbackPlan,
        assignedCourseIds: addCourseIds,
      });
      const resolvedEmail = (created.email || fallbackEmail).trim().toLowerCase();
      if (created.id) {
        recentPasswordsRef.current.set(created.id, createdPassword);
      }
      if (resolvedEmail) {
        recentPasswordsRef.current.set(resolvedEmail, createdPassword);
      }
      setAddStudentOpen(false);
      await refreshSnapshot();
      onNotify(
        'success',
        `Student account created for ${created.name || fallbackName} (${resolvedEmail}).`
      );
      openStudentEmailModal(
        {
          id: created.id || '',
          name: created.name || fallbackName,
          email: created.email || fallbackEmail,
          mobile: created.mobile || fallbackMobile,
          planTier: created.planTier || fallbackPlan,
          assignedCourseIds: created.assignedCourseIds?.length
            ? created.assignedCourseIds
            : addCourseIds,
        },
        {
          password: createdPassword,
          assignedCourseCount: addCourseIds.length,
          initialTemplate: 'activation',
          contextLabel: 'Account Created — Send Welcome Email',
        }
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not create student account.');
    } finally {
      setCreatingStudent(false);
    }
  }

  function openEditStudentModal(s: AdminStudentRow) {
    setEditStudentTarget(s);
    setEditName(s.name);
    setEditEmail(s.email);
    setEditMobile(s.mobile);
    setEditPlan(s.planTier);
  }

  async function handleSaveEditStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!editStudentTarget) return;
    setSavingEditStudent(true);
    try {
      await updateAdminStudent(editStudentTarget.id, {
        name: editName,
        email: editEmail,
        mobile: editMobile,
        planTier: editPlan,
      });
      if (selectedDetail?.student.id === editStudentTarget.id) {
        setSelectedDetail(await getAdminStudentDetail(editStudentTarget.id));
      }
      setEditStudentTarget(null);
      await refreshSnapshot();
      onNotify('success', `Updated details for ${editName}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update student details.');
    } finally {
      setSavingEditStudent(false);
    }
  }

  function openCourseAccessModal(
    student: { id: string; name: string; email: string; assignedCourseIds?: string[] },
    mode: 'approve' | 'edit'
  ) {
    const existing = student.assignedCourseIds ?? [];
    if (mode === 'approve' && existing.length === 0) {
      const firstPublished = courses.find((c) => c.isPublished) ?? courses[0];
      setSelectedCourseIds(firstPublished ? [firstPublished.id] : []);
    } else {
      setSelectedCourseIds([...existing]);
    }
    setCourseAccessTarget({ id: student.id, name: student.name, email: student.email, mode });
  }

  function toggleCourseSelection(courseId: string) {
    setSelectedCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  }

  async function handleSaveCourseAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!courseAccessTarget) return;
    setSavingCourseAccess(true);
    try {
      const targetSnapshot = courseAccessTarget;
      const matchedStudent = allStudents.find((s) => s.id === targetSnapshot.id);
      if (targetSnapshot.mode === 'approve') {
        await updateStudentStatus(
          targetSnapshot.id,
          { approvalStatus: 'approved', isActive: true, assignedCourseIds: selectedCourseIds },
          `${targetSnapshot.name} approved with access to ${selectedCourseIds.length} ${
            selectedCourseIds.length === 1 ? 'course' : 'courses'
          }.`
        );
        setCourseAccessTarget(null);
        openStudentEmailModal(
          {
            id: targetSnapshot.id,
            name: targetSnapshot.name,
            email: targetSnapshot.email,
            mobile: matchedStudent?.mobile,
            planTier: matchedStudent?.planTier ?? 'basic',
          },
          {
            assignedCourseCount: selectedCourseIds.length,
            initialTemplate: 'activation',
            contextLabel: 'Activation Complete — Send Login Email',
          }
        );
      } else {
        await updateAdminStudent(targetSnapshot.id, {
          assignedCourseIds: selectedCourseIds,
        });
        if (selectedDetail?.student.id === targetSnapshot.id) {
          setSelectedDetail(await getAdminStudentDetail(targetSnapshot.id));
        }
        await refreshSnapshot();
        onNotify(
          'success',
          `Course access updated for ${targetSnapshot.name} (${selectedCourseIds.length} ${
            selectedCourseIds.length === 1 ? 'course' : 'courses'
          }).`
        );
        setCourseAccessTarget(null);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save course access.');
    } finally {
      setSavingCourseAccess(false);
    }
  }

  async function openStudentReport(studentId: string) {
    setLoadingDetail(true);
    setSelectedDetail(null);
    try {
      const detail = await getAdminStudentDetail(studentId);
      setSelectedDetail(detail);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load student report.');
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleResetStudentPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordInput.length < 6) {
      onNotify('error', 'New password must be at least 6 characters long.');
      return;
    }
    setResetting(true);
    try {
      const targetStudent = resetTarget;
      const newPass = resetPasswordInput;
      const msg = await resetAdminStudentPassword(targetStudent.id, newPass);
      recentPasswordsRef.current.set(targetStudent.id, newPass);
      recentPasswordsRef.current.set(targetStudent.email.trim().toLowerCase(), newPass);
      setResetTarget(null);
      setResetPasswordInput('');
      await refreshSnapshot();
      onNotify('success', msg);
      openStudentEmailModal(targetStudent, {
        password: newPass,
        initialTemplate: 'password-reset',
        contextLabel: 'Password Updated — Send New Login Email',
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setResetting(false);
    }
  }

  async function handleDeleteStudent() {
    if (!deleteStudentTarget) return;
    try {
      await deleteAdminStudent(deleteStudentTarget.id);
      if (selectedDetail?.student.id === deleteStudentTarget.id) {
        setSelectedDetail(null);
      }
      await refreshSnapshot();
      onNotify('success', 'Student account removed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteStudentTarget(null);
    }
  }

  function startEditNotice(notice: NoticeItem) {
    setEditingNotice(notice);
    setNoticeTitle(notice.title);
    setNoticeMessage(notice.message);
    setNoticeImportant(notice.isImportant);
  }

  function resetNoticeForm() {
    setEditingNotice(null);
    setNoticeTitle('');
    setNoticeMessage('');
    setNoticeImportant(false);
  }

  async function handleSaveNotice(e: React.FormEvent) {
    e.preventDefault();
    setSavingNotice(true);
    try {
      await saveAdminNotice(editingNotice?.id ?? null, {
        title: noticeTitle,
        message: noticeMessage,
        isImportant: noticeImportant,
      });
      const wasEditing = Boolean(editingNotice);
      resetNoticeForm();
      await refreshSnapshot();
      onNotify('success', wasEditing ? 'Notice updated.' : 'Notice published.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save notice.');
    } finally {
      setSavingNotice(false);
    }
  }

  async function handleConfirmDeleteNotice() {
    if (!deleteNoticeTarget) return;
    try {
      await deleteAdminNotice(deleteNoticeTarget.id);
      if (editingNotice?.id === deleteNoticeTarget.id) resetNoticeForm();
      await refreshSnapshot();
      onNotify('success', 'Notice deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete notice.');
    } finally {
      setDeleteNoticeTarget(null);
    }
  }

  async function handleSaveAdminCredentials(e: React.FormEvent) {
    e.preventDefault();
    if (!currentAdminPass) {
      onNotify('error', 'Please enter your current admin password to save changes.');
      return;
    }
    if (newAdminPass && newAdminPass !== confirmAdminPass) {
      onNotify('error', 'New admin passwords do not match.');
      return;
    }
    setSavingAdminCreds(true);
    try {
      const res = await updateAdminCredentials({
        currentPassword: currentAdminPass,
        newAdminId,
        newPassword: newAdminPass || undefined,
      });
      setAdminUser(res.admin);
      setCurrentAdminPass('');
      setNewAdminPass('');
      setConfirmAdminPass('');
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update credentials.');
    } finally {
      setSavingAdminCreds(false);
    }
  }

  async function handleSaveAcademyInfo(e: React.FormEvent) {
    e.preventDefault();
    setSavingAcademy(true);
    try {
      const saved = await saveAcademySettings(academyForm);
      setAcademy(saved);
      setAcademyForm(saved);
      onNotify('success', 'Academy information updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save academy settings.');
    } finally {
      setSavingAcademy(false);
    }
  }

  async function handleDownloadBackup() {
    setDownloadingBackup(true);
    try {
      const data = await exportDatabaseBackupJson();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `wealthon-backup-${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('success', 'Full academy backup downloaded as JSON.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to export backup.');
    } finally {
      setDownloadingBackup(false);
    }
  }

  async function handleRestoreBackupFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoringBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await restoreDatabaseBackupJson(parsed);
      await refreshSnapshot();
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to restore backup file.');
    } finally {
      setRestoringBackup(false);
    }
  }

  const pendingQueue = allStudents.filter((s) => s.approvalStatus === 'pending');
  const upcomingVideoBookings = videoSlots.filter(
    (s) => s.status === 'booked' || s.status === 'confirmed'
  );
  const pendingVideoBookingsCount = videoSlots.filter((s) => s.status === 'booked').length;

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    blink?: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    {
      id: 'students',
      label: 'Students',
      icon: Users,
      count:
        liveStudentsCount > 0
          ? liveStudentsCount
          : stats?.pendingStudents
            ? stats.pendingStudents
            : undefined,
      blink: liveStudentsCount > 0,
    },
    {
      id: 'premium-students',
      label: 'Premium Students',
      icon: Crown,
      count: stats?.premiumStudents ? stats.premiumStudents : undefined,
    },
    { id: 'courses', label: 'Course Content', icon: BookOpen },
    {
      id: 'ebooks',
      label: 'E-Book Study',
      icon: FileText,
      count: ebooks.length ? ebooks.length : undefined,
    },
    {
      id: 'quick-links',
      label: 'Quick Links',
      icon: Link2,
      count: quickLinks.length ? quickLinks.length : undefined,
    },
    {
      id: 'notices',
      label: 'Notices',
      icon: Bell,
      count: notices.length ? notices.length : undefined,
    },
    {
      id: 'chat',
      label: 'Student Chats',
      icon: MessageCircle,
      count: unreadChatTotal > 0 ? unreadChatTotal : undefined,
      blink: unreadChatTotal > 0,
    },
    {
      id: 'tickets',
      label: 'Support Tickets',
      icon: LifeBuoy,
      count: openTicketsCount > 0 ? openTicketsCount : undefined,
    },
    {
      id: 'upgrade-requests',
      label: 'Upgrade Requests',
      icon: Crown,
      count: pendingUpgradeCount > 0 ? pendingUpgradeCount : undefined,
    },
    {
      id: 'journal-claims',
      label: 'Journal Claims',
      icon: Gift,
      count: pendingJournalClaimsCount > 0 ? pendingJournalClaimsCount : undefined,
      blink: pendingJournalClaimsCount > 0,
    },
    {
      id: 'video-conference',
      label: 'Video Conference',
      icon: Video,
      count: upcomingVideoBookings.length > 0 ? upcomingVideoBookings.length : undefined,
      blink: pendingVideoBookingsCount > 0,
    },
    {
      id: 'certificates',
      label: 'Certificates',
      icon: Award,
      count: pendingCertificatesCount > 0 ? pendingCertificatesCount : undefined,
      blink: pendingCertificatesCount > 0,
    },
    { id: 'progress', label: 'Progress Reports', icon: BarChart3 },
    { id: 'settings', label: 'Account Settings', icon: Settings },
  ];

  return (
    <div className="min-h-[100dvh] flex bg-[#F8F7FC] text-[#19122B]">
      {/* Desktop Sidebar — sticky full-viewport height so Sign Out stays visible without scrolling */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:sticky lg:top-0 lg:h-[100dvh] bg-[#250B52] text-white shrink-0">
        <div className="h-[72px] px-5 flex items-center bg-white border-b border-[#E5E0F2] shrink-0">
          <AcademyLogo heightClass="h-10 max-w-[205px]" />
        </div>

        <div className="px-5 pt-5 pb-2 shrink-0">
          <p className="text-xs font-medium text-[#DDD6FE]">Admin Portal</p>
          <p className="text-sm font-semibold truncate mt-0.5">{adminUser.adminId}</p>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white/15 text-white font-semibold'
                    : 'text-[#DDD6FE] hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="relative flex items-center justify-center">
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.blink && (
                      <span className="absolute -top-1 -right-1 flex h-2 w-2">
                        <span
                          className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-80 ${
                            item.id === 'students'
                              ? 'bg-[#10B981]'
                              : item.id === 'chat'
                                ? 'bg-[#F43F5E]'
                                : 'bg-[#F59E0B]'
                          }`}
                        />
                        <span
                          className={`relative inline-flex rounded-full h-2 w-2 ${
                            item.id === 'students'
                              ? 'bg-[#10B981]'
                              : item.id === 'chat'
                                ? 'bg-[#E11D48]'
                                : 'bg-[#F59E0B]'
                          }`}
                        />
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono text-xs tabular-nums text-white px-1.5 py-0.5 rounded-md ${
                      item.blink && item.id === 'students'
                        ? 'bg-[#059669]'
                        : item.blink && item.id === 'chat'
                          ? 'notice-blink bg-[#E11D48]'
                          : item.blink
                          ? 'bg-[#D97706]'
                          : 'bg-[#7C3AED]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          <PWAInstallButton variant="dark-sidebar" onNotify={onNotify} />
          {onSwitchToStudentView && (
            <button
              type="button"
              onClick={onSwitchToStudentView}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-white bg-white/15 hover:bg-white/20 transition-colors"
            >
              <Eye className="w-4 h-4" />
              <span>Student View</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-[#DDD6FE] hover:bg-white/10 hover:text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#19122B]/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] bg-[#250B52] text-white h-[100dvh] flex flex-col">
            <div className="h-[72px] px-5 flex items-center justify-between bg-white border-b border-[#E5E0F2] shrink-0">
              <AcademyLogo heightClass="h-10 max-w-[195px]" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-lg border border-[#E5E0F2] bg-white text-[#5B5273] hover:text-[#19122B] shrink-0"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                      active ? 'bg-white/15 text-white font-semibold' : 'text-[#DDD6FE]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="relative flex items-center justify-center">
                        <Icon className="w-4 h-4" />
                        {item.blink && (
                          <span className="absolute -top-1 -right-1 flex h-2 w-2">
                            <span
                              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-80 ${
                                item.id === 'students'
                                  ? 'bg-[#10B981]'
                                  : item.id === 'chat'
                                    ? 'bg-[#F43F5E]'
                                    : 'bg-[#F59E0B]'
                              }`}
                            />
                            <span
                              className={`relative inline-flex rounded-full h-2 w-2 ${
                                item.id === 'students'
                                  ? 'bg-[#10B981]'
                                  : item.id === 'chat'
                                    ? 'bg-[#E11D48]'
                                    : 'bg-[#F59E0B]'
                              }`}
                            />
                          </span>
                        )}
                      </span>
                      <span>{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span
                        className={`font-mono text-xs tabular-nums text-white px-1.5 py-0.5 rounded-md ${
                          item.blink && item.id === 'students'
                            ? 'bg-[#059669]'
                            : item.blink && item.id === 'chat'
                              ? 'notice-blink bg-[#E11D48]'
                              : item.blink
                                ? 'bg-[#D97706]'
                                : 'bg-[#7C3AED]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-2.5 shrink-0">
              <PWAInstallButton variant="dark-sidebar" onNotify={onNotify} />
              {onSwitchToStudentView && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSwitchToStudentView();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-white bg-white/15"
                >
                  <Eye className="w-4 h-4" />
                  <span>Student View</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-white bg-white/10"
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
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/98 sm:bg-white/95 sm:backdrop-blur border-b border-[#E5E0F2] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1 text-[#5B5273] shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#19122B] truncate">
                {academy?.academyName || 'WealthOn Trading Academy'} — Administration
              </p>
              <p className="text-xs text-[#7C7394] truncate hidden sm:block">
                {academy?.courseName || 'Algo Trading Setup'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void refreshSnapshot();
                onNotify('info', 'Dashboard data refreshed.');
              }}
              className="px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-[#4C1D95] border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Refresh</span>
              <span className="hidden sm:inline">Refresh Data</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center">
              <BullLoader size="lg" label="Loading Admin Portal…" />
            </div>
          ) : (
            <>
              {/* ========= A. ADMIN DASHBOARD ========= */}
              {tab === 'dashboard' && stats && (
                <div className="space-y-6 animate-fade-in">
                  <div>
                    <h1 className="text-2xl font-bold text-[#19122B]">Admin Overview</h1>
                    <p className="text-sm text-[#5B5273] mt-1">
                      Real-time student, course structure, and learning statistics.
                    </p>
                  </div>

                  {/* Primary KPI Grid */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Total Registered</p>
                      <p className="text-3xl font-bold text-[#19122B] font-mono tabular-nums mt-1.5">
                        {stats.totalStudents}
                      </p>
                      <p className="text-xs text-[#7C7394] mt-1">
                        {stats.basicStudents} Basic · {stats.premiumStudents} Premium
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Approved Students</p>
                      <p className="text-3xl font-bold text-[#15803D] font-mono tabular-nums mt-1.5">
                        {stats.approvedStudents}
                      </p>
                      <p className="text-xs text-[#7C7394] mt-1">
                        {stats.activeStudents} active · {stats.totalCompletedEnrollments} completed
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Pending Approvals</p>
                      <p className="text-3xl font-bold text-[#B45309] font-mono tabular-nums mt-1.5">
                        {stats.pendingStudents}
                      </p>
                      <p className="text-xs text-[#7C7394] mt-1">
                        {stats.rejectedStudents} rejected
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-5">
                      <p className="text-xs font-medium text-[#7C7394]">Avg. Course Progress</p>
                      <p className="text-3xl font-bold text-[#4C1D95] font-mono tabular-nums mt-1.5">
                        {stats.averageCourseProgress}%
                      </p>
                      <p className="text-xs text-[#7C7394] mt-1">
                        {stats.publishedModules} modules · {stats.publishedLessons} lessons
                      </p>
                    </div>
                  </div>

                  {/* Video Call Booking Notification Banner on Admin Dashboard */}
                  {upcomingVideoBookings.length > 0 && (
                    <section className="rounded-2xl border border-[#DDD6FE] bg-[#F5F2FF] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#4C1D95] text-white flex items-center justify-center shrink-0 relative">
                          <Video className="w-5 h-5" />
                          {pendingVideoBookingsCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex h-3 w-3">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F59E0B] opacity-85" />
                              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#D97706] border-2 border-[#F5F2FF]" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#250B52]">
                            {pendingVideoBookingsCount > 0
                              ? `${pendingVideoBookingsCount} Video Call ${
                                  pendingVideoBookingsCount === 1 ? 'Booking' : 'Bookings'
                                } Pending Confirmation`
                              : `${upcomingVideoBookings.length} Upcoming Confirmed Video ${
                                  upcomingVideoBookings.length === 1 ? 'Call' : 'Calls'
                                }`}
                          </p>
                          <p className="text-xs text-[#4C1D95] mt-0.5 truncate">
                            Next: <strong>{upcomingVideoBookings[0].studentName || 'Student'}</strong> with{' '}
                            {upcomingVideoBookings[0].mentorName} ·{' '}
                            {formatSlotDateReadable(upcomingVideoBookings[0].slotDate)} at{' '}
                            {formatTime12Hour(upcomingVideoBookings[0].startTime)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('video-conference')}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Open Video Conference →
                      </button>
                    </section>
                  )}

                  {/* Secondary Actions Row */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <section className="lg:col-span-8 bg-white rounded-2xl border border-[#E5E0F2] p-6">
                      <div className="flex items-center justify-between gap-4 mb-4">
                        <h2 className="text-lg font-semibold text-[#19122B]">
                          Pending Registration Requests
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter('pending');
                            setTab('students');
                          }}
                          className="text-xs font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                        >
                          Manage All
                        </button>
                      </div>

                      {pendingQueue.length === 0 ? (
                        <p className="text-sm text-[#5B5273] py-6">
                          No pending student approval requests right now. New student registrations
                          will appear here automatically.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#EFEBF7]">
                          {pendingQueue.slice(0, 6).map((s) => (
                            <div
                              key={s.id}
                              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#19122B]">{s.name}</p>
                                <p className="text-xs text-[#5B5273]">
                                  {s.email} · <span className="font-mono">{s.mobile}</span> ·{' '}
                                  {formatDate(s.createdAt)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openCourseAccessModal(s, 'approve')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg whitespace-nowrap shrink-0"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openStudentEmailModal(s, {
                                      initialTemplate: 'activation',
                                      contextLabel: 'Send Email to Student',
                                    })
                                  }
                                  className="p-1.5 text-[#4C1D95] border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg shrink-0"
                                  title="Send email via help.wealthon@gmail.com"
                                  aria-label={`Send email to ${s.name}`}
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateStudentStatus(
                                      s.id,
                                      { approvalStatus: 'rejected' },
                                      `${s.name}'s request rejected.`
                                    )
                                  }
                                  className="px-3 py-1.5 text-xs font-medium text-[#991B1B] border border-[#FECACA] hover:bg-[#FEF2F2] rounded-lg whitespace-nowrap shrink-0"
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="lg:col-span-4 bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-4">
                      <h2 className="text-lg font-semibold text-[#19122B]">Quick Controls</h2>
                      <div className="space-y-2.5 text-sm">
                        <div className="flex justify-between py-2 border-b border-[#EFEBF7]">
                          <span className="text-[#5B5273]">Courses</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {stats.totalCourses ?? courses.length} ({stats.publishedCourses ?? courses.filter((c) => c.isPublished).length} published)
                          </span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-[#EFEBF7]">
                          <span className="text-[#5B5273]">Course Modules</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {stats.totalModules} ({stats.publishedModules} published)
                          </span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-[#EFEBF7]">
                          <span className="text-[#5B5273]">Video Lessons</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {stats.totalLessons} ({stats.publishedLessons} published)
                          </span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-[#EFEBF7]">
                          <span className="text-[#5B5273]">Password Reset Requests</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              stats.openResetRequests > 0 ? 'text-[#B45309]' : 'text-[#19122B]'
                            }`}
                          >
                            {stats.openResetRequests}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setTab('courses')}
                          className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors"
                        >
                          Manage Course Content
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab('progress')}
                          className="w-full py-2.5 px-4 border border-[#E5E0F2] text-[#19122B] hover:bg-[#F5F2FF] text-sm font-medium rounded-lg transition-colors"
                        >
                          Open Progress Reports
                        </button>
                      </div>
                    </section>
                  </div>
                </div>
              )}

              {/* ========= B. STUDENT MANAGEMENT ========= */}
              {tab === 'students' && (
                <div className="space-y-6 animate-fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h1 className="text-2xl font-bold text-[#19122B]">Student Management</h1>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Create student accounts, approve or deactivate access, assign courses, edit
                        details, and inspect individual learning records.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openAddStudentModal}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add Student</span>
                    </button>
                  </div>

                  {/* Search & Filter Toolbar */}
                  <div className="bg-white rounded-2xl border border-[#E5E0F2] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-[#7C7394] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by name, email, or mobile..."
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#DCD5EC] bg-[#F8F7FC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                      />
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-[#F2EFFA] rounded-xl overflow-x-auto">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'live', label: `Live (${liveStudentsCount})`, isLive: true },
                        { id: 'pending', label: 'Pending' },
                        { id: 'approved', label: 'Approved' },
                        { id: 'basic', label: 'Basic' },
                        { id: 'premium', label: 'Premium' },
                        { id: 'rejected', label: 'Rejected' },
                        { id: 'active', label: 'Active' },
                        { id: 'inactive', label: 'Inactive' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setStatusFilter(f.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                            statusFilter === f.id
                              ? f.isLive
                                ? 'bg-[#ECFDF5] text-[#047857] shadow-sm ring-1 ring-[#6EE7B7]'
                                : 'bg-white text-[#4C1D95] shadow-sm'
                              : f.isLive && liveStudentsCount > 0
                                ? 'text-[#059669] hover:bg-[#ECFDF5]'
                                : 'text-[#5B5273] hover:text-[#19122B]'
                          }`}
                        >
                          {f.isLive && liveStudentsCount > 0 && (
                            <span className="relative flex h-2 w-2 shrink-0">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#059669]" />
                            </span>
                          )}
                          <span>{f.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Students Accordion List (Single-open for clean mobile & desktop use) */}
                  <div className="bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden">
                    {students.length > 0 ? (
                      <div className="divide-y divide-[#EFEBF7]">
                        {students.map((s) => {
                          const isExpanded = expandedStudentId === s.id;
                          const statusLabel =
                            s.approvalStatus === 'pending'
                              ? 'Pending'
                              : s.approvalStatus === 'rejected'
                                ? 'Rejected'
                                : s.isActive
                                  ? 'Active'
                                  : 'Inactive';
                          const statusBadgeClass =
                            s.approvalStatus === 'pending'
                              ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                              : s.approvalStatus === 'rejected' || !s.isActive
                                ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                                : 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';

                          return (
                            <div
                              key={s.id}
                              className={isExpanded ? 'bg-[#FAF9FE]' : 'bg-white'}
                            >
                              {/* Collapsed Header: Name + Status + Arrow, plus Progress & Last Login */}
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedStudentId((prev) => (prev === s.id ? null : s.id))
                                }
                                aria-expanded={isExpanded}
                                aria-label={`${isExpanded ? 'Hide' : 'Show'} details for ${s.name}`}
                                className="w-full min-h-[64px] px-4 py-3 text-left hover:bg-[#FAF9FE] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6D28D9]/40"
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <div className="min-w-0 flex-1 flex items-center gap-2">
                                    {s.isOnlineNow && (
                                      <span
                                        className="relative flex h-2 w-2 shrink-0"
                                        title="Live now"
                                        aria-label="Live now"
                                      >
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#059669]" />
                                      </span>
                                    )}
                                    <span className="min-w-0 font-semibold text-sm sm:text-[15px] text-[#19122B] truncate">
                                      {s.name}
                                    </span>
                                    {s.planTier === 'premium' && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F3EFFE] text-[#4C1D95] border border-[#C4B5FD] whitespace-nowrap shrink-0">
                                        <Crown className="w-3 h-3" />
                                        <span>Premium</span>
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <span
                                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${statusBadgeClass}`}
                                    >
                                      {statusLabel}
                                    </span>
                                    <span
                                      className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors ${
                                        isExpanded
                                          ? 'bg-[#4C1D95] text-white border-[#4C1D95]'
                                          : 'bg-[#F8F7FC] text-[#4C1D95] border-[#DCD5EC]'
                                      }`}
                                      aria-hidden="true"
                                    >
                                      {isExpanded ? (
                                        <ChevronUp className="w-4 h-4" />
                                      ) : (
                                        <ChevronDown className="w-4 h-4" />
                                      )}
                                    </span>
                                  </div>
                                </div>

                                {/* Compact Progress & Last Login strip visible without expanding */}
                                <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 text-xs text-[#5B5273]">
                                  <div className="flex items-center gap-2.5 min-w-0 sm:max-w-[260px] flex-1">
                                    <span className="font-semibold text-[#7C7394] whitespace-nowrap">
                                      Progress
                                    </span>
                                    <div className="flex-1 min-w-[70px] h-1.5 rounded-full bg-[#EFEBF7] overflow-hidden">
                                      <div
                                        className={`h-full rounded-full transition-all ${
                                          s.overallProgressPercentage >= 100
                                            ? 'bg-[#10B981]'
                                            : 'bg-[#4C1D95]'
                                        }`}
                                        style={{
                                          width: `${Math.max(0, Math.min(100, s.overallProgressPercentage))}%`,
                                        }}
                                      />
                                    </div>
                                    <span className="font-bold text-[#19122B] tabular-nums whitespace-nowrap">
                                      {s.overallProgressPercentage}%
                                    </span>
                                    <span className="text-[11px] text-[#7C7394] tabular-nums whitespace-nowrap">
                                      ({s.completedLessons}/{s.totalLessons})
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#5B5273] whitespace-nowrap shrink-0">
                                    <Clock className="w-3.5 h-3.5 text-[#7C7394] shrink-0" />
                                    <span className="text-[#7C7394] font-medium">Last login:</span>
                                    <span className="font-semibold text-[#19122B] tabular-nums">
                                      {s.lastLoginAt ? formatDateTime(s.lastLoginAt) : 'Never'}
                                    </span>
                                  </div>
                                </div>
                              </button>

                              {/* Expanded Details & Actions */}
                              {isExpanded && (
                                <div className="px-4 pb-4 pt-3 border-t border-[#E5E0F2] space-y-4">
                                  {/* Alerts row if live or reset requested */}
                                  {(s.isOnlineNow || s.hasOpenResetRequest) && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      {s.isOnlineNow && (
                                        <span
                                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#6EE7B7] text-xs font-semibold text-[#047857]"
                                          title="Student is currently active on the portal"
                                        >
                                          <span className="relative flex h-2 w-2 shrink-0">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#059669]" />
                                          </span>
                                          <span>Live Now</span>
                                        </span>
                                      )}
                                      {s.hasOpenResetRequest && (
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-xs font-semibold text-[#B45309]">
                                          Password reset requested
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {/* Student Data Grid */}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                                    <div className="bg-white rounded-xl border border-[#EFEBF7] p-3">
                                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7394]">
                                        Email
                                      </p>
                                      <p className="text-xs sm:text-sm font-medium text-[#19122B] mt-1 break-all">
                                        {s.email}
                                      </p>
                                    </div>

                                    <div className="bg-white rounded-xl border border-[#EFEBF7] p-3">
                                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7394]">
                                        Mobile
                                      </p>
                                      <p className="text-xs sm:text-sm font-mono tabular-nums font-medium text-[#19122B] mt-1">
                                        {s.mobile}
                                      </p>
                                    </div>

                                    <div className="bg-white rounded-xl border border-[#EFEBF7] p-3">
                                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7394]">
                                        Plan
                                      </p>
                                      <div className="mt-1">
                                        <select
                                          aria-label={`Plan for ${s.name}`}
                                          value={s.planTier}
                                          onChange={(e) => {
                                            const nextPlan = e.target.value as PlanTier;
                                            void updateStudentStatus(
                                              s.id,
                                              { planTier: nextPlan },
                                              `${s.name} updated to ${nextPlan === 'premium' ? 'Premium' : 'Basic'} plan.`
                                            );
                                          }}
                                          className={`w-full sm:w-auto px-2.5 py-1.5 text-xs font-semibold rounded-lg border focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 cursor-pointer ${
                                            s.planTier === 'premium'
                                              ? 'bg-[#F3EFFE] border-[#C4B5FD] text-[#4C1D95]'
                                              : 'bg-white border-[#DCD5EC] text-[#5B5273]'
                                          }`}
                                        >
                                          <option value="basic">Basic</option>
                                          <option value="premium">Premium</option>
                                        </select>
                                      </div>
                                    </div>

                                    <div className="bg-white rounded-xl border border-[#EFEBF7] p-3">
                                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7394]">
                                        Status & Access
                                      </p>
                                      <div className="mt-1 text-xs space-y-1">
                                        <div>
                                          <span
                                            className={`font-semibold ${
                                              s.approvalStatus === 'approved'
                                                ? 'text-[#15803D]'
                                                : s.approvalStatus === 'pending'
                                                  ? 'text-[#B45309]'
                                                  : 'text-[#B91C1C]'
                                            }`}
                                          >
                                            {s.approvalStatus.charAt(0).toUpperCase() +
                                              s.approvalStatus.slice(1)}
                                          </span>
                                          <span className="mx-1.5 text-[#7C7394]" aria-hidden="true">
                                            ·
                                          </span>
                                          <span
                                            className={
                                              s.isActive ? 'text-[#19122B]' : 'text-[#991B1B]'
                                            }
                                          >
                                            {s.isActive ? 'Active' : 'Inactive'}
                                          </span>
                                        </div>
                                        <div>
                                          {s.termsAccepted ? (
                                            <span className="text-[#15803D] font-medium">
                                              Terms accepted
                                            </span>
                                          ) : (
                                            <span className="text-[#7C7394]">Legacy signup</span>
                                          )}
                                        </div>
                                        {s.approvalStatus === 'approved' && (
                                          <button
                                            type="button"
                                            onClick={() => openCourseAccessModal(s, 'edit')}
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#4C1D95] hover:underline"
                                          >
                                            <BookOpen className="w-3.5 h-3.5" />
                                            <span>
                                              {s.assignedCourseIds?.length ?? 0}/
                                              {courses.length || 0} Courses
                                            </span>
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    <div className="bg-white rounded-xl border border-[#EFEBF7] p-3">
                                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7394] mb-2">
                                        Progress
                                      </p>
                                      <ProgressBar
                                        value={s.overallProgressPercentage}
                                        showLabel
                                        size="sm"
                                      />
                                    </div>

                                    <div className="bg-white rounded-xl border border-[#EFEBF7] p-3">
                                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7C7394]">
                                        Last Login
                                      </p>
                                      <p className="text-xs sm:text-sm font-medium text-[#19122B] mt-1">
                                        {formatDateTime(s.lastLoginAt)}
                                      </p>
                                    </div>
                                  </div>

                                  {/* Action Buttons */}
                                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E0F2]">
                                    {s.approvalStatus !== 'approved' && (
                                      <button
                                        type="button"
                                        onClick={() => openCourseAccessModal(s, 'approve')}
                                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] rounded-lg border border-[#BBF7D0]"
                                        title="Approve student & select courses"
                                      >
                                        <UserCheck className="w-3.5 h-3.5" />
                                        <span>Approve</span>
                                      </button>
                                    )}
                                    {s.approvalStatus === 'pending' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void updateStudentStatus(
                                            s.id,
                                            { approvalStatus: 'rejected' },
                                            `${s.name} rejected.`
                                          )
                                        }
                                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg border border-[#FECACA]"
                                        title="Reject registration"
                                      >
                                        <UserX className="w-3.5 h-3.5" />
                                        <span>Reject</span>
                                      </button>
                                    )}
                                    {s.approvalStatus === 'approved' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => openCourseAccessModal(s, 'edit')}
                                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#4C1D95] border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg whitespace-nowrap"
                                          title="Manage course access"
                                        >
                                          <BookOpen className="w-3.5 h-3.5" />
                                          <span>Courses</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const willActivate = !s.isActive;
                                            void updateStudentStatus(
                                              s.id,
                                              { isActive: willActivate },
                                              willActivate
                                                ? `${s.name} reactivated.`
                                                : `${s.name} deactivated.`
                                            ).then(() => {
                                              if (willActivate) {
                                                openStudentEmailModal(s, {
                                                  initialTemplate: 'activation',
                                                  contextLabel:
                                                    'Account Activated — Send Login Email',
                                                });
                                              }
                                            });
                                          }}
                                          className="px-3 py-2 text-xs font-medium text-[#19122B] bg-white rounded-lg border border-[#DCD5EC] hover:bg-[#F5F2FF] whitespace-nowrap"
                                        >
                                          {s.isActive ? 'Deactivate' : 'Activate'}
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openStudentEmailModal(s, {
                                          initialTemplate: 'activation',
                                          contextLabel: 'Send Login Email',
                                        })
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg border border-[#DDD6FE] whitespace-nowrap"
                                      title={`Send email to ${s.email} from help.wealthon@gmail.com`}
                                    >
                                      <Mail className="w-3.5 h-3.5" />
                                      <span>Mail</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openEditStudentModal(s)}
                                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5B5273] bg-white hover:text-[#4C1D95] rounded-lg border border-[#E5E0F2]"
                                      title="Edit student details"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span>Edit</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setResetTarget(s)}
                                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5B5273] bg-white hover:text-[#4C1D95] rounded-lg border border-[#E5E0F2]"
                                      title="Set new password & email student"
                                    >
                                      <KeyRound className="w-3.5 h-3.5" />
                                      <span>Password</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void openStudentReport(s.id)}
                                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg border border-[#DDD6FE] whitespace-nowrap"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span>Report</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteStudentTarget(s)}
                                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#B91C1C] bg-white hover:bg-[#FEF2F2] rounded-lg border border-[#FECACA]"
                                      title="Delete student"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Delete</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-12 px-4 text-center text-sm text-[#7C7394]">
                        No student records match your current search or filter.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ========= C. COURSE MANAGEMENT ========= */}
              {tab === 'courses' && (
                <AdminCourseManager
                  courses={courses}
                  onCoursesChange={(next) => {
                    snapshotSeqRef.current += 1;
                    setCourses(next);
                  }}
                  modules={modules}
                  onModulesChange={(next) => {
                    snapshotSeqRef.current += 1;
                    setModules(next);
                  }}
                  onRefreshStats={() => void refreshSnapshot()}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C1. QUICK LINKS MANAGEMENT ========= */}
              {tab === 'quick-links' && (
                <AdminQuickLinksManager
                  links={quickLinks}
                  clickSummaries={quickLinkClickSummaries}
                  onLinksChange={setQuickLinks}
                  onRefreshClicks={() => void handleRefreshQuickLinkClicks()}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C1A. PRIVATE STUDENT CHATS (Technical Support) ========= */}
              {tab === 'chat' && (
                <AdminChatManager
                  threads={chatThreads}
                  onThreadsChange={handleChatThreadsChange}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C1B. SUPPORT TICKETS MANAGEMENT ========= */}
              {tab === 'tickets' && (
                <AdminTicketsManager
                  tickets={tickets}
                  onTicketsChange={setTickets}
                  onSendEmail={(ctx) => setEmailModalContext(ctx)}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C1C. UPGRADE REQUESTS MANAGEMENT ========= */}
              {tab === 'upgrade-requests' && (
                <AdminUpgradeRequestsManager
                  requests={upgradeRequests}
                  onRequestsChange={setUpgradeRequests}
                  onStudentUpgraded={() => void refreshSnapshot()}
                  onSendEmail={(ctx) => setEmailModalContext(ctx)}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C1D. PREMIUM 2-MONTH JOURNAL CLAIMS MANAGEMENT ========= */}
              {tab === 'journal-claims' && (
                <AdminJournalClaimsManager
                  claims={journalClaims}
                  onClaimsChange={setJournalClaims}
                  onSendEmail={(ctx) => setEmailModalContext(ctx)}
                  onNotify={onNotify}
                />
              )}

              {/* ========= VIDEO CONFERENCE & MENTOR MANAGEMENT ========= */}
              {tab === 'video-conference' && (
                <AdminVideoConferenceManager
                  onOpenSendEmail={(ctx) => setEmailModalContext(ctx)}
                  onNotify={onNotify}
                />
              )}

              {/* ========= PREMIUM STUDENTS WHATSAPP OUTREACH ========= */}
              {tab === 'premium-students' && (
                <AdminPremiumWhatsAppPage
                  students={allStudents}
                  onNotify={onNotify}
                />
              )}

              {/* ========= CERTIFICATES VERIFICATION & EARLY GRANT ========= */}
              {tab === 'certificates' && (
                <AdminCertificatesManager
                  students={allStudents}
                  defaultCourseName={academy?.courseName || 'Ready Made Algo Full Guidance & Basics of Indian Stock Market'}
                  onNotify={onNotify}
                  onCertificatesCountChange={setPendingCertificatesCount}
                />
              )}

              {/* ========= C1E. E-BOOK STUDY PDF MANAGEMENT ========= */}
              {tab === 'ebooks' && (
                <AdminEbooksManager
                  ebooks={ebooks}
                  students={allStudents}
                  viewSummaries={ebookViewSummaries}
                  onRefreshViews={() => void handleRefreshEbookViews()}
                  onEbooksChange={setEbooks}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C2. STUDENT NOTICES MANAGEMENT ========= */}
              {tab === 'notices' && (
                <div className="space-y-6 animate-fade-in">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#19122B]">
                      Student Notices
                    </h1>
                    <p className="text-sm text-[#5B5273] mt-1">
                      Post announcements, class schedules, and important reminders. Students see an
                      unread indicator until they open the Notices page.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={handleSaveNotice}
                      className="lg:col-span-5 bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-[#19122B]">
                          {editingNotice ? 'Edit Notice' : 'Publish New Notice'}
                        </h2>
                        {editingNotice && (
                          <button
                            type="button"
                            onClick={resetNoticeForm}
                            className="text-xs font-medium text-[#5B5273] hover:text-[#4C1D95]"
                          >
                            Cancel edit
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Notice Title
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={160}
                          value={noticeTitle}
                          onChange={(e) => setNoticeTitle(e.target.value)}
                          placeholder="e.g. Live Q&A Session This Sunday"
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Message
                        </label>
                        <textarea
                          rows={5}
                          required
                          minLength={2}
                          maxLength={2000}
                          value={noticeMessage}
                          onChange={(e) => setNoticeMessage(e.target.value)}
                          placeholder="Write your notice for all students..."
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 focus:border-[#5B21B6]"
                        />
                      </div>

                      <label className="flex items-center gap-2.5 text-sm text-[#19122B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={noticeImportant}
                          onChange={(e) => setNoticeImportant(e.target.checked)}
                          className="w-4 h-4 accent-[#4C1D95]"
                        />
                        <span>Mark as Important (pinned at top)</span>
                      </label>

                      <button
                        type="submit"
                        disabled={savingNotice}
                        className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2"
                      >
                        {savingNotice ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : editingNotice ? (
                          <Check className="w-4 h-4" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                        <span>{editingNotice ? 'Update Notice' : 'Publish Notice'}</span>
                      </button>
                    </form>

                    <div className="lg:col-span-7 space-y-3">
                      {notices.length === 0 ? (
                        <div className="bg-white rounded-2xl border border-[#E5E0F2] p-10 text-center text-sm text-[#7C7394]">
                          No notices published yet.
                        </div>
                      ) : (
                        notices.map((notice) => (
                          <article
                            key={notice.id}
                            className={`rounded-2xl border p-5 space-y-2.5 ${
                              notice.isImportant
                                ? 'bg-[#F5F2FF] border-[#C4B5FD]'
                                : 'bg-white border-[#E5E0F2]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm sm:text-base font-bold text-[#19122B]">
                                    {notice.title}
                                  </h3>
                                  {notice.isImportant && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#4C1D95] text-white">
                                      Important
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#7C7394] mt-0.5">
                                  {formatDateTime(notice.createdAt)}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditNotice(notice)}
                                  className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] bg-white border border-[#E5E0F2] rounded-lg"
                                  aria-label="Edit notice"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteNoticeTarget(notice)}
                                  className="p-1.5 text-[#5B5273] hover:text-[#B91C1C] bg-white border border-[#E5E0F2] rounded-lg"
                                  aria-label="Delete notice"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <p className="text-sm text-[#3F3752] leading-relaxed whitespace-pre-line">
                              {notice.message}
                            </p>

                            {/* Admin-only Notice Read Receipts */}
                            {(() => {
                              const seenBy = notice.seenBy ?? [];
                              const seenCount = notice.seenCount ?? seenBy.length;
                              const totalApproved = notice.totalApprovedStudents ?? 0;
                              const isExpanded = Boolean(expandedNoticeReadsId[notice.id]);
                              return (
                                <div className="pt-2.5 border-t border-[#E5E0F2]/80">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4C1D95]">
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>
                                        Seen by{' '}
                                        <span className="font-mono tabular-nums">
                                          {seenCount}
                                        </span>
                                        {totalApproved > 0 ? (
                                          <>
                                            {' '}
                                            /{' '}
                                            <span className="font-mono tabular-nums">
                                              {totalApproved}
                                            </span>
                                          </>
                                        ) : null}{' '}
                                        {seenCount === 1 ? 'student' : 'students'}
                                      </span>
                                    </div>
                                    {seenBy.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedNoticeReadsId((prev) => ({
                                            ...prev,
                                            [notice.id]: !prev[notice.id],
                                          }))
                                        }
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                                      >
                                        <span>{isExpanded ? 'Hide viewers' : 'Who saw this?'}</span>
                                        {isExpanded ? (
                                          <ChevronUp className="w-3.5 h-3.5" />
                                        ) : (
                                          <ChevronDown className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    )}
                                  </div>

                                  {seenBy.length === 0 ? (
                                    <p className="text-xs text-[#7C7394] mt-1.5">
                                      No students have viewed this notice yet.
                                    </p>
                                  ) : isExpanded ? (
                                    <div className="mt-2.5 rounded-xl bg-white border border-[#E5E0F2] divide-y divide-[#F2EFFA] max-h-56 overflow-y-auto">
                                      {seenBy.map((viewer) => (
                                        <div
                                          key={`${notice.id}-${viewer.studentId}`}
                                          className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-semibold text-[#19122B]">
                                              {viewer.name}
                                            </span>
                                            <span className="text-[#7C7394] ml-1.5">
                                              {viewer.email}
                                            </span>
                                          </div>
                                          <span className="text-[11px] font-mono text-[#5B5273] whitespace-nowrap shrink-0">
                                            {formatDateTime(viewer.readAt)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-xs text-[#5B5273] mt-1 truncate">
                                      {seenBy
                                        .slice(0, 4)
                                        .map((v) => v.name)
                                        .join(', ')}
                                      {seenBy.length > 4
                                        ? ` +${seenBy.length - 4} more`
                                        : ''}
                                    </p>
                                  )}
                                </div>
                              );
                            })()}
                          </article>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ========= D. PROGRESS MONITORING ========= */}
              {tab === 'progress' && (
                <div className="space-y-6 animate-fade-in">
                  <div>
                    <h1 className="text-2xl font-bold text-[#19122B]">
                      Student Progress Monitoring
                    </h1>
                    <p className="text-sm text-[#5B5273] mt-1">
                      Inspect module-wise and lesson-wise completion percentages for every student
                      individually.
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#E5E0F2] bg-[#FAF9FE] text-xs font-semibold text-[#5B5273]">
                            <th className="py-3 px-4">Student</th>
                            <th className="py-3 px-4">Completed</th>
                            <th className="py-3 px-4">Pending</th>
                            <th className="py-3 px-4">Overall Progress</th>
                            <th className="py-3 px-4">Last Watched Lesson</th>
                            <th className="py-3 px-4">Last Activity</th>
                            <th className="py-3 px-4 text-right">Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEBF7] text-sm">
                          {students.map((s) => (
                            <tr key={s.id} className="hover:bg-[#FAF9FE]">
                              <td className="py-3.5 px-4">
                                <p className="font-semibold text-[#19122B]">
                                  {s.name}{' '}
                                  <span
                                    className={`ml-1 text-[11px] font-semibold ${
                                      s.planTier === 'premium' ? 'text-[#5B21B6]' : 'text-[#7C7394]'
                                    }`}
                                  >
                                    · {s.planTier === 'premium' ? 'Premium' : 'Basic'}
                                  </span>
                                </p>
                                <p className="text-xs text-[#7C7394]">{s.email}</p>
                              </td>
                              <td className="py-3.5 px-4 font-mono tabular-nums text-[#15803D] font-semibold">
                                {s.completedLessons}
                              </td>
                              <td className="py-3.5 px-4 font-mono tabular-nums text-[#5B21B6]">
                                {s.pendingLessons}
                              </td>
                              <td className="py-3.5 px-4 min-w-[160px]">
                                <ProgressBar value={s.overallProgressPercentage} showLabel size="sm" />
                              </td>
                              <td className="py-3.5 px-4 text-xs text-[#5B5273] max-w-[200px] truncate">
                                {s.lastWatchedLessonTitle || 'Not started'}
                              </td>
                              <td className="py-3.5 px-4 text-xs text-[#5B5273] whitespace-nowrap">
                                {formatDateTime(s.lastWatchedAt)}
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openStudentEmailModal(s, {
                                        initialTemplate: 'general',
                                        contextLabel: 'Email Student from Progress',
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#4C1D95] border border-[#DDD6FE] bg-white hover:bg-[#F5F2FF] rounded-lg whitespace-nowrap shrink-0"
                                    title={`Send email to ${s.email} from help.wealthon@gmail.com`}
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                    <span>Mail</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void openStudentReport(s.id)}
                                    className="px-3 py-1.5 text-xs font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg whitespace-nowrap shrink-0"
                                  >
                                    View Report
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {students.length === 0 && (
                            <tr>
                              <td colSpan={7} className="py-12 text-center text-sm text-[#7C7394]">
                                No students registered yet. Progress reports populate automatically as
                                approved students watch lessons.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ========= E. ACCOUNT SETTINGS ========= */}
              {tab === 'settings' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
                  <section className="bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-5">
                    <div>
                      <h1 className="text-xl font-bold text-[#19122B]">Admin Credentials</h1>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Your Admin ID and password stay saved permanently for life once set — they
                        are never reset on restart and only change when you update them here.
                      </p>
                    </div>

                    <form onSubmit={handleSaveAdminCredentials} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Admin ID
                        </label>
                        <input
                          type="text"
                          required
                          minLength={4}
                          value={newAdminId}
                          onChange={(e) => setNewAdminId(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Current Password (required to save changes)
                        </label>
                        <input
                          type="password"
                          required
                          value={currentAdminPass}
                          onChange={(e) => setCurrentAdminPass(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          New Password (leave blank to keep current)
                        </label>
                        <input
                          type="password"
                          minLength={8}
                          value={newAdminPass}
                          onChange={(e) => setNewAdminPass(e.target.value)}
                          placeholder="Minimum 8 characters"
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Confirm New Password
                        </label>
                        <input
                          type="password"
                          minLength={8}
                          value={confirmAdminPass}
                          onChange={(e) => setConfirmAdminPass(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingAdminCreds}
                        className="px-5 py-2.5 bg-[#250B52] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg"
                      >
                        {savingAdminCreds ? 'Updating…' : 'Update Credentials'}
                      </button>
                    </form>
                  </section>

                  <section className="bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-5">
                    <div>
                      <h2 className="text-xl font-bold text-[#19122B]">Academy Information</h2>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Displayed across the login portal and student dashboard.
                      </p>
                    </div>

                    <form onSubmit={handleSaveAcademyInfo} className="space-y-3.5">
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Academy Name
                        </label>
                        <input
                          type="text"
                          value={academyForm.academyName}
                          onChange={(e) =>
                            setAcademyForm((p) => ({ ...p, academyName: e.target.value }))
                          }
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Course Name
                        </label>
                        <input
                          type="text"
                          value={academyForm.courseName}
                          onChange={(e) =>
                            setAcademyForm((p) => ({ ...p, courseName: e.target.value }))
                          }
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-sm font-medium text-[#19122B] mb-1">
                            Support Email
                          </label>
                          <input
                            type="email"
                            value={academyForm.supportEmail}
                            onChange={(e) =>
                              setAcademyForm((p) => ({ ...p, supportEmail: e.target.value }))
                            }
                            className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-[#19122B] mb-1">
                            Support Phone
                          </label>
                          <input
                            type="text"
                            value={academyForm.supportPhone}
                            onChange={(e) =>
                              setAcademyForm((p) => ({ ...p, supportPhone: e.target.value }))
                            }
                            className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Tagline
                        </label>
                        <input
                          type="text"
                          value={academyForm.tagline}
                          onChange={(e) =>
                            setAcademyForm((p) => ({ ...p, tagline: e.target.value }))
                          }
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Student Dashboard Announcement
                        </label>
                        <textarea
                          rows={2}
                          value={academyForm.announcement}
                          onChange={(e) =>
                            setAcademyForm((p) => ({ ...p, announcement: e.target.value }))
                          }
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingAcademy}
                        className="px-5 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg"
                      >
                        {savingAcademy ? 'Saving…' : 'Save Academy Info'}
                      </button>
                    </form>
                  </section>

                  <div className="lg:col-span-2">
                    <PushNotificationButton role="admin" variant="card" onNotify={onNotify} />
                  </div>

                  <section className="lg:col-span-2 bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-[#19122B]">Backup &amp; Restore</h2>
                          <p className="text-sm text-[#5B5273] mt-0.5 leading-relaxed">
                            Download a full JSON backup of your students, course access, video
                            progress, courses, modules, lessons, quick links, notices, and support
                            tickets anytime. You can restore it with one click whenever needed.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                      <button
                        type="button"
                        disabled={downloadingBackup}
                        onClick={() => void handleDownloadBackup()}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                      >
                        {downloadingBackup ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span>{downloadingBackup ? 'Preparing Backup…' : 'Download Backup (JSON)'}</span>
                      </button>

                      <label className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white hover:bg-[#F5F2FF] border border-[#DDD6FE] text-[#4C1D95] text-sm font-semibold rounded-lg transition-colors cursor-pointer">
                        {restoringBackup ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <KeyRound className="w-4 h-4" />
                        )}
                        <span>{restoringBackup ? 'Restoring…' : 'Restore Backup (JSON)'}</span>
                        <input
                          type="file"
                          accept="application/json,.json"
                          className="sr-only"
                          disabled={restoringBackup}
                          onChange={(e) => void handleRestoreBackupFile(e)}
                        />
                      </label>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Detailed Student Progress Report Modal */}
      {(loadingDetail || selectedDetail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px] overflow-y-auto">
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl my-8 overflow-hidden animate-fade-in">
            {loadingDetail ? (
              <div className="p-12 flex items-center justify-center">
                <BullLoader size="md" label="Loading student progress report…" />
              </div>
            ) : selectedDetail ? (
              <>
                <div className="p-6 border-b border-[#E5E0F2] flex items-start justify-between gap-4 bg-[#FAF9FE]">
                  <div>
                    <p className="text-xs font-semibold text-[#5B21B6]">
                      Student Progress Report
                    </p>
                    <h2 className="text-xl font-bold text-[#19122B] mt-0.5 flex flex-wrap items-center gap-2">
                      <span>{selectedDetail.student.name}</span>
                      {selectedDetail.isOnlineNow && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#6EE7B7] text-[11px] font-bold text-[#047857]">
                          <span className="relative flex h-2 w-2 shrink-0">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-85" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#059669]" />
                          </span>
                          <span>Live Now</span>
                        </span>
                      )}
                    </h2>
                    <p className="text-xs text-[#5B5273] mt-1">
                      {selectedDetail.student.planTier === 'premium' ? 'Premium Plan' : 'Basic Plan'} ·{' '}
                      {selectedDetail.student.email} · {selectedDetail.student.mobile} · Last login:{' '}
                      {formatDateTime(selectedDetail.student.lastLoginAt)}
                    </p>
                    <p className="text-xs mt-1">
                      {selectedDetail.student.termsAccepted ? (
                        <span className="text-[#15803D] font-semibold">
                          Terms &amp; Conditions accepted
                          {selectedDetail.student.termsAcceptedAt
                            ? ` on ${formatDateTime(selectedDetail.student.termsAcceptedAt)}`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-[#7C7394]">
                          Registered before Terms &amp; Conditions checkbox
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
                    <button
                      type="button"
                      onClick={() =>
                        openCourseAccessModal(
                          {
                            id: selectedDetail.student.id,
                            name: selectedDetail.student.name,
                            email: selectedDetail.student.email,
                            assignedCourseIds: selectedDetail.assignedCourseIds,
                          },
                          'edit'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] rounded-lg"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>
                        Courses ({selectedDetail.assignedCourseIds?.length ?? 0}/{courses.length || 0})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openStudentEmailModal(
                          {
                            id: selectedDetail.student.id,
                            name: selectedDetail.student.name,
                            email: selectedDetail.student.email,
                            mobile: selectedDetail.student.mobile,
                            planTier: selectedDetail.student.planTier,
                            assignedCourseIds: selectedDetail.assignedCourseIds,
                          },
                          {
                            initialTemplate: 'activation',
                            contextLabel: 'Send Login Email to Student',
                          }
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#4C1D95] border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Send Mail</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4C1D95] border border-[#DDD6FE] bg-white hover:bg-[#F5F2FF] rounded-lg"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDetail(null)}
                      className="w-9 h-9 flex items-center justify-center rounded-lg border border-[#E5E0F2] bg-white text-[#5B5273] hover:text-[#19122B] hover:bg-[#F5F2FF] shrink-0"
                      aria-label="Close report"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div>
                      <p className="text-xs text-[#7C7394]">Overall Progress</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-[#4C1D95] mt-0.5">
                        {selectedDetail.overallProgressPercentage}%
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#7C7394]">Completed</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                        {selectedDetail.completedLessons}/{selectedDetail.totalLessons}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#7C7394]">Pending</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-[#19122B] mt-0.5">
                        {selectedDetail.pendingLessons}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#7C7394]">Last Watched</p>
                      <p className="text-xs font-medium text-[#19122B] mt-1">
                        {formatDateTime(selectedDetail.lastWatchedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {selectedDetail.modules.map((mod) => (
                      <div
                        key={mod.moduleId}
                        className="rounded-xl border border-[#E5E0F2] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            {mod.courseTitle && (
                              <p className="text-[11px] font-semibold text-[#5B21B6] truncate">
                                {mod.courseTitle}
                              </p>
                            )}
                            <h3 className="text-sm font-semibold text-[#19122B]">
                              {mod.moduleTitle}
                            </h3>
                          </div>
                          <span className="font-mono text-xs font-semibold text-[#4C1D95] tabular-nums shrink-0">
                            {mod.progressPercentage}%
                          </span>
                        </div>
                        <ProgressBar value={mod.progressPercentage} size="sm" />
                        <div className="divide-y divide-[#F2EFFA] pt-1">
                          {mod.lessons.map((l) => (
                            <div
                              key={l.lessonId}
                              className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-[#19122B] truncate">{l.title}</p>
                                <p className="text-[#7C7394]">
                                  {l.isCompleted ? 'Completed' : 'In progress'}
                                  {l.durationSeconds > 0
                                    ? ` · Last position ${formatDuration(l.lastPositionSeconds)} / ${formatDuration(l.durationSeconds)}`
                                    : l.lastPositionSeconds > 0
                                      ? ` · Last position ${formatDuration(l.lastPositionSeconds)}`
                                      : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-3 sm:w-40 shrink-0">
                                <ProgressBar value={l.watchedPercentage} showLabel size="sm" className="w-full" />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Add Student Modal */}
      {addStudentOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px] overflow-y-auto">
          <form
            onSubmit={handleCreateStudent}
            className="w-full max-w-lg bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden my-6 animate-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#5B21B6]">Create Account</p>
                <h3 className="text-base font-bold text-[#19122B]">Add New Student</h3>
              </div>
              <button
                type="button"
                onClick={() => setAddStudentOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-[#5B5273] hover:text-[#19122B] bg-white border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg shrink-0"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">Email ID</label>
                  <input
                    type="email"
                    required
                    value={addEmail}
                    onChange={(e) => setAddEmail(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">Mobile Number</label>
                  <input
                    type="tel"
                    required
                    value={addMobile}
                    onChange={(e) => setAddMobile(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">
                    Temporary Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={addPassword}
                    onChange={(e) => setAddPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#19122B] mb-1">Plan</label>
                  <select
                    value={addPlan}
                    onChange={(e) => setAddPlan(e.target.value as PlanTier)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm bg-white"
                  >
                    <option value="basic">Basic</option>
                    <option value="premium">Premium</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1.5">
                  Course Access ({addCourseIds.length} selected)
                </label>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {courses.map((course) => {
                    const checked = addCourseIds.includes(course.id);
                    return (
                      <label
                        key={course.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs ${
                          checked
                            ? 'bg-[#F5F2FF] border-[#7C3AED]'
                            : 'bg-white border-[#E5E0F2] hover:bg-[#FAF9FE]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAddCourse(course.id)}
                          className="w-4 h-4 mt-0.5 accent-[#4C1D95] shrink-0"
                        />
                        <span className="font-semibold text-[#19122B] leading-snug">
                          {course.title}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <p className="text-[11px] text-[#7C7394]">
                The student account is approved immediately and stays saved permanently across
                updates. A verification link is sent to the student&apos;s email automatically.
              </p>
              <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EFEBF7]">
                <button
                  type="button"
                  onClick={() => setAddStudentOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingStudent}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 rounded-lg inline-flex items-center gap-2"
                >
                  {creatingStudent && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{creatingStudent ? 'Creating…' : 'Create Student'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Edit Student Modal */}
      {editStudentTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveEditStudent}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl p-6 space-y-4 animate-fade-in"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold text-[#19122B]">Edit Student Details</h3>
              <button
                type="button"
                onClick={() => setEditStudentTarget(null)}
                className="w-9 h-9 flex items-center justify-center text-[#5B5273] hover:text-[#19122B] bg-white border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg shrink-0"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#19122B] mb-1">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#19122B] mb-1">Email ID</label>
              <input
                type="email"
                required
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">Mobile Number</label>
                <input
                  type="tel"
                  required
                  value={editMobile}
                  onChange={(e) => setEditMobile(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#19122B] mb-1">Plan</label>
                <select
                  value={editPlan}
                  onChange={(e) => setEditPlan(e.target.value as PlanTier)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm bg-white"
                >
                  <option value="basic">Basic</option>
                  <option value="premium">Premium</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const target = editStudentTarget;
                setEditStudentTarget(null);
                setResetTarget(target);
              }}
              className="w-full py-2 px-3 border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] text-[#4C1D95] text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Set New Student Password</span>
            </button>
            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EFEBF7]">
              <button
                type="button"
                onClick={() => setEditStudentTarget(null)}
                className="px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEditStudent}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 rounded-lg"
              >
                {savingEditStudent ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Student Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px]">
          <form
            onSubmit={handleResetStudentPassword}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-xl p-6 space-y-4 animate-fade-in"
          >
            <h3 className="text-lg font-semibold text-[#19122B]">Reset Student Password</h3>
            <p className="text-sm text-[#5B5273] leading-relaxed">
              Set a new temporary password for <strong>{resetTarget.name}</strong> ({resetTarget.email}
              ). All previous devices will be signed out immediately.
            </p>
            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">
                New Temporary Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={resetPasswordInput}
                onChange={(e) => setResetPasswordInput(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setResetPasswordInput('');
                }}
                className="px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 rounded-lg inline-flex items-center gap-2"
              >
                {resetting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{resetting ? 'Updating…' : 'Reset Password'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Approve Student & Manage Course Access Modal */}
      {courseAccessTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveCourseAccess}
            className="w-full max-w-lg bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden animate-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#5B21B6]">
                  {courseAccessTarget.mode === 'approve'
                    ? 'Approve Student & Select Courses'
                    : 'Manage Course Access'}
                </p>
                <h3 className="text-base font-bold text-[#19122B] truncate">
                  {courseAccessTarget.name}
                </h3>
                <p className="text-xs text-[#7C7394] truncate">{courseAccessTarget.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setCourseAccessTarget(null)}
                className="w-9 h-9 flex items-center justify-center text-[#5B5273] hover:text-[#19122B] bg-white border border-[#E5E0F2] hover:bg-[#F5F2FF] rounded-lg shrink-0"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-[#5B5273] leading-relaxed">
                Select which course(s) this student can unlock and watch. Unselected courses will
                appear <strong>Locked</strong> in the student portal and cannot be opened.
              </p>

              {courses.length === 0 ? (
                <p className="text-sm text-[#7C7394] py-4 text-center">
                  No courses available yet. Create a course first under Course Content.
                </p>
              ) : (
                <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
                  {courses.map((course) => {
                    const checked = selectedCourseIds.includes(course.id);
                    return (
                      <label
                        key={course.id}
                        className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#F5F2FF] border-[#7C3AED]'
                            : 'bg-white border-[#E5E0F2] hover:bg-[#FAF9FE]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCourseSelection(course.id)}
                          className="w-4 h-4 mt-0.5 accent-[#4C1D95] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-[#19122B] leading-snug">
                              {course.title}
                            </span>
                            {!course.isPublished && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#B45309]">
                                Hidden
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#7C7394] mt-0.5 font-mono tabular-nums">
                            {course.totalModules} {course.totalModules === 1 ? 'module' : 'modules'} ·{' '}
                            {course.totalLessons} {course.totalLessons === 1 ? 'lesson' : 'lessons'}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-[#5B5273] font-medium">
                  {selectedCourseIds.length} of {courses.length} selected
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedCourseIds(courses.map((c) => c.id))}
                    className="font-semibold text-[#4C1D95] hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCourseIds([])}
                    className="font-medium text-[#7C7394] hover:text-[#19122B]"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-[#EFEBF7]">
                <button
                  type="button"
                  onClick={() => setCourseAccessTarget(null)}
                  className="w-full sm:w-auto px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] rounded-lg hover:bg-[#F5F2FF]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCourseAccess}
                  className={`w-full sm:w-auto px-5 py-2 text-sm font-semibold text-white rounded-lg inline-flex items-center justify-center gap-2 disabled:opacity-60 ${
                    courseAccessTarget.mode === 'approve'
                      ? 'bg-[#15803D] hover:bg-[#166534]'
                      : 'bg-[#4C1D95] hover:bg-[#3B0764]'
                  }`}
                >
                  {savingCourseAccess && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {courseAccessTarget.mode === 'approve'
                      ? 'Approve & Grant Access'
                      : 'Save Course Access'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteStudentTarget)}
        title="Delete Student Account?"
        message={`This will permanently delete ${deleteStudentTarget?.name}'s account and all individual learning progress records.`}
        confirmLabel="Delete Account"
        danger
        onConfirm={() => void handleDeleteStudent()}
        onCancel={() => setDeleteStudentTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteNoticeTarget)}
        title="Delete Notice?"
        message={`Remove "${deleteNoticeTarget?.title}" from the student Notices page?`}
        confirmLabel="Delete Notice"
        danger
        onConfirm={() => void handleConfirmDeleteNotice()}
        onCancel={() => setDeleteNoticeTarget(null)}
      />

      <SendStudentEmailModal
        context={emailModalContext}
        onClose={() => setEmailModalContext(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
