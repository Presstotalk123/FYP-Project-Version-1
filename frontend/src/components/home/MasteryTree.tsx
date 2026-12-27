"use client";

/**
 * A semester on the mastery map, played week by week. Concepts and their
 * prerequisite edges are the real ones (backend concept_taxonomy_seed.py),
 * grouped into four clusters; band colours are the ones the student's own
 * map uses (components/lad/ConceptGraph.tsx). The progress itself is an
 * illustration, not a real student's.
 */

import { usePrefersReducedMotion } from "./Showcase";
import { useInView, useLoopClock } from "./useInView";
import styles from "./Progress.module.css";

const BANDS = [
  { label: "Not started", fill: "#e5e7eb" },
  { label: "Novice", fill: "#fca5a5" },
  { label: "Developing", fill: "#fcd34d" },
  { label: "Proficient", fill: "#86efac" },
  { label: "Mastered", fill: "#34d399" },
];
const NOW = "#2563eb"; // "Practising now": the student's own colour in the app's peer comparison

const WEEKS = 8;
const WEEK_MS = 1300;
const HOLD_MS = 2600;
const LOOP_MS = (WEEKS + 1) * WEEK_MS + HOLD_MS;

const NODE_W = 150;
const NODE_H = 38;
const COL = [0, 185, 370];

type Node = { id: string; label: string; col: number; y: number; weeks: number[] };
type Cluster = { name: string; nodes: Node[]; edges: [string, string][] };

// weeks[i] = band at the end of week i + 1
const CLUSTERS: Cluster[] = [
  {
    name: "Filtering",
    nodes: [
      { id: "where", label: "WHERE clause", col: 0, y: 70, weeks: [2, 3, 4, 4, 4, 4, 4, 4] },
      { id: "cmp", label: "Comparison operators", col: 2, y: 8, weeks: [1, 2, 3, 4, 4, 4, 4, 4] },
      { id: "logic", label: "Logical operators", col: 2, y: 70, weeks: [0, 1, 2, 3, 4, 4, 4, 4] },
      { id: "null", label: "NULL handling", col: 2, y: 132, weeks: [0, 0, 1, 1, 2, 3, 3, 4] },
    ],
    edges: [["where", "cmp"], ["where", "logic"], ["where", "null"]],
  },
  {
    name: "Joins",
    nodes: [
      { id: "inner", label: "INNER JOIN", col: 0, y: 70, weeks: [0, 1, 2, 3, 4, 4, 4, 4] },
      { id: "left", label: "LEFT JOIN", col: 2, y: 8, weeks: [0, 0, 1, 2, 3, 4, 4, 4] },
      { id: "self", label: "Self join", col: 2, y: 70, weeks: [0, 0, 0, 1, 1, 2, 3, 3] },
      { id: "multi", label: "Multi-table join", col: 2, y: 132, weeks: [0, 0, 0, 1, 2, 3, 3, 4] },
    ],
    edges: [["inner", "left"], ["inner", "self"], ["inner", "multi"]],
  },
  {
    name: "Aggregation",
    nodes: [
      { id: "agg", label: "Aggregate functions", col: 0, y: 70, weeks: [0, 0, 1, 2, 3, 4, 4, 4] },
      { id: "group", label: "GROUP BY", col: 1, y: 22, weeks: [0, 0, 1, 2, 3, 3, 4, 4] },
      { id: "having", label: "HAVING clause", col: 2, y: 22, weeks: [0, 0, 0, 1, 2, 3, 3, 4] },
      { id: "window", label: "Window functions", col: 1, y: 118, weeks: [0, 0, 0, 0, 1, 1, 2, 3] },
    ],
    edges: [["agg", "group"], ["group", "having"], ["agg", "window"]],
  },
  {
    name: "Subqueries",
    nodes: [
      { id: "scalar", label: "Scalar subquery", col: 0, y: 70, weeks: [0, 0, 0, 1, 2, 3, 4, 4] },
      { id: "inwhere", label: "Subquery in WHERE", col: 2, y: 8, weeks: [0, 0, 0, 0, 1, 2, 3, 4] },
      { id: "corr", label: "Correlated subquery", col: 2, y: 70, weeks: [0, 0, 0, 0, 0, 1, 1, 2] },
      { id: "cte", label: "Common table expr.", col: 2, y: 132, weeks: [0, 0, 0, 0, 0, 1, 2, 3] },
    ],
    edges: [["scalar", "inwhere"], ["scalar", "corr"], ["scalar", "cte"]],
  },
];

// The concept being practised each week.
const PRACTISING = ["where", "logic", "inner", "group", "scalar", "inwhere", "window", "corr"];
const ALL = CLUSTERS.flatMap((c) => c.nodes);

/** Phone layout: the same cluster as an indented list, prerequisites above what they unlock. */
function TreeList({ cluster, band, now }: { cluster: Cluster; band: (n: Node) => number; now: string | null }) {
  const byId = Object.fromEntries(cluster.nodes.map((n) => [n.id, n]));
  const kids = (id: string) => cluster.edges.filter(([a]) => a === id).map(([, b]) => byId[b]);
  const root = cluster.nodes.find((n) => !cluster.edges.some(([, b]) => b === n.id))!;
  const item = (n: Node) => (
    <li key={n.id}>
      <span
        className={`${styles.chip} ${now === n.id ? styles.chipNow : ""}`}
        style={{ background: BANDS[band(n)].fill, outlineColor: NOW }}
      >
        {n.label}
        <span className={styles.srOnly}>
          {`: ${BANDS[band(n)].label}${now === n.id ? ", practising now" : ""}`}
        </span>
      </span>
      {kids(n.id).length > 0 && <ul>{kids(n.id).map(item)}</ul>}
    </li>
  );
  return (
    <ul className={styles.treeList} aria-label={cluster.name}>
      {item(root)}
    </ul>
  );
}

export function MasteryTree({ paused = false, speed = 1 }: { paused?: boolean; speed?: number }) {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.35);
  const t = useLoopClock(inView && !reduced && !paused, LOOP_MS, 100, speed);

  // Week 0 is the start of the semester; reduced motion shows the end.
  const week = reduced ? WEEKS : Math.min(WEEKS, Math.floor(t / WEEK_MS));
  const band = (n: Node) => (week === 0 ? 0 : n.weeks[week - 1]);
  const now = week === 0 || week > WEEKS ? null : PRACTISING[week - 1];
  const mastered = ALL.filter((n) => band(n) === 4).length;

  return (
    <div ref={ref} className={styles.tree}>
      <div className={styles.treeHead}>
        <div className={styles.weekBox} aria-live="polite">
          <span className={styles.weekLabel}>{week === 0 ? "Start of semester" : `Week ${week}`}</span>
          <span className={styles.weekTrack} aria-hidden="true">
            <span className={styles.weekFill} style={{ width: `${(week / WEEKS) * 100}%` }} />
          </span>
        </div>
        <span className={styles.mastered}>
          <b>{mastered}</b> of {ALL.length} concepts mastered
        </span>
      </div>

      <div className={styles.clusters}>
        {CLUSTERS.map((c) => {
          const pos = Object.fromEntries(c.nodes.map((n) => [n.id, n]));
          return (
            <figure key={c.name} className={styles.cluster}>
              <figcaption>{c.name}</figcaption>
              <svg
                viewBox="0 0 520 178"
                role="img"
                aria-label={`${c.name}: ${c.nodes.map((n) => `${n.label} ${BANDS[band(n)].label}`).join(", ")}`}
              >
                {c.edges.map(([a, b]) => {
                  const from = pos[a];
                  const to = pos[b];
                  const x1 = COL[from.col] + NODE_W;
                  const y1 = from.y + NODE_H / 2;
                  const x2 = COL[to.col];
                  const y2 = to.y + NODE_H / 2;
                  const mid = (x1 + x2) / 2;
                  const active = now === b;
                  return (
                    <path
                      key={a + b}
                      d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 - 6} ${y2}`}
                      className={`${styles.edge} ${active ? styles.edgeNow : ""}`}
                    />
                  );
                })}
                {c.nodes.map((n) => {
                  const isNow = now === n.id;
                  return (
                    <g key={n.id} transform={`translate(${COL[n.col]} ${n.y})`}>
                      {isNow && (
                        <rect
                          x={-5}
                          y={-5}
                          width={NODE_W + 10}
                          height={NODE_H + 10}
                          rx={13}
                          className={styles.nowRing}
                          stroke={NOW}
                        />
                      )}
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={9}
                        className={styles.node}
                        style={{ fill: BANDS[band(n)].fill }}
                      />
                      <text x={NODE_W / 2} y={NODE_H / 2 + 5} className={styles.nodeText}>
                        {n.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <TreeList cluster={c} band={band} now={now} />
            </figure>
          );
        })}
      </div>

      <ul className={styles.legend} aria-label="Legend">
        {BANDS.map((b) => (
          <li key={b.label}>
            <span className={styles.swatch} style={{ background: b.fill }} />
            {b.label}
          </li>
        ))}
        <li>
          <span className={styles.swatchRing} style={{ borderColor: NOW }} />
          Practising now
        </li>
      </ul>
    </div>
  );
}
