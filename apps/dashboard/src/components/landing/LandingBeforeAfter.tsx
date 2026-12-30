"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AlertTriangle, EyeOff } from "lucide-react";
import landing from "@/app/landing-light.module.css";
import styles from "./landing-before-after.module.css";

const AUTO_SWITCH_MS = 3500;

// One failed payment, in the order TraceIQ records it.
const steps = [
  { kind: "Tap", title: "Pay $48.00", meta: "checkout_pay · iPhone, Safari" },
  { kind: "Request", title: "POST /api/payments/confirm", meta: "Started by that tap" },
  { kind: "Error", title: "500 after 1.2 s", meta: "PaymentProcessingError", error: true },
  { kind: "Line", title: "payments.ts:187", meta: "in processPayment", error: true },
  { kind: "Alert", title: "Slack · #product-health", meta: "payment_failed crossed your limit" },
];

/**
 * The same failed checkout with and without TraceIQ. Opens on "without", then switches once
 * after the "what you see" panel has been on screen for a moment. It never loops, and any choice by the visitor cancels the switch.
 */
export function LandingBeforeAfter() {
  const yours = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const node = yours.current;
    if (settled || !node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (entry.isIntersecting) timer = setTimeout(() => choose(true), AUTO_SWITCH_MS);
      },
      { threshold: 0.6 },
    );
    observer.observe(node);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [settled]);

  function choose(next: boolean) {
    setOn(next);
    setSettled(true);
  }

  return (
    <section
      className={`${landing.frame} ${styles.section}`}
      aria-labelledby="before-after-heading"
    >
      <div className={styles.head}>
        <h2 id="before-after-heading">
          A payment just failed.
          <br />
          <span>Would you know?</span>
        </h2>
        <div className={styles.toggle} role="group" aria-label="Compare the same checkout">
          <button type="button" aria-pressed={!on} onClick={() => choose(false)}>
            Without TraceIQ
          </button>
          <button type="button" aria-pressed={on} onClick={() => choose(true)}>
            With TraceIQ
          </button>
        </div>
      </div>

      <div className={styles.stage}>
        <div className={styles.pane}>
          <p className={styles.paneLabel}>What your customer sees</p>
          <div className={styles.shop}>
            <p className={styles.shopName}>Northside Coffee</p>
            <dl>
              <div>
                <dt>House blend, 1 kg &times; 2</dt>
                <dd>$42.00</dd>
              </div>
              <div>
                <dt>Delivery</dt>
                <dd>$6.00</dd>
              </div>
              <div className={styles.total}>
                <dt>Total</dt>
                <dd>$48.00</dd>
              </div>
            </dl>
            <p className={styles.shopError}>
              <AlertTriangle size={15} aria-hidden="true" />
              Something went wrong. Please try again.
            </p>
            <span className={styles.pay}>Pay $48.00</span>
          </div>
        </div>

        <div
          ref={yours}
          className={`${styles.pane} ${styles.yours}`}
          data-on={on || undefined}
        >
          <p className={styles.paneLabel}>What you see</p>
          {on ? (
            <ol className={styles.steps}>
              {steps.map((step, index) => (
                <li
                  key={step.kind}
                  data-error={step.error || undefined}
                  style={{ "--step": index } as CSSProperties}
                >
                  <span className={styles.kind}>{step.kind}</span>
                  <div>
                    <strong>{step.title}</strong>
                    <small>{step.meta}</small>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className={styles.nothing}>
              <EyeOff size={26} strokeWidth={1.6} aria-hidden="true" />
              <strong>Nothing.</strong>
              <p>The customer gives up, and nobody tells you.</p>
            </div>
          )}
        </div>
      </div>
      <p className={styles.caption}>Illustrative data. The shop is made up.</p>
    </section>
  );
}
