import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Smartphone,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ActiveDeviceSession,
  AdminAccountRecord,
  MentorAccountRecord,
  StudentProfile,
} from '../shared/types';
import { ApiError, formatDateTime } from '../lib/api';
import {
  DEFAULT_ACADEMY_INFO,
  DEFAULT_ADMIN_ID,
  getAdminAuthStatus,
  getPublicSupportEmail,
  registerStudentAccount,
  requestPasswordReset,
  setupFirstAdminAccount,
  signInAdmin,
  signInStudent,
  signOutStudentDevice,
} from '../lib/serverStore';
import { signInMentor } from '../lib/videoConferenceApi';
import { AcademyLogo } from './BrandUI';

type AuthMode =
  | 'student-login'
  | 'student-register'
  | 'forgot-password'
  | 'admin-login'
  | 'admin-setup'
  | 'mentor-login'
  | 'device-limit';

const REMEMBER_EMAIL_KEY = 'wealthon_remember_email';

interface AuthPortalProps {
  onStudentAuth: (student: StudentProfile) => void;
  onAdminAuth: (admin: AdminAccountRecord) => void;
  onMentorAuth: (mentor: MentorAccountRecord) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AuthPortal({
  onStudentAuth,
  onAdminAuth,
  onMentorAuth,
  onNotify,
}: AuthPortalProps) {
  const [mode, setMode] = useState<AuthMode>('student-register');
  const [supportEmail, setSupportEmail] = useState(DEFAULT_ACADEMY_INFO.supportEmail);

  // Student login (Remember Me stores email ID only — never passwords)
  const [loginEmail, setLoginEmail] = useState(() => {
    try {
      return window.localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [showPassword, setShowPassword] = useState(false);

  // Device limit recovery state
  const [activeDevices, setActiveDevices] = useState<ActiveDeviceSession[]>([]);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);

  // Student registration
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regTermsAccepted, setRegTermsAccepted] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [registrationSuccessMsg, setRegistrationSuccessMsg] = useState<string | null>(null);

  // Forgot password
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);

  // Admin login / one-time setup
  const [adminNeedsSetup, setAdminNeedsSetup] = useState(false);
  const [adminId, setAdminId] = useState(DEFAULT_ADMIN_ID);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Mentor login (credentials created by Admin only)
  const [mentorId, setMentorId] = useState('');
  const [mentorPassword, setMentorPassword] = useState('');
  const [showMentorPassword, setShowMentorPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getPublicSupportEmail().then((email) => {
      if (active && email) setSupportEmail(email);
    });
    return () => {
      active = false;
    };
  }, []);

  async function selectAdminOption() {
    setFormError(null);
    setAdminPassword('');
    setAdminConfirmPassword('');
    try {
      const status = await getAdminAuthStatus();
      setAdminNeedsSetup(status.setupRequired);
      // Auto-fetch Admin ID ONLY — never password
      setAdminId(status.suggestedAdminId || DEFAULT_ADMIN_ID);
      setMode(status.setupRequired ? 'admin-setup' : 'admin-login');
    } catch {
      setAdminNeedsSetup(false);
      setAdminId(DEFAULT_ADMIN_ID);
      setMode('admin-login');
    }
  }

  async function openAdminGate() {
    await selectAdminOption();
  }

  function switchMode(next: AuthMode) {
    setMode(next);
    setFormError(null);
    setRegistrationSuccessMsg(null);
    setForgotSuccessMsg(null);
    if (next === 'admin-login') {
      void selectAdminOption();
    } else if (next === 'mentor-login') {
      setMentorPassword('');
    }
  }

  function persistRememberedEmail(emailValue: string, shouldRemember: boolean) {
    try {
      if (shouldRemember && emailValue.trim()) {
        window.localStorage.setItem(REMEMBER_EMAIL_KEY, emailValue.trim().toLowerCase());
      } else {
        window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  async function handleStudentLogin(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await signInStudent(loginEmail, loginPassword);
      persistRememberedEmail(loginEmail, rememberMe);
      onNotify('success', 'Signed in successfully.');
      onStudentAuth(res.student);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DEVICE_LIMIT_REACHED') {
        const data = err.data as { devices?: ActiveDeviceSession[] } | undefined;
        setActiveDevices(Array.isArray(data?.devices) ? data.devices : []);
        setMode('device-limit');
        setFormError(null);
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOutOldDevice(sessionId: string) {
    setRemovingDeviceId(sessionId);
    setFormError(null);
    try {
      const res = await signOutStudentDevice({
        email: loginEmail,
        password: loginPassword,
        sessionId,
      });
      if (res.student) {
        persistRememberedEmail(loginEmail, rememberMe);
        onNotify('success', 'Device signed out. Signed in successfully.');
        onStudentAuth(res.student);
        return;
      }
      const nextDevices = Array.isArray(res.devices) ? res.devices : [];
      setActiveDevices(nextDevices);
      onNotify('info', 'Device signed out. Signing you in now…');
      if (nextDevices.length < 2) {
        const loginRes = await signInStudent(loginEmail, loginPassword);
        persistRememberedEmail(loginEmail, rememberMe);
        onStudentAuth(loginRes.student);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DEVICE_LIMIT_REACHED') {
        const data = err.data as { devices?: ActiveDeviceSession[] } | undefined;
        setActiveDevices(Array.isArray(data?.devices) ? data.devices : []);
        setFormError(err.message);
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to sign out that device.');
    } finally {
      setRemovingDeviceId(null);
    }
  }

  async function handleStudentRegister(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (regPassword !== regConfirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    if (!regTermsAccepted) {
      setFormError('Please read and tick the Terms & Conditions box before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await registerStudentAccount({
        name: regName,
        email: regEmail,
        mobile: regMobile,
        password: regPassword,
        termsAccepted: true,
      });
      setRegistrationSuccessMsg(res.message);
      setRegName('');
      setRegEmail('');
      setRegMobile('');
      setRegPassword('');
      setRegConfirmPassword('');
      setRegTermsAccepted(false);
      onNotify('success', 'Registration submitted. Pending admin approval.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to complete registration.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const message = await requestPasswordReset(forgotEmail);
      setForgotSuccessMsg(message);
      setForgotEmail('');
      onNotify('info', 'Reset request sent to the academy administrator.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not submit reset request.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminAuth(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (mode === 'admin-setup') {
      if (adminPassword.length < 8) {
        setFormError('Please choose an admin password with at least 8 characters.');
        return;
      }
      if (adminPassword !== adminConfirmPassword) {
        setFormError('Admin passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'admin-setup') {
        const res = await setupFirstAdminAccount({
          adminId,
          password: adminPassword,
        });
        setAdminNeedsSetup(false);
        onNotify('success', 'Permanent admin password saved securely.');
        onAdminAuth(res.admin);
      } else {
        const res = await signInAdmin(adminId, adminPassword);
        onNotify('success', 'Signed in to the Admin Portal.');
        onAdminAuth(res.admin);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to access Admin Portal.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMentorLogin(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await signInMentor(mentorId, mentorPassword);
      onNotify('success', `Welcome back, ${res.mentor.name}.`);
      onMentorAuth(res.mentor);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Invalid Mentor ID or password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F8F7FC]">
      <main className="flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-10 sm:py-14">
        <div className="w-full max-w-[440px] flex flex-col items-center">
          <button
            type="button"
            onClick={() => switchMode('student-register')}
            className="mb-8 focus-visible:outline-2 rounded-xl transition-transform duration-150 hover:scale-[1.01]"
            aria-label="WealthOn Trading Academy"
          >
            <AcademyLogo heightClass="h-14 sm:h-16 md:h-[70px] max-w-[290px]" />
          </button>

          <div className="w-full bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-8 shadow-sm">
            {mode !== 'admin-login' &&
              mode !== 'admin-setup' &&
              mode !== 'mentor-login' &&
              mode !== 'device-limit' && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F2EFFA] rounded-xl mb-6">
                <button
                  type="button"
                  onClick={() => switchMode('student-register')}
                  className={`py-2 px-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'student-register'
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273] hover:text-[#19122B]'
                  }`}
                >
                  Register
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('student-login')}
                  className={`py-2 px-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'student-login' || mode === 'forgot-password'
                      ? 'bg-white text-[#4C1D95] shadow-sm'
                      : 'text-[#5B5273] hover:text-[#19122B]'
                  }`}
                >
                  Student Login
                </button>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="mb-5 px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]"
              >
                {formError}
              </div>
            )}

            {/* STUDENT LOGIN */}
            {mode === 'student-login' && (
              <form onSubmit={handleStudentLogin} className="space-y-4 animate-fade-in">
                <div>
                  <h1 className="text-xl font-bold text-[#19122B]">Welcome back</h1>
                  <p className="text-sm text-[#5B5273] mt-1">
                    Sign in with your approved student email ID and password.
                  </p>
                </div>

                <div>
                  <label htmlFor="s-email" className="block text-sm font-medium text-[#19122B] mb-1.5">
                    Email ID
                  </label>
                  <input
                    id="s-email"
                    name="username"
                    type="text"
                    required
                    autoComplete="username"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="s-pass" className="text-sm font-medium text-[#19122B]">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot-password')}
                      className="text-xs font-medium text-[#5B21B6] hover:text-[#3B0764]"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="s-pass"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7C7394] hover:text-[#4C1D95]"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRememberMe(next);
                      if (!next) persistRememberedEmail('', false);
                    }}
                    className="w-4 h-4 rounded accent-[#4C1D95]"
                  />
                  <span className="text-xs sm:text-sm text-[#5B5273]">
                    Remember my email on this device
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <p className="text-xs text-center text-[#5B5273] pt-2">
                  New student?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('student-register')}
                    className="font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                  >
                    Create an account for approval
                  </button>
                </p>
              </form>
            )}

            {/* DEVICE LIMIT RECOVERY */}
            {mode === 'device-limit' && (
              <div className="space-y-4 animate-fade-in">
                <div className="flex items-center gap-2.5 text-[#B45309]">
                  <Smartphone className="w-5 h-5" />
                  <h1 className="text-lg font-bold text-[#19122B]">Active Device Limit Reached</h1>
                </div>
                <p className="text-sm text-[#5B5273] leading-relaxed">
                  For security, each student ID can be signed in on up to 2 devices at a time. Sign
                  out one device below to log in here.
                </p>
                <div className="space-y-2.5">
                  {(Array.isArray(activeDevices) ? activeDevices : []).map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E5E0F2] bg-[#FAF9FE]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#19122B] truncate">
                          {d.deviceLabel}
                        </p>
                        <p className="text-[11px] text-[#7C7394]">
                          Last active {formatDateTime(d.lastSeenAt || d.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={removingDeviceId !== null}
                        onClick={() => void handleSignOutOldDevice(d.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg shrink-0"
                      >
                        {removingDeviceId === d.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <LogOut className="w-3.5 h-3.5" />
                        )}
                        <span>Sign Out</span>
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('student-login')}
                  className="w-full py-2 text-xs font-medium text-[#5B5273] hover:text-[#4C1D95]"
                >
                  Cancel and return to login
                </button>
              </div>
            )}

            {/* STUDENT REGISTER */}
            {mode === 'student-register' && (
              <div className="animate-fade-in">
                {registrationSuccessMsg ? (
                  <div className="space-y-4 py-2">
                    <div className="w-12 h-12 rounded-xl bg-[#F3EFFE] text-[#4C1D95] flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <h1 className="text-xl font-bold text-[#19122B]">
                      Registration Pending Approval
                    </h1>
                    <p className="text-sm text-[#5B5273] leading-relaxed">
                      {registrationSuccessMsg}
                    </p>
                    <button
                      type="button"
                      onClick={() => switchMode('student-login')}
                      className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      Back to Student Login
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleStudentRegister} className="space-y-3.5">
                    <div>
                      <h1 className="text-xl font-bold text-[#19122B]">Student Registration</h1>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Accounts require admin approval before accessing classes.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="r-name" className="block text-sm font-medium text-[#19122B] mb-1">
                        Full Name
                      </label>
                      <input
                        id="r-name"
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                      />
                    </div>

                    <div>
                      <label htmlFor="r-email" className="block text-sm font-medium text-[#19122B] mb-1">
                        Email ID
                      </label>
                      <input
                        id="r-email"
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                      />
                    </div>

                    <div>
                      <label htmlFor="r-mobile" className="block text-sm font-medium text-[#19122B] mb-1">
                        Mobile Number
                      </label>
                      <input
                        id="r-mobile"
                        type="tel"
                        required
                        value={regMobile}
                        onChange={(e) => setRegMobile(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="r-pass" className="block text-sm font-medium text-[#19122B] mb-1">
                          Password
                        </label>
                        <input
                          id="r-pass"
                          type="password"
                          required
                          minLength={6}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                        />
                      </div>
                      <div>
                        <label htmlFor="r-cpass" className="block text-sm font-medium text-[#19122B] mb-1">
                          Confirm Password
                        </label>
                        <input
                          id="r-cpass"
                          type="password"
                          required
                          minLength={6}
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#DCD5EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                        />
                      </div>
                    </div>

                    <div className="pt-1">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-xl border border-[#E5E0F2] bg-[#FAF9FE] p-3 hover:border-[#C4B5FD] transition-colors">
                        <input
                          type="checkbox"
                          checked={regTermsAccepted}
                          onChange={(e) => {
                            setRegTermsAccepted(e.target.checked);
                            if (e.target.checked) setFormError(null);
                          }}
                          className="w-4 h-4 mt-0.5 rounded accent-[#4C1D95] shrink-0"
                        />
                        <span className="text-xs text-[#3F3752] leading-relaxed">
                          I agree to the{' '}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setTermsModalOpen(true);
                            }}
                            className="font-semibold text-[#4C1D95] underline underline-offset-2 hover:text-[#3B0764]"
                          >
                            Terms &amp; Conditions
                          </button>
                          . WealthOn never takes my personal data — only my video viewing report is
                          saved for educational purposes.
                        </span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !regTermsAccepted}
                      className="w-full mt-2 py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4" />
                          <span>Submit Registration</span>
                        </>
                      )}
                    </button>

                    <p className="text-xs text-center text-[#5B5273] pt-2">
                      Already registered?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('student-login')}
                        className="font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                      >
                        Go to Student Login
                      </button>
                    </p>
                  </form>
                )}
              </div>
            )}

            {/* FORGOT PASSWORD */}
            {mode === 'forgot-password' && (
              <div className="space-y-4 animate-fade-in">
                <div>
                  <h1 className="text-xl font-bold text-[#19122B]">Forgot Password</h1>
                  <p className="text-sm text-[#5B5273] mt-1">
                    Enter your registered email ID to send a password reset request to the academy
                    administrator.
                  </p>
                </div>

                {forgotSuccessMsg ? (
                  <div className="space-y-4">
                    <div className="px-4 py-3 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-sm text-[#166534]">
                      {forgotSuccessMsg}
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode('student-login')}
                      className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      Return to Student Login
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <div>
                      <label htmlFor="f-email" className="block text-sm font-medium text-[#19122B] mb-1.5">
                        Registered Email ID
                      </label>
                      <input
                        id="f-email"
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Request Password Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('student-login')}
                      className="w-full text-xs font-medium text-[#5B5273] hover:text-[#4C1D95]"
                    >
                      Back to Student Login
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* ADMIN LOGIN / ONE-TIME FIRST-RUN SETUP */}
            {(mode === 'admin-login' || mode === 'admin-setup' || mode === 'mentor-login') && (
              <div className="space-y-4 animate-fade-in">
                <button
                  type="button"
                  onClick={() => switchMode('student-login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5B5273] hover:text-[#4C1D95]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Student Login</span>
                </button>

                {/* Role Selector: Admin vs Mentor */}
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F2EFFA] rounded-xl">
                  <button
                    type="button"
                    onClick={() => void selectAdminOption()}
                    className={`py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      mode === 'admin-login' || mode === 'admin-setup'
                        ? 'bg-white text-[#4C1D95] shadow-sm'
                        : 'text-[#5B5273] hover:text-[#19122B]'
                    }`}
                  >
                    Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('mentor-login')}
                    className={`py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      mode === 'mentor-login'
                        ? 'bg-white text-[#4C1D95] shadow-sm'
                        : 'text-[#5B5273] hover:text-[#19122B]'
                    }`}
                  >
                    Mentor
                  </button>
                </div>

                {mode === 'mentor-login' ? (
                  <form onSubmit={handleMentorLogin} className="space-y-4">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] mb-1">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Mentor Access</span>
                      </div>
                      <h1 className="text-xl font-bold text-[#19122B]">Mentor Sign In</h1>
                      <p className="text-sm text-[#5B5273] mt-1">
                        Enter the Mentor ID and password created for you by the Admin.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="m-id" className="block text-sm font-medium text-[#19122B] mb-1.5">
                        Mentor ID
                      </label>
                      <input
                        id="m-id"
                        type="text"
                        required
                        autoComplete="username"
                        value={mentorId}
                        onChange={(e) => setMentorId(e.target.value)}
                        placeholder="mentor_id"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                      />
                    </div>

                    <div>
                      <label htmlFor="m-pass" className="block text-sm font-medium text-[#19122B] mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="m-pass"
                          type={showMentorPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={mentorPassword}
                          onChange={(e) => setMentorPassword(e.target.value)}
                          className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowMentorPassword((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7C7394] hover:text-[#4C1D95]"
                          aria-label={showMentorPassword ? 'Hide password' : 'Show password'}
                        >
                          {showMentorPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full mt-2 py-2.5 px-4 bg-[#250B52] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>Sign In to Mentor Portal</span>
                        </>
                      )}
                    </button>
                  </form>
                ) : (
              <form onSubmit={handleAdminAuth} className="space-y-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] mb-1">
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {mode === 'admin-setup' ? 'One-Time Setup' : 'Academy Administration'}
                    </span>
                  </div>
                  <h1 className="text-xl font-bold text-[#19122B]">
                    {mode === 'admin-setup' ? 'Set Permanent Admin Password' : 'Admin Sign In'}
                  </h1>
                  <p className="text-sm text-[#5B5273] mt-1">
                    {mode === 'admin-setup'
                      ? 'Create your admin ID and permanent password once. This locks setup and lets you change your password anytime inside Account Settings.'
                      : 'Sign in with your administrator ID and password.'}
                  </p>
                </div>

                <div>
                  <label htmlFor="a-id" className="block text-sm font-medium text-[#19122B] mb-1.5">
                    Admin ID
                  </label>
                  <input
                    id="a-id"
                    type="text"
                    required
                    minLength={4}
                    autoComplete="username"
                    value={adminId}
                    onChange={(e) => setAdminId(e.target.value)}
                    placeholder={DEFAULT_ADMIN_ID}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                  />
                </div>

                <div>
                  <label htmlFor="a-pass" className="block text-sm font-medium text-[#19122B] mb-1.5">
                    {mode === 'admin-setup' ? 'New Permanent Password' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      id="a-pass"
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'admin-setup' ? 8 : 1}
                      autoComplete={mode === 'admin-setup' ? 'new-password' : 'current-password'}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7C7394] hover:text-[#4C1D95]"
                      aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    >
                      {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'admin-setup' && (
                  <div>
                    <label htmlFor="a-cpass" className="block text-sm font-medium text-[#19122B] mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      id="a-cpass"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={adminConfirmPassword}
                      onChange={(e) => setAdminConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 py-2.5 px-4 bg-[#250B52] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>
                        {mode === 'admin-setup'
                          ? 'Save Admin Password & Enter'
                          : 'Sign In to Admin Portal'}
                      </span>
                    </>
                  )}
                </button>

                {adminNeedsSetup && mode === 'admin-login' && (
                  <p className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => switchMode('admin-setup')}
                      className="text-xs font-medium text-[#5B21B6] hover:text-[#3B0764]"
                    >
                      Set up initial admin password
                    </button>
                  </p>
                )}
              </form>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="bg-white border-t border-[#E5E0F2] py-5">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#5B5273]">
          <button
            type="button"
            onClick={() => void openAdminGate()}
            className="text-[#5B5273] hover:text-[#4C1D95] transition-colors cursor-pointer whitespace-nowrap"
          >
            © 2026 WealthOn Trading Academy
          </button>
          <a
            href={`mailto:${supportEmail}`}
            className="text-[#5B5273] hover:text-[#4C1D95] transition-colors whitespace-nowrap"
          >
            {supportEmail}
          </a>
        </div>
      </footer>

      {termsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#19122B]/55 sm:backdrop-blur-[2px]"
          onClick={() => setTermsModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl border border-[#E5E0F2] shadow-2xl overflow-hidden animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E0F2] bg-[#F5F2FF] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#4C1D95] text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#250B52]">Terms &amp; Conditions</h2>
                  <p className="text-xs text-[#5B5273]">WealthOn Trading Academy Student Portal</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTermsModalOpen(false)}
                className="p-1.5 text-[#5B5273] hover:text-[#19122B] rounded-lg"
                aria-label="Close terms modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto text-sm text-[#3F3752] leading-relaxed">
              <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] p-3.5 text-xs sm:text-sm text-[#166534] font-medium">
                <strong>Privacy Promise:</strong> We never take, sell, or misuse your personal data.
                We only record your <strong>video viewing report</strong> (lesson progress and
                completion) for educational purposes to help guide your learning.
              </div>

              <div className="space-y-2.5 text-xs sm:text-sm">
                <div>
                  <h3 className="font-bold text-[#19122B]">1. Your Privacy &amp; Data Usage</h3>
                  <p className="text-[#5B5273] mt-0.5">
                    WealthOn Trading Academy only uses your registration email and mobile number to
                    identify your student account and approve portal access. We do not collect any
                    private personal data, banking details, or device files.
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-[#19122B]">2. Video Viewing Report (Educational Only)</h3>
                  <p className="text-[#5B5273] mt-0.5">
                    When you watch recorded lessons, the portal records your watch percentage, last
                    watched position, and completion status solely for educational tracking and
                    mentoring support.
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-[#19122B]">3. Account Security</h3>
                  <p className="text-[#5B5273] mt-0.5">
                    Each student ID can be active on up to 2 devices at a time. Do not share your
                    password or login access with others.
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-[#19122B]">4. Course Content Protection</h3>
                  <p className="text-[#5B5273] mt-0.5">
                    All recorded videos and study materials are exclusively for enrolled WealthOn
                    students. Downloading, recording, redistributing, or sharing lesson links is not
                    permitted.
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-[#19122B]">5. Educational Disclaimer</h3>
                  <p className="text-[#5B5273] mt-0.5">
                    All lessons, algo setups, and linked resources are provided strictly for
                    educational purposes. Trading in financial markets carries risk; always manage
                    your capital responsibly.
                  </p>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#E5E0F2] bg-[#FAF9FE] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setTermsModalOpen(false)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-[#5B5273] border border-[#E5E0F2] bg-white hover:bg-[#F5F2FF] rounded-lg"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setRegTermsAccepted(true);
                  setFormError(null);
                  setTermsModalOpen(false);
                }}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#4C1D95] hover:bg-[#3B0764] rounded-lg"
              >
                I Agree
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
