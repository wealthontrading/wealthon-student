import React, { useCallback, useState } from 'react';
import type { StudentProfile } from './shared/types';
import { getAuthToken, setAuthToken } from './lib/api';
import { AuthPortal } from './components/AuthPortal';
import { StudentPortal } from './components/StudentPortal';
import { AdminPortal } from './components/AdminPortal';
import { ToastContainer, type ToastItem } from './components/BrandUI';

type SessionState =
  | { role: 'guest' }
  | { role: 'student'; student: StudentProfile }
  | { role: 'admin'; admin: { id: number; adminId: string; updatedAt: string } };

let nextToastId = 1;

export default function App() {
  const [session, setSession] = useState<SessionState>({ role: 'guest' });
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

  const handleLogout = useCallback(() => {
    const tokenToRevoke = getAuthToken();
    setSession({ role: 'guest' });
    // Allow video player unmount cleanup keepalive to send final watched seconds before revoking session
    window.setTimeout(() => {
      if (tokenToRevoke) {
        void fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        }).catch(() => {});
      }
      if (getAuthToken() === tokenToRevoke) {
        setAuthToken(null);
      }
    }, 250);
  }, []);

  return (
    <>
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
    </>
  );
}
