"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { homeHeaderOwner } from "@/components/nav/home-header-owner";
import { useEffect, useRef, useState } from "react";
import { useQuery } from '@tanstack/react-query';
import { competitionService } from '@/services/competition.service';
import { queryKeys } from '@/services/query-keys';
import { useMyStars } from "@/hooks/use-my-stars";

export function HeaderNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, loading, isAuthenticated, isStaff, isAdmin } = useAuth();

  const [pillStyle, setPillStyle] = useState({ width: 0, left: 0, opacity: 0 });
  const segmentedRef = useRef<HTMLDivElement>(null);

  const isStaffMember = isStaff || isAdmin;
  const competitionCapability = useQuery({
    queryKey: queryKeys.competitionCapabilities(user?.id ?? 0),
    queryFn: competitionService.capabilities,
    enabled: isAuthenticated,
    staleTime: 60000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

  const staffLinks = [
    { label: "Dashboard", href: "/admin", exact: true },
    { label: "Problems", href: "/admin/problems" },
    { label: "Quests", href: "/admin/quests" },
    { label: "Labs", href: "/admin/labs" },
    { label: "Competition", href: "/admin/competitions" },
    { label: "Assessments", href: "/admin/assessments" },
    // Per-student platform-time usage. Staff + admin (both can view).
    { label: "Usage", href: "/admin/usage" },
    { label: "Chatbot Management", href: "/admin/chatbot-management" },
    // Staff + admin (deliberately outside the isAdmin gate below): the
    // /admin/settings prompt editor is editable by both roles.
    { label: "Settings", href: "/admin/settings" },
  ];

  if (isAdmin) {
    staffLinks.push({ label: "Users", href: "/admin/users" });
  }

  // Pushed after the admin-only Users link so Leaderboard is always the last tab.
  staffLinks.push({ label: "Attendance", href: "/admin/attendance" });
  staffLinks.push({ label: "Leaderboard", href: "/admin/leaderboard" });

  const studentLinks = [
    { label: "Course Info", href: "/student/course" },
    { label: "Questions", href: "/student", exact: true },
    { label: "SQL Labs", href: "/student/labs" },
    { label: "Quests", href: "/student/quests" },
    ...(competitionCapability.data?.enabled ? [{ label: "Competition", href: "/student/competitions" }] : []),
    { label: "Assessments", href: "/student/assessments" },
    { label: "My Learning", href: "/student/analytics" },
    { label: "Report", href: "/student/report" },
    { label: "Attendance", href: "/student/attendance" },
    { label: "Leaderboard", href: "/student/leaderboard" },
  ];
  // Stars: a student-only ⭐ count beside the email, refreshed on page changes.
  const { balance: stars } = useMyStars(isAuthenticated && !isStaffMember, pathname);
  const unauthLinks = [
    { label: "Home", href: "/", exact: true },
    { label: "SQL", href: "/login" },
    { label: "ER Diagram", href: "/login" },
  ];

  const currentLinks = isStaffMember
    ? staffLinks
    : isAuthenticated
      ? studentLinks
      : unauthLinks;

  useEffect(() => {
    if (segmentedRef.current) {
      // Find the active link inside the segmented control
      const activeEl = segmentedRef.current.querySelector('.active-seg') as HTMLElement;
      if (activeEl) {
        setPillStyle({
          width: activeEl.offsetWidth,
          left: activeEl.offsetLeft,
          opacity: 1
        });
      } else {
        setPillStyle(prev => ({ ...prev, opacity: 0 }));
      }
    }
  }, [pathname, isStaffMember, isAuthenticated, competitionCapability.data?.enabled]);

  // Hidden on the login page so nav buttons don't appear there.
  //
  // On the home page this header IS the logged-in header: a known user gets the
  // same brand / role nav / account controls they see everywhere else, and the
  // page's own marketing header stands down. A visitor gets the marketing one
  // instead, so this returns null for them. See home-header-owner.
  if (pathname === "/login") return null;
  if (pathname === "/" && homeHeaderOwner(loading, isAuthenticated) !== "app") {
    return null;
  }
  // Hidden while a student is inside an assessment (overview + item workspaces)
  // so the timed, focused-taking experience isn't sharing screen space or nav
  // affordances with the rest of the app. The assessments list page keeps it.
  if (/^\/student\/assessments\/[^/]+/.test(pathname)) return null;

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  return (
    <header className="topbar">
      <Link href="/" className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <span>Akela</span>
      </Link>

      <nav className="app-nav" aria-label="Main navigation">
        <div className="segmented-control" ref={segmentedRef}>
          <div className="segmented-pill" style={{
            width: `${pillStyle.width}px`,
            transform: `translateX(${pillStyle.left}px)`,
            opacity: pillStyle.opacity
          }} />
          {currentLinks.map((link) => {
            const isActive = link.exact
              ? pathname === link.href
              : pathname === link.href || pathname.startsWith(link.href + "/");
            return (
              <Link
                key={link.label}
                href={link.href}
                className={`seg-item ${isActive ? "active-seg" : ""}`}
                aria-current={isActive ? "page" : undefined}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="user-tools">
        {isAuthenticated ? (
          <>
            {!isStaffMember && stars !== null && (
              <Link href="/student/stars" title="Your stars" style={{ fontWeight: 600 }}>
                ⭐ {stars}
              </Link>
            )}
            <span className="pii">{user?.email}</span>
            <button
              className="btn btn-ghost"
              onClick={handleLogout}
              style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}
            >
              Logout
            </button>
          </>
        ) : (
          <Link href="/login" className="active-link" style={{ fontWeight: 600 }}>
            Login
          </Link>
        )}
      </div>
    </header>
  );
}
