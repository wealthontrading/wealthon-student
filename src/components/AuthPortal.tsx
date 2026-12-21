import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { PublicCoursePreview, StudentProfile } from '../shared/types';
import { ApiError, apiRequest, setAuthToken } from '../lib/api';
import { AcademyLogo } from './BrandUI';

type AuthMode = 'student-login' | 'student-register' | 'forgot-password' | 'admin-login';

interface AuthPortalProps {
  onStudentLogin: (student: StudentProfile) => void;
  onAdminLogin: (admin: { id: number; adminId: string; updatedAt: string }) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AuthPortal({ onStudentLogin, onAdminLogin, onNotify }: AuthPortalProps) {
  const [mode, setMode] = useState<AuthMode>('student-login');
  const [supportEmail, setSupportEmail] = useState('help.wealthon@gmail.com');
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [suggestedAdminId, setSuggestedAdminId] = useState('Wealthonadmin');

  // Student login
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Student registration
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [registrationSuccessMsg, setRegistrationSuccessMsg] = useState<string | null>(null);

  // Forgot password
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);

  // Admin login / first-time setup
  const [adminId, setAdminId] = useState('Wealthonadmin');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    void apiRequest<PublicCoursePreview>('/api/public/overview')
      .then((data) => {
        if (data?.academy?.supportEmail) {
          setSupportEmail(data.academy.supportEmail);
        }
      })
      .catch(() => {
        // Keep default support email
      });
    void apiRequest<{ setupRequired: boolean; suggestedAdminId: string }>('/api/auth/admin/status')
      .then((data) => {
        setAdminSetupRequired(data.setupRequired);
        setSuggestedAdminId(data.suggestedAdminId || 'Wealthonadmin');
        setAdminId(data.suggestedAdminId || 'Wealthonadmin');
      })
      .catch(() => {});
  }, []);

  function switchMode(next: AuthMode) {
    setMode(next);
    setFormError(null);
    setRegistrationSuccessMsg(null);
    setForgotSuccessMsg(null);
    if (next === 'admin-login') {
      void apiRequest<{ setupRequired: boolean; suggestedAdminId: string }>('/api/auth/admin/status')
        .then((data) => {
          setAdminSetupRequired(data.setupRequired);
          setSuggestedAdminId(data.suggestedAdminId || 'Wealthonadmin');
        })
        .catch(() => {});
    }
  }

  async function handleStudentLogin(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; role: 'student'; student: StudentProfile }>(
        '/api/auth/student/login',
        {
          method: 'POST',
          json: { email: loginEmail, password: loginPassword },
        }
      );
      setAuthToken(res.token);
      onNotify('success', `Welcome back, ${res.student.name}.`);
      onStudentLogin(res.student);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStudentRegister(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (regPassword !== regConfirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string; approvalStatus: string }>(
        '/api/auth/student/register',
        {
          method: 'POST',
          json: {
            name: regName,
            email: regEmail,
            mobile: regMobile,
            password: regPassword,
          },
        }
      );
      setRegistrationSuccessMsg(res.message);
      setRegName('');
      setRegEmail('');
      setRegMobile('');
      setRegPassword('');
      setRegConfirmPassword('');
      onNotify('success', 'Registration submitted. Pending admin approval.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to complete registration.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        json: { email: forgotEmail },
      });
      setForgotSuccessMsg(res.message);
      setForgotEmail('');
      onNotify('info', 'Reset request recorded.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not send reset request.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminAuth(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (adminSetupRequired) {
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
      const endpoint = adminSetupRequired ? '/api/auth/admin/setup' : '/api/auth/admin/login';
      const res = await apiRequest<{
        token: string;
        role: 'admin';
        admin: { id: number; adminId: string; updatedAt: string };
      }>(endpoint, {
        method: 'POST',
        json: { adminId, password: adminPassword },
      });
      setAuthToken(res.token);
      setAdminSetupRequired(false);
      onNotify(
        'success',
        adminSetupRequired
          ? 'Admin account initialized securely.'
          : 'Signed in to the Admin Portal.'
      );
      onAdminLogin(res.admin);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to access Admin Portal.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7FC]">
      {/* Minimal centered main authentication screen */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-10 sm:py-14">
        <div className="w-full max-w-[440px] flex flex-col items-center">
          {/* Prominent, balanced academy logo */}
          <button
            type="button"
            onClick={() => switchMode('student-login')}
            className="mb-8 focus-visible:outline-2 rounded-xl transition-transform duration-150 hover:scale-[1.01]"
            aria-label="WealthOn Trading Academy"
          >
            <AcademyLogo heightClass="h-14 sm:h-16 md:h-[70px] max-w-[290px]" />
          </button>

          <div className="w-full bg-white rounded-2xl border border-[#E5E0F2] p-5 sm:p-8 shadow-sm">
            {/* Student Login / Register toggle (no Admin Portal tab shown) */}
            {mode !== 'admin-login' && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F2EFFA] rounded-xl mb-6">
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
                    Sign in with your approved student email and password.
                  </p>
                </div>

                <div>
                  <label htmlFor="s-email" className="block text-sm font-medium text-[#19122B] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="s-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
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

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full mt-2 py-2.5 px-4 bg-[#4C1D95] hover:bg-[#3B0764] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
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
                        Registered Email Address
                      </label>
                      <input
                        id="f-email"
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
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

            {/* ADMIN LOGIN (opened via footer copyright click) */}
            {mode === 'admin-login' && (
              <form onSubmit={handleAdminAuth} className="space-y-4 animate-fade-in">
                <button
                  type="button"
                  onClick={() => switchMode('student-login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5B5273] hover:text-[#4C1D95] mb-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Student Login</span>
                </button>

                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] mb-1">
                    <ShieldCheck className="w-4 h-4" />
                    <span>{adminSetupRequired ? 'One-Time Initial Setup' : 'Academy Administration'}</span>
                  </div>
                  <h1 className="text-xl font-bold text-[#19122B]">
                    {adminSetupRequired ? 'Create Admin Password' : 'Admin Sign In'}
                  </h1>
                  <p className="text-sm text-[#5B5273] mt-1">
                    {adminSetupRequired
                      ? `Set the administrator password for ${suggestedAdminId}. It is hashed securely on the server and can be changed anytime in Account Settings.`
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
                    autoComplete="username"
                    value={adminId}
                    onChange={(e) => setAdminId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCD5EC] bg-white text-sm text-[#19122B] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#5B21B6]"
                  />
                </div>

                <div>
                  <label htmlFor="a-pass" className="block text-sm font-medium text-[#19122B] mb-1.5">
                    {adminSetupRequired ? 'New Admin Password' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      id="a-pass"
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      minLength={adminSetupRequired ? 8 : 1}
                      autoComplete={adminSetupRequired ? 'new-password' : 'current-password'}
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

                {adminSetupRequired && (
                  <div>
                    <label htmlFor="a-cpass" className="block text-sm font-medium text-[#19122B] mb-1.5">
                      Confirm Admin Password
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
                        {adminSetupRequired
                          ? 'Initialize & Open Admin Portal'
                          : 'Sign In to Admin Portal'}
                      </span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      {/* Clean minimal footer — clicking copyright opens Admin Login */}
      <footer className="bg-white border-t border-[#E5E0F2] py-5">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#5B5273]">
          <button
            type="button"
            onClick={() => switchMode('admin-login')}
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
    </div>
  );
}
