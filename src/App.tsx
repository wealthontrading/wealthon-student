import React, { useCallback, useEffect, useState } from 'react';
import type { AdminAccountRecord, MentorAccountRecord, StudentProfile } from './shared/types';
import { getCurrentSession, signOutCurrentUser } from './lib/serverStore';
import { checkMentorSession, signOutMentor } from './lib/videoConferenceApi';
import { AuthPortal } from './components/AuthPortal';
import { StudentPortal } from './components/StudentPortal';
import { AdminPortal } from './components/AdminPortal';
import { MentorPortal } from './components/MentorPortal';
import { BullLoader, ToastContainer, type ToastItem } from './components/BrandUI';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StandaloneSplash } from './components/StandaloneSplash';
import { CertificateVerifyPage } from './components/CertificateVerifyPage';

type SessionState =
  | { role: 'loading' }
  | { role: 'guest' }
  | { role: 'student'; student: StudentProfile; isAdminPreview: false }
  | { role: 'student-preview'; admin: AdminAccountRecord }
  | { role: 'mentor'; mentor: MentorAccountRecord }
  | { role: 'admin'; admin: AdminAccountRecord };

let nextToastId = 1;

export default function App() {
  const [session, setSession] = useState<SessionState>({ role: 'loading' });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [verifyCode, setVerifyCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.has('verify') ? (params.get('verify') || '').trim() : null;
  });

  const handleExitVerify = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('verify');
      window.history.replaceState({}, '', url.toString());
    }
    setVerifyCode(null);
  }, []);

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

  useEffect(() => {
    let active = true;
    getCurrentSession().then(async (res) => {
      if (!active) return;
      if (res.role === 'admin') {
        setSession({ role: 'admin', admin: res.admin });
      } else if (res.role === 'student') {
        setSession({ role: 'student', student: res.student, isAdminPreview: false });
      } else {
        const mRes = await checkMentorSession();
        if (!active) return;
        if (mRes.authenticated && mRes.mentor) {
          setSession({ role: 'mentor', mentor: mRes.mentor });
        } else {
          setSession({ role: 'guest' });
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = useCallback(() => {
    void signOutCurrentUser();
    void signOutMentor();
    setSession({ role: 'guest' });
  }, []);

  if (verifyCode !== null) {
    return (
      <ErrorBoundary>
        <CertificateVerifyPage initialCode={verifyCode} onExit={handleExitVerify} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <StandaloneSplash />
      {session.role === 'loading' && (
        <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#F8F7FC] px-6">
          <BullLoader size="lg" label="Loading WealthOn Trading Academy…" />
        </div>
      )}

      {session.role === 'guest' && (
        <AuthPortal
          onStudentAuth={(student) =>
            setSession({ role: 'student', student, isAdminPreview: false })
          }
          onAdminAuth={(admin) => setSession({ role: 'admin', admin })}
          onMentorAuth={(mentor) => setSession({ role: 'mentor', mentor })}
          onNotify={notify}
        />
      )}

      {session.role === 'mentor' && (
        <MentorPortal
          initialMentor={session.mentor}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      {session.role === 'student' && (
        <StudentPortal
          initialStudent={session.student}
          isAdminPreview={false}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      {session.role === 'student-preview' && (
        <StudentPortal
          initialStudent={{
            id: '0',
            name: session.admin.adminId,
            email: session.admin.email || 'help.wealthon@gmail.com',
            mobile: '8547742160',
            approvalStatus: 'approved',
            planTier: 'premium',
            isActive: true,
            assignedCourseIds: [],
            createdAt: new Date().toISOString(),
            lastLoginAt: new Date().toISOString(),
            termsAccepted: true,
            termsAcceptedAt: new Date().toISOString(),
          }}
          isAdminPreview={true}
          onSwitchToAdminView={() => setSession({ role: 'admin', admin: session.admin })}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      {session.role === 'admin' && (
        <AdminPortal
          initialAdmin={session.admin}
          onSwitchToStudentView={() =>
            setSession({ role: 'student-preview', admin: session.admin })
          }
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ErrorBoundary>
  );
}
