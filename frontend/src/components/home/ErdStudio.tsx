"use client";

/**
 * The ER diagram workspace, recreated and animated: a draw.io-style editor
 * with the Entity Relation shapes (the library Akela loads into draw.io,
 * public/er-shapes.xml), autosave, Submit, and the right panel's Ask Baloo
 * and Rubric tabs with the real grade summary ("earned / total points",
 * Passed / Partial / Failed — utils/er-rubric-results.ts).
 *
 * The cursor's path is resolved from the elements' own boxes every frame, so
 * it lands on the right shape at any width. Phones get a vertical diagram and
 * no cursor (the shapes panel is hidden there).
 */

import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "./Showcase";
import { useInView } from "./useInView";
import styles from "./ErdStudio.module.css";

const LOOP = 17000;
const FADE_OUT = 16300;

type Kind = "entity" | "rel" | "attr";
type N = { id: string; kind: Kind; label: string; at: number; key?: boolean; wide: [number, number]; tall: [number, number] };

const NODES: N[] = [
  { id: "customer", kind: "entity", label: "Customer", at: 1500, wide: [80, 230], tall: [180, 70] },
  { id: "order", kind: "entity", label: "Order", at: 2900, wide: [370, 230], tall: [180, 330] },
  { id: "product", kind: "entity", label: "Product", at: 4300, wide: [670, 230], tall: [180, 590] },
  { id: "places", kind: "rel", label: "Places", at: 5600, wide: [225, 230], tall: [180, 200] },
  { id: "contains", kind: "rel", label: "Contains", at: 6900, wide: [520, 230], tall: [180, 460] },
  { id: "customer_id", kind: "attr", label: "customer_id", key: true, at: 7500, wide: [80, 115], tall: [60, 70] },
  { id: "name", kind: "attr", label: "name", at: 7640, wide: [58, 345], tall: [300, 40] },
  { id: "email", kind: "attr", label: "email", at: 7780, wide: [150, 372], tall: [300, 102] },
  { id: "order_id", kind: "attr", label: "order_id", key: true, at: 7920, wide: [370, 115], tall: [60, 330] },
  { id: "order_date", kind: "attr", label: "order_date", at: 8060, wide: [370, 345], tall: [300, 330] },
  { id: "quantity", kind: "attr", label: "quantity", at: 8200, wide: [520, 345], tall: [300, 460] },
  { id: "product_id", kind: "attr", label: "product_id", key: true, at: 8340, wide: [670, 115], tall: [60, 590] },
  { id: "price", kind: "attr", label: "price", at: 8480, wide: [670, 345], tall: [300, 590] },
];
const OWNER: Record<string, string> = {
  customer_id: "customer", name: "customer", email: "customer", order_id: "order", order_date: "order",
  quantity: "contains", product_id: "product", price: "product",
};
// Entity ↔ relationship links, with the cardinality at the entity end.
const LINKS: { a: string; b: string; at: number; card: string }[] = [
  { a: "customer", b: "places", at: 8700, card: "1" },
  { a: "order", b: "places", at: 8850, card: "N" },
  { a: "order", b: "contains", at: 9000, card: "M" },
  { a: "product", b: "contains", at: 9150, card: "N" },
];
const SIZE: Record<Kind, [number, number]> = { entity: [124, 46], rel: [100, 60], attr: [104, 36] };

// Drags out of the shapes panel: pick up, drop on the node.
const DRAGS: { pick: number; drop: number; shape: "entity" | "rel" }[] = [
  { pick: 800, drop: 1500, shape: "entity" },
  { pick: 2200, drop: 2900, shape: "entity" },
  { pick: 3600, drop: 4300, shape: "entity" },
  { pick: 5000, drop: 5600, shape: "rel" },
  { pick: 6300, drop: 6900, shape: "rel" },
];
const CURSOR: { at: number; to: string }[] = [
  { at: 0, to: "canvas" }, { at: 300, to: "canvas" },
  { at: 800, to: "thumb-entity" }, { at: 1500, to: "customer" }, { at: 1700, to: "customer" },
  { at: 2200, to: "thumb-entity" }, { at: 2900, to: "order" }, { at: 3100, to: "order" },
  { at: 3600, to: "thumb-entity" }, { at: 4300, to: "product" }, { at: 4500, to: "product" },
  { at: 5000, to: "thumb-rel" }, { at: 5600, to: "places" }, { at: 5800, to: "places" },
  { at: 6300, to: "thumb-rel" }, { at: 6900, to: "contains" }, { at: 9800, to: "contains" },
  { at: 10500, to: "submit" }, { at: 11200, to: "submit" },
];
const CURSOR_HIDE = 11200;
const CLICK = 10600;
const SAVING: [number, number] = [9300, 9900];
const CHECKING: [number, number] = [10700, 12000];
const RUBRIC_AT = 12000;
const RUBRIC = [
  { status: "pass", text: "Entities: Customer, Order, Product" },
  { status: "pass", text: "Every entity has a primary key" },
  { status: "pass", text: "Places: one customer, many orders" },
  { status: "partial", text: "Contains: check the cardinality on the Product side" },
  { status: "fail", text: "Order is missing its total_amount attribute" },
] as const;
const ITEM_AT = (i: number) => RUBRIC_AT + 200 + i * 350;
const RING_AT = ITEM_AT(3);

const STEPS = [
  { at: 0, text: "Draw your diagram using the built-in ER shapes" },
  { at: 9300, text: "Your work saves automatically" },
  { at: 10600, text: "Submit it to get a rubric grade and feedback from Baloo" },
];

const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

type ErdStudioProps = {
  /** Hold the animation still. */
  paused?: boolean;
  /** Stretch to the parent's height, the diagram centred (hero). */
  fill?: boolean;
  /** The step captions under the window. */
  captions?: boolean;
  /** Playback speed; 2 plays it twice as fast. */
  speed?: number;
};

export function ErdStudio({ paused = false, fill = false, captions = true, speed = 1 }: ErdStudioProps = {}) {
  const reduced = usePrefersReducedMotion();
  const narrow = useNarrow();
  const layout = narrow ? "tall" : "wide";
  const [ref, inView] = useInView<HTMLDivElement>(0.4);

  // React renders state on a 100ms tick; the cursor and dragged ghost move every frame.
  const [t, setT] = useState(0);
  const clock = useRef(0);
  const cursorRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!inView || reduced || paused) return;
    let raf = 0;
    let last = performance.now();
    let lastTick = 0;
    const find = (key: string) =>
      stageRef.current?.querySelector<Element>(`[data-key="${key}"]`) ?? null;
    const frame = (now: number) => {
      clock.current = (clock.current + Math.min(now - last, 64) * speed) % LOOP;
      last = now;
      const c = clock.current;
      if (Math.floor(c / 100) !== lastTick) {
        lastTick = Math.floor(c / 100);
        setT(c);
      }
      const stage = stageRef.current?.getBoundingClientRect();
      const cur = cursorRef.current;
      const ghost = ghostRef.current;
      const thumb = find("thumb-entity")?.getBoundingClientRect();
      // No shapes panel on screen (phones): no cursor.
      if (stage && cur && ghost && thumb && thumb.width > 0) {
        const at = (key: string) => {
          const r = find(key)?.getBoundingClientRect();
          return r ? [r.left + r.width / 2 - stage.left, r.top + r.height / 2 - stage.top] : [0, 0];
        };
        let i = CURSOR.length - 1;
        while (i > 0 && c < CURSOR[i].at) i--;
        const a = CURSOR[i];
        const b = CURSOR[Math.min(i + 1, CURSOR.length - 1)];
        const p = b.at === a.at ? 1 : ease(Math.min(1, (c - a.at) / (b.at - a.at)));
        const [ax, ay] = at(a.to);
        const [bx, by] = at(b.to);
        const x = ax + (bx - ax) * p;
        const y = ay + (by - ay) * p;
        const visible = c < CURSOR_HIDE;
        cur.style.opacity = visible ? "1" : "0";
        cur.style.transform = `translate(${x}px, ${y}px) scale(${Math.abs(c - CLICK) < 90 ? 0.85 : 1})`;
        const drag = DRAGS.find((d) => c >= d.pick && c < d.drop);
        ghost.style.opacity = drag ? "0.75" : "0";
        if (drag) {
          ghost.dataset.shape = drag.shape;
          ghost.style.translate = `${x}px ${y}px`;
        }
      } else if (cur && ghost) {
        cur.style.opacity = "0";
        ghost.style.opacity = "0";
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [inView, reduced, paused, speed]);

  // Reduced motion: the finished, graded diagram.
  const now = reduced ? FADE_OUT - 1 : t;
  const on = (at: number) => now >= at;
  const typed = (label: string, at: number) => label.slice(0, Math.max(0, Math.floor((now - at - 50) / 55)));

  const pos = Object.fromEntries(NODES.map((n) => [n.id, n[layout]]));
  const view = narrow ? "0 0 360 640" : "0 0 750 460";
  const saving = now >= SAVING[0] && now < SAVING[1];
  const checking = now >= CHECKING[0] && now < CHECKING[1];
  const rubricOn = on(RUBRIC_AT);
  const earned = rubricOn ? Math.min(8, Math.floor(((now - RUBRIC_AT) / 800) * 8)) : 0;
  const counts = RUBRIC.reduce(
    (acc, r, i) => (on(ITEM_AT(i)) ? { ...acc, [r.status]: acc[r.status] + 1 } : acc),
    { pass: 0, partial: 0, fail: 0 } as Record<"pass" | "partial" | "fail", number>,
  );
  const step = STEPS.reduce((acc, s, i) => (now >= s.at ? i : acc), 0);
  const [cx, cy] = pos.contains;

  return (
    <div ref={ref} className={`${styles.wrap} ${fill ? styles.fill : ""}`}>
      <div className={styles.window}>
        <div className={styles.chrome} aria-hidden="true">
          <span className={styles.dots}>
            <i />
            <i />
            <i />
          </span>
          <span className={styles.address}>akela/er-diagram/12</span>
          <span className={styles.dotsSpacer} />
        </div>

        <div
          ref={stageRef}
          className={styles.app}
          style={{ opacity: now >= FADE_OUT ? 0 : 1 }}
          role="img"
          aria-label="The ER diagram workspace: entities, relationships and attributes are dragged in from the Entity Relation shapes to draw a Customer–Order–Product diagram. It autosaves; on Submit, Baloo grades it against the rubric at 8 of 10 points and points to the Contains relationship's cardinality."
        >
          <div className={styles.toolbar}>
            <span className={styles.menu}>
              <span>Diagram</span>
              <span className={styles.menuOn}>Shapes</span>
              <span>Format</span>
            </span>
            <span className={styles.save}>
              {saving ? "Saving…" : on(SAVING[1]) ? "Saved 2:41 pm" : "Saved on this device"}
            </span>
            <span data-key="submit" className={`${styles.submit} ${Math.abs(now - CLICK) < 200 ? styles.submitPress : ""}`}>
              {checking ? "Grading…" : "Submit"}
            </span>
          </div>

          <aside className={styles.shapes} aria-hidden="true">
            <span className={styles.shapesTitle}>Shapes</span>
            <span className={styles.search}>Type / to search</span>
            <span className={styles.group}>▾ Entity Relation</span>
            <div className={styles.thumbs}>
              <span data-key="thumb-entity" className={styles.tEntity}>Entity</span>
              <span className={`${styles.tEntity} ${styles.tWeak}`}>Weak</span>
              <span data-key="thumb-rel" className={styles.tRel}>
                <i />
              </span>
              <span className={styles.tAttr}>Attribute</span>
              <span className={`${styles.tAttr} ${styles.tKey}`}>Key</span>
              <span className={styles.tRel}>
                <i className={styles.tRelDouble} />
              </span>
            </div>
          </aside>

          <div data-key="canvas" className={styles.canvas}>
            <svg viewBox={view} className={styles.diagram} aria-hidden="true">
              {NODES.filter((n) => n.kind === "attr").map((n) => {
                const [x1, y1] = pos[n.id];
                const [x2, y2] = pos[OWNER[n.id]];
                return (
                  <line
                    key={`l-${n.id}`}
                    x1={x1} y1={y1} x2={x2} y2={y2}
                    pathLength={1}
                    className={`${styles.wire} ${on(n.at + 120) ? styles.wireOn : ""}`}
                  />
                );
              })}
              {LINKS.map((l) => {
                const [x1, y1] = pos[l.a];
                const [x2, y2] = pos[l.b];
                // Links are axis-aligned: put the cardinality in the gap between the
                // entity's edge and the diamond's, nudged off the line.
                const vertical = x1 === x2;
                const axis = vertical ? 1 : 0;
                const dir = Math.sign(vertical ? y2 - y1 : x2 - x1);
                const from = (vertical ? y1 : x1) + dir * (SIZE.entity[axis] / 2);
                const to = (vertical ? y2 : x2) - dir * (SIZE.rel[axis] / 2);
                const mid = (from + to) / 2;
                const lx = vertical ? x1 + 12 : mid;
                const ly = vertical ? mid + 5 : y1 - 10;
                return (
                  <g key={`k-${l.a}-${l.b}`}>
                    <line
                      x1={x1} y1={y1} x2={x2} y2={y2}
                      pathLength={1}
                      className={`${styles.wire} ${styles.link} ${on(l.at) ? styles.wireOn : ""}`}
                    />
                    <text x={lx} y={ly} className={`${styles.card} ${on(l.at + 400) ? styles.show : ""}`}>
                      {l.card}
                    </text>
                  </g>
                );
              })}
              {NODES.map((n) => {
                const [x, y] = pos[n.id];
                const [w, h] = SIZE[n.kind];
                const label = n.kind === "attr" ? n.label : typed(n.label, n.at);
                return (
                  <g key={n.id} data-key={n.id} transform={`translate(${x} ${y})`}>
                    <g className={`${styles.node} ${on(n.at) ? styles.show : ""}`}>
                      {n.kind === "entity" && <rect x={-w / 2} y={-h / 2} width={w} height={h} className={styles.entity} />}
                      {n.kind === "rel" && (
                        <polygon points={`0,${-h / 2} ${w / 2},0 0,${h / 2} ${-w / 2},0`} className={styles.rel} />
                      )}
                      {n.kind === "attr" && <ellipse rx={w / 2} ry={h / 2} className={styles.attr} />}
                      <text y={5} className={`${styles.label} ${n.key ? styles.keyLabel : ""}`}>
                        {label}
                      </text>
                    </g>
                  </g>
                );
              })}
              <rect
                x={cx - 56}
                y={cy - 40}
                width={112}
                height={80}
                rx={14}
                className={`${styles.ring} ${on(RING_AT) ? styles.show : ""}`}
              />
            </svg>
          </div>

          <section className={styles.panel} aria-hidden="true">
            <div className={styles.tabs}>
              <span className={rubricOn ? "" : styles.tabOn}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/home/mascot-baloo.png" alt="" width={16} height={16} /> Ask Baloo
              </span>
              {rubricOn && <span className={`${styles.tabOn} ${styles.tabNew}`}>Rubric</span>}
            </div>

            {!rubricOn ? (
              <div className={styles.chat}>
                <p className={styles.msg}>
                  <b>Baloo</b>
                  Draw your ER diagram, then press Submit. I&apos;ll check it against the question&apos;s rubric.
                </p>
                {checking && (
                  <p className={styles.msg}>
                    <b>Baloo</b>
                    <span className={styles.typing}>
                      Checking your diagram <i />
                      <i />
                      <i />
                    </span>
                  </p>
                )}
              </div>
            ) : (
              <div className={styles.rubric}>
                <div className={styles.summary}>
                  <span className={styles.summaryTitle}>Latest submission summary</span>
                  <span className={styles.points}>
                    <b>{earned}</b> / 10 points
                  </span>
                  <span className={styles.badges}>
                    <span className={styles.bPass}>Passed: {counts.pass}</span>
                    <span className={styles.bPartial}>Partial: {counts.partial}</span>
                    <span className={styles.bFail}>Failed: {counts.fail}</span>
                  </span>
                </div>
                <ul className={styles.items}>
                  {RUBRIC.map((r, i) => (
                    <li key={r.text} className={`${styles[r.status]} ${on(ITEM_AT(i)) ? styles.show : ""}`}>
                      <i>{r.status === "pass" ? "✓" : r.status === "partial" ? "!" : "✕"}</i>
                      {r.text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div ref={ghostRef} className={styles.ghost} aria-hidden="true" />
          <div ref={cursorRef} className={styles.cursor} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/home/cursor.png" alt="" />
          </div>
        </div>
      </div>

      {captions && (
        <ol className={styles.captions}>
          {STEPS.map((s, i) => (
            <li key={s.text} className={i === step ? styles.captionOn : ""}>
              <span>{i + 1}</span>
              {s.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
