'use client';

import { useEffect, useState } from 'react';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { apiFetch, ApiError } from '@/lib/api';
import styles from './encounters.module.css';

interface PatientOption { PatientID: string; PatientCode: string; FullName: string }
interface PhysicianOption { PhysicianID: string; FullName: string; SpecializationName: string }
interface Diagnosis { DiagnosisID: string; ICDCode: string; Description: string }
interface AppointmentContext {
  AppointmentID: string;
  AppointmentNo: string;
  AppointmentDate: string;
  StartTime: string | null;
  PatientID: string;
  PatientCode: string;
  PatientName: string;
  PhysicianID: string;
  PhysicianName: string;
}

const EMPTY = {
  patientId: '', physicianId: '', chiefComplaint: '',
  systolicBP: '', diastolicBP: '', temperatureCelsius: '', heartRateBPM: '',
  diagnosisId: '', clinicalNotes: '',
};

function getBpStatus(sysStr: string, diaStr: string) {
  const sys = Number(sysStr);
  const dia = Number(diaStr);
  if (!sysStr && !diaStr) return null;
  if ((sysStr && (sys >= 140 || sys < 90)) || (diaStr && (dia >= 90 || dia < 60))) {
    return { label: 'Out of normal range', alert: true };
  }
  if (sysStr && diaStr) return { label: 'Normal', alert: false };
  return null;
}

function getTempStatus(tempStr: string) {
  if (!tempStr) return null;
  const temp = Number(tempStr);
  if (temp >= 37.8) return { label: 'Fever', alert: true };
  if (temp < 35.5) return { label: 'Low', alert: true };
  return { label: 'Normal', alert: false };
}

function getHrStatus(hrStr: string) {
  if (!hrStr) return null;
  const hr = Number(hrStr);
  if (hr > 100) return { label: 'Elevated', alert: true };
  if (hr < 60) return { label: 'Low', alert: true };
  return { label: 'Normal', alert: false };
}

export default function NewEncounterPage() {
  return (
    <Suspense fallback={<p className={styles.loading}>Loading consultation…</p>}>
      <NewEncounterContent />
    </Suspense>
  );
}

function NewEncounterContent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const appointmentId = params.get('appointment');

  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [physicians, setPhysicians] = useState<PhysicianOption[]>([]);
  const [appointment, setAppointment] = useState<AppointmentContext | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [loadingContext, setLoadingContext] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /* ICD-10 search */
  const [dxTerm, setDxTerm] = useState('');
  const [options, setOptions] = useState<Diagnosis[]>([]);
  const [dxOpen, setDxOpen] = useState(false);
  const [picked, setPicked] = useState<Diagnosis | null>(null);

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    let active = true;

    async function loadEncounterContext() {
      try {
        const [patientRows, physicianRows, appointmentRow] = await Promise.all([
          apiFetch<PatientOption[]>('/patients?pageSize=100'),
          apiFetch<PhysicianOption[]>('/physicians'),
          appointmentId
            ? apiFetch<AppointmentContext>(`/appointments/${encodeURIComponent(appointmentId)}`)
            : Promise.resolve(null),
        ]);
        if (!active) return;

        setPatients(patientRows);
        setPhysicians(physicianRows);
        setAppointment(appointmentRow);
        setForm({
          ...EMPTY,
          patientId: appointmentRow?.PatientID ?? '',
          physicianId: appointmentRow?.PhysicianID ?? '',
        });
        setError(null);
      } catch {
        if (active) {
          setAppointment(null);
          setError(appointmentId
            ? 'Could not load this appointment. Return to the appointment list and try again.'
            : 'Could not load patients or physicians.');
        }
      } finally {
        if (active) setLoadingContext(false);
      }
    }

    void loadEncounterContext();
    return () => { active = false; };
  }, [user, appointmentId]);

  /* Debounced ICD-10 lookup. */
  useEffect(() => {
    if (!user || !dxOpen) return;
    const t = setTimeout(() => {
      apiFetch<Diagnosis[]>(`/diagnoses?term=${encodeURIComponent(dxTerm)}`)
        .then(setOptions)
        .catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [user, dxTerm, dxOpen]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const res = await apiFetch<{ ok: boolean; EncounterNo?: string }>('/encounters', {
        method: 'POST',
        body: JSON.stringify({ ...form, appointmentId, primaryDiagnosisId: form.diagnosisId || null }),
      });
      setNotice(`Encounter ${res.EncounterNo ?? ''} recorded.`);
      setForm({
        ...EMPTY,
        patientId: appointment?.PatientID ?? '',
        physicianId: appointment?.PhysicianID ?? '',
      });
      setPicked(null);
      setDxTerm('');
      if (appointmentId) router.push('/appointments');
    } catch (err) {
      if (err instanceof ApiError) {
        const detail = (err.payload as { detail?: string } | undefined)?.detail;
        setError(detail ?? 'Could not record the encounter.');
      } else {
        setError('Could not reach the clinic service.');
      }
    } finally {
      setSaving(false);
    }
  }

  function clearDiagnosis() {
    setPicked(null);
    setDxTerm('');
    setForm((f) => ({ ...f, diagnosisId: '' }));
  }

  if (loading || !user || user.mustChangePassword) return <p className={styles.loading}>Loading consultation…</p>;

  const set = (k: keyof typeof EMPTY) =>
    (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: ev.target.value }));

  const bpStatus = getBpStatus(form.systolicBP, form.diastolicBP);
  const tempStatus = getTempStatus(form.temperatureCelsius);
  const hrStatus = getHrStatus(form.heartRateBPM);

  return (
    <section className={styles.wrap}>
      <header className={styles.head}>
        <div>
          <p className={styles.eyebrow}>CLINICAL WORKSPACE</p>
          <h1>New consultation</h1>
          <p>Capture the visit details, vitals, and clinical notes.</p>
        </div>
        <button
          type="button"
          className={styles.backButton}
          onClick={() => router.push('/appointments')}
        >
          Back to appointments
        </button>
      </header>

      {notice && <p className={styles.notice}>{notice}</p>}
      {error && <p className={styles.alert} role="alert">{error}</p>}

      {appointmentId && (
        <section className={styles.appointmentSummary} aria-label="Appointment details">
          <div className={styles.summaryHeading}>
            <span className={styles.summaryIcon} aria-hidden="true">+</span>
            <div>
              <span className={styles.summaryLabel}>LINKED APPOINTMENT</span>
              <strong>{appointment?.AppointmentNo ?? (loadingContext ? 'Loading appointment…' : 'Appointment unavailable')}</strong>
            </div>
          </div>
          {appointment && (
            <div className={styles.summaryDetails}>
              <div><span>Patient</span><strong>{appointment.PatientName} · {appointment.PatientCode}</strong></div>
              <div><span>Physician</span><strong>{appointment.PhysicianName}</strong></div>
              <div>
                <span>Scheduled</span>
                <strong>{appointment.AppointmentDate.slice(0, 10)} · {appointment.StartTime?.slice(0, 5) ?? 'Any time'}</strong>
              </div>
            </div>
          )}
        </section>
      )}

      <form className={styles.card} onSubmit={handleSubmit}>
        <div className={styles.formIntro}>
          <h2>Consultation record</h2>
          <p>
            {appointmentId
              ? 'Patient and physician details are locked to the linked appointment.'
              : 'Select the patient and attending physician to begin recording the visit.'}
          </p>
        </div>

        <fieldset className={styles.fieldset}>
          <legend>Patient and physician</legend>
          <div className={styles.grid}>
            <label>
              <span>Patient <span className={styles.requiredMark}>*</span></span>
              <select
                value={form.patientId}
                onChange={set('patientId')}
                disabled={loadingContext || Boolean(appointmentId)}
                required
              >
                <option value="">Select patient</option>
                {appointment && !patients.some((p) => p.PatientID === appointment.PatientID) && (
                  <option value={appointment.PatientID}>
                    {appointment.PatientCode} — {appointment.PatientName}
                  </option>
                )}
                {patients.map((p) => (
                  <option key={p.PatientID} value={p.PatientID}>{p.PatientCode} — {p.FullName}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Attending physician <span className={styles.requiredMark}>*</span></span>
              <select
                value={form.physicianId}
                onChange={set('physicianId')}
                disabled={loadingContext || Boolean(appointmentId)}
                required
              >
                <option value="">Select physician</option>
                {appointment && !physicians.some((p) => p.PhysicianID === appointment.PhysicianID) && (
                  <option value={appointment.PhysicianID}>{appointment.PhysicianName}</option>
                )}
                {physicians.map((p) => (
                  <option key={p.PhysicianID} value={p.PhysicianID}>
                    {p.FullName} ({p.SpecializationName})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend>
            <span>Vitals</span>
            <span className={styles.optional}>Optional</span>
          </legend>
          <div className={styles.grid}>
            <label>
              <span className={styles.labelHeader}>
                <span>Systolic BP <span className={styles.fieldHint}>(mmHg)</span></span>
                {bpStatus && (
                  <span className={`${styles.vitalBadge} ${bpStatus.alert ? styles.vitalAlert : styles.vitalNormal}`}>
                    {bpStatus.label}
                  </span>
                )}
              </span>
              <input type="number" min={40} max={300} value={form.systolicBP} onChange={set('systolicBP')} placeholder="e.g. 120" />
            </label>
            <label>
              <span className={styles.labelHeader}>
                <span>Diastolic BP <span className={styles.fieldHint}>(mmHg)</span></span>
              </span>
              <input type="number" min={20} max={200} value={form.diastolicBP} onChange={set('diastolicBP')} placeholder="e.g. 80" />
            </label>
            <label>
              <span className={styles.labelHeader}>
                <span>Temperature <span className={styles.fieldHint}>(°C)</span></span>
                {tempStatus && (
                  <span className={`${styles.vitalBadge} ${tempStatus.alert ? styles.vitalAlert : styles.vitalNormal}`}>
                    {tempStatus.label}
                  </span>
                )}
              </span>
              <input type="number" step="0.1" min={30} max={45} value={form.temperatureCelsius} onChange={set('temperatureCelsius')} placeholder="e.g. 36.8" />
            </label>
            <label>
              <span className={styles.labelHeader}>
                <span>Heart rate <span className={styles.fieldHint}>(BPM)</span></span>
                {hrStatus && (
                  <span className={`${styles.vitalBadge} ${hrStatus.alert ? styles.vitalAlert : styles.vitalNormal}`}>
                    {hrStatus.label}
                  </span>
                )}
              </span>
              <input type="number" min={20} max={300} value={form.heartRateBPM} onChange={set('heartRateBPM')} placeholder="e.g. 72" />
            </label>
          </div>
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend>Consultation</legend>
          <div className={styles.grid}>
            <label className={styles.fullWidth}>
              <span className={styles.labelHeader}>
                <span>Chief complaint <span className={styles.requiredMark}>*</span></span>
                <span className={styles.fieldHint}>{form.chiefComplaint.length} / 500</span>
              </span>
              <input
                maxLength={500}
                required
                value={form.chiefComplaint}
                onChange={set('chiefComplaint')}
                placeholder="Primary reason for the patient's visit…"
              />
            </label>

            <label className={styles.fullWidth}>
              <span className={styles.labelHeader}>
                <span>Diagnosis <span className={styles.fieldHint}>Optional · ICD-10</span></span>
              </span>
              <div className={styles.comboWrap}>
                <div className={styles.comboInputRow}>
                  <input
                    className={picked ? styles.comboInputWithClear : undefined}
                    value={picked ? `${picked.ICDCode} — ${picked.Description}` : dxTerm}
                    placeholder="Search ICD-10 code or description…"
                    onFocus={() => setDxOpen(true)}
                    onChange={(e) => { setPicked(null); setDxTerm(e.target.value); setDxOpen(true); }}
                    onBlur={() => setTimeout(() => setDxOpen(false), 150)}
                  />
                  {picked && (
                    <button
                      type="button"
                      className={styles.clearButton}
                      onClick={clearDiagnosis}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {dxOpen && options.length > 0 && (
                  <ul className={styles.comboList}>
                    {options.map((d) => (
                      <li key={d.DiagnosisID}>
                        <button
                          type="button"
                          onMouseDown={() => {
                            setPicked(d);
                            setForm((f) => ({ ...f, diagnosisId: d.DiagnosisID }));
                            setDxOpen(false);
                          }}
                        >
                          <strong>{d.ICDCode}</strong> {d.Description}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </label>

            <label className={styles.fullWidth}>
              <span className={styles.labelHeader}>
                <span>Clinical notes <span className={styles.fieldHint}>Optional</span></span>
              </span>
              <textarea
                rows={5}
                value={form.clinicalNotes}
                onChange={set('clinicalNotes')}
                placeholder="Add examination findings, assessment, or follow-up instructions…"
              />
            </label>
          </div>
        </fieldset>

        <div className={styles.formActions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => router.push('/appointments')}
          >
            Cancel
          </button>
          <button
            className={styles.primary}
            type="submit"
            disabled={saving || loadingContext || Boolean(appointmentId && !appointment)}
          >
            {saving ? 'Saving consultation…' : 'Save consultation'}
          </button>
        </div>
      </form>
    </section>
  );
}