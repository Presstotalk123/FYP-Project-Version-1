"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  IconArrowRight,
  IconBulb,
  IconClockHour4,
} from "@tabler/icons-react";
import { MarketingFooter, MarketingHeader, useHomeCtas } from "@/components/home/MarketingChrome";
import { Showcase } from "@/components/home/Showcase";
import { Reveal } from "@/components/home/Reveal";
import { MasteryTree } from "@/components/home/MasteryTree";
import { CohortChart } from "@/components/home/CohortChart";
import { Sandboxes } from "@/components/home/Sandboxes";
import { ErdStudio } from "@/components/home/ErdStudio";
import {
  analyticsScenes,
  analyticsSteps,
  assessmentScenes,
  assessmentSteps,
  diagramScenes,
  diagramSteps,
  labScenes,
  labSteps,
  questionScenes,
  questionSteps,
  tutorScenes,
  tutorSteps,
  workspaceScenes,
  workspaceSteps,
} from "@/components/home/showcases";
import s from "./page.module.css";

const STATS = [
  { value: "600+", label: "users" },
  { value: "NTU", label: "Used by the College of Computing and Data Science" },
  { value: "240+", label: "practice questions" },
  { value: "1,000s", label: "of staff hours saved by automated assessment and tutoring" },
];

function Section({
  id,
  eyebrow,
  title,
  body,
  children,
  tone = "plain",
}: {
  id?: string;
  eyebrow: string;
  title: ReactNode;
  body: ReactNode;
  children: ReactNode;
  tone?: "plain" | "tint";
}) {
  return (
    <section id={id} className={`${s.section} ${tone === "tint" ? s.tint : ""}`}>
      <div className={s.inner}>
        <Reveal className={s.sectionHead}>
          <span className={s.eyebrow}>{eyebrow}</span>
          <h2>{title}</h2>
          <p>{body}</p>
        </Reveal>
        <Reveal delay={120}>{children}</Reveal>
      </div>
    </section>
  );
}

export default function Home() {
  const ctas = useHomeCtas();

  return (
    <div className={s.page}>
      <MarketingHeader />

      {/* ── Hero ── */}
      <section className={s.hero}>
        <div className={s.heroGlow} aria-hidden="true" />
        <div className={s.heroCopy}>
          <span className={`${s.badge} ${s.rise}`}>
            <span className={s.badgeDot} />
            SQL, ER diagrams and graph databases
          </span>
          <h1 className={s.rise} style={{ animationDelay: "80ms" }}>
            Write the query.
            <br />
            <span>Understand the reason.</span>
          </h1>
          <p className={s.rise} style={{ animationDelay: "160ms" }}>
            Akela is where you practise SQL and database design with an AI tutor
            that explains your mistakes and points to the next step — without
            handing you the answer.
          </p>
          <div className={`${s.heroActions} ${s.rise}`} style={{ animationDelay: "240ms" }}>
            {ctas ? (
              <>
                <Link href={ctas.primary.href} className={s.btnPrimary}>
                  {ctas.primary.label}
                  <IconArrowRight size={18} stroke={2.2} />
                </Link>
                <Link href={ctas.secondary.href} className={s.btnGhost}>
                  {ctas.secondary.label}
                </Link>
              </>
            ) : (
              <span className={s.btnPrimary} style={{ opacity: 0.6 }}>
                Loading…
              </span>
            )}
          </div>
        </div>
        <div className={`${s.heroShot} ${s.rise}`} style={{ animationDelay: "320ms" }}>
          <Showcase
            scenes={workspaceScenes}
            steps={workspaceSteps}
            layout="caption"
            label="The SQL workspace"
          />
        </div>
      </section>

      {/* ── Proof ── */}
      <section className={s.stats} aria-label="Akela in numbers">
        <div className={s.statsGrid}>
          {STATS.map((st, i) => (
            <Reveal key={st.value} delay={i * 80} className={s.stat}>
              <span className={s.statValue}>{st.value}</span>
              <span className={s.statLabel}>{st.label}</span>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Question bank ── */}
      <Section
        tone="tint"
        id="questions"
        eyebrow="Practice"
        title="A question for every concept."
        body="Work from the basics of SELECT to window functions and correlated subqueries, at your own pace and in any order."
      >
        <Showcase scenes={questionScenes} steps={questionSteps} layout="below" label="The question bank" />
      </Section>

      {/* ── Bagheera ── */}
      <Section
        id="tutor"
        eyebrow="Bagheera, the SQL tutor"
        title={
          <>
            Help when you&apos;re stuck.
            <br />
            Never the answer.
          </>
        }
        body="Bagheera adapts how much it says to how you're doing, from a gentle nudge to a full explanation. The tools it uses are built to move you forward without doing the work for you."
      >
        <Showcase scenes={tutorScenes} steps={tutorSteps} layout="below" maxWidth={960} label="Asking Bagheera" />
        <div className={s.assist}>
          <Reveal className={s.assistCard}>
            <div className={s.assistHead}>
              <span className={s.assistIcon}>
                <IconBulb size={18} />
              </span>
              <h3>Query Review</h3>
            </div>
            <p>Every wrong answer gets a review that points to the exact part of your query.</p>
            <div className={s.mini}>
              <pre className={s.code}>
                {"SELECT product_id, price\nFROM Products\nORDER BY price ASC, "}
                <mark>product_name DESC</mark>;
              </pre>
              <div className={s.review}>
                <b>Review this part of your query</b>
                <span>DESC reverses the A–Z tie-breaker on name.</span>
              </div>
            </div>
          </Reveal>
          <Reveal className={s.assistCard} delay={100}>
            <div className={s.assistHead}>
              <span className={s.assistIcon}>
                <IconBulb size={18} />
              </span>
              <h3>Counterexample</h3>
            </div>
            <p>Shows you a row of data where your query goes wrong, tested on the real database.</p>
            <div className={s.mini}>
              <span className={s.miniLabel}>What if we add this row?</span>
              <pre className={s.code}>{"INSERT INTO Person (id, email)\nVALUES (4, NULL);"}</pre>
              <div className={s.compare}>
                <div>
                  <span className={s.bad}>Your query</span>
                  <code>NULL</code>
                  <code>a@b.com</code>
                </div>
                <div>
                  <span className={s.good}>Expected</span>
                  <code>a@b.com</code>
                </div>
              </div>
            </div>
          </Reveal>
          <Reveal className={s.assistCard} delay={200}>
            <div className={s.assistHead}>
              <span className={s.assistIcon}>
                <IconBulb size={18} />
              </span>
              <h3>Worked example</h3>
            </div>
            <p>Builds on a question you&apos;ve already solved, in your own SQL.</p>
            <div className={s.mini}>
              <span className={s.miniText}>
                <b>Bagheera:</b> you already solved a similar one. Your solution was:
              </span>
              <pre className={s.code}>
                {"SELECT actor_id, director_id\nFROM ActorDirector\nGROUP BY actor_id, director_id\nHAVING COUNT(*) >= 3;"}
              </pre>
            </div>
          </Reveal>
        </div>
      </Section>

      {/* ── Query diagram ── */}
      <Section
        tone="tint"
        eyebrow="Visualise"
        title="See what your query is really doing."
        body="Every query can be drawn as a diagram of its tables, joins and subqueries, so you can see which rows meet which."
      >
        <Showcase scenes={diagramScenes} steps={diagramSteps} layout="below" label="The query diagram" />
      </Section>

      {/* ── ER diagrams ── */}
      <Section
        id="erd"
        eyebrow="Baloo, the ER diagram tutor"
        title="Design the database in draw.io. Baloo checks the design."
        body="ER questions open a full draw.io editor with the Entity Relation shapes already loaded. Your diagram saves as you go, and when you submit, Baloo grades it against the question's rubric and points to what to fix."
      >
        <ErdStudio />
      </Section>

      {/* ── Progress ── */}
      <Section
        tone="tint"
        id="progress"
        eyebrow="My Learning"
        title="Watch your mastery grow, concept by concept."
        body="Every question is tagged with the SQL concepts it tests, so each attempt updates your mastery map. Follow the prerequisites from the basics outward, and see how you compare with your class, anonymously."
      >
        <div className={s.panels}>
          <div className={s.panel}>
            <div className={s.panelHead}>
              <h3>Your mastery map</h3>
              <p>Each concept changes colour as you practise it, from not started to mastered.</p>
            </div>
            <MasteryTree />
          </div>
          <div className={s.panel}>
            <div className={s.panelHead}>
              <h3>You vs your class</h3>
              <p>Your mastery of each concept against the anonymised class average.</p>
            </div>
            <CohortChart />
          </div>
        </div>
      </Section>

      {/* ── Labs ── */}
      <Section
        id="labs"
        eyebrow="SQL & Graph Labs"
        title="A private database for every student, every lab."
        body="Labs give each student their own SQLite or Cypher database to create, change and break, then reset in a click. Staff can step through exactly what happened."
      >
        <div className={s.panel} style={{ marginBottom: 48 }}>
          <div className={s.panelHead}>
            <h3>One template, a private copy for everyone</h3>
            <p>Staff build a lab&apos;s database once. Every student gets their own copy to change, break and reset.</p>
          </div>
          <Sandboxes />
        </div>
        <Showcase scenes={labScenes} steps={labSteps} layout="below" label="SQL Labs" />
      </Section>

      {/* ── Assessments ── */}
      <Section
        tone="tint"
        id="assessments"
        eyebrow="Assessments"
        title="Assess in the same place students practise."
        body="Timed, scheduled per tutorial group, with passcodes and an anti-cheat mode. Students meet the same editor they practised in."
      >
        <Showcase scenes={assessmentScenes} steps={assessmentSteps} layout="below" aspect={16 / 9} label="Creating an assessment" />
      </Section>

      {/* ── Staff ── */}
      <Section
        id="staff"
        eyebrow="For teaching staff"
        title="Know where the class is struggling, this week."
        body="Analytics by concept, question, lab and student, so tutorials can go where they're needed most."
      >
        <Showcase scenes={analyticsScenes} steps={analyticsSteps} layout="below" label="Staff analytics" />
      </Section>

      {/* ── How it works ── */}
      <section className={`${s.section} ${s.tint}`}>
        <div className={s.inner}>
          <Reveal className={s.sectionHead}>
            <span className={s.eyebrow}>How it works</span>
            <h2>From attempt to understanding.</h2>
            <p>
              Every feature applies a principle from learning science.{" "}
              <Link href="/pedagogy" className={s.inlineLink}>
                Read about our pedagogy →
              </Link>
            </p>
          </Reveal>
          <div className={s.cycle}>
            {[
              ["Attempt", "Solve a focused SQL or ER diagram exercise."],
              ["Review", "See what worked and what needs attention."],
              ["Understand", "Learn why the result occurred."],
              ["Apply", "Try a related exercise to lock the concept in."],
            ].map(([title, body], i) => (
              <Reveal key={title} delay={i * 90} className={s.cycleItem}>
                <span className={s.cycleNum}>{i + 1}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ── Final CTA ── */}
      <section className={s.final}>
        <Reveal className={s.finalInner}>
          <pre className={s.finalCode} aria-hidden="true">
            <span className={s.kw}>SELECT</span> confidence{"\n"}
            <span className={s.kw}>FROM</span> practice{"\n"}
            <span className={s.kw}>WHERE</span> mistakes = <span className={s.str}>&apos;explained&apos;</span>;
          </pre>
          <div className={s.finalCopy}>
            <h2>Your next correct answer starts with understanding the last mistake.</h2>
            <p>
              <IconClockHour4 size={18} /> Any hour, at your own pace. No setup required.
            </p>
            {ctas && (
              <Link href={ctas.primary.href} className={s.btnLight}>
                {ctas.primary.label}
                <IconArrowRight size={18} stroke={2.2} />
              </Link>
            )}
          </div>
        </Reveal>
      </section>

      <MarketingFooter />
    </div>
  );
}
