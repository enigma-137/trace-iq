import { ArrowRight } from "lucide-react";
import landing from "@/app/landing-light.module.css";
import styles from "./landing-problem.module.css";

// Real figures from one production app tracked on TraceIQ (30 days to Oct 26, 2026).
const PROBLEM_SOURCE = "One production app on TraceIQ · last 30 days";

const supportingStats = [
  { value: "791,668", label: "Events captured" },
  { value: "4.8 s", label: "p95 latency", note: "Median 465 ms" },
  { value: "8,073", label: "Sessions", note: "2,345 identified profiles" },
];

function Radar() {
  const rings = [44, 88, 132, 176, 220];
  // A few events sitting on the rings; the blue one is the request that failed.
  const blips = [
    { ring: 1, angle: 210 },
    { ring: 2, angle: 320 },
    { ring: 3, angle: 140 },
    { ring: 3, angle: 20 },
    { ring: 4, angle: 250 },
    { ring: 4, angle: 95 },
  ];
  const target = { ring: 2, angle: 48 };
  const at = (ring: number, angle: number) => {
    const rad = (angle * Math.PI) / 180;
    return {
      x: 240 + rings[ring] * Math.cos(rad),
      y: 240 + rings[ring] * Math.sin(rad),
    };
  };
  const hit = at(target.ring, target.angle);

  return (
    <svg className={styles.radar} viewBox="0 0 480 480" aria-hidden="true">
      {rings.map((r) => (
        <circle key={r} cx="240" cy="240" r={r} className={styles.ring} />
      ))}
      <path d="M240 10V470M10 240H470" className={styles.axis} />
      <path
        d={`M240 240L${(240 + 220 * Math.cos(-0.5)).toFixed(1)} ${(240 + 220 * Math.sin(-0.5)).toFixed(1)}A220 220 0 0 1 460 240Z`}
        className={styles.sweep}
      />
      {blips.map((blip) => {
        const p = at(blip.ring, blip.angle);
        return (
          <circle
            key={`${blip.ring}-${blip.angle}`}
            cx={p.x.toFixed(1)}
            cy={p.y.toFixed(1)}
            r="5"
            className={styles.blip}
          />
        );
      })}
      <circle
        cx={hit.x.toFixed(1)}
        cy={hit.y.toFixed(1)}
        r="22"
        className={styles.hitHalo}
      />
      <circle
        cx={hit.x.toFixed(1)}
        cy={hit.y.toFixed(1)}
        r="9"
        className={styles.hit}
      />
    </svg>
  );
}

export function LandingProblem() {
  return (
    <section
      className={`${landing.frame} ${styles.problem}`}
      aria-labelledby="problem-heading"
    >
      <Radar />
      <div className={styles.problemInner}>
        <span className={styles.tag}>The problem</span>
        <h2 id="problem-heading">Bugs don&rsquo;t announce themselves.</h2>
        <p className={styles.source}>{PROBLEM_SOURCE}</p>

        <div className={styles.headline}>
          <strong>9,642</strong>
          <div>
            <p className={styles.headlineLabel}>failed requests</p>
            <p>
              1.35% of 712,518 API calls. Each one is a user who hit a wall
              and probably didn&rsquo;t tell you.
            </p>
          </div>
        </div>

        <dl className={styles.ruler}>
          {supportingStats.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>
                {stat.value}
                {stat.note ? <small>{stat.note}</small> : null}
              </dd>
            </div>
          ))}
        </dl>

        <div className={styles.cta}>
          <div>
            <span className={styles.ctaKicker}>With TraceIQ</span>
            <h3>
              From the tap to the failing line, <span>on one screen.</span>
            </h3>
          </div>
          <a className={styles.ctaButton} href="/auth/login">
            Start tracing <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
