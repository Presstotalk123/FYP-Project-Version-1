"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  IconArrowRight,
  IconBulb,
  IconClockHour4,
} from "@tabler/icons-react";
import { MarketingFooter, MarketingHeader, useHomeCtas } from "@/components/home/MarketingChrome";
import { Screenshot, Showcase } from "@/components/home/Showcase";
import { Reveal } from "@/components/home/Reveal";
import { MasteryTree } from "@/components/home/MasteryTree";
import { CohortChart } from "@/components/home/CohortChart";
import { Sandboxes } from "@/components/home/Sandboxes";
import { ErdStudio } from "@/components/home/ErdStudio";
import { HeroRotator } from "@/components/home/HeroRotator";
import {
  analyticsScenes,
  analyticsSteps,
  assessmentScenes,
  assessmentSteps,
  labScenes,
  labSteps,
  questionScenes,
  questionSteps,
  tutorScenes,
  tutorSteps,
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
            The platform for
            <br />
            <span>learning databases</span>
          </h1>
          <p className={s.rise} style={{ animationDelay: "160ms" }}>
            Work through SQL, ER diagram and graph database questions, run your
            queries on real data, and ask an AI tutor for help when you need it.
            It explains what went wrong without giving you the answer.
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
          <HeroRotator />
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
        title="Practise from a wide collection of questions"
        body="There are over 240 SQL questions, plus ER diagram questions, ranging from simple SELECTs to window functions and correlated subqueries. Filter by difficulty or search by name, and work through them in any order."
      >
        <Showcase scenes={questionScenes} steps={questionSteps} layout="below" label="The question bank" />
      </Section>

      {/* ── Bagheera ── */}
      <Section
        id="tutor"
        eyebrow="Bagheera, the SQL tutor"
        title="Get help from Bagheera when you're stuck"
        body="Bagheera can see your query and the question, so you can ask about your own work directly. It explains what's wrong and suggests what to try next, giving more or less help depending on how you're getting on, but it won't write the query for you."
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
            <p>Runs automatically when a query gives the wrong result, and highlights the part to look at.</p>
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
            <p>Adds a row of test data that your query handles wrongly, so you can see the problem for yourself.</p>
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
            <p>Shows how you solved a similar question before, using your own SQL.</p>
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
        eyebrow="Query diagrams"
        title="See your query as a diagram"
        body="Akela draws the tables, joins and subqueries in your query, which makes it easier to check that the joins match what you meant."
      >
        <Screenshot
          src="/home/query-diagram.png"
          alt="Query diagram of a correlated subquery: Employee and Department tables joined, with the subquery and its MAX aggregation shown as a nested group"
          width={1207}
          height={323}
          path="/student/workspace · Diagram"
        />
      </Section>

      {/* ── ER diagrams ── */}
      <Section
        id="erd"
        eyebrow="Baloo, the ER diagram tutor"
        title="Draw ER diagrams and get them graded"
        body="ER questions open a diagram editor with the ER shapes already loaded, and your work saves automatically. When you submit, Baloo marks the diagram against the question's rubric and tells you which parts need another look."
      >
        <ErdStudio />
      </Section>

      {/* ── Progress ── */}
      <Section
        tone="tint"
        id="progress"
        eyebrow="My Learning"
        title="Track your progress across SQL topics"
        body="Each question is tagged with the concepts it covers, so your attempts build up a picture of which topics you're comfortable with and which to work on next. You can also see how you're doing compared with the class average."
      >
        <div className={s.panels}>
          <div className={s.panel}>
            <div className={s.panelHead}>
              <h3>Your mastery map</h3>
              <p>Concepts change colour as you practise them, from not started through to mastered.</p>
            </div>
            <MasteryTree />
          </div>
          <div className={s.panel}>
            <div className={s.panelHead}>
              <h3>You vs your class</h3>
              <p>Your mastery of each concept next to the class average. Individual classmates&apos; results are never shown.</p>
            </div>
            <CohortChart />
          </div>
        </div>
      </Section>

      {/* ── Labs ── */}
      <Section
        id="labs"
        eyebrow="SQL & Graph Labs"
        title="Your own database for every lab"
        body="Each lab gives you a private SQLite or Cypher database that you can change however you like and reset whenever you need to. Staff can replay a session to see how a student worked through it."
      >
        <div className={s.panel} style={{ marginBottom: 48 }}>
          <div className={s.panelHead}>
            <h3>How lab databases are set up</h3>
            <p>Staff set up a lab&apos;s database once, and every student gets their own copy of it.</p>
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
        title="Run assessments in the same workspace"
        body="Assessments can be timed, scheduled for each tutorial group, protected with a passcode and run in anti-cheat mode. Students use the same editor they practised in."
      >
        <Showcase scenes={assessmentScenes} steps={assessmentSteps} layout="below" aspect={16 / 9} label="Creating an assessment" />
      </Section>

      {/* ── Staff ── */}
      <Section
        id="staff"
        eyebrow="For teaching staff"
        title="See which topics your class finds hardest"
        body="Analytics by concept, question, lab and student help you decide what to cover in tutorials."
      >
        <Showcase scenes={analyticsScenes} steps={analyticsSteps} layout="below" label="Staff analytics" />
      </Section>

      {/* ── How it works ── */}
      <section className={`${s.section} ${s.tint}`}>
        <div className={s.inner}>
          <Reveal className={s.sectionHead}>
            <span className={s.eyebrow}>How it works</span>
            <h2>How practice works</h2>
            <p>
              The design draws on research into how students learn.{" "}
              <Link href="/pedagogy" className={s.inlineLink}>
                Read about our pedagogy →
              </Link>
            </p>
          </Reveal>
          <div className={s.cycle}>
            {[
              ["Attempt", "Try a SQL or ER diagram question."],
              ["Review", "See what worked and what didn't."],
              ["Understand", "Find out why, with help from the tutor if you need it."],
              ["Apply", "Try a related question to practise the idea again."],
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
            <h2>Ready to start practising?</h2>
            <p>
              <IconClockHour4 size={18} /> Akela runs in your browser, so there&apos;s nothing to install.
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
