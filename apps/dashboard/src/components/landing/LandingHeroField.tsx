"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import styles from "@/app/landing-light.module.css";

const RADIUS = 130;
const PUSH = 16;
const TILE = 6;

/**
 * The hero's signal field. With a mouse, the squares near the cursor bend away from it and
 * settle back when it leaves. A canvas redraws only that patch of the image, only while it
 * is moving. Touch screens and people who prefer reduced motion get the still image.
 */
export function LandingHeroField() {
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    const field = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!image || !canvas || !field || !context) return;
    const allowed = window.matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );

    let frame = 0;
    let width = 0;
    let height = 0;
    let strength = 0;
    let inside = false;
    const target = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };

    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = field!.clientWidth;
      height = field!.clientHeight;
      canvas!.width = Math.round(width * ratio);
      canvas!.height = Math.round(height * ratio);
      context!.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    function draw() {
      context!.clearRect(0, 0, width, height);
      // Same crop as the image: object-fit cover, centred and anchored to the bottom.
      const scale = Math.max(width / image!.naturalWidth, height / image!.naturalHeight);
      const left = (width - image!.naturalWidth * scale) / 2;
      const top = height - image!.naturalHeight * scale;
      const startX = Math.max(0, Math.floor((at.x - RADIUS) / TILE) * TILE);
      const startY = Math.max(0, Math.floor((at.y - RADIUS) / TILE) * TILE);
      for (let y = startY; y < Math.min(height, at.y + RADIUS); y += TILE) {
        for (let x = startX; x < Math.min(width, at.x + RADIUS); x += TILE) {
          const dx = x + TILE / 2 - at.x;
          const dy = y + TILE / 2 - at.y;
          const distance = Math.hypot(dx, dy);
          if (distance >= RADIUS || distance < 1) continue;
          // Zero at the cursor and at the rim, so the patch blends into the image around it.
          const push = Math.sin((Math.PI * distance) / RADIUS) * PUSH * strength;
          const fromX = x - (dx / distance) * push;
          const fromY = y - (dy / distance) * push;
          context!.drawImage(
            image!,
            (fromX - left) / scale,
            (fromY - top) / scale,
            TILE / scale,
            TILE / scale,
            x,
            y,
            TILE,
            TILE,
          );
        }
      }
    }

    function tick() {
      at.x += (target.x - at.x) * 0.16;
      at.y += (target.y - at.y) * 0.16;
      strength += ((inside ? 1 : 0) - strength) * 0.1;
      if (!inside && strength < 0.01) {
        strength = 0;
        frame = 0;
        context!.clearRect(0, 0, width, height);
        return;
      }
      draw();
      const resting =
        inside &&
        strength > 0.99 &&
        Math.abs(target.x - at.x) + Math.abs(target.y - at.y) < 0.2;
      frame = resting ? 0 : requestAnimationFrame(tick);
    }

    function wake() {
      if (!frame) frame = requestAnimationFrame(tick);
    }
    function move(event: PointerEvent) {
      if (event.pointerType !== "mouse" || !allowed.matches || !image!.naturalWidth) return;
      const box = field!.getBoundingClientRect();
      target.x = event.clientX - box.left;
      target.y = event.clientY - box.top;
      if (strength === 0) Object.assign(at, target);
      inside = true;
      wake();
    }
    function leave() {
      if (!inside) return;
      inside = false;
      wake();
    }

    const observer = new ResizeObserver(() => {
      resize();
      if (strength > 0) wake();
    });
    observer.observe(field);
    field.addEventListener("pointermove", move);
    field.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      field.removeEventListener("pointermove", move);
      field.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <div className={styles.heroVisual}>
      <Image
        ref={imageRef}
        src="/landing/traceiq-signal-field.webp"
        alt=""
        fill
        priority
        sizes="(max-width: 1280px) 100vw, 1280px"
        unoptimized
        className={styles.heroImage}
      />
      <canvas ref={canvasRef} className={styles.heroCanvas} aria-hidden="true" />
      <div className={styles.signalLabels} aria-hidden="true">
        <span>Event</span>
        <span>Error</span>
        <span>Insight</span>
      </div>
    </div>
  );
}
