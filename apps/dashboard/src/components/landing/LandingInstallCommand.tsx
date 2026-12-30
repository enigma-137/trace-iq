"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import styles from "@/app/landing-light.module.css";

const COMMAND = "npx traceiq-cli";

/** The setup wizard command in the hero. It stays selectable next to its copy button. */
export function LandingInstallCommand() {
  const [copied, setCopied] = useState(false);
  const command = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(COMMAND);
    } catch {
      // Clipboard blocked: select the command so it can be copied by hand.
      if (command.current) window.getSelection()?.selectAllChildren(command.current);
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className={styles.install}>
      <code>
        <i aria-hidden="true">$ </i>
        <span ref={command}>{COMMAND}</span>
      </code>
      <button type="button" onClick={copy} aria-label={`Copy ${COMMAND}`}>
        {copied ? (
          <Check size={14} aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
        {copied ? "Copied" : "Copy"}
      </button>
      <span className={styles.srOnly} role="status">
        {copied ? "Command copied" : ""}
      </span>
    </div>
  );
}
