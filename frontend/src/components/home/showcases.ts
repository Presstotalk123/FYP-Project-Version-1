/**
 * Scripts for the home page's animated screenshot tours (see Showcase.tsx).
 *
 * Positions are in each screenshot's `space` — for the 2400 × 1350 captures
 * that is 2000 × 1125, the size they were measured at. Times are ms from the
 * start of the scene. Covers use the exact colour behind them (#1e1e1e for
 * the Monaco editor, #fff for panels) so they are invisible until they lift.
 *
 * Features are pointed out with a spotlight, not a zoom. The few zooms left
 * are on 2× captures and are clamped to a panel or image edge, so the frame
 * never shows half a card.
 */

import type { Scene, Step } from "./Showcase";

const EDITOR = "#1e1e1e";
const PANEL = "#ffffff";
const WIDE = { w: 2000, h: 1125 };
const full = (at: number, w: number, h: number) => ({ at, x: w / 2, y: h / 2, zoom: 1 });

// ── Hero: write a query, run it, get graded ──────────────────────────────────
export const workspaceScenes: Scene[] = [
  {
    src: "/home/workspace-run.png",
    alt: "SQL workspace: the question on the left, a LEFT JOIN query in the editor, and a Correct verdict with the result rows on the right",
    width: 2400,
    height: 1350,
    space: WIDE,
    path: "/student/workspace",
    duration: 11800,
    cam: [
      full(0, 2000, 1125),
      full(700, 2000, 1125),
      // Left edge on the editor's left edge, top edge on the page's.
      { at: 1500, x: 1118, y: 281, zoom: 2 },
      { at: 5700, x: 1118, y: 281, zoom: 2 },
      // Right edge on the page's, top edge on the results panel's.
      { at: 6500, x: 1700, y: 431, zoom: 2 },
      { at: 8800, x: 1700, y: 431, zoom: 2 },
      full(9800, 2000, 1125),
    ],
    covers: [
      { x: 696, y: 214, w: 222, h: 26, color: EDITOR, typeFrom: 1600, typeTo: 2700, chars: 22 },
      { x: 696, y: 239, w: 560, h: 26, color: EDITOR, typeFrom: 2900, typeTo: 4700, chars: 57 },
      { x: 1300, y: 166, w: 94, h: 34, color: PANEL, hideAt: 5600 },
      { x: 1414, y: 240, w: 586, h: 560, color: PANEL, hideAt: 5650 },
      { x: 1425, y: 14, w: 575, h: 80, color: PANEL, hideAt: 5750 },
    ],
    cursor: {
      show: 4700,
      hide: 6300,
      path: [
        { at: 4700, x: 1150, y: 430 },
        { at: 5300, x: 712, y: 186 },
      ],
    },
    clicks: [{ at: 5350, x: 704, y: 182 }],
  },
];
export const workspaceSteps: Step[] = [
  { at: 0, title: "Write your query in a real SQL editor" },
  { at: 4700, title: "Run it against the question's database" },
  { at: 5600, title: "See whether it's correct, along with the result rows" },
];

// ── Question bank ────────────────────────────────────────────────────────────
export const questionScenes: Scene[] = [
  {
    src: "/home/question-bank.png",
    alt: "Questions page: SQL and ER diagram question cards with difficulty tags and Completed ticks, a search box and a difficulty filter",
    width: 2400,
    height: 1350,
    space: WIDE,
    path: "/student",
    duration: 8800,
    cam: [full(0, 2000, 1125)],
    highlights: [
      { x: 30, y: 106, w: 238, h: 210, from: 500, to: 2500 },
      { x: 288, y: 228, w: 804, h: 64, from: 2700, to: 4900 },
      { x: 1006, y: 512, w: 128, h: 34, from: 5100, to: 6500, radius: 17, dim: false },
      { x: 1565, y: 681, w: 128, h: 34, from: 5600, to: 7000, radius: 17, dim: false },
      { x: 465, y: 821, w: 126, h: 34, from: 6100, to: 7500, radius: 17, dim: false },
    ],
    cursor: {
      show: 3000,
      hide: 5000,
      path: [
        { at: 3000, x: 700, y: 500 },
        { at: 3500, x: 430, y: 266 },
        { at: 3900, x: 430, y: 266 },
        { at: 4400, x: 760, y: 266 },
      ],
    },
    clicks: [
      { at: 3550, x: 420, y: 260 },
      { at: 4450, x: 750, y: 259 },
    ],
  },
];
export const questionSteps: Step[] = [
  { at: 0, title: "SQL and ER diagram questions in one bank", body: "Sorted into categories, each SQL question tagged with the concepts it tests." },
  { at: 2700, title: "Filter by difficulty or search", body: "Find the next question at the right level in a couple of clicks." },
  { at: 5000, title: "See which questions you've completed", body: "Solved questions are marked as completed." },
];

// ── Bagheera, the SQL tutor ──────────────────────────────────────────────────
export const tutorScenes: Scene[] = [
  {
    src: "/home/bagheera-chat.png",
    alt: "Ask Bagheera: the student's inner-join query in the editor and Bagheera's reply explaining why rows are missing, with a hint toward a left join and no code",
    width: 1680,
    height: 1170,
    path: "/student/workspace",
    duration: 12200,
    cam: [full(0, 1680, 1170)],
    highlights: [
      { x: 84, y: 86, w: 440, h: 86, from: 600, to: 1900 },
      { x: 514, y: 26, w: 294, h: 44, from: 1900, to: 3000, radius: 22 },
      { x: 958, y: 1088, w: 684, h: 62, from: 3100, to: 6300, radius: 12 },
      { x: 956, y: 202, w: 580, h: 754, from: 6900, to: 9300, radius: 14 },
      { x: 983, y: 1012, w: 356, h: 42, from: 9500, to: 11300 },
    ],
    covers: [
      { x: 975, y: 1100, w: 320, h: 40, color: PANEL, typeFrom: 3600, typeTo: 5400, chars: 30 },
      { x: 952, y: 165, w: 692, h: 900, color: PANEL, hideAt: 6500 },
    ],
    cursor: {
      show: 5500,
      hide: 7000,
      path: [
        { at: 5500, x: 1350, y: 980 },
        { at: 6100, x: 1572, y: 1118 },
      ],
    },
    clicks: [{ at: 6200, x: 1570, y: 1117 }],
  },
];
export const tutorSteps: Step[] = [
  { at: 0, title: "Bagheera sees the query you're working on", body: "There's no need to copy and paste anything: the tutor already has your query and the question." },
  { at: 3000, title: "Ask a question about your query", body: "For example, why a row is missing or what a clause does." },
  { at: 6900, title: "Get an explanation and a hint", body: "It explains what went wrong and suggests a next step, and can point you to a similar question you've already solved." },
];

// ── Query diagram ────────────────────────────────────────────────────────────
export const diagramScenes: Scene[] = [
  {
    src: "/home/query-diagram.png",
    alt: "Query diagram of a correlated subquery: Employee and Department tables joined, with the subquery and its MAX aggregation shown as a nested group",
    width: 1207,
    height: 323,
    path: "/student/workspace · Diagram",
    duration: 10500,
    cam: [full(0, 1207, 323)],
    highlights: [
      { x: 842, y: 4, w: 262, h: 170, from: 500, to: 3300 },
      { x: 2, y: 8, w: 726, h: 164, from: 3500, to: 6300, radius: 14 },
      { x: 236, y: 189, w: 258, h: 26, from: 6500, to: 8100, radius: 6 },
      { x: 728, y: 271, w: 254, h: 26, from: 8100, to: 9700, radius: 6 },
    ],
  },
];
export const diagramSteps: Step[] = [
  { at: 0, title: "Write any query, even a correlated subquery" },
  { at: 3500, title: "The subquery is drawn as its own group" },
  { at: 6500, title: "Each join condition becomes a line between tables" },
];

// ── SQL & Graph Labs, and staff replay ───────────────────────────────────────
// The lab query, one cover per editor line: [characters, y].
const labLines: [number, number][] = [
  [6, 36], [27, 48], [18, 60], [11, 73], [18, 85],
  [15, 97], [34, 110], [14, 122], [32, 134], [20, 147],
];
let typed = 4300;
const labCovers = labLines.map(([chars, y]) => {
  const span = chars * 10;
  const cover = { x: 410, y, w: chars * 5.1 + 6, h: 12.4, color: EDITOR, typeFrom: typed, typeTo: typed + span, chars };
  typed += span + 60;
  return cover;
});

export const labScenes: Scene[] = [
  {
    src: "/home/sql-lab.png",
    alt: "SQL Lab workspace: ordered tasks on the left, a multi-table JOIN in the editor, and the query history with run times on the right",
    width: 1217,
    height: 456,
    path: "/student/labs/5/workspace",
    duration: 10800,
    cam: [full(0, 1217, 456)],
    highlights: [
      { x: 8, y: 32, w: 350, h: 418, from: 500, to: 3700 },
      { x: 370, y: 6, w: 488, h: 446, from: 3900, to: 7300 },
      { x: 862, y: 30, w: 352, h: 422, from: 7500, to: 9900 },
    ],
    covers: labCovers,
  },
  {
    src: "/home/lab-replay.png",
    alt: "Lab session replay: a staff member steps through a student's queries in order, with the database tables shown after each step",
    width: 1172,
    height: 453,
    // The capture's own page colour, so the letterbox against the lab frame is invisible.
    bg: "#f8fafc",
    path: "/admin/labs/5/review",
    duration: 8400,
    cam: [full(0, 1172, 453)],
    highlights: [
      { x: 16, y: 66, w: 326, h: 30, from: 500, to: 2500, radius: 8 },
      { x: 10, y: 168, w: 322, h: 116, from: 2700, to: 4500 },
      { x: 842, y: 28, w: 324, h: 262, from: 4700, to: 7500 },
    ],
    covers: [
      { x: 392, y: 36, w: 180, h: 52, color: EDITOR, hideAt: 2150 },
      { x: 852, y: 92, w: 300, h: 192, color: PANEL, hideAt: 2200 },
    ],
    cursor: {
      show: 1300,
      hide: 2900,
      path: [
        { at: 1300, x: 300, y: 200 },
        { at: 1900, x: 182, y: 84 },
      ],
    },
    clicks: [{ at: 2000, x: 178, y: 80 }],
  },
];
export const labSteps: Step[] = [
  { scene: 0, at: 0, title: "Work through ordered lab tasks" },
  { scene: 0, at: 3900, title: "Query your own private database", body: "Change it freely, reset it any time." },
  { scene: 0, at: 7500, title: "Every run is kept in your history" },
  { scene: 1, at: 0, title: "Staff replay a session, query by query" },
  { scene: 1, at: 4700, title: "See the database exactly as the student left it" },
];

// ── Assessments ──────────────────────────────────────────────────────────────
export const assessmentScenes: Scene[] = [
  {
    src: "/home/assessment-create.png",
    alt: "Create Assessment form: title, a 60-minute time limit, an optional password and the anti-cheat switch turned on",
    width: 2400,
    height: 1350,
    space: WIDE,
    path: "/admin/assessments/new",
    duration: 7200,
    cam: [full(0, 2000, 1125)],
    highlights: [
      { x: 52, y: 272, w: 1896, h: 54, from: 1100, to: 3000, radius: 8 },
      { x: 52, y: 504, w: 1896, h: 52, from: 3100, to: 4000, radius: 8 },
      { x: 46, y: 676, w: 1240, h: 58, from: 4200, to: 6300 },
    ],
    covers: [
      { x: 70, y: 285, w: 216, h: 30, color: PANEL, typeFrom: 1400, typeTo: 2800, chars: 23 },
      { x: 70, y: 515, w: 32, h: 30, color: PANEL, typeFrom: 3300, typeTo: 3600, chars: 2 },
      { x: 54, y: 680, w: 52, h: 30, color: "#dee2e6", hideAt: 5050, radius: 15 },
    ],
    cursor: {
      show: 4300,
      hide: 5800,
      path: [
        { at: 4300, x: 600, y: 560 },
        { at: 4900, x: 84, y: 698 },
      ],
    },
    clicks: [{ at: 4950, x: 80, y: 695 }],
  },
  {
    src: "/home/assessment-pool.png",
    alt: "Timing Gateway with a window for class group SDAA, and three SQL questions picked from the content pool and weighted 34, 33 and 33 per cent",
    width: 2400,
    height: 1350,
    space: WIDE,
    path: "/admin/assessments/new",
    duration: 9000,
    cam: [full(0, 2000, 1125)],
    highlights: [
      { x: 58, y: 202, w: 1886, h: 108, from: 500, to: 2700 },
      { x: 1792, y: 548, w: 100, h: 196, from: 5800, to: 8000, radius: 8 },
    ],
    covers: [
      { x: 86, y: 257, w: 62, h: 28, color: PANEL, typeFrom: 1000, typeTo: 1500, chars: 4 },
      { x: 1033, y: 541, w: 910, h: 60, color: PANEL, hideAt: 3550 },
      { x: 1033, y: 611, w: 910, h: 60, color: PANEL, hideAt: 4350 },
      { x: 1033, y: 681, w: 910, h: 60, color: PANEL, hideAt: 5150 },
      { x: 1775, y: 436, w: 172, h: 32, color: PANEL, hideAt: 5200 },
    ],
    cursor: {
      show: 2900,
      hide: 6000,
      path: [
        { at: 2900, x: 700, y: 900 },
        { at: 3400, x: 946, y: 616 },
        { at: 3700, x: 946, y: 616 },
        { at: 4200, x: 946, y: 701 },
        { at: 4500, x: 946, y: 701 },
        { at: 5000, x: 946, y: 829 },
      ],
    },
    clicks: [
      { at: 3450, x: 943, y: 612 },
      { at: 4250, x: 943, y: 697 },
      { at: 5050, x: 943, y: 825 },
    ],
  },
  {
    src: "/home/anti-cheat.png",
    alt: "Anti-cheat mode: a full-screen lock asking the student to return to fullscreen, and a warning that leaving the window has been flagged",
    width: 1299,
    height: 615,
    bg: "#8c8c8c",
    path: "/student/assessments",
    duration: 7000,
    cam: [full(0, 1299, 615)],
    highlights: [
      { x: 492, y: 230, w: 316, h: 154, from: 800, to: 3200 },
      { x: 988, y: 6, w: 304, h: 64, from: 3600, to: 6000, radius: 8 },
    ],
    covers: [
      { x: 492, y: 230, w: 316, h: 154, color: "#8c8c8c", hideAt: 500 },
      { x: 988, y: 6, w: 306, h: 64, color: "#8c8c8c", hideAt: 3400 },
    ],
  },
];
export const assessmentSteps: Step[] = [
  { scene: 0, at: 0, title: "Set up a timed assessment", body: "Title, time limit and an optional passcode." },
  { scene: 0, at: 4200, title: "Turn on anti-cheat with one switch", body: "Copying out and pasting in are blocked." },
  { scene: 1, at: 0, title: "Give each tutorial group its own window", body: "It opens and closes on schedule; no one has to press Start." },
  { scene: 1, at: 2900, title: "Pick questions from the pool and weight them" },
  { scene: 2, at: 0, title: "Leaving fullscreen locks the screen", body: "The attempt is flagged for staff to review." },
];

// ── Staff analytics ──────────────────────────────────────────────────────────
export const analyticsScenes: Scene[] = [
  {
    src: "/home/class-overview.png",
    alt: "SQL Class Overview: share of attempted questions never completed, per concept, weakest first",
    width: 1276,
    height: 756,
    path: "/admin/sql-analytics",
    duration: 7200,
    cam: [full(0, 1276, 756)],
    highlights: [
      { x: 28, y: 284, w: 1244, h: 47, from: 500, to: 3300, radius: 6 },
      { x: 1086, y: 242, w: 186, h: 510, from: 3500, to: 6300, radius: 8 },
    ],
  },
  {
    src: "/home/question-analytics.png",
    alt: "Question Analytics for Combine Two Tables: students attempted, mean queries to correct, AI chatbot use, and a per-student table with names masked",
    width: 1276,
    height: 756,
    path: "/admin/sql-analytics/combine-two-tables",
    duration: 7200,
    cam: [full(0, 1276, 756)],
    highlights: [
      { x: 24, y: 180, w: 1248, h: 110, from: 500, to: 3100, radius: 12 },
      { x: 28, y: 336, w: 262, h: 416, from: 3400, to: 6300, radius: 8 },
    ],
    covers: [
      { x: 44, y: 206, w: 44, h: 28, color: PANEL, hideAt: 900 },
      { x: 555, y: 206, w: 38, h: 28, color: PANEL, hideAt: 1200 },
      { x: 1065, y: 206, w: 22, h: 28, color: PANEL, hideAt: 1500 },
    ],
  },
];
export const analyticsSteps: Step[] = [
  { scene: 0, at: 0, title: "See where the whole class struggles", body: "Every SQL concept, weakest first." },
  { scene: 0, at: 3500, title: "Know how many students each gap affects" },
  { scene: 1, at: 0, title: "Drill into any question", body: "Attempts, queries to a correct answer and AI use." },
  { scene: 1, at: 3400, title: "Follow each student's attempts and AI use" },
];
