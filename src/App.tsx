import React, { useCallback, useEffect, useState } from 'react';
import type { StudentProfile } from './shared/types';
import { getAuthToken, setAuthToken } from './lib/api';
import './lib/firebase';
import { AuthPortal } from './components/AuthPortal';
import { StudentPortal } from './components/StudentPortal';
import { AdminPortal } from './components/AdminPortal';
import { BullLoader, ToastContainer, type ToastItem } from './components/BrandUI';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StandaloneSplash } from './components/StandaloneSplash';

type AdminUser = { id: number; adminId: string; updatedAt: string };

type SessionState =
  | { role: 'loading' }
  | { role: 'guest' }
  | { role: 'student'; student: StudentProfile }
  | { role: 'admin'; admin: AdminUser };

let nextToastId = 1;

export default function App() {
  const [session, setSession] = useState<SessionState>({ role: 'loading' });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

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

  // Restore active Student or Admin session on page reload/refresh using HttpOnly session cookie
  useEffect(() => {
    let active = true;
    void fetch('/api/auth/me', {
      credentials: 'include',
      headers: { 'X-Requested-With': 'WealthOnPortal' },
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setAuthToken(null);
          setSession({ role: 'guest' });
          return;
        }
        const data = (await res.json()) as
          | { role: 'student'; student: StudentProfile }
          | { role: 'admin'; admin: AdminUser };
        if (data.role === 'student' && data.student) {
          setSession({ role: 'student', student: data.student });
        } else if (data.role === 'admin' && data.admin) {
          setSession({ role: 'admin', admin: data.admin });
        } else {
          setSession({ role: 'guest' });
        }
      })
      .catch(() => {
        if (active) setSession({ role: 'guest' });
      });

    return () => {
      active = false;
    };
  }, []);

  // Sign out ONLY when the user explicitly clicks Sign Out (clears cookie & frees device slot immediately)
  const handleLogout = useCallback(() => {
    const tokenToRevoke = getAuthToken();
    setSession({ role: 'guest' });
    // Brief delay lets video player unmount cleanup keepalive finish before revoking session
    window.setTimeout(() => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'WealthOnPortal',
      };
      if (tokenToRevoke) {
        headers.Authorization = `Bearer ${tokenToRevoke}`;
      }
      void fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers,
      }).catch(() => {});
      if (getAuthToken() === tokenToRevoke) {
        setAuthToken(null);
      }
    }, 250);
  }, []);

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
          onStudentLogin={(student) => setSession({ role: 'student', student })}
          onAdminLogin={(admin) => setSession({ role: 'admin', admin })}
          onNotify={notify}
        />
      )}

      {session.role === 'student' && (
        <StudentPortal
          initialStudent={session.student}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      {session.role === 'admin' && (
        <AdminPortal
          initialAdmin={session.admin}
          onLogout={handleLogout}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ErrorBoundary>
  );
}
