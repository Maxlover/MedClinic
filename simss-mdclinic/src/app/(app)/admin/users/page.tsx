'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, type Role } from '@/lib/auth';
import { apiFetch, ApiError } from '@/lib/api';
import styles from './users.module.css';

const ROLES: Role[] = [
  'CLINIC_ADMIN', 'DOCTOR', 'NURSE', 'HR_OFFICER', 'EMPLOYEE', 'PATIENT',
];

const roleLabels: Record<Role, string> = {
  CLINIC_ADMIN: 'Clinic administrator',
  DOCTOR: 'Doctor',
  NURSE: 'Nurse',
  HR_OFFICER: 'HR officer',
  EMPLOYEE: 'Clinic employee',
  PATIENT: 'Patient',
};

interface AccountRow {
  UserID: string;
  Username: string;
  Email: string;
  FullName: string;
  IsActive: boolean;
  MustChangePassword: boolean;
  LastLoginDate: string | null;
  RoleCode: Role;
}

const EMPTY = {
  username: '', email: '', fullName: '',
  password: '', roleCode: 'NURSE' as Role,
};

export default function StaffAccountsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [form, setForm] = useState({ ...EMPTY });
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isAdmin = user?.role === 'CLINIC_ADMIN';

  useEffect(() => {
    if (!loading && (!user || user.mustChangePassword)) router.replace('/login');
  }, [loading, user, router]);

  async function load() {
    setBusy(true);
    try {
      setAccounts(await apiFetch<AccountRow[]>('/admin/users'));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 403
        ? 'Only a clinic administrator can manage staff accounts.'
        : 'Could not load staff accounts.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!isAdmin || user?.mustChangePassword) return;
    void load();
  }, [isAdmin, user]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      await apiFetch('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.trim(),
          email: form.email.trim(),
          fullName: form.fullName.trim(),
          password: form.password,
          roleCode: form.roleCode,
        }),
      });
      setNotice(`Account created for ${form.username.trim()}. They must change the password on first sign-in.`);
      setForm({ ...EMPTY });
      setShowForm(false);
      void load();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(
          err.code === 'ALREADY_EXISTS' ? 'That username or email is already in use.'
          : err.code === 'WEAK_PASSWORD' ? 'The password must be at least 12 characters.'
          : err.code === 'UNKNOWN_ROLE' ? 'That role does not exist.'
          : 'Could not create the account.',
        );
      } else {
        setError('Could not reach the clinic service.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(id: string, patch: Record<string, unknown>, message: string) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setNotice(message);
      void load();
    } catch (err) {
      setError(err instanceof ApiError ? 'Could not update the account.' : 'Could not reach the clinic service.');
    }
  }

  async function handleReset(id: string, username: string) {
    const resetPassword = window.prompt(
      `New password for ${username} (12 characters minimum).\nTheir active sessions will be signed out.`,
    );
    if (!resetPassword) return;
    if (resetPassword.length < 12) {
      setError('The password must be at least 12 characters.');
      return;
    }
    await handleUpdate(id, { resetPassword }, `Password reset for ${username}.`);
  }

  if (loading || !user || user.mustChangePassword) return <p>Loading…</p>;

  if (!isAdmin) {
    return (
      <section className={styles.card}>
        <p className={styles.alert} role="alert">
          Only a clinic administrator can manage staff accounts.
        </p>
      </section>
    );
  }

  return (
    <section className={styles.wrap}>
      <header className={styles.head}>
        <div>
          <h1>Staff accounts</h1>
          <p>{accounts.length} account{accounts.length === 1 ? '' : 's'}</p>
        </div>
        <button className={styles.primary} type="button" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'Cancel' : 'New account'}
        </button>
      </header>

      {notice && <p className={styles.notice}>{notice}</p>}
      {error && <p className={styles.alert} role="alert">{error}</p>}

      {showForm && (
        <div className={styles.card}>
          <h2>Create a staff account</h2>
          <form onSubmit={handleCreate}>
            <div className={styles.grid}>
              <label>
                Username <span>*</span>
                <input maxLength={50} required value={form.username}
                       onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} />
              </label>
              <label>
                Full name <span>*</span>
                <input maxLength={120} required value={form.fullName}
                       onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} />
              </label>
              <label>
                Email <span>*</span>
                <input type="email" maxLength={100} required value={form.email}
                       onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </label>
              <label>
                Role <span>*</span>
                <select value={form.roleCode}
                        onChange={(e) => setForm((f) => ({ ...f, roleCode: e.target.value as Role }))}>
                  {ROLES.map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}
                </select>
              </label>
              <label className={styles.fullWidth}>
                Initial password <span>*</span>
                <input type="password" minLength={12} required value={form.password}
                       onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
              </label>
            </div>
            <p className={styles.hint}>
              The account is created with a change-password requirement, so the first sign-in must set a new one.
            </p>
            <div className={styles.formActions}>
              <button className={styles.primary} type="submit" disabled={saving}>
                {saving ? 'Creating…' : 'Create account'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className={styles.card}>
        {busy ? <p>Loading…</p> : accounts.length === 0 ? <p>No accounts found.</p> : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Username</th><th>Full name</th><th>Email</th>
                <th>Role</th><th>Last sign-in</th><th>Status</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.UserID}>
                  <td>{a.Username}</td>
                  <td>{a.FullName}</td>
                  <td>{a.Email}</td>
                  <td>
                    <select
                      value={a.RoleCode}
                      onChange={(e) => handleUpdate(
                        a.UserID,
                        { roleCode: e.target.value },
                        `${a.Username} is now ${roleLabels[e.target.value as Role]}.`,
                      )}
                      aria-label={`Role for ${a.Username}`}
                    >
                      {ROLES.map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}
                    </select>
                  </td>
                  <td>{a.LastLoginDate ? a.LastLoginDate.slice(0, 10) : 'Never'}</td>
                  <td>
                    {a.IsActive ? 'Active' : 'Disabled'}
                    {a.MustChangePassword && <span className={styles.tag}>Password change pending</span>}
                  </td>
                  <td className={styles.actions}>
                    <button type="button" className={styles.actionBtn}
                            onClick={() => handleReset(a.UserID, a.Username)}>
                      Reset password
                    </button>
                    <button
                      type="button"
                      className={a.IsActive ? styles.dangerBtn : styles.actionBtn}
                      onClick={() => handleUpdate(
                        a.UserID,
                        { isActive: !a.IsActive },
                        a.IsActive
                          ? `${a.Username} disabled and signed out.`
                          : `${a.Username} re-enabled.`,
                      )}
                    >
                      {a.IsActive ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
