import Image from 'next/image';
import Link from 'next/link';
import styles from './home.module.css';

const clinicName = process.env.NEXT_PUBLIC_CLINIC_NAME?.trim() || 'SIMSS MD CLINIC';
const clinicLogo = process.env.NEXT_PUBLIC_CLINIC_LOGO?.trim() || '/simss-md-clinic.svg';

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4.5 10h11m-4.5-4.5L15.5 10 11 14.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M16 6v20M6 16h20" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function HeartIcon() {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M16 27S4.5 20.2 4.5 11.7A6.2 6.2 0 0116 8.6a6.2 6.2 0 0111.5 3.1C27.5 20.2 16 27 16 27z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M8 16h5l2-4 3.2 8 2.2-4H25" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5 20v-1.6a7 7 0 0114 0V20H5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export default function Home() {
  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <Link className={styles.brand} href="/" aria-label={`${clinicName} home`}>
            <Image
              className={styles.logo}
              src={clinicLogo}
              alt=""
              width={44}
              height={44}
              priority
              unoptimized
            />
            <span className={styles.brandName}>{clinicName}</span>
          </Link>
          <nav className={styles.navigation} aria-label="Main navigation">
            <a href="#care">Our approach</a>
            <a href="#portal">Clinic portal</a>
            <Link className={styles.navButton} href="/login">Sign in <ArrowIcon /></Link>
          </nav>
        </header>

        <section className={styles.hero} aria-labelledby="hero-heading">
          <div className={styles.heroCopy}>
            <div className={styles.eyebrow}><span /> A MORE CONNECTED CLINIC EXPERIENCE</div>
            <h1 id="hero-heading">Care that puts <em>you</em> at the center.</h1>
            <p className={styles.heroDescription}>
              Thoughtful care starts with feeling heard. We’re here to make your clinic experience feel clear, personal, and connected.
            </p>
            <div className={styles.heroActions}>
              <Link className={styles.primaryButton} href="/login">
                Visit your clinic portal <ArrowIcon />
              </Link>
              <a className={styles.textLink} href="#care">Discover a better-connected experience</a>
            </div>
            <div className={styles.trustLine}>
              <span className={styles.trustIcon}><CrossIcon /></span>
              <span>Thoughtful care. Close to home.</span>
              <span className={styles.trustDivider} />
              <span className={styles.trustCaption}>HERE FOR YOUR HEALTH</span>
            </div>
          </div>

          <div className={styles.heroArt} aria-label="Illustration of connected care and a clinic profile">
            <div className={styles.artHalo} />
            <div className={styles.artCross}><CrossIcon /></div>
            <div className={styles.artRing} />
            <div className={styles.profileCard}>
              <div className={styles.profileCardTop}>
                <span className={styles.profileIcon}><UserIcon /></span>
                <span className={styles.profileStatus}><i /> SECURE PORTAL</span>
              </div>
              <div className={styles.profileRule} />
              <span className={styles.profileLabel}>YOUR CARE, CONNECTED</span>
              <strong>{clinicName}</strong>
              <span className={styles.profileSubtext}>A simpler way to stay in touch with your clinic.</span>
              <Link className={styles.profileLink} href="/login">Go to sign in <ArrowIcon /></Link>
            </div>
            <div className={styles.heartBadge}><HeartIcon /></div>
            <div className={styles.artFootnote}><span /> PERSONAL CARE, EVERY STEP</div>
          </div>
        </section>

        <section className={styles.careSection} id="care" aria-labelledby="care-heading">
          <div className={styles.careHeading}>
            <div>
              <span className={styles.sectionEyebrow}>A LITTLE MORE REASSURANCE</span>
              <h2 id="care-heading">Your care, made more connected.</h2>
            </div>
            <p>One welcoming place to stay connected with the people and information that support your care.</p>
          </div>
          <div className={styles.featureGrid}>
            <article className={styles.featureCard}>
              <span className={styles.featureIcon}><UserIcon /></span>
              <h3>A personal experience</h3>
              <p>Your clinic account keeps your profile and portal access together.</p>
            </article>
            <article className={styles.featureCard}>
              <span className={styles.featureIcon}><HeartIcon /></span>
              <h3>Care with consideration</h3>
              <p>A calm, clear experience designed around the people behind every visit.</p>
            </article>
            <article className={styles.featureCard}>
              <span className={styles.featureIcon}><CrossIcon /></span>
              <h3>Connected to your clinic</h3>
              <p>Sign in to access the clinic portal and the information available to your account.</p>
            </article>
          </div>
        </section>

        <section className={styles.portalBanner} id="portal">
          <div className={styles.bannerMark}><CrossIcon /></div>
          <div>
            <span className={styles.bannerEyebrow}>YOUR SIMSS CLINIC PORTAL</span>
            <h2>Everything starts with a simple sign in.</h2>
          </div>
          <Link className={styles.bannerButton} href="/login">Go to your portal <ArrowIcon /></Link>
        </section>

        <footer className={styles.footer}>
          <Link className={styles.footerBrand} href="/">
            <Image src={clinicLogo} alt="" width={28} height={28} unoptimized />
            <span>{clinicName}</span>
          </Link>
          <span>Thoughtful care. Close to home.</span>
          <span>© 2026 {clinicName}</span>
        </footer>
      </div>
    </main>
  );
}
