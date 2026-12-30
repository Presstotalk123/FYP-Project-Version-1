/**
 * Privacy policy. Static copy, so this stays a server component; the header
 * and footer are client components and hydrate on their own.
 */

import type { Metadata } from "next";
import { CONTACT_EMAIL } from "@/components/home/contact";
import { MarketingFooter, MarketingHeader } from "@/components/home/MarketingChrome";
import home from "../page.module.css";
import s from "./page.module.css";

export const metadata: Metadata = {
  title: "Privacy policy · Akela",
  description:
    "What Akela collects, how it is used, and how your responses and activity may be used to train AI models.",
};

const UPDATED = "28 December 2026";

export default function Privacy() {
  return (
    <div className={home.page}>
      <MarketingHeader />

      <section className={`${home.hero} ${s.hero}`}>
        <div className={home.heroGlow} aria-hidden="true" />
        <div className={home.heroCopy}>
          <span className={`${home.badge} ${home.rise}`}>
            <span className={home.badgeDot} />
            Privacy
          </span>
          <h1 className={home.rise} style={{ animationDelay: "80ms" }}>
            Privacy policy
          </h1>
          <p className={home.rise} style={{ animationDelay: "160ms" }}>
            What Akela collects when you use it, what it is used for, and who it is shared with.
          </p>
        </div>
      </section>

      <article className={s.doc}>
        <p className={s.updated}>Last updated {UPDATED}</p>

        <div className={s.callout} role="note">
          <h2>AI training</h2>
          <p>
            By using Akela, you accept that your responses and activity on the platform may be used
            to train artificial intelligence models, including models from providers such as
            OpenAI (ChatGPT) and Anthropic (Claude).
          </p>
        </div>

        <section>
          <h2>What we collect</h2>
          <ul>
            <li>
              <b>Account details</b> from the Google or Microsoft account you sign in with, such as
              your name and email address.
            </li>
            <li>
              <b>Your work</b>: SQL queries, ER diagrams, and answers to questions, labs and
              assessments.
            </li>
            <li>
              <b>Conversations</b> with the AI tutors, including the messages you send and the
              replies you receive.
            </li>
            <li>
              <b>Activity</b>: when you sign in, what you attempt, results, time spent and how you
              use each feature.
            </li>
          </ul>
        </section>

        <section>
          <h2>How we use it</h2>
          <ul>
            <li>To run the platform: grade your work, give feedback and track your progress.</li>
            <li>To adjust how much help the tutors give you, based on how you are doing.</li>
            <li>To show you and your course staff your results and progress.</li>
            <li>To improve Akela, its feedback and its tutors.</li>
          </ul>
        </section>

        <section>
          <h2>AI providers and model training</h2>
          <p>
            Akela&apos;s tutors and graders are powered by third-party AI models. To generate
            feedback and replies, your work, messages and related activity are sent to AI providers
            such as OpenAI and Anthropic.
          </p>
          <p>
            By using the platform, you accept that your responses and activity may be used to train
            and improve AI models, both Akela&apos;s own and those of providers such as OpenAI and
            Anthropic (Claude).
          </p>
          <p>
            Please don&apos;t include personal or sensitive information in your answers or in
            messages to the tutors.
          </p>
        </section>

        <section>
          <h2>Who can see your data</h2>
          <p>
            Your instructors and teaching staff can see your submissions, results and activity for
            the courses you are enrolled in. Your data is also processed by the AI providers
            described above.
          </p>
        </section>

        <section>
          <h2>Changes to this policy</h2>
          <p>
            We may update this policy from time to time. The date at the top shows when it last
            changed. Continuing to use Akela after a change means you accept the updated policy.
          </p>
        </section>

        <section>
          <h2>Contact</h2>
          <p>
            Questions about this policy or your data? Email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className={home.inlineLink}>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>
      </article>

      <MarketingFooter />
    </div>
  );
}
