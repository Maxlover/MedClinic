'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth, type Role } from '@/lib/auth';

interface NavItem {
  href: string;
  label: string;
  icon: 'dashboard' | 'patients' | 'appointments' | 'users';
  roles: Role[];
}

/* One list, one source of truth. A screen added without a row here is a screen
   nobody can find, which is the point - it forces the decision. */
const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', roles: ['CLINIC_ADMIN','DOCTOR','NURSE','HR_OFFICER','EMPLOYEE','PATIENT'] },
  { href: '/patients', label: 'Patients', icon: 'patients', roles: ['CLINIC_ADMIN','DOCTOR','NURSE','HR_OFFICER','EMPLOYEE'] },
  { href: '/appointments', label: 'Appointments', icon: 'appointments', roles: ['CLINIC_ADMIN','DOCTOR','NURSE','HR_OFFICER','EMPLOYEE'] },
  { href: '/admin/users', label: 'Staff accounts', icon: 'users', roles: ['CLINIC_ADMIN'] },
];

function NavIcon({ name }: { name: NavItem['icon'] }) {
  const paths = {
    dashboard: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="5" rx="1.5" />
        <rect x="13.5" y="11.5" width="7" height="9" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    patients: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 19v-1.2a5.5 5.5 0 0 1 11 0V19h-11Z" />
        <path d="M15 5.3a3 3 0 0 1 0 5.8M17 14a4.7 4.7 0 0 1 3.5 4.5v.5" />
      </>
    ),
    appointments: (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
        <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M7.5 13h3M7.5 16.5h6" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 19v-1.2a5.5 5.5 0 0 1 11 0V19h-11Z" />
        <path d="M17 8h4M19 6v4M17 15.5a4.4 4.4 0 0 1 2.5 3.5" />
      </>
    ),
  };

  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function Sidebar() {
  const { user } = useAuth();
  const pathname = usePathname();

  if (!user) return null;

  const items = NAV.filter((item) => item.roles.includes(user.role));

  return (
    <nav className="sidebar" aria-label="Clinic navigation">
      <p className="navSectionLabel">WORKSPACE</p>
      <ul>
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + '/');
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={active ? 'navLink navLinkActive' : 'navLink'}
                aria-current={active ? 'page' : undefined}
              >
                <span className="navIcon"><NavIcon name={item.icon} /></span>
                <span className="navText">{item.label}</span>
                {active && <span className="navCurrent" aria-hidden="true" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
