"use client";

/**
 * Header, footer and calls to action shared by the public pages (home,
 * pedagogy, contact, privacy). For a known user the header stands down and
 * HeaderNav renders the app's own header instead — see
 * components/nav/home-header-owner.ts.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { homeHeaderOwner } from "@/components/nav/home-header-owner";
import styles from "./MarketingChrome.module.css";

export type HomepageCTA = {
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
};

const NAV = [
  { label: "Practice", href: "/#questions" },
  { label: "Tutor", href: "/#tutor" },
  { label: "ER diagrams", href: "/#erd" },
  { label: "Progress", href: "/#progress" },
  { label: "Labs", href: "/#labs" },
  { label: "Assessments", href: "/#assessments" },
  { label: "Staff", href: "/#staff" },
  { label: "Pedagogy", href: "/pedagogy" },
];

/** The role-aware calls to action; null while auth resolves. */
export function useHomeCtas(): HomepageCTA | null {
  const { loading, isAuthenticated, isStaff } = useAuth();
  return useMemo<HomepageCTA | null>(() => {
    if (loading) return null;
    if (!isAuthenticated) {
      return {
        primary: { label: "Start practising", href: "/login" },
        secondary: { label: "See how it works", href: "/#questions" },
      };
    }
    if (isStaff) {
      return {
        primary: { label: "Open dashboard", href: "/admin" },
        secondary: { label: "Manage problems", href: "/admin/problems" },
      };
    }
    return {
      primary: { label: "Continue SQL practice", href: "/student/course" },
      secondary: { label: "Browse questions", href: "/student" },
    };
  }, [loading, isAuthenticated, isStaff]);
}

export function MarketingHeader() {
  const { loading, isAuthenticated } = useAuth();
  const owner = homeHeaderOwner(loading, isAuthenticated);
  const pathname = usePathname();

  // A known user gets HeaderNav — the same header as every other page. While
  // auth resolves, the wordmark alone holds the bar's height so nothing wrong
  // is shown and nothing shifts once the answer arrives.
  if (owner === "app") return null;

  return (
    <header className={styles.header}>
      <Link href="/" className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <span>Akela</span>
      </Link>
      {owner === "marketing" && (
        <nav className={styles.nav} aria-label="Site">
          {NAV.map((n) => {
            const current = n.href === pathname;
            return (
              <Link
                key={n.href}
                href={n.href}
                className={current ? styles.current : undefined}
                aria-current={current ? "page" : undefined}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
      )}
      {owner === "marketing" && (
        <div className={styles.actions}>
          {/* The nav collapses on tablets; keep the one page it can't scroll to. */}
          <Link href="/pedagogy" className={styles.alt}>
            Pedagogy
          </Link>
          <Link
            href="/contact"
            className={styles.contact}
            aria-current={pathname === "/contact" ? "page" : undefined}
          >
            Contact
          </Link>
          <Link href="/login" className={styles.cta}>
            Log in
          </Link>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span>Akela</span>
        </span>
        <span className={styles.footerLinks}>
          <Link href="/#questions">Features</Link>
          <Link href="/pedagogy">Pedagogy</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/privacy">Privacy</Link>
        </span>
        <span>Practice for SQL, ER diagrams and graph databases.</span>
      </div>
    </footer>
  );
}
