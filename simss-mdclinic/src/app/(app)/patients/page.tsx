'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { apiFetch, ApiError } from '@/lib/api';
import {
  getRegions, getProvincesByRegion, getCities, getBarangays, NCR_CODE,
  type Region, type Province, type CityMunicipality, type Barangay,
} from '@/lib/services/psgc';
import styles from './patients.module.css';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PAGE_SIZE = 10;

interface PatientRow {
  PatientID: string;
  PatientCode: string;
  FullName: string;
  Age: number | null;
  Gender: string | null;
  ContactNumber: string;
  EmployeeNo: string | null;
  Department: string | null;
  PhotoUrl?: string | null;
  PhotoPath?: string | null;
}

interface RegistrationResponse {
  ok: boolean;
  PatientCode?: string;
  PatientID?: string;
}

interface PendingPhotoUpload {
  patientId: string;
  patientCode?: string;
  file: File;
}

type SortKey = 'FullName' | 'PatientCode' | 'Age' | 'EmployeeNo' | 'Department';
type SortDir = 'asc' | 'desc';
type RecordFilter = 'ALL' | 'EMPLOYEES' | 'NON_EMPLOYEES';

const EMPTY = {
  firstName: '', lastName: '', middleName: '', dateOfBirth: '',
  gender: '', contactNumber: '', email: '',
  employeeNo: '', department: '', position: '', employmentType: 'REGULAR', dateHired: '',
  streetAddress: '', postalCode: '',
  regionCode: '', regionName: '',
  provinceCode: '', provinceName: '',
  cityCode: '', cityName: '',
  barangayCode: '', barangayName: '',
};

function getPatientPhotoSrc(row: PatientRow): string | null {
  const raw = row.PhotoUrl?.trim() || row.PhotoPath?.trim();
  if (!raw) return null;
  if (/^(https?:\/\/|data:image\/|\/)/i.test(raw)) return raw;
  return `/api/patients/${encodeURIComponent(row.PatientID)}/photo`;
}

function getInitials(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase() || '?';
}

export default function PatientsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [term, setTerm] = useState('');

  // Search, filter, sort, and 10-row pagination state
  const [recordFilter, setRecordFilter] = useState<RecordFilter>('ALL');
  const [genderFilter, setGenderFilter] = useState<string>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('FullName');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [page, setPage] = useState(1);
  const [brokenPhotos, setBrokenPhotos] = useState<Record<string, boolean>>({});

  const [form, setForm] = useState({ ...EMPTY });
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [regions, setRegions] = useState<Region[]>([]);
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [cities, setCities] = useState<CityMunicipality[]>([]);
  const [barangays, setBarangays] = useState<Barangay[]>([]);

  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [pendingPhotoUpload, setPendingPhotoUpload] = useState<PendingPhotoUpload | null>(null);
  const [retryingPhoto, setRetryingPhoto] = useState(false);

  const canRegister = user !== null && user.role !== 'PATIENT';

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) router.replace('/login');
  }, [loading, user, router]);

  async function load(search: string) {
    setBusy(true);
    try {
      setPatients(await apiFetch<PatientRow[]>(`/patients?term=${encodeURIComponent(search)}`));
      setError(null);
    } catch {
      setError('Could not load patients.');
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    const t = setTimeout(() => load(term), 250);
    return () => clearTimeout(t);
  }, [user, term]);

  /* ---- PSGC cascade: each level clears everything below it ---- */

  useEffect(() => { getRegions().then(setRegions); }, []);

  useEffect(() => {
    if (!form.regionCode) return;
    let active = true;
    getProvincesByRegion(form.regionCode).then((items) => {
      if (active) setProvinces(items);
    });
    return () => { active = false; };
  }, [form.regionCode]);

  useEffect(() => {
    if (!form.regionCode) return;
    let active = true;
    getCities(form.regionCode, form.provinceCode || null).then((items) => {
      if (active) setCities(items);
    });
    return () => { active = false; };
  }, [form.regionCode, form.provinceCode]);

  useEffect(() => {
    if (!form.cityCode) return;
    let active = true;
    getBarangays(form.cityCode).then((items) => {
      if (active) setBarangays(items);
    });
    return () => { active = false; };
  }, [form.cityCode]);

  /* Release the preview blob, or every chosen file leaks for the tab's life. */
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  const departments = useMemo(() => {
    const unique = new Set<string>();
    for (const row of patients) {
      if (row.Department?.trim()) unique.add(row.Department.trim());
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [patients]);

  const filteredAndSortedPatients = useMemo(() => {
    const q = term.trim().toLowerCase();

    const filtered = patients.filter((row) => {
      const hasEmpNo = Boolean(row.EmployeeNo?.trim());
      if (recordFilter === 'EMPLOYEES' && !hasEmpNo) return false;
      if (recordFilter === 'NON_EMPLOYEES' && hasEmpNo) return false;
      if (genderFilter !== 'ALL' && (row.Gender ?? '') !== genderFilter) return false;
      if (departmentFilter !== 'ALL' && (row.Department?.trim() || '') !== departmentFilter) {
        return false;
      }
      if (!q) return true;
      return [
        row.PatientCode,
        row.FullName,
        row.ContactNumber ?? '',
        row.EmployeeNo ?? '',
        row.Department ?? '',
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
  }, [patients, recordFilter, genderFilter, departmentFilter, term, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedPatients.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedPatients = filteredAndSortedPatients.slice(startIndex, startIndex + PAGE_SIZE);

  const hasActiveFilters =
    Boolean(term.trim()) ||
    recordFilter !== 'ALL' ||
    genderFilter !== 'ALL' ||
    departmentFilter !== 'ALL';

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

  function resetFilters() {
    setTerm('');
    setRecordFilter('ALL');
    setGenderFilter('ALL');
    setDepartmentFilter('ALL');
    setPage(1);
  }

  async function uploadPatientPhoto(patientId: string, file: File) {
    const data = new FormData();
    data.append('photo', file);
    await apiFetch(`/patients/${encodeURIComponent(patientId)}/photo`, {
      method: 'POST',
      body: data,
    });
  }

  function getPhotoUploadError(err: unknown) {
    if (err instanceof ApiError) {
      const detail = (err.payload as { detail?: string } | undefined)?.detail;
      if (detail) return detail;
      if (err.status === 403) return 'Your account is not allowed to save patient photographs.';
      if (err.status === 413) return 'The photograph must be 5 MB or smaller.';
    }
    return 'Please check your connection and try the upload again.';
  }

  async function retryPhotoUpload() {
    if (!pendingPhotoUpload || retryingPhoto) return;
    setRetryingPhoto(true);
    try {
      await uploadPatientPhoto(pendingPhotoUpload.patientId, pendingPhotoUpload.file);
      setNotice(`Photograph saved for ${pendingPhotoUpload.patientCode ?? 'the patient'}.`);
      if (photo === pendingPhotoUpload.file) {
        setPhoto(null);
        setPhotoPreview(null);
      }
      setPendingPhotoUpload(null);
      void load(term);
    } catch (err) {
      setNotice(`The patient is registered, but the photograph could not be saved. ${getPhotoUploadError(err)}`);
    } finally {
      setRetryingPhoto(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (registering) return;
    setRegistering(true);
    setError(null);
    setNotice(null);

    try {
      const payload = {
        ...form,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        middleName: form.middleName.trim(),
        contactNumber: form.contactNumber.trim(),
        email: form.email.trim(),
        streetAddress: form.streetAddress.trim(),
        postalCode: form.postalCode.trim(),
        employeeNo: form.employeeNo.trim(),
        department: form.department.trim(),
        position: form.position.trim(),
      };

      const res = await apiFetch<RegistrationResponse>('/patients', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      let photoFailed = false;
      let photoFailureDetail = '';
      if (photo && res.PatientID) {
        try {
          await uploadPatientPhoto(res.PatientID, photo);
        } catch (err) {
          photoFailed = true;
          photoFailureDetail = getPhotoUploadError(err);
        }
      } else if (photo) {
        photoFailed = true;
        photoFailureDetail = 'The patient record did not return an ID for the photo upload.';
      }

      setNotice(photoFailed
        ? `Patient ${res.PatientCode ?? ''} registered, but the photograph could not be saved. ${photoFailureDetail}`
        : (res.PatientCode ? `Patient registered as ${res.PatientCode}.` : 'Patient registered successfully.'));

      setForm({ ...EMPTY });
      setPendingPhotoUpload(photoFailed && res.PatientID && photo
        ? { patientId: res.PatientID, patientCode: res.PatientCode, file: photo }
        : null);
      if (!photoFailed) {
        setPhoto(null);
        setPhotoPreview(null);
      }
      setShowForm(false);
      void load(term);
    } catch (err) {
      if (err instanceof ApiError) {
        const detail = (err.payload as { detail?: string } | undefined)?.detail;
        setError(detail ?? (err.code === 'ALREADY_EXISTS'
          ? 'A patient with these details already exists. Check the employee number and try again.'
          : 'We could not register this patient. Check the information and try again.'));
      } else {
        setError('We could not reach the clinic service. Your information has not been confirmed as saved.');
      }
    } finally {
      setRegistering(false);
    }
  }

  if (loading || !user || user.mustChangePassword) return <p>Loading…</p>;

  const set = (k: keyof typeof EMPTY) =>
    (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setForm((f) => ({ ...f, [k]: ev.target.value }));
      setError(null);
      setNotice(null);
    };

  function selectRegion(code: string) {
    if (code === form.regionCode) return;
    const region = regions.find((item) => item.code === code);
    setForm((f) => ({
      ...f,
      regionCode: region?.code ?? '',
      regionName: region?.name ?? '',
      provinceCode: '', provinceName: '',
      cityCode: '', cityName: '',
      barangayCode: '', barangayName: '',
    }));
    setProvinces([]);
    setCities([]);
    setBarangays([]);
    setError(null);
    setNotice(null);
  }

  function selectProvince(code: string) {
    if (code === form.provinceCode) return;
    const province = provinces.find((item) => item.code === code);
    setForm((f) => ({
      ...f,
      provinceCode: province?.code ?? '',
      provinceName: province?.name ?? '',
      cityCode: '', cityName: '',
      barangayCode: '', barangayName: '',
    }));
    setCities([]);
    setBarangays([]);
    setError(null);
    setNotice(null);
  }

  function selectCity(code: string) {
    if (code === form.cityCode) return;
    const city = cities.find((item) => item.code === code);
    setForm((f) => ({
      ...f,
      cityCode: city?.code ?? '',
      cityName: city?.name ?? '',
      barangayCode: '', barangayName: '',
    }));
    setBarangays([]);
    setError(null);
    setNotice(null);
  }

  function toggleForm() {
    if (showForm) {
      setForm({ ...EMPTY });
      setPhoto(null);
      setPhotoPreview(null);
      setError(null);
    }
    setShowForm((v) => !v);
  }

  function choosePhoto(file: File | null) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('The photograph must be a JPEG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('The photograph must be 5 MB or smaller.');
      return;
    }
    setError(null);
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.head}>
          <div>
            <h1>Patients</h1>
            <p>
              {filteredAndSortedPatients.length} matching record{filteredAndSortedPatients.length === 1 ? '' : 's'}
              {filteredAndSortedPatients.length !== patients.length ? ` (${patients.length} total)` : ''}
            </p>
          </div>
          {canRegister && (
            <button
              className={styles.primary}
              type="button"
              onClick={toggleForm}
              aria-expanded={showForm}
              aria-controls="patient-registration-form"
            >
              {showForm ? 'Cancel registration' : 'Register patient'}
            </button>
          )}
        </header>

        {notice && (
          <div className={styles.notice} role="status">
            <span>{notice}</span>
            {pendingPhotoUpload && (
              <button
                type="button"
                className={styles.noticeAction}
                onClick={retryPhotoUpload}
                disabled={retryingPhoto}
              >
                {retryingPhoto ? 'Saving…' : 'Retry photo upload'}
              </button>
            )}
          </div>
        )}
        {error && <p className={styles.alert} role="alert">{error}</p>}

        {showForm && (
          <section className={styles.card} aria-labelledby="registration-heading">
            <div className={styles.formIntro}>
              <span className={styles.formEyebrow}>PATIENT RECORD</span>
              <h2 id="registration-heading">Register a patient</h2>
              <p>Enter the patient’s details below. Fields marked with <span className={styles.requiredMark}>*</span> are required.</p>
            </div>

            <form id="patient-registration-form" onSubmit={handleRegister}>
              <div className={styles.registerSplit}>
                {/* Left column: Photograph */}
                <aside className={styles.photoSidebar} aria-label="Patient photograph">
                  <fieldset className={`${styles.fieldset} ${styles.photoFieldset}`}>
                    <legend>Photograph <span className={styles.optional}>OPTIONAL</span></legend>
                    <div className={styles.photoSidebarBody}>
                      <div className={styles.photoPreviewLarge}>
                        {photoPreview
                          ? /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={photoPreview} alt="Selected patient photograph" />
                          : <span className={styles.photoPlaceholder}>No photo</span>}
                      </div>

                      <div className={styles.photoSidebarActions}>
                        <label className={styles.primary} htmlFor="patient-photo">
                          Choose photo
                          <input
                            id="patient-photo"
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => choosePhoto(e.target.files?.[0] ?? null)}
                            hidden
                          />
                        </label>
                        {photo && (
                          <button
                            type="button"
                            className={styles.linkButton}
                            onClick={() => { setPhoto(null); setPhotoPreview(null); }}
                          >
                            Remove photo
                          </button>
                        )}
                      </div>

                      <p className={styles.formHint}>
                        JPEG, PNG or WebP, up to 5 MB. Stored securely with the patient record.
                      </p>
                    </div>
                  </fieldset>
                </aside>

                {/* Right column: Personal, Contact & Employment details */}
                <div className={styles.fieldsColumn}>
                  <fieldset className={styles.fieldset}>
                    <legend>Personal details</legend>
                    <div className={styles.grid}>
                      <label htmlFor="patient-first-name">
                        <span className={styles.labelRow}>
                          <span>First name</span>
                          <span className={styles.requiredMark} aria-hidden="true">*</span>
                        </span>
                        <input id="patient-first-name" name="firstName" autoComplete="given-name" maxLength={50}
                               value={form.firstName} onChange={set('firstName')} required />
                      </label>
                      <label htmlFor="patient-last-name">
                        <span className={styles.labelRow}>
                          <span>Last name</span>
                          <span className={styles.requiredMark} aria-hidden="true">*</span>
                        </span>
                        <input id="patient-last-name" name="lastName" autoComplete="family-name" maxLength={50}
                               value={form.lastName} onChange={set('lastName')} required />
                      </label>
                      <label htmlFor="patient-middle-name">
                        <span className={styles.labelRow}><span>Middle name</span></span>
                        <input id="patient-middle-name" name="middleName" autoComplete="additional-name" maxLength={50}
                               value={form.middleName} onChange={set('middleName')} />
                      </label>
                      <label htmlFor="patient-date-of-birth">
                        <span className={styles.labelRow}>
                          <span>Date of birth</span>
                          <span className={styles.requiredMark} aria-hidden="true">*</span>
                        </span>
                        <input id="patient-date-of-birth" name="dateOfBirth" type="date" autoComplete="bday"
                               value={form.dateOfBirth} onChange={set('dateOfBirth')} required />
                      </label>
                      <label htmlFor="patient-gender">
                        <span className={styles.labelRow}><span>Sex</span></span>
                        <select id="patient-gender" name="gender" value={form.gender} onChange={set('gender')}>
                          <option value="">Select if provided</option>
                          <option value="M">Male</option>
                          <option value="F">Female</option>
                          <option value="O">Other</option>
                        </select>
                      </label>
                    </div>
                  </fieldset>

                  <fieldset className={styles.fieldset}>
                    <legend>Contact details</legend>
                    <div className={styles.gridTwo}>
                      <label htmlFor="patient-phone">
                        <span className={styles.labelRow}>
                          <span>Contact number</span>
                          <span className={styles.requiredMark} aria-hidden="true">*</span>
                        </span>
                        <input id="patient-phone" name="contactNumber" type="tel" autoComplete="tel" maxLength={20}
                               value={form.contactNumber} onChange={set('contactNumber')} required />
                      </label>
                      <label htmlFor="patient-email">
                        <span className={styles.labelRow}><span>Email address</span></span>
                        <input id="patient-email" name="email" type="email" autoComplete="email" maxLength={100}
                               value={form.email} onChange={set('email')} />
                      </label>
                    </div>
                  </fieldset>

                  <fieldset className={styles.fieldset}>
                    <legend>Employment details <span className={styles.optional}>OPTIONAL</span></legend>
                    <div className={styles.grid}>
                      <label htmlFor="patient-employee-number">
                        <span className={styles.labelRow}><span>Employee number</span></span>
                        <input id="patient-employee-number" name="employeeNo" autoComplete="off" maxLength={30}
                               value={form.employeeNo} onChange={set('employeeNo')} />
                      </label>
                      <label htmlFor="patient-department">
                        <span className={styles.labelRow}><span>Department</span></span>
                        <input id="patient-department" name="department" maxLength={100}
                               value={form.department} onChange={set('department')} />
                      </label>
                      <label htmlFor="patient-position">
                        <span className={styles.labelRow}><span>Position</span></span>
                        <input id="patient-position" name="position" maxLength={100}
                               value={form.position} onChange={set('position')} />
                      </label>
                      <label htmlFor="patient-employment-type">
                        <span className={styles.labelRow}><span>Employment type</span></span>
                        <select id="patient-employment-type" name="employmentType"
                                value={form.employmentType} onChange={set('employmentType')}>
                          {['REGULAR', 'PROBATIONARY', 'CONTRACTUAL', 'PROJECT', 'SEASONAL', 'CONSULTANT']
                            .map((type) => <option key={type} value={type}>{type[0] + type.slice(1).toLowerCase()}</option>)}
                        </select>
                      </label>
                      <label htmlFor="patient-date-hired">
                        <span className={styles.labelRow}><span>Date hired</span></span>
                        <input id="patient-date-hired" name="dateHired" type="date"
                               value={form.dateHired} onChange={set('dateHired')} />
                      </label>
                    </div>
                  </fieldset>
                </div>
              </div>

              {/* Bottom full-width section: Address */}
              <fieldset className={`${styles.fieldset} ${styles.addressFieldset}`}>
                <legend>Address</legend>
                <div className={styles.grid}>
                  <label className={styles.fullWidth} htmlFor="patient-street">
                    <span className={styles.labelRow}><span>House no. / Street</span></span>
                    <input id="patient-street" name="streetAddress" autoComplete="address-line1" maxLength={255}
                           value={form.streetAddress} onChange={set('streetAddress')} />
                  </label>

                  <label htmlFor="patient-region">
                    <span className={styles.labelRow}><span>Region</span></span>
                    <select id="patient-region" value={form.regionCode}
                            onChange={(e) => selectRegion(e.target.value)}>
                      <option value="">Select region</option>
                      {regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                    </select>
                  </label>

                  <label htmlFor="patient-province">
                    <span className={styles.labelRow}><span>Province</span></span>
                    <select id="patient-province" value={form.provinceCode} disabled={!form.regionCode}
                            onChange={(e) => selectProvince(e.target.value)}>
                      <option value="">
                        {form.regionCode === NCR_CODE ? 'Metro Manila (NCR)' : 'Select province'}
                      </option>
                      {provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                    </select>
                  </label>

                  <label htmlFor="patient-city">
                    <span className={styles.labelRow}><span>City / Municipality</span></span>
                    <select id="patient-city" value={form.cityCode} disabled={!cities.length}
                            onChange={(e) => selectCity(e.target.value)}>
                      <option value="">Select city or municipality</option>
                      {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                    </select>
                  </label>

                  <label htmlFor="patient-barangay">
                    <span className={styles.labelRow}><span>Barangay</span></span>
                    <select id="patient-barangay" value={form.barangayCode} disabled={!barangays.length}
                            onChange={(e) => {
                              const b = barangays.find((x) => x.code === e.target.value);
                              setForm((f) => ({ ...f, barangayCode: b?.code ?? '', barangayName: b?.name ?? '' }));
                            }}>
                      <option value="">Select barangay</option>
                      {barangays.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
                    </select>
                  </label>

                  <label htmlFor="patient-postal">
                    <span className={styles.labelRow}><span>Postal code</span></span>
                    <input id="patient-postal" name="postalCode" inputMode="numeric" maxLength={10}
                           value={form.postalCode} onChange={set('postalCode')} />
                  </label>
                </div>
              </fieldset>

              <div className={styles.formActions}>
                <p>Patient information is handled securely within the clinic.</p>
                <button className={styles.primary} type="submit" disabled={registering}>
                  {registering ? 'Saving patient…' : 'Save patient'}
                </button>
              </div>
            </form>
          </section>
        )}

        <div className={styles.card}>
          <div className={styles.toolbar}>
            <input
              className={styles.search}
              type="search"
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, code, contact or employee number…"
              aria-label="Search patients"
            />

            <div className={styles.filtersRow}>
              <select
                className={styles.filterSelect}
                value={recordFilter}
                onChange={(e) => {
                  setRecordFilter(e.target.value as RecordFilter);
                  setPage(1);
                }}
                aria-label="Filter by record type"
              >
                <option value="ALL">All records</option>
                <option value="EMPLOYEES">Employees only</option>
                <option value="NON_EMPLOYEES">Non-employees only</option>
              </select>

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
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>

              <select
                className={styles.filterSelect}
                value={genderFilter}
                onChange={(e) => {
                  setGenderFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by sex"
              >
                <option value="ALL">All sexes</option>
                <option value="M">Male</option>
                <option value="F">Female</option>
                <option value="O">Other</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  className={styles.resetButton}
                  onClick={resetFilters}
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {busy ? (
            <p>Loading…</p>
          ) : paginatedPatients.length === 0 ? (
            <p>No patients match your current search or filters.</p>
          ) : (
            <>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Photo</th>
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
                  {paginatedPatients.map((p) => {
                    const photoSrc = getPatientPhotoSrc(p);
                    const showPhoto = Boolean(photoSrc) && !brokenPhotos[p.PatientID];

                    return (
                      <tr
                        key={p.PatientID}
                        onClick={() => router.push(`/patients/${p.PatientID}`)}
                        className={styles.row}
                      >
                        <td>
                          <span className={styles.rowAvatar} aria-hidden="true">
                            {showPhoto && photoSrc ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={photoSrc}
                                alt=""
                                onError={() =>
                                  setBrokenPhotos((prev) => ({ ...prev, [p.PatientID]: true }))
                                }
                              />
                            ) : (
                              getInitials(p.FullName)
                            )}
                          </span>
                        </td>
                        <td>{p.PatientCode}</td>
                        <td>{p.FullName}</td>
                        <td>{p.Age ?? '—'}</td>
                        <td>{p.Gender ?? '—'}</td>
                        <td>{p.EmployeeNo ?? '—'}</td>
                        <td>{p.Department ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className={styles.paginationBar} aria-label="Patients pagination">
                <span className={styles.pageMeta}>
                  Showing {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, filteredAndSortedPatients.length)} of{' '}
                  {filteredAndSortedPatients.length} (10 rows per page)
                </span>

                <div className={styles.pageButtons}>
                  <button
                    type="button"
                    className={styles.pageButton}
                    disabled={safePage <= 1}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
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
                    onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                  >
                    Next →
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}