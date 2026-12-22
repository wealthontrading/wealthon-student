import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Check,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Menu,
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
  X,
} from 'lucide-react';
import type {
  AcademyInfo,
  AdminCourse,
  AdminModule,
  AdminStats,
  AdminStudentDetail,
  AdminStudentRow,
  NoticeItem,
  PlanTier,
  QuickLinkItem,
} from '../shared/types';
import { formatDate, formatDateTime, formatDuration } from '../lib/api';
import {
  changeCurrentUserPassword,
  createAdminStudentAccount,
  deleteAdminNotice,
  deleteAdminStudent,
  exportCloudBackup,
  fetchAcademyInfo,
  fetchAdminCoursesAndModules,
  fetchAdminNotices,
  fetchAdminOverview,
  fetchAdminStudentDetail,
  fetchAdminStudents,
  fetchQuickLinks,
  formatAuthError,
  requestPasswordResetEmail,
  saveAcademyInfo,
  saveAdminNotice,
  subscribeAdminStudents,
  updateAdminStudentCourses,
  updateAdminStudentStatus,
} from '../lib/firestoreStore';
import { AcademyLogo, BullLoader, ConfirmModal, ProgressBar } from './BrandUI';
import { AdminCourseManager } from './AdminCourseManager';
import { AdminQuickLinksManager } from './AdminQuickLinksManager';
import { PWAInstallButton } from './PWAInstallButton';

type AdminTab = 'dashboard' | 'students' | 'courses' | 'quick-links' | 'notices' | 'progress' | 'settings';

interface AdminPortalProps {
  initialAdmin: { id: string; adminId: string; updatedAt: string };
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

  const [adminUser] = useState(initialAdmin);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [students, setStudents] = useState<AdminStudentRow[]>([]);
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [modules, setModules] = useState<AdminModule[]>([]);
  const [academy, setAcademy] = useState<AcademyInfo | null>(null);
  const [loading, setLoading] = useState(true);

  // Student filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Detailed student report modal
  const [selectedDetail, setSelectedDetail] = useState<AdminStudentDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reset password modal (sends secure password reset email)
  const [resetTarget, setResetTarget] = useState<AdminStudentRow | null>(null);
  const [resetting, setResetting] = useState(false);

  // Add Student modal
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [newStuName, setNewStuName] = useState('');
  const [newStuEmail, setNewStuEmail] = useState('');
  const [newStuMobile, setNewStuMobile] = useState('');
  const [newStuPassword, setNewStuPassword] = useState('');
  const [showNewStuPass, setShowNewStuPass] = useState(false);
  const [newStuPlan, setNewStuPlan] = useState<PlanTier>('basic');
  const [newStuApproved, setNewStuApproved] = useState(true);
  const [newStuCourseIds, setNewStuCourseIds] = useState<string[]>([]);
  const [creatingStudent, setCreatingStudent] = useState(false);

  // Edit Student modal
  const [editStudentTarget, setEditStudentTarget] = useState<AdminStudentRow | null>(null);
  const [editStuName, setEditStuName] = useState('');
  const [editStuEmail, setEditStuEmail] = useState('');
  const [editStuMobile, setEditStuMobile] = useState('');
  const [editStuPlan, setEditStuPlan] = useState<PlanTier>('basic');
  const [savingEditStudent, setSavingEditStudent] = useState(false);
  const [sendingEditReset, setSendingEditReset] = useState(false);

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

  // Quick Links management state
  const [quickLinks, setQuickLinks] = useState<QuickLinkItem[]>([]);

  // Account settings forms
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

  // Backup state
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const data = await fetchAdminOverview();
      setStats(data.stats);
      setAcademy(data.academy);
      setAcademyForm(data.academy);
      setCourses(data.courses);
      setModules(data.modules);
      setNotices(data.notices);
      setQuickLinks(data.quickLinks);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load dashboard overview.');
    }
  }, [onNotify]);

  const loadStudents = useCallback(
    async (search = searchQuery, status = statusFilter) => {
      try {
        const list = await fetchAdminStudents(search, status);
        setStudents(list);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load students.');
      }
    },
    [searchQuery, statusFilter, onNotify]
  );

  const loadCourses = useCallback(async () => {
    try {
      const data = await fetchAdminCoursesAndModules();
      setCourses(data.courses);
      setModules(data.modules);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load courses.');
    }
  }, [onNotify]);

  const loadSettings = useCallback(async () => {
    try {
      const info = await fetchAcademyInfo();
      setAcademy(info);
      setAcademyForm(info);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadNotices = useCallback(async () => {
    try {
      const list = await fetchAdminNotices();
      setNotices(list);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadQuickLinks = useCallback(async () => {
    try {
      const list = await fetchQuickLinks(true);
      setQuickLinks(list);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    Promise.all([loadOverview(), loadStudents('', 'all')]).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadStudents(searchQuery, statusFilter);
    }, 200);
    return () => window.clearTimeout(t);
  }, [searchQuery, statusFilter, loadStudents]);

  // Keep student list & dashboard stats updated automatically across devices
  useEffect(() => {
    const unsub = subscribeAdminStudents(() => {
      void loadStudents(searchQuery, statusFilter);
      void loadOverview();
    });
    return () => unsub();
  }, [searchQuery, statusFilter, loadStudents, loadOverview]);

  async function updateStudentStatus(
    id: string,
    patch: {
      approvalStatus?: 'pending' | 'approved' | 'rejected';
      isActive?: boolean;
      planTier?: PlanTier;
      courseIds?: string[];
    },
    successMsg: string
  ) {
    try {
      await updateAdminStudentStatus(id, {
        approvalStatus: patch.approvalStatus,
        isActive: patch.isActive,
        planTier: patch.planTier,
        assignedCourseIds: patch.courseIds,
      });
      if (selectedDetail?.student.id === id) {
        const refreshed = await fetchAdminStudentDetail(id);
        setSelectedDetail(refreshed);
      }
      await Promise.all([loadStudents(), loadOverview()]);
      onNotify('success', successMsg);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update student.');
    }
  }

  function openAddStudentModal() {
    setNewStuName('');
    setNewStuEmail('');
    setNewStuMobile('');
    setNewStuPassword('');
    setShowNewStuPass(false);
    setNewStuPlan('basic');
    setNewStuApproved(true);
    const firstCourse = courses.find((c) => c.isPublished) ?? courses[0];
    setNewStuCourseIds(firstCourse ? [firstCourse.id] : []);
    setAddStudentOpen(true);
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setCreatingStudent(true);
    try {
      await createAdminStudentAccount({
        name: newStuName,
        email: newStuEmail,
        mobile: newStuMobile,
        password: newStuPassword,
        planTier: newStuPlan,
        isApproved: newStuApproved,
        assignedCourseIds: newStuCourseIds,
      });
      setAddStudentOpen(false);
      await Promise.all([loadStudents(), loadOverview()]);
      onNotify('success', `Student account created for ${newStuName.trim()}.`);
    } catch (err) {
      onNotify('error', formatAuthError(err));
    } finally {
      setCreatingStudent(false);
    }
  }

  function openEditStudentModal(s: AdminStudentRow) {
    setEditStudentTarget(s);
    setEditStuName(s.name);
    setEditStuEmail(s.email);
    setEditStuMobile(s.mobile);
    setEditStuPlan(s.planTier);
  }

  async function handleSaveEditStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!editStudentTarget) return;
    setSavingEditStudent(true);
    try {
      await updateAdminStudentStatus(editStudentTarget.id, {
        name: editStuName,
        email: editStuEmail,
        mobile: editStuMobile,
        planTier: editStuPlan,
      });
      if (selectedDetail?.student.id === editStudentTarget.id) {
        const refreshed = await fetchAdminStudentDetail(editStudentTarget.id);
        setSelectedDetail(refreshed);
      }
      setEditStudentTarget(null);
      await Promise.all([loadStudents(), loadOverview()]);
      onNotify('success', 'Student details updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update student.');
    } finally {
      setSavingEditStudent(false);
    }
  }

  async function handleSendEditResetEmail() {
    if (!editStudentTarget) return;
    setSendingEditReset(true);
    try {
      await requestPasswordResetEmail(editStudentTarget.email);
      onNotify('success', `Password reset email sent to ${editStudentTarget.email}.`);
    } catch (err) {
      onNotify('error', formatAuthError(err));
    } finally {
      setSendingEditReset(false);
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
      if (courseAccessTarget.mode === 'approve') {
        await updateStudentStatus(
          courseAccessTarget.id,
          { approvalStatus: 'approved', isActive: true, courseIds: selectedCourseIds },
          `${courseAccessTarget.name} approved with access to ${selectedCourseIds.length} ${
            selectedCourseIds.length === 1 ? 'course' : 'courses'
          }.`
        );
      } else {
        await updateAdminStudentCourses(courseAccessTarget.id, selectedCourseIds);
        if (selectedDetail?.student.id === courseAccessTarget.id) {
          const detail = await fetchAdminStudentDetail(courseAccessTarget.id);
          setSelectedDetail(detail);
        }
        await Promise.all([loadStudents(), loadOverview()]);
        onNotify(
          'success',
          `Course access updated for ${courseAccessTarget.name} (${selectedCourseIds.length} ${
            selectedCourseIds.length === 1 ? 'course' : 'courses'
          }).`
        );
      }
      setCourseAccessTarget(null);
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
      const detail = await fetchAdminStudentDetail(studentId);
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
    setResetting(true);
    try {
      await requestPasswordResetEmail(resetTarget.email);
      setResetTarget(null);
      onNotify('success', `Password reset link sent to ${resetTarget.email}.`);
    } catch (err) {
      onNotify('error', formatAuthError(err));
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
      await Promise.all([loadStudents(), loadOverview()]);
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
      const updated = await saveAdminNotice({
        id: editingNotice?.id,
        title: noticeTitle,
        message: noticeMessage,
        isImportant: noticeImportant,
      });
      setNotices(updated);
      resetNoticeForm();
      void loadOverview();
      onNotify('success', editingNotice ? 'Notice updated.' : 'Notice published.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save notice.');
    } finally {
      setSavingNotice(false);
    }
  }

  async function handleConfirmDeleteNotice() {
    if (!deleteNoticeTarget) return;
    try {
      const updated = await deleteAdminNotice(deleteNoticeTarget.id);
      setNotices(updated);
      if (editingNotice?.id === deleteNoticeTarget.id) resetNoticeForm();
      void loadOverview();
      onNotify('success', 'Notice deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete notice.');
    } finally {
      setDeleteNoticeTarget(null);
    }
  }

  async function handleSaveAdminCredentials(e: React.FormEvent) {
    e.preventDefault();
    if (!newAdminPass) {
      onNotify('error', 'Please enter a new password.');
      return;
    }
    if (newAdminPass !== confirmAdminPass) {
      onNotify('error', 'New admin passwords do not match.');
      return;
    }
    setSavingAdminCreds(true);
    try {
      await changeCurrentUserPassword(currentAdminPass, newAdminPass);
      setCurrentAdminPass('');
      setNewAdminPass('');
      setConfirmAdminPass('');
      onNotify('success', 'Admin password updated permanently.');
    } catch (err) {
      onNotify('error', formatAuthError(err));
    } finally {
      setSavingAdminCreds(false);
    }
  }

  async function handleSaveAcademyInfo(e: React.FormEvent) {
    e.preventDefault();
    setSavingAcademy(true);
    try {
      const saved = await saveAcademyInfo(academyForm);
      setAcademy(saved);
      onNotify('success', 'Academy settings saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save academy settings.');
    } finally {
      setSavingAcademy(false);
    }
  }

  async function handleDownloadBackup() {
    setDownloadingBackup(true);
    try {
      const payload = await exportCloudBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `wealthon-backup-${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('success', 'Academy backup JSON downloaded.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to export backup.');
    } finally {
      setDownloadingBackup(false);
    }
  }

  // Keep unused loader references quiet during refresh calls
  void loadCourses;
  void loadNotices;
  void loadQuickLinks;
  void loadSettings;

  const pendingQueue = students.filter((s) => s.approvalStatus === 'pending');

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    {
      id: 'students',
      label: 'Students',
      icon: Users,
      count: stats?.pendingStudents ? stats.pendingStudents : undefined,
    },
    { id: 'courses', label: 'Course Content', icon: BookOpen },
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

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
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
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span className="font-mono text-xs tabular-nums text-white bg-[#7C3AED] px-1.5 py-0.5 rounded-md">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          {onSwitchToStudentView && (
            <button
              type="button"
              onClick={onSwitchToStudentView}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-white bg-white/10 hover:bg-white/20 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              <span>Student View</span>
            </button>
          )}
          <PWAInstallButton variant="dark-sidebar" onNotify={onNotify} />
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
          <div className="relative z-10 w-72 max-w-[85vw] bg-[#250B52] text-white h-full flex flex-col">
            <div className="h-[72px] px-5 flex items-center justify-between bg-white border-b border-[#E5E0F2]">
              <AcademyLogo heightClass="h-10 max-w-[195px]" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#5B5273]"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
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
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span className="font-mono text-xs tabular-nums text-white bg-[#7C3AED] px-1.5 py-0.5 rounded-md">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-2.5">
              {onSwitchToStudentView && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSwitchToStudentView();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-white bg-white/15"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Student View</span>
                </button>
              )}
              <PWAInstallButton variant="dark-sidebar" onNotify={onNotify} />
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
            <PWAInstallButton variant="header" onNotify={onNotify} />
            <button
              type="button"
              onClick={() => {
                void loadOverview();
                void loadStudents();
                void loadCourses();
                void loadQuickLinks();
                void loadNotices();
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
                        Add students directly, review registrations, edit details, manage course
                        access, and inspect individual learning reports.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openAddStudentModal}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                            statusFilter === f.id
                              ? 'bg-white text-[#4C1D95] shadow-sm'
                              : 'text-[#5B5273] hover:text-[#19122B]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Students Table */}
                  <div className="bg-white rounded-2xl border border-[#E5E0F2] overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#E5E0F2] bg-[#FAF9FE] text-xs font-semibold text-[#5B5273]">
                            <th className="py-3 px-4">Student</th>
                            <th className="py-3 px-4">Mobile</th>
                            <th className="py-3 px-4">Plan</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4">Progress</th>
                            <th className="py-3 px-4">Last Login</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEBF7] text-sm">
                          {students.map((s) => (
                            <tr key={s.id} className="hover:bg-[#FAF9FE] transition-colors">
                              <td className="py-3.5 px-4">
                                <button
                                  type="button"
                                  onClick={() => void openStudentReport(s.id)}
                                  className="text-left group"
                                >
                                  <p className="font-semibold text-[#19122B] group-hover:text-[#4C1D95]">
                                    {s.name}
                                    {s.hasOpenResetRequest && (
                                      <span className="ml-2 text-xs font-medium text-[#B45309]">
                                        · Reset requested
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-xs text-[#7C7394]">{s.email}</p>
                                </button>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#5B5273] whitespace-nowrap">
                                {s.mobile}
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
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
                                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg border focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25 cursor-pointer ${
                                    s.planTier === 'premium'
                                      ? 'bg-[#F3EFFE] border-[#C4B5FD] text-[#4C1D95]'
                                      : 'bg-white border-[#DCD5EC] text-[#5B5273]'
                                  }`}
                                >
                                  <option value="basic">Basic</option>
                                  <option value="premium">Premium</option>
                                </select>
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                                <span
                                  className={`font-semibold ${
                                    s.approvalStatus === 'approved'
                                      ? 'text-[#15803D]'
                                      : s.approvalStatus === 'pending'
                                        ? 'text-[#B45309]'
                                        : 'text-[#B91C1C]'
                                  }`}
                                >
                                  {s.approvalStatus.charAt(0).toUpperCase() + s.approvalStatus.slice(1)}
                                </span>
                                <span className="mx-1.5 text-[#7C7394]" aria-hidden="true">·</span>
                                <span className={s.isActive ? 'text-[#19122B]' : 'text-[#991B1B]'}>
                                  {s.isActive ? 'Active' : 'Inactive'}
                                </span>
                                <div className="text-[11px] mt-0.5">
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
                                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#4C1D95] hover:underline"
                                  >
                                    <BookOpen className="w-3 h-3" />
                                    <span>
                                      {s.assignedCourseIds?.length ?? 0}/{courses.length || 0} Courses
                                    </span>
                                  </button>
                                )}
                              </td>
                              <td className="py-3.5 px-4 min-w-[150px]">
                                <ProgressBar value={s.overallProgressPercentage} showLabel size="sm" />
                              </td>
                              <td className="py-3.5 px-4 text-xs text-[#5B5273] whitespace-nowrap">
                                <div>{formatDateTime(s.lastLoginAt)}</div>
                                {typeof s.activeDevicesCount === 'number' && s.activeDevicesCount > 0 && (
                                  <div className="text-[11px] font-semibold text-[#4C1D95] mt-0.5">
                                    {s.activeDevicesCount}/2 devices active
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditStudentModal(s)}
                                    className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] rounded-lg border border-[#E5E0F2]"
                                    title="Edit student details"
                                    aria-label="Edit student"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {s.approvalStatus !== 'approved' && (
                                    <button
                                      type="button"
                                      onClick={() => openCourseAccessModal(s, 'approve')}
                                      className="p-1.5 text-[#15803D] hover:bg-[#F0FDF4] rounded-lg border border-[#BBF7D0]"
                                      title="Approve student & select courses"
                                      aria-label="Approve student"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" />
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
                                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg border border-[#FECACA]"
                                      title="Reject registration"
                                      aria-label="Reject registration"
                                    >
                                      <UserX className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {s.approvalStatus === 'approved' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openCourseAccessModal(s, 'edit')}
                                        className="px-2.5 py-1 text-xs font-semibold text-[#4C1D95] border border-[#DDD6FE] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg whitespace-nowrap shrink-0"
                                        title="Manage course access"
                                      >
                                        Courses
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void updateStudentStatus(
                                            s.id,
                                            { isActive: !s.isActive },
                                            s.isActive
                                              ? `${s.name} deactivated.`
                                              : `${s.name} reactivated.`
                                          )
                                        }
                                        className="px-2.5 py-1 text-xs font-medium rounded-lg border border-[#E5E0F2] hover:bg-[#F5F2FF] whitespace-nowrap shrink-0"
                                      >
                                        {s.isActive ? 'Deactivate' : 'Activate'}
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setResetTarget(s)}
                                    className="p-1.5 text-[#5B5273] hover:text-[#4C1D95] rounded-lg border border-[#E5E0F2]"
                                    title="Send password reset email"
                                    aria-label="Send password reset email"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void openStudentReport(s.id)}
                                    className="px-2.5 py-1 text-xs font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg whitespace-nowrap shrink-0"
                                  >
                                    Report
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteStudentTarget(s)}
                                    className="p-1.5 text-[#5B5273] hover:text-[#B91C1C] rounded-lg border border-[#E5E0F2]"
                                    title="Delete student"
                                    aria-label="Delete student"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {students.length === 0 && (
                            <tr>
                              <td colSpan={7} className="py-12 px-4 text-center text-sm text-[#7C7394]">
                                No student records match your current search or filter.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ========= C. COURSE MANAGEMENT ========= */}
              {tab === 'courses' && (
                <AdminCourseManager
                  courses={courses}
                  onCoursesChange={setCourses}
                  modules={modules}
                  onModulesChange={setModules}
                  onRefreshStats={() => void loadOverview()}
                  onNotify={onNotify}
                />
              )}

              {/* ========= C1. QUICK LINKS MANAGEMENT ========= */}
              {tab === 'quick-links' && (
                <AdminQuickLinksManager
                  links={quickLinks}
                  onLinksChange={setQuickLinks}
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
                                <button
                                  type="button"
                                  onClick={() => void openStudentReport(s.id)}
                                  className="px-3 py-1.5 text-xs font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] rounded-lg whitespace-nowrap shrink-0"
                                >
                                  View Report
                                </button>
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
                      <h1 className="text-xl font-bold text-[#19122B]">Change Admin Password</h1>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Your administrator email ({adminUser.adminId}) and password stay saved
                        permanently across every site update and only change when you update them
                        here.
                      </p>
                    </div>

                    <form onSubmit={handleSaveAdminCredentials} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Current Password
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
                          New Password
                        </label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={newAdminPass}
                          onChange={(e) => setNewAdminPass(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#19122B] mb-1">
                          Confirm New Password
                        </label>
                        <input
                          type="password"
                          required
                          minLength={6}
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
                        {savingAdminCreds ? 'Updating…' : 'Update Admin Password'}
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

                  <section className="lg:col-span-2 bg-white rounded-2xl border border-[#E5E0F2] p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-bold text-[#19122B]">Data Protection &amp; Export</h2>
                          <p className="text-sm text-[#5B5273] mt-0.5 leading-relaxed">
                            All student accounts, passwords, course enrollments, watch progress,
                            courses, lessons, quick links, and notices are stored persistently in
                            shared cloud storage and stay intact across every site update and on
                            every device. You can download a JSON copy anytime for your records.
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
                        <span>{downloadingBackup ? 'Preparing Export…' : 'Export Academy Data (JSON)'}</span>
                      </button>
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
                    <h2 className="text-xl font-bold text-[#19122B] mt-0.5">
                      {selectedDetail.student.name}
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
                  <div className="flex items-center gap-2 shrink-0 print:hidden">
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
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4C1D95] border border-[#DDD6FE] bg-white hover:bg-[#F5F2FF] rounded-lg"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDetail(null)}
                      className="p-1.5 text-[#5B5273] hover:text-[#19122B]"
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

      {/* Send Password Reset Email Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px]">
          <form
            onSubmit={handleResetStudentPassword}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-xl p-6 space-y-4 animate-fade-in"
          >
            <h3 className="text-lg font-semibold text-[#19122B]">Send Password Reset Link</h3>
            <p className="text-sm text-[#5B5273] leading-relaxed">
              Send a secure password reset email to <strong>{resetTarget.name}</strong> (
              {resetTarget.email}) so they can choose a new password.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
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
                <span>{resetting ? 'Sending…' : 'Send Reset Email'}</span>
              </button>
            </div>
          </form>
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
                <h3 className="text-base font-bold text-[#19122B]">Add New Student</h3>
                <p className="text-xs text-[#5B5273]">
                  Create a student ID and password with immediate course access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddStudentOpen(false)}
                className="p-1.5 text-[#5B5273] hover:text-[#19122B] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newStuName}
                  onChange={(e) => setNewStuName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">Email ID</label>
                  <input
                    type="email"
                    required
                    value={newStuEmail}
                    onChange={(e) => setNewStuEmail(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={newStuMobile}
                    onChange={(e) => setNewStuMobile(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">
                    Login Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewStuPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newStuPassword}
                      onChange={(e) => setNewStuPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full pl-3.5 pr-9 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewStuPass((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#7C7394]"
                    >
                      {showNewStuPass ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">Plan Tier</label>
                  <select
                    value={newStuPlan}
                    onChange={(e) => setNewStuPlan(e.target.value as PlanTier)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm bg-white"
                  >
                    <option value="basic">Basic</option>
                    <option value="premium">Premium</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-[#19122B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newStuApproved}
                  onChange={(e) => setNewStuApproved(e.target.checked)}
                  className="w-4 h-4 accent-[#4C1D95]"
                />
                <span>Approved &amp; Active immediately</span>
              </label>

              {courses.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-semibold text-[#5B5273]">Assign Courses</p>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {courses.map((c) => {
                      const checked = newStuCourseIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer ${
                            checked
                              ? 'bg-[#F5F2FF] border-[#7C3AED] text-[#19122B] font-semibold'
                              : 'bg-white border-[#E5E0F2] text-[#5B5273]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewStuCourseIds((prev) =>
                                prev.includes(c.id)
                                  ? prev.filter((x) => x !== c.id)
                                  : [...prev, c.id]
                              )
                            }
                            className="w-4 h-4 accent-[#4C1D95] shrink-0"
                          />
                          <span className="truncate">{c.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#E5E0F2] bg-[#FAF9FE] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAddStudentOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] bg-white rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingStudent}
                className="px-5 py-2 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2"
              >
                {creatingStudent && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Create Student</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Student Details Modal */}
      {editStudentTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#19122B]/60 sm:backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveEditStudent}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden animate-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#19122B]">Edit Student Details</h3>
              <button
                type="button"
                onClick={() => setEditStudentTarget(null)}
                className="p-1.5 text-[#5B5273] hover:text-[#19122B] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editStuName}
                  onChange={(e) => setEditStuName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B5273] mb-1">Email ID</label>
                <input
                  type="email"
                  required
                  value={editStuEmail}
                  onChange={(e) => setEditStuEmail(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">Mobile</label>
                  <input
                    type="tel"
                    required
                    value={editStuMobile}
                    onChange={(e) => setEditStuMobile(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B5273] mb-1">Plan Tier</label>
                  <select
                    value={editStuPlan}
                    onChange={(e) => setEditStuPlan(e.target.value as PlanTier)}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] text-sm bg-white"
                  >
                    <option value="basic">Basic</option>
                    <option value="premium">Premium</option>
                  </select>
                </div>
              </div>
              <div className="pt-2 border-t border-[#EFEBF7]">
                <button
                  type="button"
                  disabled={sendingEditReset}
                  onClick={() => void handleSendEditResetEmail()}
                  className="w-full py-2 px-3 rounded-lg bg-[#F5F2FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[#4C1D95] text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  {sendingEditReset ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  <span>Send Password Reset Email</span>
                </button>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[#E5E0F2] bg-[#FAF9FE] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditStudentTarget(null)}
                className="px-4 py-2 text-sm font-medium text-[#5B5273] border border-[#E5E0F2] bg-white rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEditStudent}
                className="px-5 py-2 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2"
              >
                {savingEditStudent && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save Changes</span>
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
                className="p-1.5 text-[#5B5273] hover:text-[#19122B] rounded-lg"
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
    </div>
  );
}
