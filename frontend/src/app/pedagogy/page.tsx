"use client";

/**
 * Pedagogy: the learning design Akela implements, principle by principle,
 * with the mechanism behind each (SAC '27 paper, sections 4, 5.4 and 6.3).
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { IconArrowRight } from "@tabler/icons-react";
import { MarketingFooter, MarketingHeader, useHomeCtas } from "@/components/home/MarketingChrome";
import { Reveal } from "@/components/home/Reveal";
import {
  InquiryCycle,
  IterationLoop,
  ReplyFlow,
  ScaffoldLadder,
  SoloLadder,
} from "@/components/home/PedagogyVisuals";
import home from "../page.module.css";
import s from "./page.module.css";

const PRINCIPLES = [
  { id: "iterate", n: "01", name: "Iterative practice", theory: "Feedback as part of learning" },
  { id: "constrain", n: "02", name: "Constrained assistance", theory: "Help, never the answer" },
  { id: "scaffold", n: "03", name: "Adaptive scaffolding", theory: "Contingent support" },
  { id: "inquiry", n: "04", name: "Structured inquiry", theory: "Inquiry cycle · SOLO" },
  { id: "externalise", n: "05", name: "Externalised structure", theory: "Cognitive load theory" },
];

const TUTORS = [
  {
    principle: "Iterative practice",
    er: "Submit, get a verdict on every rubric check, revise. The tutor sees what improved or slipped since your last attempt.",
    sql: "Run, get a verdict in milliseconds, and an automatic Query Review on any wrong answer. Try again as often as you like.",
  },
  {
    principle: "Constrained assistance",
    er: "Never redraws your diagram. Ask for the answer and you get a checklist of what it must cover, plus questions.",
    sql: "Never writes the correct query, at any support level. Counterexamples and worked examples come from your own solved work.",
  },
  {
    principle: "Adaptive scaffolding",
    er: "A hint level from 1 to 4: it rises when you stall on the same issue and falls as you make progress.",
    sql: "A support level for every concept, from Full help to Independent: three successes step down, two misses step back up.",
  },
  {
    principle: "Structured inquiry",
    er: "Each turn is an inquiry phase: explanation for a definition, diagnosis for your diagram, reflection after a change.",
    sql: "Your reasoning is placed on the SOLO taxonomy, and the tutor phrases its help to reach one level higher.",
  },
  {
    principle: "Externalised structure",
    er: "Your evolving diagram stays on screen beside the tutor, saved as you go.",
    sql: "The schema, live tables and a diagram of your own query stay on screen while you write.",
  },
];

function Principle({
  id,
  n,
  eyebrow,
  title,
  body,
  children,
  tint,
}: {
  id: string;
  n: string;
  eyebrow: string;
  title: ReactNode;
  body: ReactNode;
  children: ReactNode;
  tint?: boolean;
}) {
  return (
    <section id={id} className={`${home.section} ${tint ? home.tint : ""}`}>
      <div className={home.inner}>
        <Reveal className={`${home.sectionHead} ${s.principleHead}`}>
          <span className={s.number} aria-hidden="true">
            {n}
          </span>
          <span className={home.eyebrow}>{eyebrow}</span>
          <h2>{title}</h2>
          <p>{body}</p>
        </Reveal>
        <Reveal delay={120}>{children}</Reveal>
      </div>
    </section>
  );
}

export default function Pedagogy() {
  const ctas = useHomeCtas();

  return (
    <div className={home.page}>
      <MarketingHeader />

      {/* ── Hero ── */}
      <section className={`${home.hero} ${s.hero}`}>
        <div className={home.heroGlow} aria-hidden="true" />
        <div className={home.heroCopy}>
          <span className={`${home.badge} ${home.rise}`}>
            <span className={home.badgeDot} />
            Pedagogy
          </span>
          <h1 className={home.rise} style={{ animationDelay: "80ms" }}>
            Built for learning,
            <br />
            <span>not for answers.</span>
          </h1>
          <p className={home.rise} style={{ animationDelay: "160ms" }}>
            Students learn databases by building and refining their own solutions. Every part of
            Akela, from the grading to the two AI tutors, is designed to keep the student doing that
            work, with help that adapts to how they are doing.
          </p>
        </div>
        <nav className={`${s.index} ${home.rise}`} style={{ animationDelay: "240ms" }} aria-label="Principles">
          {PRINCIPLES.map((p) => (
            <a key={p.id} href={`#${p.id}`}>
              <span>{p.n}</span>
              <b>{p.name}</b>
              <em>{p.theory}</em>
            </a>
          ))}
        </nav>
      </section>

      {/* ── 1 · Iterative practice ── */}
      <Principle
        id="iterate"
        n="01"
        tint
        eyebrow="Iterative practice and feedback"
        title="Feedback is where the next attempt starts."
        body="Feedback isn't the end of an exercise. Students attempt a problem, learn something about their current solution, and use it to try again, as many times as they need."
      >
        <IterationLoop />
      </Principle>

      {/* ── 2 · Constrained assistance ── */}
      <Principle
        id="constrain"
        n="02"
        eyebrow="Constrained assistance and student ownership"
        title="The tutors help. They never do the work."
        body="A model that can diagnose a mistake can also write the fix, and that can skip the learning the exercise is for. In Akela, not giving away the solution is a system rule, not just a line in a prompt."
      >
        <div className={s.split}>
          <div className={home.panel}>
            <div className={home.panelHead}>
              <h3>What the tutor will do</h3>
            </div>
            <ul className={s.checks}>
              <li>Explain a concept, in context</li>
              <li>Point to the part of your work that needs attention</li>
              <li>Ask questions that move your thinking forward</li>
              <li>Give increasingly specific hints when you&apos;re stuck</li>
              <li>Show a worked example, built from a problem you&apos;ve already solved</li>
            </ul>
          </div>
          <div className={home.panel}>
            <div className={home.panelHead}>
              <h3>What it won&apos;t do</h3>
            </div>
            <ul className={`${s.checks} ${s.crosses}`}>
              <li>Write the correct query, at any support level</li>
              <li>Draw or reconstruct your ER diagram</li>
            </ul>
            <div className={s.exchange}>
              <p className={s.ask}>Just give me the answer.</p>
              <p className={s.answer}>
                <b>Baloo</b>I can&apos;t draw it for you, but here&apos;s what it needs to cover: every
                order belongs to one customer, and a customer can place many orders. Does your
                diagram say both?
              </p>
            </div>
          </div>
        </div>
      </Principle>

      {/* ── 3 · Adaptive scaffolding ── */}
      <Principle
        id="scaffold"
        n="03"
        tint
        eyebrow="Adaptive scaffolding"
        title="Support that steps back as you get stronger."
        body="Akela keeps an explicit learner state, outside the chat. For SQL, every concept has its own support level. Help is withdrawn as students show consistent success and comes back when they struggle, so one slip never undoes progress."
      >
        <div className={home.panel}>
          <div className={home.panelHead}>
            <h3>Bagheera&apos;s four support levels, for one concept</h3>
            <p>Watch the level change as a student works through GROUP BY questions.</p>
          </div>
          <ScaffoldLadder />
        </div>
      </Principle>

      {/* ── 4 · Structured inquiry ── */}
      <Principle
        id="inquiry"
        n="04"
        eyebrow="Structured inquiry and reasoning"
        title="Questions that make students think it through."
        body="The tutors guide with questions, diagnosis and reflection, so students explain and refine their own understanding. Each tutor keeps an explicit record of where the student is, outside the chat itself."
      >
        <div className={home.panels}>
          <div className={home.panel}>
            <div className={home.panelHead}>
              <h3>Baloo follows the inquiry cycle</h3>
              <p>
                A definition calls for explanation, a question about your diagram calls for
                diagnosis, and a change you report calls for reflection. The hint level climbs when
                you stall and drops as you progress.
              </p>
            </div>
            <InquiryCycle />
          </div>
          <div className={home.panel}>
            <div className={home.panelHead}>
              <h3>Bagheera reads the structure of your reasoning</h3>
              <p>
                A background classifier places each message on the SOLO taxonomy. The tutor
                doesn&apos;t describe your level; it aims one level higher.
              </p>
            </div>
            <SoloLadder />
          </div>
        </div>
      </Principle>

      {/* ── 5 · Externalised structure ── */}
      <Principle
        id="externalise"
        n="05"
        tint
        eyebrow="Externalisation of problem structure"
        title="Keep the structure on screen, not in your head."
        body="Holding a schema, the data and the shape of a query in working memory leaves less room for the problem itself. Akela puts them where students can see them."
      >
        <div className={s.shots}>
          {[
            { src: "/home/workspace-run.png", title: "Question and schema beside the editor", alt: "SQL workspace with the question and table schema on the left of the editor", fit: "cover", at: "left top" },
            { src: "/home/query-diagram.png", title: "Your own query, drawn as a diagram", alt: "Query diagram of a correlated subquery, with tables, joins and the nested subquery", fit: "contain", at: "center" },
            { src: "/home/lab-replay.png", title: "The live database, after every query", alt: "Database tab listing the Students table's rows next to the query editor", fit: "cover", at: "right top" },
          ].map((c) => (
            <figure key={c.src} className={s.shot}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={c.src}
                alt={c.alt}
                loading="lazy"
                style={{ objectFit: c.fit as "cover" | "contain", objectPosition: c.at }}
              />
              <figcaption>{c.title}</figcaption>
            </figure>
          ))}
        </div>
      </Principle>

      {/* ── How a reply is built ── */}
      <section className={home.section}>
        <div className={home.inner}>
          <Reveal className={home.sectionHead}>
            <span className={home.eyebrow}>Putting it together</span>
            <h2>How every tutor reply is built.</h2>
            <p>
              The level of help and the way it&apos;s phrased are decided outside the language
              model, from the learner state, and the prompt is rebuilt from scratch for each reply.
            </p>
          </Reveal>
          <Reveal delay={120} className={home.panel}>
            <ReplyFlow />
          </Reveal>
        </div>
      </section>

      {/* ── Two tutors ── */}
      <section className={`${home.section} ${home.tint}`}>
        <div className={home.inner}>
          <Reveal className={home.sectionHead}>
            <span className={home.eyebrow}>One design, two tutors</span>
            <h2>The same principles, for design and for queries.</h2>
            <p>
              ER modelling and SQL need different reasoning and have different kinds of right
              answer, so each tutor applies the principles in its own way.
            </p>
          </Reveal>
          <Reveal delay={120}>
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th scope="col">Principle</th>
                    <th scope="col">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/home/mascot-baloo.png" alt="" width={24} height={24} /> Baloo · ER diagrams
                    </th>
                    <th scope="col">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/home/mascot-bagheera.png" alt="" width={24} height={24} /> Bagheera · SQL
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {TUTORS.map((r) => (
                    <tr key={r.principle}>
                      <th scope="row">{r.principle}</th>
                      <td>{r.er}</td>
                      <td>{r.sql}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className={home.final}>
        <Reveal className={`${home.finalInner} ${s.cta}`}>
          <div className={home.finalCopy}>
            <h2>See the principles at work.</h2>
            <p>Every tour on the home page shows one of them in the real product.</p>
            <div className={s.ctaRow}>
              {ctas && (
                <Link href={ctas.primary.href} className={home.btnLight}>
                  {ctas.primary.label}
                  <IconArrowRight size={18} stroke={2.2} />
                </Link>
              )}
              <Link href="/#questions" className={s.ctaGhost}>
                Explore the features
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <MarketingFooter />
    </div>
  );
}
