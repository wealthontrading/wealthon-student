import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CheckCircle2, Clock, Loader2, LogOut, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import type { StudentProfile } from './shared/types';
import { auth } from './lib/firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  checkIsAdmin,
  ensureInitialSeed,
  fetchStudentProfile,
  formatAuthError,
  registerStudentProfile,
  sendVerificationEmailToCurrentUser,
  signOutFirebase,
  subscribeStudentProfile,
  touchStudentLastLogin,
} from './lib/firestoreStore';
import { AuthPortal } from './components/AuthPortal';
import { StudentPortal } from './components/StudentPortal';
import { AdminPortal } from './components/AdminPortal';
import { AcademyLogo, BullLoader, ToastContainer, type ToastItem } from './components/BrandUI';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StandaloneSplash } from './components/StandaloneSplash';

type AdminUser = { id: string; adminId: string; updatedAt: string };

type SessionState =
  | { role: 'loading' }
  | { role: 'guest' }
  | { role: 'verify-admin-email'; user: User }
  | { role: 'onboarding'; user: User }
  | { role: 'student'; student: StudentProfile; isAdminPreview?: boolean }
  | { role: 'admin'; admin: AdminUser };

let nextToastId = 1;

export default function App() {
  const [session, setSession] = useState<SessionState>({ role: 'loading' });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAdminAccount, setIsAdminAccount] = useState(false);

  // Onboarding form (fallback if a student auth account has no profile document yet)
  const [obName, setObName] = useState('');
  const [obMobile, setObMobile] = useState('');
  const [obTerms, setObTerms] = useState(false);
  const [obSubmitting, setObSubmitting] = useState(false);
  const [obError, setObError] = useState<string | null>(null);

  // Verify email screen controls
  const [verifying, setVerifying] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = nextToastId++;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const resolveUserSession = useCallback(async (user: User | null) => {
    if (!user) {
      setCurrentUser(null);
      setIsAdminAccount(false);
      setSession({ role: 'guest' });
      return;
    }

    setCurrentUser(user);
    const emailLower = (user.email || '').toLowerCase();

    // One-time email verification required strictly for the bootstrap admin email
    if (emailLower === BOOTSTRAP_ADMIN_EMAIL && !user.emailVerified) {
      setIsAdminAccount(false);
      setSession({ role: 'verify-admin-email', user });
      return;
    }

    const admin = await checkIsAdmin(user);
    setIsAdminAccount(admin);

    if (admin) {
      await ensureInitialSeed(user);
      setSession({
        role: 'admin',
        admin: {
          id: user.uid,
          adminId: user.email || 'wealthonadmin',
          updatedAt: new Date().toISOString(),
        },
      });
      return;
    }

    try {
      const profile = await fetchStudentProfile(user.uid);
      if (!profile) {
        setObName(user.displayName || '');
        setSession({ role: 'onboarding', user });
        return;
      }
      if (profile.approvalStatus === 'approved' && profile.isActive) {
        void touchStudentLastLogin(user.uid);
      }
      setSession({ role: 'student', student: profile });
    } catch (err) {
      notify('error', formatAuthError(err));
      setSession({ role: 'guest' });
    }
  }, [notify]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      void resolveUserSession(user);
    });
    return () => unsubscribe();
  }, [resolveUserSession]);

  // Keep student profile synced across devices so admin approvals/course grants apply immediately
  useEffect(() => {
    if (session.role !== 'student' || session.isAdminPreview) return;
    const uid = session.student.id;
    const unsub = subscribeStudentProfile(uid, (updated) => {
      if (!updated) return;
      setSession((prev) =>
        prev.role === 'student' && prev.student.id === uid
          ? { ...prev, student: updated }
          : prev
      );
    });
    return () => unsub();
  }, [session.role === 'student' ? session.student.id : null, session.role === 'student' ? session.isAdminPreview : null]);

  const handleLogout = useCallback(() => {
    void signOutFirebase().then(() => {
      setSession({ role: 'guest' });
      setCurrentUser(null);
      setIsAdminAccount(false);
    });
  }, []);

  async function handleRefreshAdminVerification() {
    if (!currentUser) return;
    setVerifying(true);
    try {
      await currentUser.reload();
      await currentUser.getIdToken(true);
      if (!currentUser.emailVerified) {
        notify('info', 'Email is not verified yet. Please click the link sent to your inbox first.');
      } else {
        notify('success', 'Email verified. Opening Admin Portal…');
      }
      await resolveUserSession(auth.currentUser);
    } catch (err) {
      notify('error', formatAuthError(err));
    } finally {
      setVerifying(false);
    }
  }

  async function handleResendVerification() {
    setResendingEmail(true);
    try {
      await sendVerificationEmailToCurrentUser();
      notify('success', 'Verification email sent. Please check your inbox and spam folder.');
    } catch (err) {
      notify('error', formatAuthError(err));
    } finally {
      setResendingEmail(false);
    }
  }

  async function handleOnboardingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (session.role !== 'onboarding') return;
    setObError(null);
    if (!obTerms) {
      setObError('Please tick the Terms & Conditions box before submitting.');
      return;
    }
    setObSubmitting(true);
    try {
      const profile = await registerStudentProfile(session.user, {
        name: obName,
        mobile: obMobile,
        termsAccepted: true,
      });
      setSession({ role: 'student', student: profile });
      notify('success', 'Profile submitted. Waiting for admin approval.');
    } catch (err) {
      setObError(formatAuthError(err));
    } finally {
      setObSubmitting(false);
    }
  }

  const handleSwitchToStudentView = useCallback(async () => {
    if (!currentUser) return;
    try {
      let profile = await fetchStudentProfile(currentUser.uid);
      if (!profile) {
        profile = {
          id: currentUser.uid,
          name: currentUser.displayName || 'Admin Preview',
          email: currentUser.email || BOOTSTRAP_ADMIN_EMAIL,
          mobile: '9605462160',
          approvalStatus: 'approved',
          planTier: 'premium',
          isActive: true,
          createdAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString(),
          assignedCourseIds: [],
        };
      }
      setSession({ role: 'student', student: profile, isAdminPreview: true });
    } catch (err) {
      notify('error', formatAuthError(err));
    }
  }, [currentUser, notify]);

  const handleSwitchToAdminView = useCallback(() => {
    if (!currentUser || !isAdminAccount) return;
    setSession({
      role: 'admin',
      admin: {
        id: currentUser.uid,
        adminId: currentUser.email || 'wealthonadmin',
        updatedAt: new Date().toISOString(),
      },
    });
  }, [currentUser, isAdminAccount]);

  const isStudentBlocked =
    session.role === 'student' &&
    !session.isAdminPreview &&
    (session.student.approvalStatus !== 'approved' || !session.student.isActive);

  return (
    <ErrorBoundary>
      <StandaloneSplash />

      {session.role === 'loading' && (
        <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#F8F7FC] px-6">
          <BullLoader size="lg" label="Loading WealthOn Trading Academy…" />
        </div>
      )}

      {session.role === 'guest' && <AuthPortal onNotify={notify} />}

      {session.role === 'verify-admin-email' && (
        <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#F8F7FC] px-4 py-12">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-8 shadow-sm space-y-5 text-center">
            <div className="flex justify-center">
              <AcademyLogo heightClass="h-12 max-w-[230px]" />
            </div>
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center">
              <Mail className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#19122B]">Verify Admin Email Once</h1>
              <p className="text-sm text-[#5B5273] mt-2 leading-relaxed">
                For your security, please click the verification link we sent to{' '}
                <strong className="text-[#19122B]">{session.user.email}</strong>. Once verified, you
                won&apos;t need to do this again.
              </p>
            </div>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleRefreshAdminVerification()}
                className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2"
              >
                {verifying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>I&apos;ve Verified — Continue</span>
              </button>
              <button
                type="button"
                disabled={resendingEmail}
                onClick={() => void handleResendVerification()}
                className="w-full py-2.5 px-4 bg-[#F5F2FF] hover:bg-[#EDE9FE] text-[#4C1D95] text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2"
              >
                {resendingEmail ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>Resend Verification Email</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 px-4 text-xs font-medium text-[#5B5273] hover:text-[#19122B] inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {session.role === 'onboarding' && (
        <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#F8F7FC] px-4 py-12">
          <form
            onSubmit={handleOnboardingSubmit}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-8 shadow-sm space-y-4"
          >
            <div className="flex justify-center mb-2">
              <AcademyLogo heightClass="h-12 max-w-[230px]" />
            </div>
            <div className="text-center">
              <h1 className="text-xl font-bold text-[#19122B]">Complete Student Profile</h1>
              <p className="text-sm text-[#5B5273] mt-1">
                Submit your details for academy approval.
              </p>
            </div>
            {obError && (
              <div className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]">
                {obError}
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={obName}
                onChange={(e) => setObName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#19122B] mb-1">Mobile Number</label>
              <input
                type="tel"
                required
                value={obMobile}
                onChange={(e) => setObMobile(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] text-sm"
              />
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer rounded-xl border border-[#E5E0F2] bg-[#FAF9FE] p-3">
              <input
                type="checkbox"
                checked={obTerms}
                onChange={(e) => setObTerms(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#4C1D95]"
              />
              <span className="text-xs text-[#3F3752] leading-relaxed">
                I agree to the Terms &amp; Conditions. WealthOn never takes my personal data — only
                my video viewing report is saved for educational purposes.
              </span>
            </label>
            <button
              type="submit"
              disabled={obSubmitting || !obTerms}
              className="w-full py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-50 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2"
            >
              {obSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Submit for Approval</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full py-1.5 text-xs text-[#5B5273] hover:text-[#19122B]"
            >
              Sign Out
            </button>
          </form>
        </div>
      )}

      {isStudentBlocked && session.role === 'student' && (
        <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#F8F7FC] px-4 py-12">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0F2] p-6 sm:p-8 shadow-sm text-center space-y-5">
            <div className="flex justify-center">
              <AcademyLogo heightClass="h-12 max-w-[230px]" />
            </div>
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center">
              {session.student.approvalStatus === 'pending' ? (
                <Clock className="w-6 h-6" />
              ) : (
                <ShieldCheck className="w-6 h-6" />
              )}
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#19122B]">
                {session.student.approvalStatus === 'pending'
                  ? 'Waiting for Admin Approval'
                  : !session.student.isActive
                    ? 'Account Inactive'
                    : 'Access Not Approved'}
              </h1>
              <p className="text-sm text-[#5B5273] mt-2 leading-relaxed">
                {session.student.approvalStatus === 'pending'
                  ? 'Your registration has been received. As soon as the administrator approves your ID and assigns your courses, this page will open automatically.'
                  : !session.student.isActive
                    ? 'Your student ID is currently paused. Please contact the WealthOn Trading Academy administrator.'
                    : 'Your registration request could not be approved. Please reach out to support for assistance.'}
              </p>
            </div>
            <div className="bg-[#FAF9FE] border border-[#E5E0F2] rounded-xl p-3.5 text-left text-xs space-y-1">
              <p className="text-[#5B5273]">
                Name: <strong className="text-[#19122B]">{session.student.name}</strong>
              </p>
              <p className="text-[#5B5273]">
                Email: <strong className="text-[#19122B]">{session.student.email}</strong>
              </p>
              <p className="text-[#5B5273]">
                Mobile: <strong className="text-[#19122B]">{session.student.mobile}</strong>
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void resolveUserSession(auth.currentUser)}
                className="w-full py-2.5 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Check Status</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 text-xs font-medium text-[#5B5273] hover:text-[#19122B]"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {session.role === 'student' && !isStudentBlocked && (
        <StudentPortal
          initialStudent={session.student}
          isAdminPreview={session.isAdminPreview}
          onSwitchToAdminView={isAdminAccount ? handleSwitchToAdminView : undefined}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      {session.role === 'admin' && (
        <AdminPortal
          initialAdmin={session.admin}
          onSwitchToStudentView={handleSwitchToStudentView}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ErrorBoundary>
  );
}
