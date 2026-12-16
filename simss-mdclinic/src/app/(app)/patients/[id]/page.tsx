'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { apiFetch, tokens } from '@/lib/api';
import styles from './chart.module.css';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://127.0.0.1:3001';

interface PatientDetail {
  PatientID: string; PatientCode: string;
  FirstName: string; MiddleName: string | null; LastName: string;
  DateOfBirth: string; Age: number | null; Gender: string | null;
  ContactNumber: string; Email: string | null; IsActive: boolean;
  StreetAddress: string | null;
  BarangayCode: string | null; BarangayName: string | null;
  CityMunicipalityCode: string | null; CityMunicipalityName: string | null;
  ProvinceCode: string | null; ProvinceName: string | null;
  RegionCode: string | null; RegionName: string | null;
  PostalCode: string | null; AddressLine: string | null;
  PhotoArchiveID: string | null;
  BloodType: string | null; KnownAllergies: string | null;
  ChronicConditions: string | null; FamilyHistory: string | null;
  EmployeeNo: string | null; Department: string | null;
  Position: string | null; EmploymentType: string | null;
  DateHired: string | null; ImmediateSupervisor: string | null;
}

interface EncounterRow {
  EncounterID: string; EncounterNo: string; EncounterDate: string;
  SystolicBP: number | null; DiastolicBP: number | null;
  TemperatureCelsius: number | null; HeartRateBPM: number | null;
  ChiefComplaint: string; ClinicalNotes: string | null; StatusCode: string;
  PhysicianName: string; ICDCode: string | null; Diagnosis: string | null;
}

interface PrescriptionRow {
  PrescriptionNo: string; PrescriptionDate: string; StatusCode: string;
  DrugName: string; Dosage: string; Frequency: string;
  DurationDays: number; Instructions: string | null;
  IsDispensed: boolean; QuantityDispensed: number | null;
}

type Tab = 'encounters' | 'prescriptions' | 'profile';

export default function PatientChartPage() {
  return (
    <Suspense fallback={<section className={styles.wrap}><p className={styles.muted} role="status">Loading patient record…</p></section>}>
      <PatientChartContent />
    </Suspense>
  );
}

function PatientChartContent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const patientId = String(params.id ?? '');

  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [encounters, setEncounters] = useState<EncounterRow[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRow[]>([]);
  const [tab, setTab] = useState<Tab>('encounters');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || user.mustChangePassword || !patientId) return;

    let cancelled = false;
    setBusy(true);

    (async () => {
      try {
        const [p, e, rx] = await Promise.all([
          apiFetch<PatientDetail>(`/patients/${patientId}`),
          apiFetch<EncounterRow[]>(`/patients/${patientId}/encounters`),
          apiFetch<PrescriptionRow[]>(`/patients/${patientId}/prescriptions`),
        ]);
        if (cancelled) return;
        setPatient(p);
        setEncounters(e);
        setPrescriptions(rx);
        setError(null);
      } catch {
        if (!cancelled) setError('Could not load this patient record.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => { cancelled = true; };
  }, [user, patientId]);

  /* The photo endpoint is authenticated, so a plain <img src> cannot fetch it -
     pull the bytes with the token and hand the browser a blob URL. */
  useEffect(() => {
    if (!patient?.PhotoArchiveID) { setPhotoUrl(null); return; }

    let objectUrl: string | null = null;
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch(`${API_BASE}/patients/${patientId}/photo`, {
          headers: { Authorization: `Bearer ${tokens.access}` },
        });
        if (!res.ok || cancelled) return;
        objectUrl = URL.createObjectURL(await res.blob());
        setPhotoUrl(objectUrl);
      } catch {
        /* A missing photo is not an error worth surfacing. */
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [patient?.PhotoArchiveID, patientId]);

  if (loading || !user || user.mustChangePassword) return <p className={styles.muted}>Loading…</p>;
  if (busy) return <p className={styles.muted}>Loading patient…</p>;
  if (error || !patient) {
    return (
      <section className={styles.wrap}>
        <p className={styles.alert} role="alert">{error ?? 'Patient not found.'}</p>
      </section>
    );
  }

  const fullName = [patient.FirstName, patient.MiddleName, patient.LastName]
    .filter(Boolean).join(' ');
  const initials = `${patient.FirstName[0] ?? ''}${patient.LastName[0] ?? ''}`.toUpperCase();

  const addressParts = [
    patient.StreetAddress,
    patient.BarangayName,
    patient.CityMunicipalityName,
    patient.ProvinceName,
    patient.RegionName,
    patient.PostalCode,
  ].filter(Boolean);

  return (
    <section className={styles.wrap}>
      <header className={styles.head}>
        <div className={styles.identity}>
          <div className={styles.avatar}>
            {photoUrl
              ? /* eslint-disable-next-line @next/next/no-img-element */
                <img src={photoUrl} alt={`Photograph of ${fullName}`} />
              : <span>{initials}</span>}
          </div>
          <div>
            <h1>{fullName}</h1>
            <p>
              {patient.PatientCode}
              {patient.Age !== null && ` · ${patient.Age} years`}
              {patient.Gender && ` · ${patient.Gender}`}
              {patient.EmployeeNo && ` · ${patient.EmployeeNo}`}
            </p>
          </div>
        </div>
        <button type="button" className={styles.secondary} onClick={() => router.push('/patients')}>
          ← All patients
        </button>
      </header>

      <div className={styles.summaryGrid}>
        <article className={styles.card}>
          <span className={styles.label}>CONTACT</span>
          <strong>{patient.ContactNumber}</strong>
          <span className={styles.hint}>{patient.Email ?? 'No email on record'}</span>
        </article>
        <article className={styles.card}>
          <span className={styles.label}>EMPLOYMENT</span>
          <strong>{patient.Department ?? '—'}</strong>
          <span className={styles.hint}>
            {patient.Position ?? 'No position recorded'}
            {patient.EmploymentType && ` · ${patient.EmploymentType}`}
          </span>
        </article>
        <article className={styles.card}>
          <span className={styles.label}>BLOOD TYPE</span>
          <strong>{patient.BloodType ?? '—'}</strong>
          <span className={styles.hint}>{patient.KnownAllergies ?? 'No known allergies'}</span>
        </article>
      </div>

      <nav className={styles.tabs} aria-label="Patient record sections">
        {(['encounters', 'prescriptions', 'profile'] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            className={t === tab ? styles.tabActive : styles.tab}
            aria-current={t === tab ? 'page' : undefined}
            onClick={() => setTab(t)}
          >
            {t === 'encounters' ? `Encounters (${encounters.length})`
              : t === 'prescriptions' ? `Prescriptions (${prescriptions.length})`
              : 'Profile'}
          </button>
        ))}
      </nav>

      {tab === 'encounters' && (
        <div className={styles.card}>
          {encounters.length === 0 ? (
            <p className={styles.muted}>No consultations recorded yet.</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>No.</th><th>Date</th><th>Physician</th><th>Vitals</th>
                  <th>Complaint</th><th>Diagnosis</th>
                </tr>
              </thead>
              <tbody>
                {encounters.map((e) => (
                  <tr key={e.EncounterID}>
                    <td>{e.EncounterNo}</td>
                    <td>{e.EncounterDate.slice(0, 10)}</td>
                    <td>{e.PhysicianName}</td>
                    <td>
                      {[
                        e.SystolicBP && e.DiastolicBP ? `${e.SystolicBP}/${e.DiastolicBP}` : null,
                        e.TemperatureCelsius ? `${e.TemperatureCelsius}°C` : null,
                        e.HeartRateBPM ? `${e.HeartRateBPM} bpm` : null,
                      ].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td>{e.ChiefComplaint}</td>
                    <td>{e.ICDCode ? `${e.ICDCode} — ${e.Diagnosis}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'prescriptions' && (
        <div className={styles.card}>
          {prescriptions.length === 0 ? (
            <p className={styles.muted}>No prescriptions on record.</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Rx No.</th><th>Date</th><th>Drug</th><th>Dosage</th>
                  <th>Frequency</th><th>Days</th><th>Dispensed</th>
                </tr>
              </thead>
              <tbody>
                {prescriptions.map((r) => (
                  <tr key={`${r.PrescriptionNo}-${r.DrugName}`}>
                    <td>{r.PrescriptionNo}</td>
                    <td>{r.PrescriptionDate.slice(0, 10)}</td>
                    <td>{r.DrugName}</td>
                    <td>{r.Dosage}</td>
                    <td>{r.Frequency}</td>
                    <td>{r.DurationDays}</td>
                    <td>
                      {r.IsDispensed
                        ? `Yes${r.QuantityDispensed ? ` (${r.QuantityDispensed})` : ''}`
                        : 'Pending'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'profile' && (
        <div className={styles.profileGrid}>
          <div className={styles.card}>
            <h2>Personal</h2>
            <dl className={styles.list}>
              <div><dt>Date of birth</dt><dd>{patient.DateOfBirth.slice(0, 10)}</dd></div>
              <div><dt>Sex</dt><dd>{patient.Gender ?? '—'}</dd></div>
              <div><dt>Civil status</dt><dd>—</dd></div>
              <div><dt>Status</dt><dd>{patient.IsActive ? 'Active' : 'Inactive'}</dd></div>
            </dl>
          </div>

          <div className={styles.card}>
            <h2>Address</h2>
            {addressParts.length === 0 ? (
              <p className={styles.muted}>No address on record.</p>
            ) : (
              <dl className={styles.list}>
                <div><dt>Street</dt><dd>{patient.StreetAddress ?? '—'}</dd></div>
                <div><dt>Barangay</dt><dd>{patient.BarangayName ?? '—'}</dd></div>
                <div><dt>City / Municipality</dt><dd>{patient.CityMunicipalityName ?? '—'}</dd></div>
                <div><dt>Province</dt><dd>{patient.ProvinceName ?? '—'}</dd></div>
                <div><dt>Region</dt><dd>{patient.RegionName ?? '—'}</dd></div>
                <div><dt>Postal code</dt><dd>{patient.PostalCode ?? '—'}</dd></div>
              </dl>
            )}
          </div>

          <div className={styles.card}>
            <h2>Medical history</h2>
            <dl className={styles.list}>
              <div><dt>Blood type</dt><dd>{patient.BloodType ?? '—'}</dd></div>
              <div><dt>Known allergies</dt><dd>{patient.KnownAllergies ?? 'None recorded'}</dd></div>
              <div><dt>Chronic conditions</dt><dd>{patient.ChronicConditions ?? 'None recorded'}</dd></div>
              <div><dt>Family history</dt><dd>{patient.FamilyHistory ?? 'None recorded'}</dd></div>
            </dl>
          </div>

          <div className={styles.card}>
            <h2>Employment</h2>
            {patient.EmployeeNo ? (
              <dl className={styles.list}>
                <div><dt>Employee number</dt><dd>{patient.EmployeeNo}</dd></div>
                <div><dt>Department</dt><dd>{patient.Department ?? '—'}</dd></div>
                <div><dt>Position</dt><dd>{patient.Position ?? '—'}</dd></div>
                <div><dt>Employment type</dt><dd>{patient.EmploymentType ?? '—'}</dd></div>
                <div><dt>Date hired</dt><dd>{patient.DateHired?.slice(0, 10) ?? '—'}</dd></div>
                <div><dt>Supervisor</dt><dd>{patient.ImmediateSupervisor ?? '—'}</dd></div>
              </dl>
            ) : (
              <p className={styles.muted}>Not an employee record.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
