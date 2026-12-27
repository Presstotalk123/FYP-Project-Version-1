"use client";

/**
 * One lab template, a private copy for every student — what the backend does
 * in utils/lab_db_manager.py (create_lab_template, then copy_template_to_session
 * per student). Copies fly out to each sandbox; one student empties a table,
 * resets, and gets a fresh copy while everyone else's is untouched.
 *
 * Table sizes are the real Lab 5 template's (Students 7, Courses 6,
 * Enrollments 16). Names are made up.
 */

import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "./Showcase";
import { useInView, useLoopClock } from "./useInView";
import styles from "./Sandboxes.module.css";

const STUDENTS = ["Tan Wei Ling", "Hafiz Rahman", "Priya Nair", "Lim Jun Hao", "Chloe Ng", "Arjun Menon"];
const BREAKER = 2; // Priya

const LAUNCH = 500;
const STAGGER = 180;
const FLIGHT = 800;
const EDIT_AT = 3600;
const RESET_AT = 5600;
const LOOP = 9400;
const arrive = (i: number) => LAUNCH + i * STAGGER + FLIGHT;

type Box = { left: number; top: number; w: number; h: number };
type Layout = { origin: [number, number]; template: Box; boxes: Box[]; entry: (b: Box) => [number, number] };

// Positions are percentages of the stage.
const WIDE: Layout = {
  origin: [31, 50],
  template: { left: 3, top: 16, w: 28, h: 68 },
  boxes: [0, 1, 2].flatMap((r) => [0, 1].map((c) => ({ left: 56 + c * 22.5, top: 5 + r * 31.5, w: 20.5, h: 27 }))),
  entry: (b) => [b.left, b.top + b.h / 2],
};
const NARROW: Layout = {
  origin: [50, 30],
  template: { left: 6, top: 2, w: 88, h: 28 },
  boxes: [0, 1, 2].flatMap((r) => [0, 1].map((c) => ({ left: 6 + c * 45, top: 41 + r * 20, w: 43, h: 17 }))),
  entry: (b) => [b.left + b.w / 2, b.top],
};

const STEPS = [
  { at: 0, text: "Staff set up the lab's database once" },
  { at: LAUNCH, text: "Each student gets their own copy" },
  { at: EDIT_AT, text: "Students can reset their copy at any time without affecting anyone else" },
];

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

export function Sandboxes() {
  const reduced = usePrefersReducedMotion();
  const narrow = useNarrow();
  const L = narrow ? NARROW : WIDE;
  const [ref, inView] = useInView<HTMLDivElement>(0.4);
  const tick = useLoopClock(inView && !reduced, LOOP);
  // Reduced motion: every sandbox ready, nothing moving.
  const t = reduced ? LOOP - 1 : tick;

  const edited = t >= EDIT_AT && t < RESET_AT + FLIGHT;
  const step = STEPS.reduce((acc, s, i) => (t >= s.at ? i : acc), 0);

  const status = (i: number) => {
    if (i === BREAKER && edited) return t >= RESET_AT ? "resetting" : "modified";
    return t >= arrive(i) ? "ready" : "waiting";
  };

  // A chip is "out" (at its sandbox) between launch and arrival + a beat.
  const chip = (i: number, launchAt: number) => {
    const out = t >= launchAt;
    const gone = t >= launchAt + FLIGHT + 150;
    const [x, y] = out ? L.entry(L.boxes[i]) : L.origin;
    return { left: `${x}%`, top: `${y}%`, opacity: out && !gone ? 1 : 0 };
  };

  return (
    <div ref={ref} className={styles.wrap}>
      <div className={`${styles.stage} ${narrow ? styles.narrow : ""}`} role="img" aria-label="A lab's template database is copied into a private sandbox for each of six students; one student empties a table and resets, getting a fresh copy while the others are unaffected.">
        <svg className={styles.wires} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {L.boxes.map((b, i) => {
            const [x1, y1] = L.origin;
            const [x2, y2] = L.entry(b);
            const d = narrow
              ? `M${x1} ${y1} C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`
              : `M${x1} ${y1} C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
            const lit = t >= LAUNCH + i * STAGGER && t < arrive(i) + 400;
            return <path key={i} d={d} className={`${styles.wire} ${lit ? styles.wireLit : ""}`} />;
          })}
        </svg>

        <div
          className={styles.template}
          style={{ left: `${L.template.left}%`, top: `${L.template.top}%`, width: `${L.template.w}%`, height: `${L.template.h}%` }}
        >
          <span className={styles.kicker}>Lab template</span>
          <span className={styles.file}>
            <DbIcon /> lab_5_template.db
          </span>
          <ul className={styles.tables}>
            <li>
              Students <b>7 rows</b>
            </li>
            <li>
              Courses <b>6 rows</b>
            </li>
            <li>
              Enrollments <b>16 rows</b>
            </li>
          </ul>
        </div>

        {L.boxes.map((b, i) => {
          const s = status(i);
          const emptied = i === BREAKER && s === "modified";
          return (
            <div
              key={STUDENTS[i]}
              className={`${styles.box} ${styles[s]}`}
              style={{ left: `${b.left}%`, top: `${b.top}%`, width: `${b.w}%`, height: `${b.h}%` }}
            >
              <span className={styles.who}>{STUDENTS[i]}</span>
              <span className={styles.state}>
                <i />
                {s === "waiting" ? "Waiting" : s === "ready" ? "Ready" : s === "modified" ? "Modified" : "Resetting…"}
              </span>
              <span className={styles.detail}>
                {emptied ? (
                  <code>DELETE FROM Enrollments;</code>
                ) : (
                  <>Enrollments {s === "waiting" ? "—" : "16 rows"}</>
                )}
              </span>
              {i === BREAKER && (
                <span className={`${styles.reset} ${t >= RESET_AT - 500 && t < RESET_AT + 300 ? styles.resetPress : ""}`}>
                  Reset
                </span>
              )}
            </div>
          );
        })}

        {L.boxes.map((_, i) => (
          <span key={`c${i}`} className={styles.chip} style={chip(i, LAUNCH + i * STAGGER)} aria-hidden="true">
            <DbIcon />
          </span>
        ))}
        <span className={styles.chip} style={chip(BREAKER, RESET_AT)} aria-hidden="true">
          <DbIcon />
        </span>
      </div>

      <ol className={styles.captions}>
        {STEPS.map((s, i) => (
          <li key={s.text} className={i === step ? styles.captionOn : ""}>
            <span>{i + 1}</span>
            {s.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

function DbIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className={styles.dbIcon}>
      <ellipse cx="12" cy="5.5" rx="7.5" ry="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M4.5 5.5v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6M4.5 11.5v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
