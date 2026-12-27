"use client";

/**
 * Animated explainers for the pedagogy page. Each one plays the mechanism the
 * platform actually implements (SAC '27 paper, sections 4, 5.4 and 6.3):
 *
 * - ScaffoldLadder: the SQL tutor's per-concept support levels — three
 *   consecutive successes step support down, two consecutive misses step it
 *   back up; mastery rises faster than it falls.
 * - SoloLadder: the tutor aims one SOLO level above the reasoning shown.
 * - InquiryCycle: the ER tutor's inquiry phase and 1–4 hint level, with the
 *   complete solution locked at every level.
 * - ReplyFlow: how each tutor reply is assembled, and the loop that feeds it.
 * - IterationLoop: attempt → feedback → revise.
 *
 * The tutor lines are illustrations of each level, not transcripts.
 */

import { usePrefersReducedMotion } from "./Showcase";
import { useInView, useLoopClock } from "./useInView";
import styles from "./PedagogyVisuals.module.css";

// ── Scaffolding ladder ───────────────────────────────────────────────────────
const LEVELS = [
  {
    name: "Full help",
    what: "Names the concept and points to the part to fix",
    says: "This is GROUP BY: each group gives one row per customer, so payment_date isn't tied to the MAX payment. Look at the second column you select.",
  },
  {
    name: "Guided",
    what: "A hint, plus a question to think about",
    says: "Hint: MAX picks a value, not a row. Which payment do you think that date comes from?",
  },
  {
    name: "Minimal",
    what: "Mostly guiding questions",
    says: "What does each row of your result stand for?",
  },
  {
    name: "Independent",
    what: "No hints, just prompts to check your own work",
    says: "How could you check your result against the example in the question?",
  },
];
// Attempts on one concept: ✓ ✓ ✓ → down · ✗ ✗ → up
const ATTEMPTS = [1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1];
const ATTEMPT_MS = 950;
const LADDER_LOOP = ATTEMPTS.length * ATTEMPT_MS + 3200;

function ladderState(n: number) {
  // Replays the rule over the first n attempts.
  let level = 0;
  let wins = 0;
  let misses = 0;
  let mastery = 0.1;
  let changed: "down" | "up" | null = null;
  for (let i = 0; i < n; i++) {
    changed = null;
    if (ATTEMPTS[i]) {
      wins++;
      misses = 0;
      mastery = Math.min(1, mastery + 0.075);
      if (wins === 3 && level < 3) {
        level++;
        wins = 0;
        changed = "down";
      }
    } else {
      misses++;
      wins = 0;
      mastery = Math.max(0, mastery - 0.05);
      if (misses === 2 && level > 0) {
        level--;
        misses = 0;
        changed = "up";
      }
    }
  }
  return { level, mastery, changed };
}

export function ScaffoldLadder() {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.35);
  const t = useLoopClock(inView && !reduced, LADDER_LOOP);
  const n = reduced ? ATTEMPTS.length : Math.min(ATTEMPTS.length, Math.floor(t / ATTEMPT_MS));
  const { level, mastery, changed } = ladderState(n);

  return (
    <div ref={ref} className={styles.ladder}>
      <div className={styles.attempts} aria-label="Attempts on one concept">
        <span className={styles.miniLabel}>Attempts on GROUP BY</span>
        <ol>
          {ATTEMPTS.map((ok, i) => (
            <li
              key={i}
              className={`${i < n ? styles.shown : ""} ${ok ? styles.ok : styles.miss}`}
              aria-hidden={i >= n}
            >
              {ok ? "✓" : "✕"}
            </li>
          ))}
        </ol>
        <span className={styles.rule}>
          <b>3 in a row</b> steps support down · <b>2 misses</b> step it back up
        </span>
        <div className={styles.mastery}>
          <span className={styles.miniLabel}>Mastery</span>
          <span className={styles.meter}>
            <span style={{ width: `${mastery * 100}%` }} />
          </span>
          <span className={styles.meterValue}>{Math.round(mastery * 100)}%</span>
        </div>
      </div>

      <ol className={styles.levels}>
        {LEVELS.map((l, i) => (
          <li key={l.name} className={i === level ? styles.levelOn : ""}>
            <span className={styles.levelName}>
              {l.name}
              {i === level && changed && (
                <em key={n} className={styles.changed}>
                  {changed === "down" ? "↓ less help" : "↑ more help"}
                </em>
              )}
            </span>
            <span className={styles.levelWhat}>{l.what}</span>
          </li>
        ))}
      </ol>

      <div className={styles.says} aria-live="polite">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/home/mascot-bagheera.png" alt="" width={36} height={36} />
        <p key={level}>
          <b>Bagheera · {LEVELS[level].name}</b>
          {LEVELS[level].says}
        </p>
      </div>
    </div>
  );
}

// ── SOLO ladder ──────────────────────────────────────────────────────────────
const SOLO = [
  { name: "Prestructural", student: "Misses the point of the question", tutor: "Helps them focus on one key idea" },
  { name: "Unistructural", student: "Gets one relevant idea right", tutor: "Helps them find a second idea that connects" },
  { name: "Multistructural", student: "Knows several ideas, but treats them separately", tutor: "Helps them see how the ideas work together" },
  { name: "Relational", student: "Understands how the ideas fit together", tutor: "Asks them to explain why it works" },
  { name: "Extended abstract", student: "Applies the idea beyond this question", tutor: "Challenges them with edge cases and other approaches" },
];
const SOLO_MS = 2600;

export function SoloLadder() {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.35);
  const t = useLoopClock(inView && !reduced, SOLO.length * SOLO_MS);
  const at = reduced ? 1 : Math.floor(t / SOLO_MS);
  const target = Math.min(SOLO.length - 1, at + 1);

  return (
    <div ref={ref} className={styles.solo}>
      <ol className={styles.stairs}>
        {SOLO.map((s, i) => (
          <li
            key={s.name}
            style={{ ["--step" as string]: i }}
            className={`${i === at ? styles.soloAt : ""} ${i === target && target !== at ? styles.soloTarget : ""}`}
          >
            <span className={styles.soloName}>{s.name}</span>
            <span className={styles.soloStudent}>{s.student}</span>
            {i === at && <span className={styles.tagAt}>Student is here</span>}
            {i === target && target !== at && <span className={styles.tagTarget}>Tutor aims here</span>}
          </li>
        ))}
      </ol>
      <p className={styles.soloSays} aria-live="polite">
        <b>So the tutor</b> {SOLO[at].tutor.charAt(0).toLowerCase() + SOLO[at].tutor.slice(1)}.
      </p>
    </div>
  );
}

// ── ER tutor: inquiry phase + hint level ─────────────────────────────────────
const PHASES = ["Explanation", "Diagnosis", "Reflection"] as const;
const HINTS = ["Questions", "Hints", "Concrete suggestions", "A worked example of one construct"];
const TURNS: { student: string; phase: number; hint: number; reply: string; lock?: boolean }[] = [
  { student: "What's a weak entity?", phase: 0, hint: 1, reply: "One that can't be identified by its own attributes alone. Which entity in your diagram depends on another to be identified?" },
  { student: "Is my Places relationship right?", phase: 1, hint: 1, reply: "Read it both ways: how many orders can one customer place? And how many customers place one order?" },
  { student: "I still don't get the cardinality.", phase: 1, hint: 2, reply: "Hint: put each answer on the side of the entity it's about. One customer, many orders…" },
  { student: "Still stuck on it.", phase: 1, hint: 3, reply: "Try marking the Order side N and the Customer side 1, then check it against the requirement." },
  { student: "Just give me the answer.", phase: 1, hint: 3, lock: true, reply: "I can't draw it for you, but here's what it must cover: every order has one customer; a customer can have many orders. Does yours say both?" },
  { student: "I changed Contains to M:N.", phase: 2, hint: 2, reply: "What made you change it? Does an order now hold several products, and a product sit in several orders?" },
];
const TURN_MS = 2600;

export function InquiryCycle() {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.35);
  const t = useLoopClock(inView && !reduced, TURNS.length * TURN_MS);
  const i = reduced ? 4 : Math.floor(t / TURN_MS) % TURNS.length;
  const turn = TURNS[i];

  return (
    <div ref={ref} className={styles.inquiry}>
      <div className={styles.chat} aria-live="polite">
        <p key={`s${i}`} className={styles.student}>
          {turn.student}
        </p>
        <p key={`r${i}`} className={styles.reply}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/home/mascot-baloo.png" alt="" width={22} height={22} />
          <span>{turn.reply}</span>
        </p>
      </div>

      <div className={styles.state}>
        <span className={styles.miniLabel}>Inquiry phase</span>
        <ol className={styles.phases}>
          {PHASES.map((p, k) => (
            <li key={p} className={k === turn.phase ? styles.phaseOn : ""}>
              {p}
            </li>
          ))}
        </ol>
        <span className={styles.miniLabel}>Hint level</span>
        <ol className={styles.hints}>
          {HINTS.map((h, k) => (
            <li key={h} className={k + 1 <= turn.hint ? (k + 1 === turn.hint ? styles.hintOn : styles.hintPast) : ""}>
              <span>{k + 1}</span>
              {h}
            </li>
          ))}
          <li className={`${styles.locked} ${turn.lock ? styles.lockFlash : ""}`}>
            <span>🔒</span>A complete solution: never
          </li>
        </ol>
        <span className={styles.hidden}>Neither is shown to the student. Both are kept between turns.</span>
      </div>
    </div>
  );
}

// ── How a reply is built ─────────────────────────────────────────────────────
const INPUTS = [
  { name: "The task", detail: "Question, schema, your query and its result" },
  { name: "Support level", detail: "For the concept involved" },
  { name: "SOLO instruction", detail: "Only when the classifier is confident" },
  { name: "Guardrails", detail: "No complete solution, at any level" },
];
const LOOP = ["Your next attempt", "Graded", "Learner profile updated", "New support level"];

export function ReplyFlow() {
  return (
    <div className={styles.flow}>
      <div className={styles.flowTop}>
        <ul className={styles.inputs}>
          {INPUTS.map((x, i) => (
            <li key={x.name} style={{ ["--i" as string]: i }}>
              <b>{x.name}</b>
              <span>{x.detail}</span>
            </li>
          ))}
        </ul>
        <span className={styles.arrow} aria-hidden="true" />
        <div className={`${styles.box} ${styles.boxPrompt}`}>
          <b>System prompt</b>
          <span>Rebuilt for every reply, so nothing hides in a long chat</span>
        </div>
        <span className={styles.arrow} aria-hidden="true" />
        <div className={styles.box}>
          <b>Language model</b>
          <span>Streams the reply</span>
        </div>
        <span className={styles.arrow} aria-hidden="true" />
        <div className={`${styles.box} ${styles.boxReply}`}>
          <b>Tutor reply</b>
          <span>Help at the right level</span>
        </div>
      </div>
      <div className={styles.flowLoop}>
        <span className={styles.loopLabel}>Then, in the background</span>
        <ol>
          {LOOP.map((x, i) => (
            <li key={x} style={{ ["--i" as string]: i }}>
              {x}
            </li>
          ))}
        </ol>
        <span className={styles.loopBack}>↺ feeds the next reply</span>
      </div>
    </div>
  );
}

// ── Attempt → feedback → revise ──────────────────────────────────────────────
const CYCLE = [
  { name: "Attempt", detail: "Write the query or draw the diagram" },
  { name: "Feedback", detail: "A verdict, a review, a rubric check" },
  { name: "Revise", detail: "Use it to make the next attempt" },
];

export function IterationLoop() {
  return (
    <ol className={styles.iterate}>
      {CYCLE.map((c, i) => (
        <li key={c.name} style={{ ["--i" as string]: i }}>
          <span className={styles.iterNum}>{i + 1}</span>
          <b>{c.name}</b>
          <span>{c.detail}</span>
        </li>
      ))}
    </ol>
  );
}
