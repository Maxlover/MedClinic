'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, type Role } from '@/lib/auth';
import { Sidebar } from '@/components/Sidebar';

const roleLabels: Record<Role, string> = {
  CLINIC_ADMIN: 'Clinic administrator',
  DOCTOR: 'Doctor',
  NURSE: 'Nurse',
  HR_OFFICER: 'HR officer',
  EMPLOYEE: 'Clinic employee',
  PATIENT: 'Patient',
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) router.replace('/login');
  }, [loading, user, router]);

  if (loading || !user) {
    return <div className="appLoading">{children}</div>;
  }

  const name = user.fullName.trim() || user.username;
  const firstName = name.split(/\s+/)[0];

  return (
    <div className="appShell">
      <aside className="appAside">
        <div className="appBrand">
          <span className="brandMark" aria-hidden="true">+</span>
          <span>
            <strong>SIMSS</strong>
            <small>MEDICAL CLINIC</small>
          </span>
        </div>
        <Sidebar />
      </aside>

      <div className="appMain">
        <header className="appTopbar">
          <div>
            <span className="appUser">{firstName}</span>
            <span className="appRole">{roleLabels[user.role]}</span>
          </div>
          <button
            className="appSignOut"
            type="button"
            onClick={async () => { await signOut(); router.replace('/login'); }}
          >
            Sign out
          </button>
        </header>

        <div className="appContent">{children}</div>
      </div>
    </div>
  );
}
