'use client';

import Image from 'next/image';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import styles from './login.module.css';

const clinicName = process.env.NEXT_PUBLIC_CLINIC_NAME?.trim() || 'SIMSS MD CLINIC';
const clinicLogo = process.env.NEXT_PUBLIC_CLINIC_LOGO?.trim() || '/simss-md-clinic.svg';

function BrandMark() {
  return <Image className={styles.brandMark} src={clinicLogo} alt="" width={38} height={38} priority />;
}

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 3l18 18M10.6 10.7a2 2 0 002.7 2.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M9.9 5.2A10.7 10.7 0 0112 5c5.2 0 8.5 4.7 9.5 6.4a1.2 1.2 0 010 1.2 14 14 0 01-3 3.5M6.2 6.3a15 15 0 00-3.7 5.1 1.2 1.2 0 000 1.2C3.5 14.3 6.8 19 12 19c.9 0 1.7-.1 2.5-.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.8 12s3.2-6.5 9.2-6.5 9.2 6.5 9.2 6.5-3.2 6.5-9.2 6.5S2.8 12 2.8 12z" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="2.7" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="4" y="8.5" width="12" height="9" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 8.5V6a3.5 3.5 0 017 0v2.5M10 12v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export default function LoginPage() {
  const { signIn, user, changePassword } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const signedInUser = await signIn(username, password);
      if (!signedInUser.mustChangePassword) router.replace('/dashboard');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'LOCKED_OUT') {
        setError('Your account is temporarily locked after too many attempts. Please try again later.');
      } else if (err instanceof ApiError && err.status === 401) {
        setError('We couldn’t sign you in. Check your username and password, then try again.');
      } else if (err instanceof TypeError) {
        console.error('Could not reach the clinic sign-in service.', err);
        setError('We couldn’t reach the clinic sign-in service. Please try again or contact your clinic administrator.');
      } else {
        console.error('The clinic sign-in request failed.', err);
        setError('The clinic sign-in service is temporarily unavailable. Please try again or contact your clinic administrator.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await changePassword(password, newPassword);
      router.replace('/login');
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'WEAK_OR_MISSING_PASSWORD'
          ? 'Choose a password with at least 12 characters.'
          : 'We couldn’t update your password. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  const changingPassword = user?.mustChangePassword;

  return (
    <main className={styles.page}>
      <div className={styles.layout}>
        <section className={styles.welcomePanel} aria-label="About the clinic portal">
          <div className={styles.welcomeGlow} />
          <header className={styles.brand}>
            <BrandMark />
            <span className={styles.brandName}>{clinicName}</span>
          </header>

          <div className={styles.welcomeContent}>
            <div className={styles.eyebrow}>
              <span className={styles.eyebrowDot} />
              YOUR CARE, CONNECTED
            </div>
            <h1>Better care<br />starts <span>together.</span></h1>
            <p className={styles.welcomeCopy}>
              A calmer way to stay connected with your care team and everything that keeps you well.
            </p>

            <div className={styles.careCard}>
              <div className={styles.careCardIcon} aria-hidden="true">
                <svg viewBox="0 0 48 48" fill="none">
                  <path d="M24 39.5S8 30.1 8 18.8c0-5.3 4-9.3 9-9.3 3.1 0 5.6 1.7 7 4.2 1.4-2.5 3.9-4.2 7-4.2 5 0 9 4 9 9.3 0 11.3-16 20.7-16 20.7z" stroke="currentColor" strokeWidth="2" />
                  <path d="M12.5 24h7l3-6 4.2 12 3.1-6h5.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className={styles.careCardText}>
                <span className={styles.cardLabel}>HERE FOR YOUR HEALTH</span>
                <strong>Care that feels personal.</strong>
                <span>Every step of the way.</span>
              </div>
              <div className={styles.careCardBadge} aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none">
                  <path d="M5 10.2l3.1 3.1L15.5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          </div>

          <footer className={styles.welcomeFooter}>
            <span>Thoughtful care. Close to home.</span>
            <span className={styles.footerRule} />
            <span>PATIENT-FIRST</span>
          </footer>
          <div className={styles.decorCircle} aria-hidden="true" />
          <div className={styles.decorPlus} aria-hidden="true">+</div>
        </section>

        <section className={styles.formPanel} aria-label="Sign in to your account">
          <div className={styles.formTopline}>
            <span className={styles.secureNote}><LockIcon /> PRIVATE &amp; SECURE</span>
            <span className={styles.portalTag}>PATIENT &amp; STAFF PORTAL</span>
          </div>

          <div className={styles.formContent}>
            <div className={styles.mobileBrand}>
              <BrandMark />
              <span className={styles.brandName}>{clinicName}</span>
            </div>
            <div className={styles.formIntro}>
              <div className={styles.formKicker}>
                {changingPassword ? 'ONE LAST STEP' : `WELCOME TO ${clinicName}`}
              </div>
              <h2>{changingPassword ? 'Choose a new password' : 'Welcome back'}</h2>
              <p>
                {changingPassword
                  ? 'Set a new password to keep your account secure.'
                  : 'Sign in to continue to your care portal.'}
              </p>
            </div>

            {changingPassword ? (
              <form className={styles.form} onSubmit={handleChangePassword}>
                <div className={styles.field}>
                  <label htmlFor="current-password">Current password</label>
                  <div className={styles.inputWrap}>
                    <input
                      id="current-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      className={styles.passwordToggle}
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? 'Hide current password' : 'Show current password'}
                    >
                      <EyeIcon visible={showPassword} />
                    </button>
                  </div>
                </div>

                <div className={styles.field}>
                  <label htmlFor="new-password">New password</label>
                  <div className={styles.inputWrap}>
                    <input
                      id="new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={12}
                      required
                      placeholder="At least 12 characters"
                    />
                    <button
                      className={styles.passwordToggle}
                      type="button"
                      onClick={() => setShowNewPassword((visible) => !visible)}
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    >
                      <EyeIcon visible={showNewPassword} />
                    </button>
                  </div>
                  <span className={styles.fieldHint}>Use 12 or more characters for a stronger password.</span>
                </div>

                {error && <p className={styles.errorMessage} role="alert">{error}</p>}
                <button className={styles.submitButton} type="submit" disabled={busy}>
                  {busy ? <><span className={styles.spinner} /> Saving password…</> : 'Set new password'}
                  {!busy && <span aria-hidden="true">→</span>}
                </button>
              </form>
            ) : (
              <form className={styles.form} onSubmit={handleSignIn}>
                <div className={styles.field}>
                  <label htmlFor="username">Username</label>
                  <div className={styles.inputWrap}>
                    <input
                      id="username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      placeholder="Enter your username"
                    />
                    <span className={styles.inputIcon} aria-hidden="true">
                      <svg viewBox="0 0 20 20" fill="none">
                        <circle cx="10" cy="6.5" r="3" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M4.5 17v-1.2a5.5 5.5 0 0111 0V17h-11z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </div>
                </div>

                <div className={styles.field}>
                  <div className={styles.labelRow}>
                    <label htmlFor="password">Password</label>
                  </div>
                  <div className={styles.inputWrap}>
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                      placeholder="Enter your password"
                    />
                    <button
                      className={styles.passwordToggle}
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      <EyeIcon visible={showPassword} />
                    </button>
                  </div>
                </div>

                {error && <p className={styles.errorMessage} role="alert">{error}</p>}

                <button className={styles.submitButton} type="submit" disabled={busy}>
                  {busy ? <><span className={styles.spinner} /> Signing you in…</> : 'Sign in to your account'}
                  {!busy && <span aria-hidden="true">→</span>}
                </button>
              </form>
            )}

            <div className={styles.formDivider}><span>YOUR HEALTH, IN GOOD HANDS</span></div>
            <div className={styles.helpNote}>
              <span className={styles.helpIcon} aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none">
                  <path d="M10 17a7 7 0 100-14 7 7 0 000 14z" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M8.2 7.5a1.9 1.9 0 013.6.9c0 1.3-1.8 1.7-1.8 2.8M10 14h.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </span>
              <p><strong>Need a hand?</strong><br />Please contact your clinic administrator for account support.</p>
            </div>
          </div>

          <footer className={styles.formFooter}>
            <span>© 2026 {clinicName}</span>
            <span>Confidential &amp; secure access</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
