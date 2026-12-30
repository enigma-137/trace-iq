import Link from "next/link";
import { ArrowRight } from "lucide-react";
import styles from "@/app/landing-light.module.css";
import { LandingHeroField } from "./LandingHeroField";
import { LandingInstallCommand } from "./LandingInstallCommand";

export function LandingHero() {
  return (
    <section
      className={`${styles.frame} ${styles.hero}`}
      aria-labelledby="hero-heading"
    >
      <div className={styles.heroCopy}>
        <p className={styles.heroEyebrow}>
          Open-source product analytics &amp; monitoring
        </p>
        <h1 id="hero-heading">
          Your product, <span>fully traced.</span>
        </h1>
        <p className={styles.heroLead}>
          TraceIQ puts your analytics, session replays, errors and APIs on one
          timeline, so you always know what happened and why.
        </p>
        <div className={styles.heroActions}>
          <a className={styles.button} href="/auth/login?mode=signup">
            Get started free <ArrowRight size={16} aria-hidden="true" />
          </a>
          <Link className={`${styles.heroSecondary} ${styles.heroDemo}`} href="/demo">
            <span className={styles.liveDot} aria-hidden="true" />
            Live demo
          </Link>
        </div>
        <LandingInstallCommand />
        <p className={styles.heroNote}>
          Free up to 50,000 events a month, or self-host with no limits.
        </p>
      </div>

      <LandingHeroField />
    </section>
  );
}
