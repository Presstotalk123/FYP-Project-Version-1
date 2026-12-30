"use client";

/**
 * The hero: three short demos in turn — writing and running a query, drawing
 * an ER diagram, and the mastery skill tree. Each plays once, then the next
 * takes over; the tabs jump straight to one.
 *
 * Wide screens stack all three in one grid cell, so the hero is always as tall
 * as the tallest and the page never jumps; the hidden ones are paused. A slide
 * restarts from the beginning each time it comes back (its key changes).
 * Narrow screens show just the chosen one and don't advance on their own, so
 * the page only changes height when someone taps a tab.
 */

import { useCallback, useEffect, useState } from "react";
import { usePrefersReducedMotion, Showcase } from "./Showcase";
import { ErdStudio } from "./ErdStudio";
import { MasteryTree } from "./MasteryTree";
import { useInView } from "./useInView";
import { workspaceScenes, workspaceSteps } from "./showcases";
import styles from "./HeroRotator.module.css";

// The hero is a quick overview: its demos play at twice the speed of the full
// tours further down the page.
const SPEED = 2;

const SLIDES = [
  { id: "sql", label: "Write and run queries", ms: 11800 },
  { id: "erd", label: "Draw ER diagrams", ms: 16300 },
  { id: "progress", label: "Track your progress", ms: 14300 },
] as const;

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1001px)");
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return wide;
}

export function HeroRotator() {
  const reduced = usePrefersReducedMotion();
  const wide = useWide();
  const [ref, inView] = useInView<HTMLDivElement>(0.3);
  const [active, setActive] = useState(0);
  // How many times each slide has been started. Only the incoming slide's count
  // changes, so it remounts and starts over while the outgoing one fades out as is.
  const [starts, setStarts] = useState<number[]>(() => SLIDES.map(() => 0));
  const auto = wide && !reduced;
  const run = starts[active];

  const go = useCallback((i: number) => {
    setActive(i);
    setStarts((s) => s.map((n, k) => (k === i ? n + 1 : n)));
  }, []);

  useEffect(() => {
    if (!auto || !inView) return;
    const id = setTimeout(() => go((active + 1) % SLIDES.length), SLIDES[active].ms / SPEED);
    return () => clearTimeout(id);
  }, [auto, inView, active, run, go]);

  const slide = (i: number) => {
    const on = i === active;
    const paused = !on;
    const key = `${SLIDES[i].id}-${starts[i]}`;
    switch (SLIDES[i].id) {
      case "sql":
        return <Showcase key={key} scenes={workspaceScenes} steps={workspaceSteps} layout="caption" label="Writing and running a query" paused={paused} speed={SPEED} />;
      case "erd":
        return <ErdStudio key={key} fill captions={false} paused={paused} speed={SPEED} />;
      case "progress":
        return (
          <div key={key} className={styles.window}>
            <div className={styles.chrome} aria-hidden="true">
              <span className={styles.dots}>
                <i />
                <i />
                <i />
              </span>
              <span className={styles.address}>akela/student/analytics</span>
              <span className={styles.spacer} />
            </div>
            <div className={styles.treeBody}>
              <MasteryTree paused={paused} speed={SPEED} />
            </div>
          </div>
        );
    }
  };

  return (
    <div ref={ref} className={styles.rotator}>
      <div className={styles.tabs} role="tablist" aria-label="Demos">
        {SLIDES.map((s, i) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            id={`hero-tab-${s.id}`}
            aria-selected={i === active}
            aria-controls={`hero-panel-${s.id}`}
            className={`${styles.tab} ${i === active ? styles.tabOn : ""}`}
            onClick={() => go(i)}
          >
            <span className={styles.tabNum}>{i + 1}</span>
            {s.label}
            {i === active && auto && (
              <span
                key={run}
                className={styles.tabBar}
                style={{ animationDuration: `${s.ms / SPEED}ms`, animationPlayState: inView ? "running" : "paused" }}
                aria-hidden="true"
              />
            )}
          </button>
        ))}
      </div>

      <div className={styles.stage}>
        {SLIDES.map((s, i) =>
          wide || i === active ? (
            <div
              key={s.id}
              id={`hero-panel-${s.id}`}
              role="tabpanel"
              aria-labelledby={`hero-tab-${s.id}`}
              aria-hidden={i !== active}
              className={`${styles.slide} ${i === active ? styles.slideOn : ""}`}
            >
              {slide(i)}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
