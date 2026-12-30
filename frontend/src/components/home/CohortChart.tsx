"use client";

/**
 * "You vs your class", per concept — the comparison the student's My Learning
 * page draws (components/lad/PeerBenchmarkPanel.tsx), as a bullet chart: the
 * student's mastery is the bar, the anonymised class average a tick on the
 * same track. Bars grow in each time the chart comes into view.
 *
 * Example data, labelled as such on the page.
 */

import { useState } from "react";
import { usePrefersReducedMotion } from "./Showcase";
import { useInView } from "./useInView";
import styles from "./Progress.module.css";

const YOU = "#8458b3";
const CLASS = "#c98516"; // validated against #8458b3 on white: CVD ΔE 27, contrast ≥ 3:1

const ROWS = [
  { concept: "WHERE clause", you: 92, cls: 81 },
  { concept: "INNER JOIN", you: 84, cls: 72 },
  { concept: "GROUP BY", you: 76, cls: 68 },
  { concept: "LEFT JOIN", you: 58, cls: 63 },
  { concept: "Subquery in WHERE", you: 41, cls: 55 },
  { concept: "Window functions", you: 22, cls: 34 },
];

export function CohortChart() {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.4);
  const [hover, setHover] = useState<number | null>(null);
  const grown = inView || reduced;

  return (
    <div ref={ref} className={styles.chart}>
      <div className={styles.chartHead}>
        <ul className={styles.chartLegend} aria-label="Legend">
          <li>
            <span className={styles.keyBar} style={{ background: YOU }} />
            You
          </li>
          <li>
            <span className={styles.keyTick} style={{ background: CLASS }} />
            Class average
          </li>
        </ul>
        <span className={styles.example}>Example data</span>
      </div>

      <div className={styles.plot} aria-hidden="true">
        <div className={styles.grid}>
          {[0, 25, 50, 75, 100].map((v) => (
            <span key={v} style={{ left: `${v}%` }} />
          ))}
        </div>
        {ROWS.map((r, i) => (
          <div
            key={r.concept}
            className={`${styles.row} ${hover === i ? styles.rowHover : ""}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className={styles.rowLabel}>{r.concept}</span>
            <div className={styles.track}>
              <span
                className={styles.bar}
                style={{
                  width: grown ? `${r.you}%` : "0%",
                  background: YOU,
                  transitionDelay: grown ? `${i * 90}ms` : "0ms",
                }}
              />
              <span
                className={styles.tick}
                style={{
                  left: grown ? `${r.cls}%` : "0%",
                  background: CLASS,
                  opacity: grown ? 1 : 0,
                  transitionDelay: grown ? `${i * 90 + 250}ms` : "0ms",
                }}
              />
              {hover === i && (
                <span className={styles.tooltip} style={{ left: `${Math.max(r.you, r.cls)}%` }}>
                  <b>{r.concept}</b>
                  <span>
                    <i style={{ background: YOU }} /> You {r.you}%
                  </span>
                  <span>
                    <i style={{ background: CLASS }} /> Class {r.cls}%
                  </span>
                </span>
              )}
            </div>
            <span
              className={styles.rowValue}
              style={{ opacity: grown ? 1 : 0, transitionDelay: grown ? `${i * 90 + 300}ms` : "0ms" }}
            >
              {r.you}%
            </span>
          </div>
        ))}
        <div className={styles.axis}>
          {[0, 25, 50, 75, 100].map((v) => (
            <span key={v} style={{ left: `${v}%` }}>
              {v}%
            </span>
          ))}
        </div>
      </div>

      {/* Clipped by a div: a table's cells ignore its own 1px box and widen the page. */}
      <div className={styles.srOnly}>
        <table>
          <caption>Mastery by concept, you compared with your class average (example data)</caption>
          <thead>
            <tr>
              <th>Concept</th>
              <th>You</th>
              <th>Class average</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.concept}>
                <td>{r.concept}</td>
                <td>{r.you}%</td>
                <td>{r.cls}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
