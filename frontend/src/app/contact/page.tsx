"use client";

/**
 * Contact: enquiries and pricing. There is no backend for this — submitting
 * the form opens the visitor's own mail client with the message filled in.
 */

import { useState, type FormEvent } from "react";
import { IconCurrencyDollar, IconMail, IconMessageCircle, IconSend } from "@tabler/icons-react";
import { CONTACT_EMAIL } from "@/components/home/contact";
import { MarketingFooter, MarketingHeader } from "@/components/home/MarketingChrome";
import { Reveal } from "@/components/home/Reveal";
import home from "../page.module.css";
import s from "./page.module.css";

const TOPICS = [
  { id: "enquiry", label: "General enquiry" },
  { id: "pricing", label: "Pricing" },
] as const;

type Topic = (typeof TOPICS)[number]["id"];

/** A mailto: link with the subject and body filled in. */
function mailtoHref(topic: Topic, name: string, organisation: string, message: string): string {
  const from = [name, organisation].filter(Boolean).join(", ");
  const subject = `${topic === "pricing" ? "Pricing enquiry" : "Enquiry"}${from ? ` from ${from}` : ""}`;
  const body = from ? `${message.trim()}\n\n— ${from}` : message.trim();
  // encodeURIComponent, not URLSearchParams: mail clients show a "+" literally.
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export default function Contact() {
  const [topic, setTopic] = useState<Topic>("enquiry");
  const [name, setName] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [message, setMessage] = useState("");
  const [opened, setOpened] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    window.location.href = mailtoHref(topic, name.trim(), organisation.trim(), message);
    setOpened(true);
  };

  return (
    <div className={home.page}>
      <MarketingHeader />

      {/* ── Hero ── */}
      <section className={`${home.hero} ${s.hero}`}>
        <div className={home.heroGlow} aria-hidden="true" />
        <div className={home.heroCopy}>
          <span className={`${home.badge} ${home.rise}`}>
            <span className={home.badgeDot} />
            Contact
          </span>
          <h1 className={home.rise} style={{ animationDelay: "80ms" }}>
            Get in touch
            <br />
            <span>about Akela</span>
          </h1>
          <p className={home.rise} style={{ animationDelay: "160ms" }}>
            Want to use Akela for your course, ask about pricing, or just find out more? Send us a
            message and we&apos;ll get back to you.
          </p>
        </div>
      </section>

      {/* ── Form ── */}
      <section className={s.body}>
        <Reveal className={`${home.inner} ${s.grid}`}>
          <aside className={s.reasons}>
            <div className={s.reason}>
              <span className={s.icon} aria-hidden="true">
                <IconMessageCircle size={20} stroke={2} />
              </span>
              <div>
                <h3>Enquiries</h3>
                <p>Questions about the platform, a demo, or setting Akela up for your module.</p>
              </div>
            </div>
            <div className={s.reason}>
              <span className={s.icon} aria-hidden="true">
                <IconCurrencyDollar size={20} stroke={2} />
              </span>
              <div>
                <h3>Pricing</h3>
                <p>Tell us roughly how many students and which features you need, and we&apos;ll send a quote.</p>
              </div>
            </div>
            <div className={s.reason}>
              <span className={s.icon} aria-hidden="true">
                <IconMail size={20} stroke={2} />
              </span>
              <div>
                <h3>Email us directly</h3>
                <p>
                  <a href={`mailto:${CONTACT_EMAIL}`} className={home.inlineLink}>
                    {CONTACT_EMAIL}
                  </a>
                </p>
              </div>
            </div>
          </aside>

          <form className={`${home.panel} ${s.form}`} onSubmit={onSubmit}>
            <fieldset className={s.topics}>
              <legend>What is this about?</legend>
              {TOPICS.map((t) => (
                <label key={t.id} className={topic === t.id ? s.topicOn : undefined}>
                  <input
                    type="radio"
                    name="topic"
                    value={t.id}
                    checked={topic === t.id}
                    onChange={() => setTopic(t.id)}
                  />
                  {t.label}
                </label>
              ))}
            </fieldset>

            <div className={s.row}>
              <label className={s.field}>
                <span>Your name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </label>
              <label className={s.field}>
                <span>
                  Organisation <em>(optional)</em>
                </span>
                <input
                  value={organisation}
                  onChange={(e) => setOrganisation(e.target.value)}
                  autoComplete="organization"
                />
              </label>
            </div>

            <label className={s.field}>
              <span>Message</span>
              <textarea
                required
                rows={7}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  topic === "pricing"
                    ? "Roughly how many students, which courses, and when you'd like to start…"
                    : "How can we help?"
                }
              />
            </label>

            <div className={s.submitRow}>
              <button type="submit" className={home.btnPrimary}>
                <IconSend size={18} stroke={2.2} />
                Open in my email app
              </button>
              <p className={s.note} role="status">
                {opened ? (
                  <>
                    Nothing opened? Email us at{" "}
                    <a href={`mailto:${CONTACT_EMAIL}`} className={home.inlineLink}>
                      {CONTACT_EMAIL}
                    </a>
                    .
                  </>
                ) : (
                  "Your message opens in your own email app, ready to send."
                )}
              </p>
            </div>
          </form>
        </Reveal>
      </section>

      <MarketingFooter />
    </div>
  );
}
