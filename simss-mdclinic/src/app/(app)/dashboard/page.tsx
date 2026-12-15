'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, type Role } from '@/lib/auth';
import { apiFetch, ApiError } from '@/lib/api';
import styles from './dashboard.module.css';

const clinicName = process.env.NEXT_PUBLIC_CLINIC_NAME?.trim() || 'SIMSS MD CLINIC';
const clinicLogo = process.env.NEXT_PUBLIC_CLINIC_LOGO?.trim() || '/simss-md-clinic.svg';
const PAGE_SIZE = 10;

const roleLabels: Record<Role, string> = {
  CLINIC_ADMIN: 'Clinic administrator',
  DOCTOR: 'Doctor',
  NURSE: 'Nurse',
  HR_OFFICER: 'HR officer',
  EMPLOYEE: 'Clinic employee',
  PATIENT: 'Patient',
};

interface PatientRow {
  PatientID: string;
  PatientCode: string;
  FullName: string;
  Age: number | null;
  Gender: string | null;
  ContactNumber: string;
  EmployeeNo: string | null;
  Department: string | null;
}

interface ScheduleRow {
  PhysicianName: string;
  SpecializationName: string;
  StartTime: string;
  EndTime: string;
  MaxPatientsPerSlot: number;
  BookedCount: number;
  AvailableSeats: number;
  BlockedBy: string | null;
  BlockReason: string | null;
}

interface AppointmentRow {
  AppointmentID: string;
  AppointmentNo: string;
  StartTime: string | null;
  TimeStatus: 'IN_SCHEDULE' | 'OUTSIDE_HOURS' | 'DATE_ONLY';
  StatusCode: string;
  ReasonForVisit: string | null;
  PatientCode: string;
  PatientName: string;
  PhysicianName: string;
}

type SortKey = 'FullName' | 'EmployeeNo' | 'Department' | 'Age' | 'PatientCode';
type SortDir = 'asc' | 'desc';

function requestError(error: unknown, resource: string) {
  return error instanceof ApiError && error.status === 401
    ? 'Your session expired. Please sign in again.'
    : `Could not load ${resource}.`;
}

function ClinicMark() {
  return <Image className={styles.brandMark} src={clinicLogo} alt="" width={38} height={38} priority />;
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M10 2.5l6 2.2v4.8c0 3.8-2.6 6.6-6 8-3.4-1.4-6-4.2-6-8V4.7l6-2.2z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M7.5 9.8l1.7 1.7 3.4-3.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [schedule, setSchedule] = useState<ScheduleRow[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);

  // Search, filter, sort, and pagination state
  const [term, setTerm] = useState('');
  const [employeesOnly, setEmployeesOnly] = useState(true);
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('FullName');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);

  const [patientsBusy, setPatientsBusy] = useState(true);
  const [scheduleBusy, setScheduleBusy] = useState(true);
  const [appointmentsBusy, setAppointmentsBusy] = useState(true);
  const [patientsError, setPatientsError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) {
      router.replace('/login');
    }
  }, [loading, router, user]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;

    let cancelled = false;

    const timer = setTimeout(async () => {
      try {
        const p = await apiFetch<PatientRow[]>(`/patients?term=${encodeURIComponent(term)}`);
        if (cancelled) return;
        setPatients(p);
        setPatientsError(null);
      } catch (err) {
        if (cancelled) return;
        setPatientsError(requestError(err, 'employees'));
      } finally {
        if (!cancelled) setPatientsBusy(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, term]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let cancelled = false;
    apiFetch<AppointmentRow[]>('/appointments')
      .then((rows) => {
        if (cancelled) return;
        setAppointments(rows);
        setAppointmentsError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setAppointmentsError(requestError(err, 'today’s appointments'));
      })
      .finally(() => {
        if (!cancelled) setAppointmentsBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let cancelled = false;
    apiFetch<ScheduleRow[]>('/schedule')
      .then((rows) => {
        if (!cancelled) {
          setSchedule(rows);
          setScheduleError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setScheduleError(requestError(err, 'the clinic schedule'));
      })
      .finally(() => {
        if (!cancelled) setScheduleBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const departments = useMemo(() => {
    const unique = new Set<string>();
    for (const row of patients) {
      if (row.Department?.trim()) unique.add(row.Department.trim());
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [patients]);

  const filteredAndSortedEmployees = useMemo(() => {
    const q = term.trim().toLowerCase();

    const filtered = patients.filter((row) => {
      if (employeesOnly && !row.EmployeeNo?.trim()) return false;
      if (departmentFilter !== 'ALL' && (row.Department?.trim() || '') !== departmentFilter) {
        return false;
      }
      if (!q) return true;
      return [
        row.PatientCode,
        row.FullName,
        row.EmployeeNo ?? '',
        row.Department ?? '',
        row.ContactNumber ?? '',
        row.Gender ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return [...filtered].sort((a, b) => {
      const factor = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'Age') {
        const ageA = a.Age ?? Number.POSITIVE_INFINITY;
        const ageB = b.Age ?? Number.POSITIVE_INFINITY;
        return (ageA - ageB) * factor;
      }
      const valA = (a[sortKey] ?? '').toString().toLowerCase();
      const valB = (b[sortKey] ?? '').toString().toLowerCase();
      return valA.localeCompare(valB, undefined, { numeric: true }) * factor;
    });
  }, [patients, employeesOnly, departmentFilter, term, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedEmployees.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedEmployees = filteredAndSortedEmployees.slice(startIndex, startIndex + PAGE_SIZE);

  function handleSort(key: SortKey) {
    setPage(1);
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function sortIndicator(key: SortKey) {
    if (sortKey !== key) return '↕';
    return sortDir === 'asc' ? '↑' : '↓';
  }

  if (loading || !user || user.mustChangePassword) {
    return (
      <main className={styles.loadingPage}>
        <span className={styles.loadingMark}><ClinicMark /></span>
        <p role="status">Loading your secure dashboard…</p>
      </main>
    );
  }

  const name = user.fullName.trim() || user.username;
  const firstName = name.split(/\s+/)[0];
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const roleLabel = roleLabels[user.role];
  const checkedInCount = appointments.filter((appointment) =>
    appointment.StatusCode === 'CHECKED_IN',
  ).length;
  const visibleAppointments = appointments.slice(0, 5);

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <section className={styles.welcomePanel} aria-labelledby="welcome-heading">
          <div className={styles.welcomeContent}>
            <p className={styles.eyebrow}>{clinicName} <span /> YOUR PORTAL</p>
            <h1 id="welcome-heading">Welcome back, <span>{firstName}.</span></h1>
            <p className={styles.welcomeCopy}>Your employees, appointments, and clinic schedule at a glance.</p>
          </div>
          <div className={styles.welcomeAvatar} aria-hidden="true">{initials}</div>
          <div className={styles.welcomeOrbit} aria-hidden="true" />
        </section>

        <section className={styles.overview} aria-label="Clinic overview">
          <article className={styles.summaryCard}>
            <span className={styles.summaryLabel}>EMPLOYEES MATCHED</span>
            <strong className={styles.metricValue}>
              {patientsBusy ? '—' : filteredAndSortedEmployees.length}
            </strong>
            <span className={styles.summaryHint}>
              {term || departmentFilter !== 'ALL' ? 'Filtered results' : 'Showing up to 10 per page'}
            </span>
          </article>
          <article className={styles.summaryCard}>
            <span className={styles.summaryLabel}>TODAY’S APPOINTMENTS</span>
            <strong className={styles.metricValue}>{appointmentsBusy ? '—' : appointments.length}</strong>
            <span className={styles.summaryHint}>Bookings scheduled for today</span>
          </article>
          <article className={styles.summaryCard}>
            <span className={styles.summaryLabel}>WAITING TO BE SEEN</span>
            <strong className={styles.metricValue}>{appointmentsBusy ? '—' : checkedInCount}</strong>
            <span className={styles.summaryHint}>Patients checked in today</span>
          </article>
        </section>

        <div className={styles.clinicalGrid}>
          <section className={styles.panel} aria-labelledby="employees-heading">
            <div className={styles.panelHeading}>
              <div>
                <h2 id="employees-heading">Employees</h2>
                <p>Search, filter by department, sort columns, and browse 10 rows per page</p>
              </div>
              <button
                type="button"
                className={styles.panelLink}
                onClick={() => router.push('/patients')}
              >
                Patient directory <span aria-hidden="true">→</span>
              </button>
            </div>

            <div className={styles.controlsBar}>
              <input
                className={styles.searchInput}
                value={term}
                onChange={(e) => {
                  setPatientsBusy(true);
                  setTerm(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by name, employee no., department, or code…"
                aria-label="Search employees"
              />

              <div className={styles.filterRow}>
                <select
                  className={styles.filterSelect}
                  value={departmentFilter}
                  onChange={(e) => {
                    setDepartmentFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by department"
                >
                  <option value="ALL">All departments</option>
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>

                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={employeesOnly}
                    onChange={(e) => {
                      setEmployeesOnly(e.target.checked);
                      setPage(1);
                    }}
                  />
                  <span>Has Employee No. only</span>
                </label>

                {(term || departmentFilter !== 'ALL' || !employeesOnly) && (
                  <button
                    type="button"
                    className={styles.resetButton}
                    onClick={() => {
                      setTerm('');
                      setDepartmentFilter('ALL');
                      setEmployeesOnly(true);
                      setPage(1);
                    }}
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>

            {patientsError ? (
              <p className={styles.panelError} role="alert">{patientsError}</p>
            ) : patientsBusy ? (
              <p className={styles.tableEmpty}>Loading…</p>
            ) : filteredAndSortedEmployees.length === 0 ? (
              <p className={styles.tableEmpty}>No matching employee records found.</p>
            ) : (
              <>
                <div className={styles.tableScroll}>
                  <table className={styles.dataTable}>
                    <thead>
                      <tr>
                        <th>
                          <button type="button" className={styles.sortButton} onClick={() => handleSort('PatientCode')}>
                            Code <span className={styles.sortIcon}>{sortIndicator('PatientCode')}</span>
                          </button>
                        </th>
                        <th>
                          <button type="button" className={styles.sortButton} onClick={() => handleSort('FullName')}>
                            Name <span className={styles.sortIcon}>{sortIndicator('FullName')}</span>
                          </button>
                        </th>
                        <th>
                          <button type="button" className={styles.sortButton} onClick={() => handleSort('Age')}>
                            Age <span className={styles.sortIcon}>{sortIndicator('Age')}</span>
                          </button>
                        </th>
                        <th>Sex</th>
                        <th>
                          <button type="button" className={styles.sortButton} onClick={() => handleSort('EmployeeNo')}>
                            Employee No. <span className={styles.sortIcon}>{sortIndicator('EmployeeNo')}</span>
                          </button>
                        </th>
                        <th>
                          <button type="button" className={styles.sortButton} onClick={() => handleSort('Department')}>
                            Department <span className={styles.sortIcon}>{sortIndicator('Department')}</span>
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedEmployees.map((p) => (
                        <tr key={p.PatientID}>
                          <td>{p.PatientCode}</td>
                          <td>{p.FullName}</td>
                          <td>{p.Age ?? <span className={styles.muted}>—</span>}</td>
                          <td>{p.Gender ?? <span className={styles.muted}>—</span>}</td>
                          <td>{p.EmployeeNo ?? <span className={styles.muted}>—</span>}</td>
                          <td>{p.Department ?? <span className={styles.muted}>—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className={styles.paginationBar} aria-label="Employee table pagination">
                  <span className={styles.pageMeta}>
                    Showing {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, filteredAndSortedEmployees.length)} of{' '}
                    {filteredAndSortedEmployees.length} (10 per page)
                  </span>

                  <div className={styles.pageButtons}>
                    <button
                      type="button"
                      className={styles.pageButton}
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      ← Prev
                    </button>

                    {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        className={`${styles.pageButton} ${pageNum === safePage ? styles.activePageButton : ''}`}
                        aria-current={pageNum === safePage ? 'page' : undefined}
                        onClick={() => setPage(pageNum)}
                      >
                        {pageNum}
                      </button>
                    ))}

                    <button
                      type="button"
                      className={styles.pageButton}
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next →
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="appointments-heading">
            <div className={styles.panelHeading}>
              <div>
                <h2 id="appointments-heading">Today’s appointments</h2>
                <p>Upcoming visits and check-ins</p>
              </div>
              <button
                type="button"
                className={styles.panelLink}
                onClick={() => router.push('/appointments')}
              >
                View schedule <span aria-hidden="true">→</span>
              </button>
            </div>

            {appointmentsError ? (
              <p className={styles.panelError} role="alert">{appointmentsError}</p>
            ) : appointmentsBusy ? (
              <p className={styles.tableEmpty}>Loading appointments…</p>
            ) : appointments.length === 0 ? (
              <p className={styles.tableEmpty}>No appointments scheduled for today.</p>
            ) : (
              <>
                <ul className={styles.appointmentList}>
                  {visibleAppointments.map((appointment) => (
                    <li className={styles.appointmentItem} key={appointment.AppointmentID}>
                      <div className={styles.appointmentTime}>
                        {appointment.StartTime ? appointment.StartTime.slice(0, 5) : 'Any time'}
                      </div>
                      <div className={styles.appointmentInfo}>
                        <strong>{appointment.PatientName}</strong>
                        <span>
                          {appointment.PatientCode} · {appointment.PhysicianName}
                        </span>
                        {appointment.ReasonForVisit && (
                          <span className={styles.appointmentReason}>{appointment.ReasonForVisit}</span>
                        )}
                      </div>
                      <span className={`${styles.appointmentStatus} ${styles[`appointmentStatus_${appointment.StatusCode}`] ?? ''}`}>
                        {appointment.StatusCode.replace(/_/g, ' ').toLowerCase()}
                      </span>
                    </li>
                  ))}
                </ul>
                {appointments.length > visibleAppointments.length && (
                  <p className={styles.moreAppointments}>
                    Showing {visibleAppointments.length} of {appointments.length} appointments
                  </p>
                )}
              </>
            )}
          </section>

          <section className={`${styles.panel} ${styles.schedulePanel}`} aria-labelledby="schedule-heading">
            <div className={styles.panelHeading}>
              <div>
                <h2 id="schedule-heading">Today’s clinic schedule</h2>
                <p>Physicians available and their remaining slots</p>
              </div>
              <span className={styles.countPill}>{schedule.length}</span>
            </div>

            {scheduleError ? (
              <p className={styles.panelError} role="alert">{scheduleError}</p>
            ) : scheduleBusy ? (
              <p className={styles.tableEmpty}>Loading…</p>
            ) : schedule.length === 0 ? (
              <p className={styles.tableEmpty}>No physicians are scheduled today.</p>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.dataTable}>
                  <thead>
                    <tr><th>Physician</th><th>Hours</th><th>Free</th></tr>
                  </thead>
                  <tbody>
                    {schedule.map((row, i) => (
                      <tr key={`${row.PhysicianName}-${row.StartTime}-${i}`}>
                        <td>
                          {row.PhysicianName}
                          <br />
                          <span className={styles.muted}>{row.SpecializationName}</span>
                        </td>
                        <td>{row.StartTime.slice(0, 5)}–{row.EndTime.slice(0, 5)}</td>
                        <td>
                          {row.BlockedBy
                            ? <span className={styles.muted}>{row.BlockedBy}</span>
                            : `${row.AvailableSeats} of ${row.MaxPatientsPerSlot}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className={styles.detailsGrid}>
          <section className={styles.profileCard} aria-labelledby="profile-heading">
            <div className={styles.sectionHeading}>
              <span className={styles.sectionIcon} aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="6.5" r="3" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M4.5 17v-1.2a5.5 5.5 0 0111 0V17h-11z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <h2 id="profile-heading">Your profile</h2>
                <p>Account details associated with your sign-in</p>
              </div>
            </div>
            <dl className={styles.profileList}>
              <div><dt>Full name</dt><dd>{name}</dd></div>
              <div><dt>Email address</dt><dd>{user.email}</dd></div>
              <div><dt>Username</dt><dd>{user.username}</dd></div>
              <div><dt>Account role</dt><dd>{roleLabel}</dd></div>
            </dl>
          </section>

          <aside className={styles.helpCard} aria-labelledby="help-heading">
            <span className={styles.helpIcon} aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M12 20a8 8 0 100-16 8 8 0 000 16z" stroke="currentColor" strokeWidth="1.5" />
                <path d="M9.8 9a2.3 2.3 0 014.4 1c0 1.5-2.2 1.8-2.2 3.3M12 16.4h.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </span>
            <p className={styles.helpEyebrow}>HERE TO HELP</p>
            <h2 id="help-heading">Need to update your details?</h2>
            <p className={styles.helpCopy}>
              Your clinic administrator can help with account access and profile changes.
            </p>
          </aside>
        </div>

        <footer className={styles.footer}>
          <span>© 2026 {clinicName}</span>
          <span><ShieldIcon /> Your account information is private and secure</span>
        </footer>
      </div>
    </main>
  );
}