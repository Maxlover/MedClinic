'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { apiFetch, ApiError } from '@/lib/api';
import styles from './appointments.module.css';

interface PatientOption {
  PatientID: string;
  PatientCode: string;
  FullName: string;
}

interface PhysicianOption {
  PhysicianID: string;
  FullName: string;
  SpecializationName?: string | null;
}

interface ScheduleRow {
  PhysicianID?: string | null;
  PhysicianName: string;
  SpecializationName?: string | null;
}

interface AppointmentRow {
  AppointmentID: string;
  AppointmentNo: string;
  AppointmentDate: string;
  StartTime: string | null;
  StatusCode: string;
  ReasonForVisit: string | null;
  PatientCode: string;
  PatientName: string;
  PhysicianName: string;
}

const EMPTY_FORM = {
  patientId: '',
  physicianId: '',
  appointmentDate: '',
  startTime: '',
  reasonForVisit: '',
};

/* A time(7) arrives epoch-anchored, so slicing the string returns the year
   rather than the clock. Take the time portion wherever it sits. */
function formatTime(value: string): string {
  const match = value.match(/(\d{2}):(\d{2})/);
  if (match) return `${match[1]}:${match[2]}`;

  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleTimeString('en-PH', {
        hour: '2-digit', minute: '2-digit', hour12: false,
      });
}

export default function AppointmentsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [physicians, setPhysicians] = useState<PhysicianOption[]>([]);
  const [scheduleRows, setScheduleRows] = useState<ScheduleRow[]>([]);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [hasSpecificTime, setHasSpecificTime] = useState(true);
  const [busy, setBusy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const scheduleRequestId = useRef(0);

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  async function loadData() {
    setBusy(true);
    try {
      const [apptRows, patientRows, physicianRows] = await Promise.all([
        apiFetch<AppointmentRow[]>('/appointments'),
        apiFetch<PatientOption[]>('/patients'),
        apiFetch<PhysicianOption[]>('/physicians'),
      ]);
      setAppointments(apptRows);
      setPatients(patientRows);
      setPhysicians(physicianRows);
      setError(null);
    } catch {
      setError('Could not load appointments.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    void loadData();
  }, [user]);

  const setField =
    (key: keyof typeof EMPTY_FORM) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      const value = e.target.value;
      setForm((prev) => key === 'appointmentDate'
        ? { ...prev, appointmentDate: value, physicianId: '' }
        : { ...prev, [key]: value });
      setError(null);
      setNotice(null);

      if (key !== 'appointmentDate') return;

      const requestId = ++scheduleRequestId.current;
      setScheduleRows([]);
      setScheduleDate('');
      setScheduleError(null);
      setScheduleLoading(Boolean(value));
      if (!value) return;

      void apiFetch<ScheduleRow[]>(`/schedule?date=${encodeURIComponent(value)}`)
        .then((rows) => {
          if (scheduleRequestId.current !== requestId) return;
          setScheduleRows(rows);
          setScheduleDate(value);
        })
        .catch(() => {
          if (scheduleRequestId.current === requestId) {
            setScheduleError('Could not check the physician schedule for this date.');
          }
        })
        .finally(() => {
          if (scheduleRequestId.current === requestId) setScheduleLoading(false);
        });
    };

  /* Narrow to physicians working that date when the schedule has rows, but fall
     back to all of them when it doesn't - otherwise a day with no template
     leaves nothing selectable. */
  const scheduledPhysicians =
    scheduleDate === form.appointmentDate && scheduleRows.length > 0
      ? physicians.filter((physician) =>
          scheduleRows.some((row) => {
            if (row.PhysicianID) return row.PhysicianID === physician.PhysicianID;
            const sameName =
              row.PhysicianName.trim().toLowerCase() === physician.FullName.trim().toLowerCase();
            const sameSpecialization =
              !row.SpecializationName ||
              row.SpecializationName.trim().toLowerCase() ===
                (physician.SpecializationName ?? '').trim().toLowerCase();
            return sameName && sameSpecialization;
          }),
        )
      : physicians;

  const statusOptions = [...new Set(appointments.map((appointment) => appointment.StatusCode))].sort();
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredAppointments = appointments.filter((appointment) => {
      const matchesSearch = !normalizedSearch || [
        appointment.AppointmentNo,
        appointment.PatientCode,
        appointment.PatientName,
        appointment.PhysicianName,
        appointment.ReasonForVisit ?? '',
        appointment.StatusCode.replace(/_/g, ' '),
      ].some((value) => value.toLowerCase().includes(normalizedSearch));
      const matchesStatus = !statusFilter || appointment.StatusCode === statusFilter;
      const matchesDate = !dateFilter || appointment.AppointmentDate.slice(0, 10) === dateFilter;
      return matchesSearch && matchesStatus && matchesDate;
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      await apiFetch('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: form.patientId,
          physicianId: form.physicianId,
          appointmentDate: form.appointmentDate,
          startTime: hasSpecificTime && form.startTime ? form.startTime : null,
          reasonForVisit: form.reasonForVisit.trim() || null,
        }),
      });
      setNotice('Appointment scheduled successfully.');
      setForm({ ...EMPTY_FORM });
      setHasSpecificTime(true);
      await loadData();
    } catch (err) {
      if (err instanceof ApiError) {
        const detail = (err.payload as { detail?: string } | undefined)?.detail;
        setError(detail ?? 'Could not schedule this appointment. Please check the details.');
      } else {
        setError('Could not reach the clinic service.');
      }
    } finally {
      setSubmitting(false);
    }
  }

      async function handleCheckIn(appointmentId: string) {
    if (checkingInId) return;
    setCheckingInId(appointmentId);
    setError(null);
    setNotice(null);

    try {
      await apiFetch(`/appointments/${appointmentId}/check-in`, { method: 'POST' });

      /* Update the row in place. Refetching here sets busy, which unmounts the
         table, and the follow-up GET can return before the write is visible. */
      setAppointments((rows) =>
        rows.map((r) =>
          r.AppointmentID === appointmentId ? { ...r, StatusCode: 'CHECKED_IN' } : r,
        ),
      );
      setNotice('Patient checked in successfully.');
    } catch (err) {
      if (err instanceof ApiError) {
        const detail = (err.payload as { detail?: string } | undefined)?.detail;
        setError(detail ?? 'Could not check in this appointment.');
      } else {
        setError('Could not reach the clinic service.');
      }
    } finally {
      setCheckingInId(null);
    }
  }

  if (loading || !user || user.mustChangePassword) {
    return <p className={styles.loading}>Loading…</p>;
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.head}>
          <div>
            <h1>Appointments</h1>
            <p>Showing {filteredAppointments.length} of {appointments.length} scheduled appointments</p>
          </div>
          <button type="button" className={styles.secondary} onClick={() => router.push('/dashboard')}>
            ← Back to dashboard
          </button>
        </header>

        {notice && (
          <div className={styles.notice} role="status">
            {notice}
          </div>
        )}
        {(error || scheduleError) && (
          <p className={styles.alert} role="alert">
            {error || scheduleError}
          </p>
        )}

        <section className={styles.card} aria-labelledby="new-appointment-heading">
          <div className={styles.formIntro}>
            <h2 id="new-appointment-heading">Schedule an appointment</h2>
            <p>
              Fields marked with <span className={styles.requiredMark}>*</span> are required.
            </p>
          </div>

          <form onSubmit={handleCreate}>
            <div className={styles.grid}>
              <label htmlFor="appt-patient">
                <span className={styles.labelRow}>
                  <span>Patient</span>
                  <span className={styles.requiredMark} aria-hidden="true">*</span>
                </span>
                <select
                  id="appt-patient"
                  name="patientId"
                  value={form.patientId}
                  onChange={setField('patientId')}
                  required
                >
                  <option value="">Select patient</option>
                  {patients.map((p) => (
                    <option key={p.PatientID} value={p.PatientID}>
                      {p.PatientCode} — {p.FullName}
                    </option>
                  ))}
                </select>
              </label>

              <label htmlFor="appt-physician">
                <span className={styles.labelRow}>
                  <span>Physician</span>
                  <span className={styles.requiredMark} aria-hidden="true">*</span>
                </span>
                <select
                  id="appt-physician"
                  name="physicianId"
                  value={form.physicianId}
                  onChange={setField('physicianId')}
                  disabled={!form.appointmentDate || scheduleLoading || scheduledPhysicians.length === 0}
                  required
                >
                  <option value="">
                    {!form.appointmentDate
                      ? 'Select a date first'
                      : scheduleLoading
                        ? 'Checking physician schedule…'
                        : scheduledPhysicians.length === 0
                          ? 'No physicians available'
                          : 'Select physician'}
                  </option>
                  {scheduledPhysicians.map((doc, index) => (
                    <option key={`${doc.PhysicianID}-${index}`} value={doc.PhysicianID}>
                      {doc.FullName}
                      {doc.SpecializationName ? ` (${doc.SpecializationName})` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label htmlFor="appt-date">
                <span className={styles.labelRow}>
                  <span>Date</span>
                  <span className={styles.requiredMark} aria-hidden="true">*</span>
                </span>
                <input
                  id="appt-date"
                  name="appointmentDate"
                  type="date"
                  value={form.appointmentDate}
                  onChange={setField('appointmentDate')}
                  required
                />
              </label>

              <label htmlFor="appt-time">
                <span className={styles.timeLabelHeader}>
                  <span className={styles.labelRow}>
                    <span>Time</span>
                    {hasSpecificTime && (
                      <span className={styles.requiredMark} aria-hidden="true">*</span>
                    )}
                  </span>

                  <span className={styles.inlineCheckbox}>
                    <input
                      type="checkbox"
                      checked={hasSpecificTime}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setHasSpecificTime(checked);
                        if (!checked) {
                          setForm((prev) => ({ ...prev, startTime: '' }));
                        }
                        setError(null);
                        setNotice(null);
                      }}
                    />
                    <span>Set time</span>
                  </span>
                </span>
                <input
                  id="appt-time"
                  name="startTime"
                  type="time"
                  value={form.startTime}
                  onChange={setField('startTime')}
                  disabled={!hasSpecificTime}
                  required={hasSpecificTime}
                />
              </label>

              <label className={styles.fullWidth} htmlFor="appt-reason">
                <span className={styles.labelRow}>
                  <span>Reason for visit</span>
                </span>
                <input
                  id="appt-reason"
                  name="reasonForVisit"
                  type="text"
                  maxLength={255}
                  value={form.reasonForVisit}
                  onChange={setField('reasonForVisit')}
                  placeholder="Optional consultation or check-up note"
                />
              </label>
            </div>

            <div className={styles.formActions}>
              <button className={styles.primary} type="submit" disabled={submitting}>
                {submitting ? 'Saving appointment…' : 'Save appointment'}
              </button>
            </div>
          </form>
        </section>

        <section className={styles.card} aria-labelledby="appointments-list-heading">
          <h2 id="appointments-list-heading" className={styles.sectionTitle}>Scheduled appointments</h2>
          <div className={styles.filterBar}>
            <label className={styles.filterControl}>
              <span>Search</span>
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Patient, physician, or appointment…"
              />
            </label>
            <label className={styles.filterControl}>
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {statusOptions.map((status) => (
                  <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
            <label className={styles.filterControl}>
              <span>Date</span>
              <input
                type="date"
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
              />
            </label>
            {(searchTerm || statusFilter || dateFilter) && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('');
                  setDateFilter('');
                }}
              >
                Clear filters
              </button>
            )}
          </div>
          {busy ? (
            <p className={styles.muted}>Loading…</p>
          ) : appointments.length === 0 ? (
            <p className={styles.muted}>No appointments found.</p>
          ) : filteredAppointments.length === 0 ? (
            <p className={styles.muted}>No appointments match your filters.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Patient</th>
                    <th>Physician</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAppointments.map((row) => (
                    <tr key={row.AppointmentID}>
                      <td>{row.AppointmentNo}</td>
                      <td>{row.AppointmentDate.slice(0, 10)}</td>
                      <td>{row.StartTime ? formatTime(row.StartTime) : 'Any time'}</td>
                      <td>{row.PatientName} ({row.PatientCode})</td>
                      <td>{row.PhysicianName}</td>
                      <td>{row.ReasonForVisit || '—'}</td>
                      <td>{row.StatusCode.replace(/_/g, ' ').toLowerCase()}</td>
                      <td>
                        {row.StatusCode === 'CHECKED_IN' && (
                          <button
                            type="button"
                            className={styles.actionBtn}
                            onClick={() => router.push(`/encounters/new?appointment=${row.AppointmentID}`)}
                          >
                            Start consultation
                          </button>
                        )}
                        {!['CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(row.StatusCode) && (
                          <button
                            type="button"
                            className={styles.actionBtn}
                            onClick={() => void handleCheckIn(row.AppointmentID)}
                            disabled={checkingInId !== null}
                          >
                            {checkingInId === row.AppointmentID ? 'Checking in…' : 'Check in'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
