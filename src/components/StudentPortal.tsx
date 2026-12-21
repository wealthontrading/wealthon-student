import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Headphones,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Play,
  Search,
  User,
  X,
} from 'lucide-react';
import type { NoticeItem, StudentDashboardSummary, StudentLesson, StudentProfile } from '../shared/types';
import { ApiError, apiRequest, formatDate, formatDateTime, formatDuration } from '../lib/api';
import { AcademyLogo, ProgressBar, SafeThumbnail } from './BrandUI';
import { YouTubeLessonPlayer } from './YouTubeLessonPlayer';

type StudentTab = 'dashboard' | 'course' | 'notices' | 'profile';

const PREMIUM_SUPPORT_PHONE = '8547742160';
const PREMIUM_SUPPORT_WA = 'https://wa.me/918547742160';

interface StudentPortalProps {
  initialStudent: StudentProfile;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function StudentPortal({ initialStudent, onLogout, onNotify }: StudentPortalProps) {
  const [tab, setTab] = useState<StudentTab>('dashboard');
  const [dashboard, setDashboard] = useState<StudentDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [activeLessonId, setActiveLessonId] = useState<number | null>(null);
  const [lessonSearch, setLessonSearch] = useState('');
  // Exclusive accordion: only one module stays open at a time
  const [expandedModuleId, setExpandedModuleId] = useState<number | null>(null);

  // Notices state
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [loadingNotices, setLoadingNotices] = useState(false);
  const [unreadNoticeCount, setUnreadNoticeCount] = useState(0);

  // Profile state
  const [profileName, setProfileName] = useState(initialStudent.name);
  const [profileMobile, setProfileMobile] = useState(initialStudent.mobile);
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const fetchDashboard = useCallback(async () => {
    try {
      setError(null);
      const data = await apiRequest<StudentDashboardSummary>('/api/student/dashboard');
      setDashboard(data);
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
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        onNotify('error', err.message);
        onLogout();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Unable to load your course dashboard.');
    } finally {
      setLoading(false);
    }
  }, [onLogout, onNotify]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  const loadNotices = useCallback(async (markRead = false) => {
    setLoadingNotices(true);
    try {
      const data = markRead
        ? await apiRequest<{ notices: NoticeItem[]; unreadCount: number }>('/api/student/notices/mark-read', {
            method: 'POST',
            json: {},
          })
        : await apiRequest<{ notices: NoticeItem[]; unreadCount: number }>('/api/student/notices');
      setNotices(data.notices);
      setUnreadNoticeCount(data.unreadCount);
      setDashboard((prev) => (prev ? { ...prev, unreadNoticeCount: data.unreadCount } : prev));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        onNotify('error', err.message);
        onLogout();
      }
    } finally {
      setLoadingNotices(false);
    }
  }, [onLogout, onNotify]);

  useEffect(() => {
    if (tab === 'notices') {
      void loadNotices(true);
    }
  }, [tab, loadNotices]);

  const flatLessons = useMemo(() => {
    if (!dashboard) return [] as Array<{ lesson: StudentLesson; moduleId: number; moduleTitle: string }>;
    const list: Array<{ lesson: StudentLesson; moduleId: number; moduleTitle: string }> = [];
    for (const mod of dashboard.modules) {
      for (const lesson of mod.lessons) {
        list.push({ lesson, moduleId: mod.id, moduleTitle: mod.title });
      }
    }
    return list;
  }, [dashboard]);

  const activeLessonIndex = flatLessons.findIndex((item) => item.lesson.id === activeLessonId);
  const activeEntry = activeLessonIndex >= 0 ? flatLessons[activeLessonIndex] : flatLessons[0] ?? null;
  const prevEntry = activeLessonIndex > 0 ? flatLessons[activeLessonIndex - 1] : null;
  const nextEntry =
    activeLessonIndex >= 0 && activeLessonIndex < flatLessons.length - 1
      ? flatLessons[activeLessonIndex + 1]
      : null;

  const filteredModules = useMemo(() => {
    if (!dashboard) return [];
    const q = lessonSearch.trim().toLowerCase();
    if (!q) return dashboard.modules;
    return dashboard.modules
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
  }, [dashboard, lessonSearch]);

  function openLesson(lessonId: number) {
    setActiveLessonId(lessonId);
    if (dashboard) {
      const ownerMod = dashboard.modules.find((m) => m.lessons.some((l) => l.id === lessonId));
      if (ownerMod) setExpandedModuleId(ownerMod.id);
    }
    setTab('course');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleToggleModule(moduleId: number) {
    setExpandedModuleId((prev) => (prev === moduleId ? null : moduleId));
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ student: StudentProfile }>('/api/student/profile', {
        method: 'PUT',
        json: { name: profileName, mobile: profileMobile },
      });
      setDashboard((prev) => (prev ? { ...prev, student: res.student } : prev));
      onNotify('success', 'Profile details updated.');
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Failed to update profile.');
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
      const res = await apiRequest<{ message: string }>('/api/student/change-password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Failed to update password.');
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
      id: 'notices',
      label: 'Notices',
      shortLabel: 'Notices',
      icon: Bell,
      badgeCount: unreadNoticeCount > 0 ? unreadNoticeCount : undefined,
    },
    { id: 'profile', label: 'My Profile', shortLabel: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-screen flex bg-[#F8F7FC] text-[#19122B]">
      {/* Desktop Sidebar — sticky full-viewport height so Progress % and Sign Out stay visible without scrolling */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:sticky lg:top-0 lg:h-screen bg-white border-r border-[#E5E0F2] shrink-0">
        <div className="h-[72px] px-5 flex items-center border-b border-[#E5E0F2] shrink-0">
          <AcademyLogo heightClass="h-10 max-w-[205px]" />
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-1">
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
                    ? 'bg-[#F3EFFE] text-[#4C1D95] font-semibold'
                    : 'text-[#5B5273] hover:bg-[#F8F7FC] hover:text-[#19122B]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badgeCount !== undefined && (
                  <span className="font-mono text-[11px] font-bold tabular-nums text-white bg-[#7C3AED] px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}

          {isPremium && (
            <a
              href={supportWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] transition-colors whitespace-nowrap shrink-0 mt-3"
            >
              <Headphones className="w-4 h-4 shrink-0" />
              <span>Support</span>
            </a>
          )}
        </nav>

        <div className="p-4 border-t border-[#E5E0F2] space-y-3 shrink-0 bg-white">
          <div className="px-1">
            <p className="text-xs text-[#7C7394]">Overall Progress</p>
            <p className="text-sm font-mono font-semibold text-[#4C1D95] tabular-nums mt-0.5">
              {dashboard?.overallProgressPercentage ?? 0}% Completed
            </p>
            <ProgressBar value={dashboard?.overallProgressPercentage ?? 0} size="sm" className="mt-2" />
          </div>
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
          <div className="relative z-10 w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-[#E5E0F2] shadow-xl">
            <div className="h-[72px] px-5 flex items-center justify-between border-b border-[#E5E0F2]">
              <AcademyLogo heightClass="h-10 max-w-[195px]" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#5B5273] hover:text-[#19122B]"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-4 space-y-1">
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
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#F3EFFE] text-[#4C1D95] font-semibold'
                        : 'text-[#5B5273] hover:bg-[#F8F7FC]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.badgeCount !== undefined && (
                      <span className="font-mono text-[11px] font-bold tabular-nums text-white bg-[#7C3AED] px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}

              {isPremium && (
                <a
                  href={supportWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#4C1D95] bg-[#F5F2FF] hover:bg-[#EDE9FE] transition-colors mt-3"
                >
                  <Headphones className="w-4 h-4" />
                  <span>Support · {supportPhone}</span>
                </a>
              )}
            </nav>
            <div className="p-4 border-t border-[#E5E0F2] space-y-3 shrink-0 bg-white">
              <div className="px-1">
                <p className="text-xs text-[#7C7394]">Overall Progress</p>
                <p className="text-sm font-mono font-semibold text-[#4C1D95] tabular-nums mt-0.5">
                  {dashboard?.overallProgressPercentage ?? 0}% Completed
                </p>
                <ProgressBar value={dashboard?.overallProgressPercentage ?? 0} size="sm" className="mt-2" />
              </div>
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
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/95 backdrop-blur border-b border-[#E5E0F2] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3">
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
                    ? 'Course'
                    : tab === 'notices'
                      ? 'Notices'
                      : 'Profile'}
              </p>
              <p className="text-xs text-[#7C7394] truncate hidden sm:block">
                {dashboard?.courseName || 'Algo Trading Setup'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className="flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm text-[#5B5273] hover:text-[#4C1D95] whitespace-nowrap shrink-0"
            >
              <span className="font-semibold text-[#19122B] max-w-[92px] sm:max-w-[180px] lg:max-w-none truncate">
                {currentStudent.name}
              </span>
              <span aria-hidden="true" className="text-[#C4B5FD]">·</span>
              <span className={`font-semibold ${isPremium ? 'text-[#5B21B6]' : 'text-[#5B5273]'}`}>
                {planLabel}
              </span>
            </button>

            {isPremium && (
              <a
                href={supportWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Support"
                className="inline-flex items-center gap-1.5 p-2 sm:px-3 sm:py-1.5 bg-[#F3EFFE] hover:bg-[#EDE9FE] text-[#4C1D95] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Headphones className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">Support</span>
              </a>
            )}

            {dashboard?.continueLessonId && tab !== 'course' && (
              <button
                type="button"
                onClick={() => openLesson(dashboard.continueLessonId!)}
                className="hidden sm:inline-flex px-4 py-2 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Continue Learning</span>
              </button>
            )}
          </div>
        </header>

        <main
          className={`flex-1 pb-24 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0 ${
            tab === 'course' ? 'px-3 pt-0 sm:pt-6' : 'px-3 pt-4 sm:pt-6'
          }`}
        >
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center text-[#5B5273] gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-[#5B21B6]" />
              <p className="text-sm font-medium">Loading your dashboard…</p>
            </div>
          ) : error ? (
            <div className="bg-white rounded-2xl border border-[#FECACA] p-6 text-center max-w-lg mx-auto my-12">
              <p className="text-sm font-medium text-[#991B1B]">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void fetchDashboard();
                }}
                className="mt-4 px-4 py-2 bg-[#4C1D95] text-white text-sm font-semibold rounded-lg"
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

                    <div className="lg:min-w-[260px] bg-white/10 rounded-xl p-5 backdrop-blur-sm">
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

                  {/* First-login / unread notice indicator banner */}
                  {unreadNoticeCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('notices')}
                      className="w-full text-left bg-[#F3EFFE] hover:bg-[#EDE9FE] border border-[#C4B5FD] rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#4C1D95] text-white flex items-center justify-center shrink-0 relative">
                          <Bell className="w-4 h-4" />
                          <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#DC2626] border-2 border-[#F3EFFE]" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#250B52]">
                            You have {unreadNoticeCount}{' '}
                            {unreadNoticeCount === 1 ? 'unread notice' : 'unread notices'}
                          </p>
                          <p className="text-xs text-[#5B5273] truncate">
                            Tap to read important academy updates and portal guidelines.
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-[#4C1D95] whitespace-nowrap shrink-0">
                        View →
                      </span>
                    </button>
                  )}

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
                          onClick={() => setTab('course')}
                          className="text-xs font-semibold text-[#5B21B6] hover:text-[#3B0764] whitespace-nowrap shrink-0"
                        >
                          Open Course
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
                            <a
                              href={supportWaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 py-2 px-3 rounded-lg bg-[#4C1D95] hover:bg-[#3B0764] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Headphones className="w-3.5 h-3.5" />
                              <span>Priority Support</span>
                            </a>
                            <a
                              href={`tel:${supportPhone}`}
                              className="py-2 px-3 rounded-lg border border-[#DDD6FE] text-[#4C1D95] hover:bg-[#F5F2FF] text-xs font-mono font-semibold tabular-nums transition-colors whitespace-nowrap"
                            >
                              {supportPhone}
                            </a>
                          </div>
                        )}
                      </section>
                    </div>
                  </div>
                </div>
              )}

              {/* ========= UNIFIED COURSE TAB (Player + Modules Accordion with Thumbnails) ========= */}
              {tab === 'course' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-6 items-start animate-fade-in">
                  {/* Left: Responsive Video Player & Lesson Info */}
                  <div className="xl:col-span-8 space-y-3 sm:space-y-5 min-w-0">
                    {activeEntry ? (
                      <>
                        <div className="bg-white -mx-3 sm:mx-0 rounded-none sm:rounded-2xl border-b sm:border border-[#E5E0F2] p-0 sm:p-3 overflow-hidden">
                          <YouTubeLessonPlayer
                            lesson={activeEntry.lesson}
                            onDashboardUpdated={(updated) => setDashboard(updated)}
                          />
                        </div>

                        <div className="bg-white rounded-xl sm:rounded-2xl border border-[#E5E0F2] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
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
                  <aside className="xl:col-span-4 bg-white rounded-xl sm:rounded-2xl border border-[#E5E0F2] overflow-hidden flex flex-col xl:max-h-[calc(100vh-7rem)] xl:sticky xl:top-20">
                    <div className="p-4 border-b border-[#E5E0F2] space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-[#19122B]">Course Modules</h2>
                        <span className="text-xs font-mono text-[#5B21B6] tabular-nums">
                          {dashboard.totalModules} modules · {dashboard.totalLessons} lessons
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

                  {loadingNotices ? (
                    <div className="bg-white rounded-2xl border border-[#E5E0F2] p-12 flex items-center justify-center gap-3 text-[#5B5273]">
                      <Loader2 className="w-5 h-5 animate-spin text-[#5B21B6]" />
                      <span className="text-sm">Loading notices…</span>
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

              {/* ========= PROFILE TAB ========= */}
              {tab === 'profile' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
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

                  {isPremium && (
                    <section className="lg:col-span-2 bg-[#F5F2FF] rounded-2xl border border-[#DDD6FE] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#250B52]">Premium Support</h3>
                        <p className="text-sm text-[#5B5273] mt-0.5">
                          Reach WealthOn Trading Academy support directly on{' '}
                          <span className="font-mono font-semibold text-[#4C1D95] tabular-nums">
                            {supportPhone}
                          </span>
                          .
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                        <a
                          href={supportWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Headphones className="w-4 h-4" />
                          <span>WhatsApp Support</span>
                        </a>
                        <a
                          href={`tel:${supportPhone}`}
                          className="inline-flex items-center justify-center px-4 py-2.5 bg-white border border-[#DDD6FE] text-[#4C1D95] hover:bg-[#EDE9FE] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
                        >
                          Call
                        </a>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          ) : null}
        </main>

        {/* Simple Mobile Bottom Navigation Bar — Course, Notices, Profile (+ Support for Premium) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#E5E0F2] pb-[env(safe-area-inset-bottom)]"
        >
          <div className={`grid ${isPremium ? 'grid-cols-4' : 'grid-cols-3'} h-16`}>
            <button
              type="button"
              onClick={() => setTab('course')}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                tab === 'course' ? 'text-[#4C1D95] font-semibold' : 'text-[#7C7394]'
              }`}
            >
              <BookOpen className="w-5 h-5" />
              <span>Course</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('notices')}
              className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                tab === 'notices' ? 'text-[#4C1D95] font-semibold' : 'text-[#7C7394]'
              }`}
            >
              <span className="relative">
                <Bell className="w-5 h-5" />
                {unreadNoticeCount > 0 && (
                  <span className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-[#DC2626] border-2 border-white" />
                )}
              </span>
              <span>Notices</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                tab === 'profile' ? 'text-[#4C1D95] font-semibold' : 'text-[#7C7394]'
              }`}
            >
              <User className="w-5 h-5" />
              <span>Profile</span>
            </button>

            {isPremium && (
              <a
                href={supportWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-[#4C1D95] transition-colors"
              >
                <Headphones className="w-5 h-5" />
                <span>Support</span>
              </a>
            )}
          </div>
        </nav>
      </div>
    </div>
  );
}
